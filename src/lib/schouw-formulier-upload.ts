import type { SupabaseClient } from "@supabase/supabase-js";
import { buildSchouwFormulierPdf } from "@/lib/pdf-schouw-formulier";
import { uploadProjectFotoFile } from "@/lib/project-fotos";
import { SCHOUW_FORMULIER_OMSCHRIJVING } from "@/lib/project-documenten";
import { maybeAdvanceProjectNaSchouw } from "@/lib/project-na-schouw";
import {
  applySchouwMontageToChecks,
  parseMontageAccessoire,
  type MateriaalChecks,
} from "@/lib/project-inkoop-checklist";
import { schouwFaseChecksPatch } from "@/lib/schouw-offerte-fase";
import {
  validateSchouwFormulierHandtekening,
  type SchouwFormulierData,
} from "@/lib/schouw-formulier";
import {
  resolveMonteurNaamVoorPdf,
  syncProjectMedewerkerVanNaam,
} from "@/lib/project-medewerker";

export async function generateAndUploadSchouwFormulier(
  sb: SupabaseClient,
  projectId: string,
  data: SchouwFormulierData,
  opts?: { notitie?: string | null; teamgenootId?: string | null }
): Promise<
  | {
      foto: {
        id: string;
        project_id: string;
        storage_path: string;
        bestandsnaam: string | null;
        omschrijving: string | null;
        created_at: string;
        url: string | null;
      };
      status_advance: Awaited<ReturnType<typeof maybeAdvanceProjectNaSchouw>>;
      project?: Record<string, unknown> | null;
    }
  | { error: string; status: number; detail?: string }
> {
  const handtekeningErr = validateSchouwFormulierHandtekening(data);
  if (handtekeningErr) return { error: handtekeningErr, status: 400 };

  const monteurNaam = await resolveMonteurNaamVoorPdf(sb, projectId, {
    teamgenootId: opts?.teamgenootId,
    fallbackNaam: data.opnemer || data.handtekeningOpnemerNaam || "",
  });
  const pdfData: SchouwFormulierData = {
    ...data,
    opnemer: monteurNaam || data.opnemer,
    handtekeningOpnemerNaam:
      monteurNaam || data.handtekeningOpnemerNaam || data.opnemer,
  };

  try {
    await syncProjectMedewerkerVanNaam(
      sb,
      projectId,
      pdfData.opnemer || pdfData.handtekeningOpnemerNaam || "",
      opts?.teamgenootId
    );
  } catch {
    /* best-effort */
  }

  const blob = await buildSchouwFormulierPdf(pdfData);
  const filename = `schouwformulier-${(data.rapportNr || projectId).replace(/[^a-zA-Z0-9-_]/g, "_")}.pdf`;
  const file = new File([blob], filename, { type: "application/pdf" });

  const result = await uploadProjectFotoFile(
    sb,
    projectId,
    file,
    SCHOUW_FORMULIER_OMSCHRIJVING,
    { allowPdf: true }
  );
  if ("error" in result) return result;

  const notitie = (opts?.notitie || "").trim();
  const montage = parseMontageAccessoire(data.montageAccessoire);
  const inkoopExtra = (data.inkoopExtraNotities || "").trim();

  // Purchasing: baseplate ↔ wall bracket + fase vs offerte (niet in PDF).
  const { data: projectRow } = await sb
    .from("projecten")
    .select("materiaal_checks, schouw_notities, offerte_id")
    .eq("id", projectId)
    .maybeSingle();

  const offerteId =
    (projectRow as { offerte_id?: string | null } | null)?.offerte_id || null;
  let offerteRegels: { omschrijving: string | null }[] = [];
  if (offerteId) {
    const { data: regelRows } = await sb
      .from("offerte_regels")
      .select("omschrijving")
      .eq("offerte_id", offerteId);
    offerteRegels = (regelRows || []) as { omschrijving: string | null }[];
  }

  const patch: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (notitie) patch.schouw_notities = notitie;

  let checks = {
    ...((projectRow?.materiaal_checks || {}) as MateriaalChecks),
  };
  if (montage) {
    checks = applySchouwMontageToChecks(checks, montage, inkoopExtra || null);
  } else if (inkoopExtra) {
    checks.__inkoop_extra_notities = inkoopExtra;
  }
  checks = {
    ...checks,
    ...schouwFaseChecksPatch(
      {
        typeAansluiting: data.typeAansluiting,
        modelOmvormer: data.modelOmvormer,
      },
      offerteRegels
    ),
  };
  patch.materiaal_checks = checks;

  await sb.from("projecten").update(patch).eq("id", projectId);

  const statusAdvance = await maybeAdvanceProjectNaSchouw(sb, projectId);
  const advancedProject = statusAdvance?.project || null;

  return {
    foto: result.foto,
    status_advance: statusAdvance,
    project: advancedProject
      ? { ...advancedProject, materiaal_checks: checks }
      : { id: projectId, materiaal_checks: checks },
  };
}

/** Rudimentaire validatie van JSON-body → SchouwFormulierData. */
export function parseSchouwFormulierBody(
  body: unknown
): { data: SchouwFormulierData; notitie: string | null } | { error: string } {
  if (!body || typeof body !== "object") {
    return { error: "Ongeldige body" };
  }
  const b = body as Record<string, unknown>;
  const form = (b.form ?? b) as Record<string, unknown>;
  if (!form || typeof form !== "object") {
    return { error: "form is verplicht" };
  }

  const str = (k: string) => String(form[k] ?? "").trim();
  const mee = form.meeTeNemen;
  const meeTeNemen = Array.isArray(mee)
    ? mee.map((x) => String(x)).filter(Boolean)
    : [];

  const data: SchouwFormulierData = {
    klantNaam: str("klantNaam"),
    adres: str("adres"),
    telefoon: str("telefoon"),
    email: str("email"),
    datum: str("datum"),
    rapportNr: str("rapportNr"),
    opnemer: str("opnemer"),
    klusNr: str("klusNr"),
    modelOmvormer: str("modelOmvormer"),
    capaciteitKwh: str("capaciteitKwh"),
    aantalModules: str("aantalModules"),
    serienummers: str("serienummers"),
    typeAansluiting: str("typeAansluiting"),
    hoofdzekering: str("hoofdzekering"),
    vrijeGroepen: str("vrijeGroepen"),
    ruimteExtraGroep: str("ruimteExtraGroep"),
    aardlekTePlaatsen: str("aardlekTePlaatsen"),
    deugdelijkeAarding: str("deugdelijkeAarding") as SchouwFormulierData["deugdelijkeAarding"],
    ctKlemPlaatsbaar: str("ctKlemPlaatsbaar") as SchouwFormulierData["ctKlemPlaatsbaar"],
    fotoMeterkast: str("fotoMeterkast") as SchouwFormulierData["fotoMeterkast"],
    plekBatterij: str("plekBatterij"),
    binnenBuiten: str("binnenBuiten"),
    montagewijze: str("montagewijze"),
    montageAccessoire: str("montageAccessoire"),
    inkoopExtraNotities: str("inkoopExtraNotities"),
    wandtype: str("wandtype"),
    beschikbareRuimte: str("beschikbareRuimte"),
    vorstvrij: str("vorstvrij") as SchouwFormulierData["vorstvrij"],
    ventilatie: str("ventilatie") as SchouwFormulierData["ventilatie"],
    brandveiligeAfstand: str("brandveiligeAfstand") as SchouwFormulierData["brandveiligeAfstand"],
    afstandMeterkastM: str("afstandMeterkastM"),
    kabelroute: str("kabelroute"),
    doorMurenVloeren: str("doorMurenVloeren"),
    boormateriaal: str("boormateriaal"),
    aantalDoorvoeren: str("aantalDoorvoeren"),
    boordiameter: str("boordiameter"),
    kabelgootNodig: str("kabelgootNodig"),
    kabelgootLengteM: str("kabelgootLengteM"),
    kabeldoorsnede: str("kabeldoorsnede"),
    hakGraafwerk: str("hakGraafwerk"),
    wifiBereik: str("wifiBereik"),
    ladderNodig: str("ladderNodig"),
    aanvoerParkeren: str("aanvoerParkeren"),
    installatietijdDagdelen: str("installatietijdDagdelen"),
    meeTeNemen,
    meerwerkObstakels: str("meerwerkObstakels"),
    aanvullendeOpmerkingen: str("aanvullendeOpmerkingen"),
    akkoordInstallatie:
      form.akkoordInstallatie === true ||
      form.akkoordInstallatie === "true" ||
      form.akkoordInstallatie === 1,
    handtekeningDataUrl: str("handtekeningDataUrl"),
    handtekeningOpnemerNaam: str("handtekeningOpnemerNaam"),
    handtekeningKlantNaam: str("handtekeningKlantNaam"),
  };

  if (!data.klantNaam) return { error: "Klantnaam is verplicht" };
  const handtekeningErr = validateSchouwFormulierHandtekening(data);
  if (handtekeningErr) return { error: handtekeningErr };

  const notitieRaw = b.notitie;
  const notitie =
    typeof notitieRaw === "string" && notitieRaw.trim()
      ? notitieRaw.trim()
      : data.aanvullendeOpmerkingen || data.meerwerkObstakels || null;

  return { data, notitie };
}
