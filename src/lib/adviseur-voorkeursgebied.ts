/**
 * Voorkeursgebied per adviseur: geschatte rijstraal vanaf startadres
 * + optioneel extra provincies. Geen live Maps — estimateDriveSec.
 */

import { estimateDriveSec, type LatLng } from "@/lib/travel-time";
import {
  NL_PROVINCIES,
  normalizeProvincieLabel,
  postcodeFromAdres,
  provincieVanPostcode,
  type NlProvincie,
} from "@/lib/postcode-provincie";

function isNlProvincie(v: unknown): v is NlProvincie {
  return (
    typeof v === "string" &&
    (NL_PROVINCIES as readonly string[]).includes(v)
  );
}

export const DEFAULT_VOORKEUR_STRAAL_MIN = 60;
export const MIN_VOORKEUR_STRAAL_MIN = 30;
export const MAX_VOORKEUR_STRAAL_MIN = 180;
export const VOORKEUR_STRAAL_KEUZES = [45, 60, 75, 90] as const;

/** Ruwe provincie-centroids (WGS84) voor straal-schatting zonder geocode. */
export const NL_PROVINCIE_CENTROIDS: Record<NlProvincie, LatLng> = {
  Groningen: { lat: 53.2194, lon: 6.5665 },
  Fryslân: { lat: 53.2012, lon: 5.7999 },
  Drenthe: { lat: 52.9476, lon: 6.6231 },
  Overijssel: { lat: 52.4387, lon: 6.5016 },
  Flevoland: { lat: 52.5279, lon: 5.5953 },
  Gelderland: { lat: 52.0452, lon: 5.8716 },
  Utrecht: { lat: 52.0907, lon: 5.1214 },
  "Noord-Holland": { lat: 52.5206, lon: 4.7885 },
  "Zuid-Holland": { lat: 52.0705, lon: 4.3007 },
  Zeeland: { lat: 51.494, lon: 3.8497 },
  "Noord-Brabant": { lat: 51.4827, lon: 5.2322 },
  Limburg: { lat: 51.2093, lon: 5.926 },
};

export type AdviseurVoorkeurInput = {
  id: string;
  start_adres?: string | null;
  /** Optioneel voorgeocodeerd centrum (anders: provincie-centroid van startadres). */
  centrum?: LatLng | null;
  voorkeur_straal_min?: number | null;
  voorkeur_extra_provincies?: string[] | null;
  /**
   * Harde lock: alleen planbaar in deze provincies.
   * Leeg/null = geen lock. Soft voorkeursgebied blijft apart.
   */
  voorkeur_alleen_provincies?: string[] | null;
};

export function clampVoorkeurStraalMin(raw: unknown): number {
  if (raw == null || raw === "") return DEFAULT_VOORKEUR_STRAAL_MIN;
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return DEFAULT_VOORKEUR_STRAAL_MIN;
  return Math.min(
    MAX_VOORKEUR_STRAAL_MIN,
    Math.max(MIN_VOORKEUR_STRAAL_MIN, n)
  );
}

export function normalizeExtraProvincies(
  raw: unknown
): NlProvincie[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(/[,;]/)
      : [];
  const out: NlProvincie[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const label = normalizeProvincieLabel(String(item || ""));
    if (!isNlProvincie(label)) continue;
    if (seen.has(label)) continue;
    seen.add(label);
    out.push(label);
  }
  return out;
}

export function homeProvincieFromStartAdres(
  startAdres: string | null | undefined
): NlProvincie | null {
  const pc = postcodeFromAdres(startAdres || "");
  if (!pc) return null;
  const p = provincieVanPostcode(pc);
  return isNlProvincie(p) ? p : null;
}

export function resolveVoorkeurCentrum(
  a: AdviseurVoorkeurInput
): LatLng | null {
  if (
    a.centrum &&
    Number.isFinite(a.centrum.lat) &&
    Number.isFinite(a.centrum.lon)
  ) {
    return a.centrum;
  }
  const home = homeProvincieFromStartAdres(a.start_adres);
  if (!home) return null;
  return NL_PROVINCIE_CENTROIDS[home];
}

/**
 * Effectieve voorkeursprovincies:
 * - altijd home-provincie (omgeving startadres)
 * - provincies waarvan centroid binnen straal ligt
 * - plus expliciete extras
 */
export function effectiveVoorkeurProvincies(
  a: AdviseurVoorkeurInput
): Set<NlProvincie> {
  const out = new Set<NlProvincie>();
  const home = homeProvincieFromStartAdres(a.start_adres);
  if (home) out.add(home);

  const extras = normalizeExtraProvincies(a.voorkeur_extra_provincies);
  for (const p of extras) out.add(p);

  const centrum = resolveVoorkeurCentrum(a);
  const straalMin = clampVoorkeurStraalMin(a.voorkeur_straal_min);
  if (centrum) {
    const maxSec = straalMin * 60;
    for (const p of NL_PROVINCIES) {
      if (out.has(p)) continue;
      const c = NL_PROVINCIE_CENTROIDS[p];
      const { durationSec } = estimateDriveSec(centrum, c);
      if (durationSec <= maxSec) out.add(p);
    }
  }

  return out;
}

/**
 * Harde regio-lock voor planning.
 * Lege lijst = overal toegestaan. Anders: lead-provincie moet in de lijst zitten.
 */
export function hardAlleenProvincies(
  a: { voorkeur_alleen_provincies?: string[] | null }
): NlProvincie[] {
  return normalizeExtraProvincies(a.voorkeur_alleen_provincies);
}

export function hasHardProvincieLock(a: {
  voorkeur_alleen_provincies?: string[] | null;
}): boolean {
  return hardAlleenProvincies(a).length > 0;
}

export function adviseurHardAllowedForLead(
  lead: { postcode?: string | null },
  a: { voorkeur_alleen_provincies?: string[] | null }
): boolean {
  const only = hardAlleenProvincies(a);
  if (only.length === 0) return true;
  const raw = provincieVanPostcode(lead.postcode);
  return isNlProvincie(raw) && only.includes(raw);
}

export function leadInVoorkeurGebied(
  lead: { postcode?: string | null },
  a: AdviseurVoorkeurInput
): boolean {
  if (!adviseurHardAllowedForLead(lead, a)) return false;
  const raw = provincieVanPostcode(lead.postcode);
  if (!isNlProvincie(raw)) return false;
  return effectiveVoorkeurProvincies(a).has(raw);
}

export function leadInAnyVoorkeurGebied(
  lead: { postcode?: string | null },
  adviseurs: AdviseurVoorkeurInput[]
): boolean {
  return adviseurs.some((a) => leadInVoorkeurGebied(lead, a));
}
