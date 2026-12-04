/**
 * Gedeelde “afspraak plannen”-flow voor CRM en webhook.
 */

import { addMinutes } from "date-fns";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AMSTERDAM_TZ } from "@/lib/format";
import { appBaseUrl } from "@/lib/email/postmark";
import { assignOpvolgingFlow } from "@/lib/afspraak-opvolging/assign";
import { sendOpvolgingBevestiging } from "@/lib/afspraak-opvolging/send-bevestiging";
import type { OpvolgingFlow } from "@/lib/afspraak-opvolging/types";
import { hasBlockingOverlap, hasWfAdviseurOverlap } from "@/lib/afspraak-busy";
import {
  afspraakBlokkeertAgenda,
  afspraakDuurMinuten,
  afspraakMagOverBezetSlot,
  afspraakSoortLabel,
  afspraakStuurtMail,
  isInterneAfspraakSoort,
  isTerugbelSoort,
  isWarmtefondsAanvraagSoort,
  leadStatusVoorAfspraakSoort,
  normalizeAfspraakSoort,
} from "@/lib/afspraak-soort";
import { logLeadEvent } from "@/lib/lead-events";
import {
  loadUnavailableWeekKeys,
  weekKeyFromDate,
  weekKeyString,
  isBeforeStartdatum,
  isSlotAfgeblokt,
  standaardBlokkadeLabel,
} from "@/lib/adviseur-beschikbaarheid";
import type { AfspraakSoort } from "@/types/database";
import { isFinancieringStatus } from "@/lib/financiering-status";
import { normalizeRol } from "@/lib/rollen";
import {
  adviseurHeeftSlotUur,
  isKnownSlotHour,
  slotHoursForAdviseur,
} from "@/lib/slots";

export const AFSPRAAK_SELECT =
  "*, leads(naam, email, telefoon, lead_number, postcode, huisnummer, toevoeging, straat, plaats, status), adviseurs!adviseur_id(naam, email)";

export type PlanAfspraakInput = {
  lead_id: string;
  adviseur_id: string;
  start_at: string | Date;
  notities?: string | null;
  partner_aanwezig?: boolean;
  andere_offertes_gehad?: boolean;
  soort?: string | null;
  /** Wie plant in (bel-credit). Niet de agenda-adviseur. */
  ingepland_door_id?: string | null;
  /**
   * Herplan na klant-annulering: vervangt geannuleerde 1e booking.
   * Commisssie telt nog steeds max. 1 actief nieuw per lead (geen extra).
   */
  herplan?: boolean;
  /** PRIO omplannen: id van de geannuleerde afspraak. Telt niet als extra KPI. */
  herpland_van_afspraak_id?: string | null;
  /**
   * Alleen voor vervolg_fysiek / vervolg_tel: 24u-herinneringsmail sturen.
   * Geen bevestiging/opwarm — alleen de reminder-cron.
   */
  herinnering_mail?: boolean;
};

/** Marker in notities — herplan telt niet als tweede bruto booking. */
export const HERPLAN_NOTITIE_MARKER =
  "Herplan na klant-annulering (vervangt geannuleerde booking; geen extra netto)";

export type PlanAfspraakSuccess = {
  ok: true;
  afspraak: Record<string, unknown>;
  manage_url: string;
  bevestiging_direct: boolean;
  bevestiging_error: string | null;
};

export type PlanAfspraakFailure = {
  ok: false;
  status: number;
  error: string;
  detail?: string;
};

export type PlanAfspraakResult = PlanAfspraakSuccess | PlanAfspraakFailure;

/** Parse ja/nee / true/false / 1/0. */
export function parseJaNee(raw: unknown): boolean | undefined {
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "number") {
    if (raw === 1) return true;
    if (raw === 0) return false;
    return undefined;
  }
  if (typeof raw !== "string") return undefined;
  const v = raw.trim().toLowerCase();
  if (["ja", "yes", "true", "1", "y"].includes(v)) return true;
  if (["nee", "no", "false", "0", "n"].includes(v)) return false;
  return undefined;
}

/**
 * start_at: ISO met Z/offset, of Amsterdam-lokaal `YYYY-MM-DDTHH:mm` / `YYYY-MM-DD HH:mm`.
 */
export function parseAfspraakStartAt(raw: string): Date | null {
  const s = raw.trim();
  if (!s) return null;

  if (/Z$/i.test(s) || /[+-]\d{2}:?\d{2}$/.test(s)) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const m = s.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})(?::(\d{2}))?$/
  );
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const day = Number(m[3]);
    const h = Number(m[4]);
    const min = Number(m[5]);
    const sec = Number(m[6] || 0);
    return fromZonedTime(new Date(y, mo - 1, day, h, min, sec, 0), AMSTERDAM_TZ);
  }

  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function planAfspraak(
  sb: SupabaseClient,
  input: PlanAfspraakInput
): Promise<PlanAfspraakResult> {
  if (!input.lead_id || !input.adviseur_id || !input.start_at) {
    return {
      ok: false,
      status: 400,
      error: "lead_id, adviseur_id en start_at zijn verplicht",
    };
  }

  const soort = normalizeAfspraakSoort(input.soort);
  const isHuisbezoek = soort === "nieuw";

  if (
    isHuisbezoek &&
    (typeof input.partner_aanwezig !== "boolean" ||
      typeof input.andere_offertes_gehad !== "boolean")
  ) {
    return {
      ok: false,
      status: 400,
      error:
        "Partner aanwezig en andere offertes gehad zijn verplicht (ja/nee)",
    };
  }

  if (isHuisbezoek) {
    const [{ data: leadPc }, { data: advLock }] = await Promise.all([
      sb
        .from("leads")
        .select("postcode")
        .eq("id", input.lead_id)
        .maybeSingle(),
      sb
        .from("adviseurs")
        .select("voorkeur_alleen_provincies, naam")
        .eq("id", input.adviseur_id)
        .maybeSingle(),
    ]);
    if (advLock) {
      const { adviseurHardAllowedForLead, hardAlleenProvincies } = await import(
        "@/lib/adviseur-voorkeursgebied"
      );
      const allowed = adviseurHardAllowedForLead(
        { postcode: (leadPc as { postcode?: string | null } | null)?.postcode },
        advLock as { voorkeur_alleen_provincies?: string[] | null }
      );
      if (!allowed) {
        const only = hardAlleenProvincies(
          advLock as { voorkeur_alleen_provincies?: string[] | null }
        );
        const naam =
          (advLock as { naam?: string | null }).naam?.trim() || "Deze adviseur";
        return {
          ok: false,
          status: 409,
          error: `${naam} mag alleen afspraken in ${only.join(", ")}`,
        };
      }
    }
  }

  const start =
    input.start_at instanceof Date
      ? input.start_at
      : parseAfspraakStartAt(String(input.start_at));
  if (!start || Number.isNaN(start.getTime())) {
    return { ok: false, status: 400, error: "Ongeldige start_at" };
  }
  const end = addMinutes(start, afspraakDuurMinuten(soort));

  const magMailen = afspraakStuurtMail(soort);
  const herinneringOptIn =
    !magMailen &&
    Boolean(input.herinnering_mail) &&
    (soort === "vervolg_fysiek" || soort === "vervolg_tel");
  const ingeplandDoor = (input.ingepland_door_id || "").trim() || null;
  const noteBase = input.notities?.trim() || "";
  const herplanNote =
    input.herplan && isHuisbezoek
      ? noteBase
        ? `${noteBase}\n\n${HERPLAN_NOTITIE_MARKER}`
        : HERPLAN_NOTITIE_MARKER
      : noteBase || null;
  // A/B opvolging: alleen bij nieuw huisbezoek; anders legacy/null
  let opvolgingFlow: OpvolgingFlow | null = null;
  if (magMailen) {
    opvolgingFlow = await assignOpvolgingFlow(sb, { soort });
  }
  const isAbFlow =
    opvolgingFlow === "intensief" || opvolgingFlow === "rustig";

  const insertRow: Record<string, unknown> = {
    lead_id: input.lead_id,
    adviseur_id: input.adviseur_id,
    start_at: start.toISOString(),
    end_at: end.toISOString(),
    status: "bevestigd" as const,
    soort,
    notities: herplanNote,
    partner_aanwezig: isHuisbezoek ? input.partner_aanwezig : null,
    andere_offertes_gehad: isHuisbezoek ? input.andere_offertes_gehad : null,
    // nieuw: alle mails open; vervolg: standaard dicht, tenzij herinnering opt-in
    // A/B: legacy opwarm/24u-flags dichtzetten zodat v1-cron niet dubbel stuurt
    bevestiging_verstuurd: !magMailen,
    herinnering_verstuurd: isAbFlow
      ? true
      : magMailen
        ? false
        : !herinneringOptIn,
    opwarm_verstuurd: isAbFlow ? true : !magMailen,
    ...(opvolgingFlow ? { opvolging_flow: opvolgingFlow } : {}),
  };
  if (ingeplandDoor) {
    insertRow.ingepland_door_id = ingeplandDoor;
  }
  const herplandVan = (input.herpland_van_afspraak_id || "").trim() || null;
  if (herplandVan) {
    insertRow.herpland_van_afspraak_id = herplandVan;
  }

  // Terugbel / telefonisch: mag over bezette of afgeblokte fysieke blokken
  // én in geblokkeerde weken. Huisbezoeken blijven strikte agenda-regels volgen.
  const softSlot = isTerugbelSoort(soort) || afspraakMagOverBezetSlot(soort);

  if (!softSlot) {
    const { data: adviseurMeta } = await sb
      .from("adviseurs")
      .select("startdatum")
      .eq("id", input.adviseur_id)
      .maybeSingle();
    const startdatum =
      (adviseurMeta as { startdatum?: string | null } | null)?.startdatum ??
      null;
    if (isBeforeStartdatum(start, startdatum)) {
      return {
        ok: false,
        status: 409,
        error: `Deze adviseur start pas op ${String(startdatum).slice(0, 10)}`,
      };
    }

    const wk = weekKeyFromDate(start);
    const unavailable = await loadUnavailableWeekKeys(sb, input.adviseur_id, [
      wk.jaar,
    ]);
    if (unavailable.has(weekKeyString(wk.jaar, wk.week))) {
      return {
        ok: false,
        status: 409,
        error: `Deze adviseur is niet beschikbaar in week ${wk.week} (${wk.jaar})`,
      };
    }

    if (await isSlotAfgeblokt(sb, input.adviseur_id, start)) {
      return {
        ok: false,
        status: 409,
        error:
          standaardBlokkadeLabel(start, undefined, input.adviseur_id) ||
          "Dit tijdsblok is afgeblokt voor deze adviseur",
      };
    }
  }

  if (!softSlot && afspraakBlokkeertAgenda(soort)) {
    const hour = Number(formatInTimeZone(start, AMSTERDAM_TZ, "H"));
    const minute = Number(formatInTimeZone(start, AMSTERDAM_TZ, "m"));
    if (
      minute === 0 &&
      isKnownSlotHour(hour) &&
      !adviseurHeeftSlotUur(input.adviseur_id, hour)
    ) {
      const uren = slotHoursForAdviseur(input.adviseur_id)
        .map((h) => `${String(h).padStart(2, "0")}:00`)
        .join(", ");
      return {
        ok: false,
        status: 409,
        error: `Deze adviseur plant op ${uren}`,
      };
    }

    const overlap = await hasBlockingOverlap(sb, {
      adviseurId: input.adviseur_id,
      start,
      end,
    });
    if (overlap) {
      return {
        ok: false,
        status: 409,
        error: "Dit tijdslot is al bezet voor deze adviseur",
      };
    }
  }

  if (soort === "warmtefonds_aanvraag") {
    const { data: oudeWf } = await sb
      .from("afspraken")
      .select("id, soort, status")
      .eq("lead_id", input.lead_id)
      .eq("adviseur_id", input.adviseur_id)
      .in("status", ["gepland", "bevestigd", "verzet"]);
    const oudeWfIds = (oudeWf || [])
      .filter((a) => isWarmtefondsAanvraagSoort(a.soort as string | null))
      .map((a) => a.id as string);
    if (oudeWfIds.length > 0) {
      await sb
        .from("afspraken")
        .update({ status: "voltooid" })
        .in("id", oudeWfIds);
    }

    const overlap = await hasWfAdviseurOverlap(sb, {
      adviseurId: input.adviseur_id,
      start,
      end,
      excludeLeadId: input.lead_id,
    });
    if (overlap) {
      return {
        ok: false,
        status: 409,
        error: "Dit tijdslot is al bezet in de Warmtefonds-agenda",
      };
    }
  }

  // Nieuwe terugbel → oude openstaande terugbels voor dezelfde lead afronden
  // (voorkomt dubbele chips in de belbak).
  if (isTerugbelSoort(soort)) {
    const { data: oude } = await sb
      .from("afspraken")
      .select("id, soort, status")
      .eq("lead_id", input.lead_id)
      .in("status", ["gepland", "bevestigd", "verzet"]);
    const oudeIds = (oude || [])
      .filter((a) => isTerugbelSoort(a.soort as string | null))
      .map((a) => a.id as string);
    if (oudeIds.length > 0) {
      await sb
        .from("afspraken")
        .update({ status: "voltooid" })
        .in("id", oudeIds);
    }
  }

  // Insert zonder embed (twee FKs naar adviseurs → join kan falen).
  // Ontbrekende kolommen (migrate nog niet gedraaid) strippen we progressief.
  const optionalCols = [
    "ingepland_door_id",
    "opwarm_verstuurd",
    "soort",
    "opvolging_flow",
    "bevestiging_sms_verstuurd",
    "social_proof_verstuurd",
    "reminder_48u_verstuurd",
    "avond_sms_verstuurd",
    "avond_mail_verstuurd",
    "herpland_van_afspraak_id",
  ] as const;

  function isMissingColumnError(err: {
    message?: string;
    code?: string;
  } | null) {
    if (!err) return false;
    const msg = (err.message || "").toLowerCase();
    return (
      err.code === "42703" ||
      err.code === "PGRST204" ||
      msg.includes("schema cache") ||
      msg.includes("does not exist") ||
      optionalCols.some((c) => (err.message || "").includes(c))
    );
  }

  function columnToStrip(err: { message?: string } | null, row: Record<string, unknown>) {
    const msg = err?.message || "";
    const mentioned = optionalCols.find((c) => msg.includes(c) && c in row);
    if (mentioned) return mentioned;
    return optionalCols.find((c) => c in row) || null;
  }

  let row: Record<string, unknown> = { ...insertRow };
  let { data: afspraak, error } = await sb
    .from("afspraken")
    .insert(row)
    .select("*")
    .single();

  while (error && isMissingColumnError(error)) {
    const col = columnToStrip(error, row);
    if (!col) break;
    if (col === "soort" && soort !== "nieuw") {
      return {
        ok: false,
        status: 500,
        error:
          "Afspraaksoort niet ondersteund. Voer supabase/migrate-warmtefonds-afspraak.sql uit in Supabase.",
        detail: error.message,
      };
    }
    const { [col]: _drop, ...rest } = row;
    row = rest;
    const retry = await sb.from("afspraken").insert(row).select("*").single();
    afspraak = retry.data;
    error = retry.error;
  }

  if (error || !afspraak) {
    return {
      ok: false,
      status: 500,
      error: "Afspraak opslaan mislukt",
      detail: error?.message,
    };
  }

  // Soft enrich met lead/adviseur (fail → kale rij is genoeg)
  const { data: enriched } = await sb
    .from("afspraken")
    .select(AFSPRAAK_SELECT)
    .eq("id", (afspraak as { id: string }).id)
    .maybeSingle();
  if (enriched) afspraak = enriched;

  return afterCreate(sb, afspraak, input, soort);
}

async function afterCreate(
  sb: SupabaseClient,
  afspraak: {
    id: string;
    start_at: string;
    manage_token: string;
    notities?: string | null;
    opvolging_flow?: OpvolgingFlow | null;
    leads?: {
      naam?: string | null;
      email?: string | null;
      telefoon?: string | null;
      postcode?: string | null;
      huisnummer?: string | null;
      toevoeging?: string | null;
      straat?: string | null;
      plaats?: string | null;
    } | null;
    adviseurs?: { naam?: string | null; email?: string | null } | null;
  },
  body: { lead_id: string; adviseur_id: string },
  soort: AfspraakSoort
): Promise<PlanAfspraakSuccess> {
  const { data: leadRow } = await sb
    .from("leads")
    .select("status")
    .eq("id", body.lead_id)
    .single();
  if (leadRow?.status !== "deal" && !isInterneAfspraakSoort(soort)) {
    await sb
      .from("leads")
      .update({ status: leadStatusVoorAfspraakSoort(soort) })
      .eq("id", body.lead_id);
    const { queueLeadMetaCapi } = await import("@/lib/meta-capi");
    queueLeadMetaCapi(body.lead_id);
  }

  if (soort === "bel" || soort === "warme_bel") {
    // Oude open terugbels voor deze lead afronden (één actieve tegelijk)
    await sb
      .from("afspraken")
      .update({ status: "voltooid" })
      .eq("lead_id", body.lead_id)
      .in("soort", ["bel", "warme_bel"])
      .in("status", ["gepland", "bevestigd", "verzet"])
      .neq("id", afspraak.id);

    const leadPatch: Record<string, unknown> = {
      terugbellen: true,
      terugbel_notitie: afspraak.notities || null,
      laatst_gebeld_at: new Date().toISOString(),
    };
    // Telefonisch: nooit lead.adviseur_id overschrijven (dat blijft de
    // huisbezoek-adviseur). Alleen beller_id bij callcenter.
    if (body.adviseur_id) {
      const { data: assignee } = await sb
        .from("adviseurs")
        .select("id, rol")
        .eq("id", body.adviseur_id)
        .maybeSingle();
      const rol = normalizeRol(assignee?.rol);
      if (rol === "beller") {
        leadPatch.beller_id = body.adviseur_id;
        leadPatch.laatst_gebeld_door = body.adviseur_id;
      }
    }
    await sb.from("leads").update(leadPatch).eq("id", body.lead_id);
  } else if (body.adviseur_id && afspraakBlokkeertAgenda(soort)) {
    // Alleen fysiek huisbezoek / vervolg op locatie → lead.adviseur_id
    // (niet bij vervolg_tel / warmtefonds e.d.)
    await sb
      .from("leads")
      .update({ adviseur_id: body.adviseur_id })
      .eq("id", body.lead_id);
  }

  // Afspraak-notitie ook op de lead zetten (zichtbaar bij lead-notities).
  const afspraakNotitie = (afspraak.notities || "").trim();
  if (afspraakNotitie) {
    const { appendStampedNotitie } = await import("@/lib/lead-notitie");
    const { data: leadNotes } = await sb
      .from("leads")
      .select("notities")
      .eq("id", body.lead_id)
      .maybeSingle();
    const merged = appendStampedNotitie(
      (leadNotes as { notities?: string | null } | null)?.notities,
      `Afspraaknotitie: ${afspraakNotitie}`
    );
    await sb
      .from("leads")
      .update({ notities: merged })
      .eq("id", body.lead_id);
  }

  await logLeadEvent({
    leadId: body.lead_id,
    soort: isTerugbelSoort(soort) ? "terugbel" : "afspraak",
    titel: `${afspraakSoortLabel[soort] || soort} gepland`,
    detail: new Date(afspraak.start_at).toLocaleString("nl-NL", {
      timeZone: "Europe/Amsterdam",
    }),
    meta: { afspraak_id: afspraak.id, soort },
  });

  if (soort === "warmtefonds_aanvraag") {
    await markWarmtefondsAfspraakIngepland(
      sb,
      body.lead_id,
      afspraak.id,
      afspraak.start_at
    );
  }

  const manageUrl = `${appBaseUrl()}/afspraak/${afspraak.manage_token}`;
  const startAt = new Date(afspraak.start_at);

  let mailedNow = false;
  let mailError: string | null = null;
  const flow: OpvolgingFlow = afspraak.opvolging_flow || "legacy";
  if (afspraakStuurtMail(soort) && afspraak.manage_token) {
    const sent = await sendOpvolgingBevestiging({
      sb,
      afspraakId: afspraak.id,
      flow,
      leadId: body.lead_id,
      adviseurId: body.adviseur_id,
      manageToken: afspraak.manage_token,
      startAt,
      lead: afspraak.leads,
      adviseur: afspraak.adviseurs,
    });
    mailedNow = sent.mailOk;
    mailError = sent.mailError;
  }

  return {
    ok: true,
    afspraak: {
      ...afspraak,
      bevestiging_verstuurd: mailedNow,
      opvolging_flow: flow,
    },
    manage_url: manageUrl,
    bevestiging_direct: mailedNow,
    bevestiging_error: mailError,
  };
}

/** Zet financiering op afspraak_ingepland + interne afspraakdatum. */
async function markWarmtefondsAfspraakIngepland(
  sb: SupabaseClient,
  leadId: string,
  afspraakId: string,
  startAt?: string | null
): Promise<void> {
  const { data: project } = await sb
    .from("projecten")
    .select("id, status, project_nummer, betaalwijze, financiering_status")
    .eq("lead_id", leadId)
    .neq("status", "annulering")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!project?.id) return;

  const prevFs = (project as { financiering_status?: string | null })
    .financiering_status;

  // Alleen interne afspraakdatum zetten — pipeline niet terugzetten.
  const patch: Record<string, unknown> = {};
  if (startAt) {
    const d = new Date(startAt);
    if (!Number.isNaN(d.getTime())) {
      patch.warmtefonds_afspraak_at = d.toISOString();
    }
  }
  // Nog geen fase → start op doorgestuurd (afspraak is apart)
  if (!prevFs || prevFs === "afspraak_ingepland") {
    patch.financiering_status = "doorgestuurd_naar_edwin";
  }

  if (Object.keys(patch).length === 0) return;

  const { error } = await sb.from("projecten").update(patch).eq("id", project.id);

  if (error) return;

  if (patch.financiering_status === "doorgestuurd_naar_edwin") {
    try {
      const { zorgWarmtefondsDoorgestuurdKoppeling } = await import(
        "@/lib/warmtefonds-koppeling"
      );
      await zorgWarmtefondsDoorgestuurdKoppeling({
        projectId: project.id,
        van: prevFs,
        naar: "doorgestuurd_naar_edwin",
      });
    } catch {
      /* koppeling mag afspraak niet blokkeren */
    }
  }

  await logLeadEvent({
    leadId,
    soort: "status",
    titel: "Warmtefonds: interne afspraak gezet",
    detail: prevFs
      ? `Was: ${prevFs}`
      : project.project_nummer
        ? `Project ${project.project_nummer}`
        : null,
    meta: {
      project_id: project.id,
      project_nummer: project.project_nummer,
      veld: "warmtefonds_afspraak_at",
      van: prevFs ?? null,
      naar: patch.financiering_status ?? prevFs ?? null,
      afspraak_id: afspraakId,
      warmtefonds_afspraak_at: patch.warmtefonds_afspraak_at ?? null,
    },
  });

  try {
    const { syncAutoTakenVoorProject } = await import("@/lib/sync-auto-taken");
    const nextFs = patch.financiering_status ?? prevFs ?? null;
    await syncAutoTakenVoorProject(
      sb,
      project.id,
      project.status as string,
      typeof nextFs === "string" && isFinancieringStatus(nextFs) ? nextFs : null
    );
  } catch {
    /* best-effort */
  }
}
