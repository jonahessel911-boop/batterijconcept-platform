/**
 * Schouw-fase (1-fase / 3-fase) tegen de omvormer op de offerte (S5 / T10).
 * Opgeslagen in project.materiaal_checks bij het opslaan van het schouwformulier.
 */
import {
  parseInkoopRegelStatus,
  type MateriaalChecks,
} from "@/lib/project-inkoop-checklist";

export const SCHOUW_TYPE_AANSLUITING_KEY = "__schouw_type_aansluiting";
export const SCHOUW_MODEL_OMVORMER_KEY = "__schouw_model_omvormer";
export const SCHOUW_FASE_AFWIJKING_KEY = "__schouw_fase_afwijking";

export type NetFase = "1-fase" | "3-fase";
export type OmvormerCode = "S5" | "T10";

export type OfferteOmvormer = {
  code: OmvormerCode;
  fase: NetFase;
  /** Bijv. "S5, 1-fase" */
  label: string;
};

export type SchouwFaseAfwijking = {
  schouwFase: NetFase;
  schouwLabel: string;
  offerteLabel: string;
  /** Voor de monteur op het formulier. */
  melding: string;
  /** Korte regel onder purchasing. */
  regel: string;
};

type RegelTekst = { omschrijving?: string | null };

function norm(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** S5/T10 uit een offerte- of productregel. Accessoires (bracket, meter) tellen niet. */
function codeUitTekst(text: string): { code: OmvormerCode; pakket: boolean } | null {
  const t = norm(text);
  if (!t) return null;
  if (/wall.?bracket|baseplate|basisplaat|koppelkabel|dtsu|slimme meter/.test(t)) {
    return null;
  }
  const hardware =
    /alpha|smile|omvormer|inverter|\bkwh\b|ae-g3|\bg3\b/.test(t);
  if (!hardware) return null;

  let code: OmvormerCode | null = null;
  if (/g3\s*t10|\bt10\b|ae-g3-t10|smile-g3-t10|10\s*kw(?!h)/.test(t)) code = "T10";
  else if (/g3\s*s5|\bs5\b|ae-g3-s5|smile-g3-s5|5\s*kw(?!h)/.test(t)) code = "S5";
  if (!code) return null;

  const pakket = /\bkwh\b|alpha ess|smile/.test(t) && !/^(\d+\s*kw\s*)?omvormer\b/.test(t);
  return { code, pakket };
}

export function offerteOmvormerUitRegels(
  regels: RegelTekst[]
): OfferteOmvormer | null {
  let pakket: OmvormerCode | null = null;
  let los: OmvormerCode | null = null;
  for (const r of regels) {
    const hit = codeUitTekst(r.omschrijving || "");
    if (!hit) continue;
    if (hit.pakket) pakket = pakket || hit.code;
    else los = los || hit.code;
  }
  const code = pakket || los;
  if (!code) return null;
  const fase: NetFase = code === "S5" ? "1-fase" : "3-fase";
  return { code, fase, label: `${code}, ${fase}` };
}

export function schouwFaseUitForm(input: {
  typeAansluiting?: string | null;
  modelOmvormer?: string | null;
}): NetFase | null {
  const aansluiting = (input.typeAansluiting || "").trim();
  if (aansluiting === "1-fase" || aansluiting === "3-fase") return aansluiting;
  const model = norm(input.modelOmvormer || "");
  if (!model) return null;
  if (/t10|3-fase/.test(model)) return "3-fase";
  if (/s5|1-fase|smile-g3/.test(model) && !/t10/.test(model)) return "1-fase";
  return null;
}

export function vergelijkSchouwMetOfferte(
  schouw: { typeAansluiting?: string | null; modelOmvormer?: string | null },
  regels: RegelTekst[]
): SchouwFaseAfwijking | null {
  const schouwFase = schouwFaseUitForm(schouw);
  const offerte = offerteOmvormerUitRegels(regels);
  if (!schouwFase || !offerte || schouwFase === offerte.fase) return null;
  const schouwLabel = schouwFase;
  return {
    schouwFase,
    schouwLabel,
    offerteLabel: offerte.label,
    melding: `Wijkt af van offerte (${offerte.label}). Klopt dit?`,
    regel: `Wijkt af: offerte ${offerte.label} · schouw ${schouwLabel}`,
  };
}

export function parseSchouwFaseAfwijking(
  checks: MateriaalChecks | Record<string, unknown> | null | undefined
): SchouwFaseAfwijking | null {
  const raw = checks?.[SCHOUW_FASE_AFWIJKING_KEY];
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const o = JSON.parse(raw) as Partial<SchouwFaseAfwijking>;
    if (o.schouwFase !== "1-fase" && o.schouwFase !== "3-fase") return null;
    if (!o.offerteLabel || !o.melding || !o.regel) return null;
    return {
      schouwFase: o.schouwFase,
      schouwLabel: o.schouwLabel || o.schouwFase,
      offerteLabel: o.offerteLabel,
      melding: o.melding,
      regel: o.regel,
    };
  } catch {
    return null;
  }
}

export function schouwFaseVastgelegd(
  checks: MateriaalChecks | Record<string, unknown> | null | undefined
): boolean {
  const aansluiting = checks?.[SCHOUW_TYPE_AANSLUITING_KEY];
  const model = checks?.[SCHOUW_MODEL_OMVORMER_KEY];
  return (
    (typeof aansluiting === "string" && aansluiting.trim() !== "") ||
    (typeof model === "string" && model.trim() !== "")
  );
}

/** Zelfde vergelijking, maar met de fase die bij de schouw is opgeslagen. */
export function faseAfwijkingUitChecks(
  checks: MateriaalChecks | null | undefined,
  regels: RegelTekst[]
): SchouwFaseAfwijking | null {
  if (!schouwFaseVastgelegd(checks)) return null;
  return vergelijkSchouwMetOfferte(
    {
      typeAansluiting: String(checks?.[SCHOUW_TYPE_AANSLUITING_KEY] || ""),
      modelOmvormer: String(checks?.[SCHOUW_MODEL_OMVORMER_KEY] || ""),
    },
    regels
  );
}

export function zelfdeFaseAfwijking(
  a: SchouwFaseAfwijking | null,
  b: SchouwFaseAfwijking | null
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.schouwFase === b.schouwFase && a.offerteLabel === b.offerteLabel;
}

/** Keys die bij schouw-opslaan in materiaal_checks gaan. Lege string wist de afwijking. */
export function schouwFaseChecksPatch(
  schouw: { typeAansluiting?: string | null; modelOmvormer?: string | null },
  regels: RegelTekst[]
): Record<string, string> {
  const afw = vergelijkSchouwMetOfferte(schouw, regels);
  return {
    [SCHOUW_TYPE_AANSLUITING_KEY]: (schouw.typeAansluiting || "").trim(),
    [SCHOUW_MODEL_OMVORMER_KEY]: (schouw.modelOmvormer || "").trim(),
    [SCHOUW_FASE_AFWIJKING_KEY]: afw ? JSON.stringify(afw) : "",
  };
}

/**
 * Nieuwe regel van te kopen naar besteld/geleverd terwijl de schouw afwijkt.
 * Al bestelde regels mogen nog op geleverd.
 */
export function inkoopBestellingGeblokkeerd(
  prev: Record<string, unknown> | null | undefined,
  next: Record<string, unknown>
): boolean {
  const merged = { ...(prev || {}), ...next };
  if (!parseSchouwFaseAfwijking(merged)) return false;
  for (const [key, value] of Object.entries(next)) {
    if (key.startsWith("__")) continue;
    const was = parseInkoopRegelStatus(
      prev?.[key] as boolean | string | null | undefined
    );
    const now = parseInkoopRegelStatus(
      value as boolean | string | null | undefined
    );
    const wasOpen = was === "te_kopen" || was === "geannuleerd";
    if (wasOpen && (now === "besteld" || now === "geleverd")) return true;
  }
  return false;
}

export const INKOOP_FASE_BLOKKADE_MELDING =
  "Niet bestellen: schouw wijkt af van de offerte. Eerst de offerte aanpassen en de klant bellen.";
