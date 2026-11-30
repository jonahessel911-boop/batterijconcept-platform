/**
 * Onderbezettingsbak: prioriteer leads in voorkeursgebied van adviseurs
 * met vul% duidelijk onder het landelijk gemiddelde.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { getISOWeekYear } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { isPlanbaarAdviseur } from "@/lib/admin-adviseur";
import { afspraakBlokkeertAgenda } from "@/lib/afspraak-soort";
import {
  dayKeyAmsterdam,
  isBeforeStartdatum,
  isSlotGeblokkeerd,
  loadAfblokkingen,
  loadSlotVrijgaven,
  loadUnavailableWeekKeys,
  nearestSlotHour,
  weekKeyFromDate,
  weekKeyString,
} from "@/lib/adviseur-beschikbaarheid";
import {
  clampVoorkeurStraalMin,
  effectiveVoorkeurProvincies,
  leadInAnyVoorkeurGebied,
  leadInVoorkeurGebied,
  normalizeExtraProvincies,
  type AdviseurVoorkeurInput,
} from "@/lib/adviseur-voorkeursgebied";
import { sortBelQueue } from "@/lib/bel-queue";
import { AMSTERDAM_TZ } from "@/lib/format";
import type { NlProvincie } from "@/lib/postcode-provincie";
import {
  AFSPRAAK_DUUR_MINUTEN,
  generateDayBlocks,
  type BusySlot,
} from "@/lib/slots";
import type { Lead } from "@/types/database";

/** Horizon voor vul% (kalenderdagen vooruit). */
export const ONDERBEZETTING_HORIZON_DAYS = 14;

/** Vul% ≥ dit aantal pp onder gemiddelde → onderbezet. */
export const ONDERBEZETTING_GAP_PP = 15;

/** Min. beschikbare blokken voordat vul% meetelt. */
export const ONDERBEZETTING_MIN_BLOKKEN = 4;

export type AdviseurVulling = AdviseurVoorkeurInput & {
  id: string;
  naam: string;
  beschikbaar: number;
  geboekt: number;
  vrij: number;
  vulPct: number | null;
  onderbezet: boolean;
  voorkeurProvincies: NlProvincie[];
};

export type OnderbezettingSnapshot = {
  at: number;
  avgVulPct: number | null;
  adviseurs: AdviseurVulling[];
  onderbezet: AdviseurVulling[];
  hotProvincies: Set<NlProvincie>;
};

type CacheEntry = {
  expiresAt: number;
  snapshot: OnderbezettingSnapshot;
};

let cache: CacheEntry | null = null;
const CACHE_TTL_MS = 2 * 60 * 1000;

function busyFromAfspraken(
  rows: {
    adviseur_id: string | null;
    start_at: string;
    end_at: string | null;
    status: string | null;
    soort: string | null;
  }[],
  adviseurId: string
): BusySlot[] {
  const out: BusySlot[] = [];
  for (const a of rows) {
    if (a.adviseur_id !== adviseurId) continue;
    if (a.status === "geannuleerd" || a.status === "voltooid") continue;
    if (!afspraakBlokkeertAgenda(a.soort)) continue;
    const start = a.start_at;
    if (!start) continue;
    const end =
      a.end_at && a.end_at !== a.start_at
        ? a.end_at
        : new Date(
            new Date(start).getTime() + AFSPRAAK_DUUR_MINUTEN * 60_000
          ).toISOString();
    out.push({ start_at: start, end_at: end });
  }
  return out;
}

async function loadUnavailableByAdviseur(
  sb: SupabaseClient,
  adviseurIds: string[],
  jaren: number[]
): Promise<Map<string, Set<string>>> {
  const map = new Map<string, Set<string>>();
  await Promise.all(
    adviseurIds.map(async (id) => {
      map.set(id, await loadUnavailableWeekKeys(sb, id, jaren));
    })
  );
  return map;
}

function countVullingForAdviseur(opts: {
  adviseur: {
    id: string;
    startdatum?: string | null;
    start_vanaf_huis_maandag?: boolean | null;
  };
  busy: BusySlot[];
  unavailable: Set<string>;
  afblok: Set<string>;
  vrijgave: Set<string>;
  now: Date;
  daysAhead: number;
}): { beschikbaar: number; geboekt: number } {
  const blocks = generateDayBlocks({
    daysAhead: opts.daysAhead,
    busy: opts.busy,
    fromDate: opts.now,
    adviseurId: opts.adviseur.id,
  });

  let beschikbaar = 0;
  let geboekt = 0;
  for (const b of blocks) {
    if (isBeforeStartdatum(b.start, opts.adviseur.startdatum)) continue;
    const wk = weekKeyFromDate(b.start);
    if (opts.unavailable.has(weekKeyString(wk.jaar, wk.week))) continue;

    const day = dayKeyAmsterdam(b.start);
    const hour = nearestSlotHour(b.start, opts.adviseur.id);
    if (
      isSlotGeblokkeerd(
        opts.adviseur.id,
        day,
        hour,
        opts.afblok,
        opts.vrijgave,
        opts.adviseur.start_vanaf_huis_maandag
      )
    ) {
      continue;
    }

    beschikbaar += 1;
    if (b.busy) geboekt += 1;
  }

  return { beschikbaar, geboekt };
}

export async function loadOnderbezettingSnapshot(
  sb: SupabaseClient,
  opts?: { now?: Date; bypassCache?: boolean }
): Promise<OnderbezettingSnapshot> {
  const now = opts?.now ?? new Date();
  if (!opts?.bypassCache && cache && cache.expiresAt > now.getTime()) {
    return cache.snapshot;
  }

  const selectFull =
    "id, naam, email, actief, geblokkeerd, rol, bel_planning, start_adres, startdatum, start_vanaf_huis_maandag, voorkeur_straal_min, voorkeur_extra_provincies";
  const selectBasic =
    "id, naam, email, actief, geblokkeerd, rol, bel_planning, start_adres, startdatum";

  let advRows: Record<string, unknown>[] = [];
  {
    const { data, error } = await sb
      .from("adviseurs")
      .select(selectFull)
      .eq("actief", true);
    if (error) {
      const msg = error.message || "";
      if (
        error.code === "42703" ||
        msg.includes("voorkeur_straal") ||
        msg.includes("voorkeur_extra")
      ) {
        const retry = await sb
          .from("adviseurs")
          .select(selectBasic)
          .eq("actief", true);
        if (retry.error) throw retry.error;
        advRows = (retry.data || []) as Record<string, unknown>[];
      } else {
        throw error;
      }
    } else {
      advRows = (data || []) as Record<string, unknown>[];
    }
  }

  type AdvRow = AdviseurVoorkeurInput & {
    id: string;
    naam: string;
    email?: string | null;
    actief?: boolean | null;
    geblokkeerd?: boolean | null;
    rol?: string | null;
    bel_planning?: boolean | null;
    startdatum?: string | null;
    start_vanaf_huis_maandag?: boolean | null;
  };

  const planbaar = (advRows as AdvRow[]).filter((a) => isPlanbaarAdviseur(a));
  const ids = planbaar.map((a) => a.id);
  const empty: OnderbezettingSnapshot = {
    at: now.getTime(),
    avgVulPct: null,
    adviseurs: [],
    onderbezet: [],
    hotProvincies: new Set(),
  };
  if (ids.length === 0) {
    cache = { expiresAt: now.getTime() + CACHE_TTL_MS, snapshot: empty };
    return empty;
  }

  const z = toZonedTime(now, AMSTERDAM_TZ);
  const y = getISOWeekYear(z);
  const van = dayKeyAmsterdam(now);
  const totDate = new Date(
    now.getTime() + ONDERBEZETTING_HORIZON_DAYS * 86_400_000
  );
  const tot = dayKeyAmsterdam(totDate);

  const [unavailableByAdviseur, afblok, vrijgave, afsprakenRes] =
    await Promise.all([
      loadUnavailableByAdviseur(sb, ids, [y - 1, y, y + 1]),
      loadAfblokkingen(sb, { adviseurIds: ids, van, tot }),
      loadSlotVrijgaven(sb, { adviseurIds: ids, van, tot }),
      sb
        .from("afspraken")
        .select("adviseur_id, start_at, end_at, status, soort")
        .in("adviseur_id", ids)
        .gte("start_at", now.toISOString())
        .lte("start_at", totDate.toISOString())
        .neq("status", "geannuleerd"),
    ]);

  const afspraken = (afsprakenRes.data || []) as {
    adviseur_id: string | null;
    start_at: string;
    end_at: string | null;
    status: string | null;
    soort: string | null;
  }[];

  const adviseurs: AdviseurVulling[] = [];
  const vulValues: number[] = [];

  for (const a of planbaar) {
    const busy = busyFromAfspraken(afspraken, a.id);
    const { beschikbaar, geboekt } = countVullingForAdviseur({
      adviseur: a,
      busy,
      unavailable: unavailableByAdviseur.get(a.id) || new Set(),
      afblok,
      vrijgave,
      now,
      daysAhead: ONDERBEZETTING_HORIZON_DAYS,
    });
    const vrij = Math.max(0, beschikbaar - geboekt);
    const vulPct =
      beschikbaar >= ONDERBEZETTING_MIN_BLOKKEN
        ? Math.round((geboekt / beschikbaar) * 1000) / 10
        : null;
    if (vulPct != null) vulValues.push(vulPct);

    const voorkeur: AdviseurVoorkeurInput = {
      id: a.id,
      start_adres: a.start_adres,
      voorkeur_straal_min: clampVoorkeurStraalMin(a.voorkeur_straal_min),
      voorkeur_extra_provincies: normalizeExtraProvincies(
        a.voorkeur_extra_provincies
      ),
    };
    const voorkeurProvincies = [...effectiveVoorkeurProvincies(voorkeur)];

    adviseurs.push({
      ...voorkeur,
      id: a.id,
      naam: a.naam,
      beschikbaar,
      geboekt,
      vrij,
      vulPct,
      onderbezet: false,
      voorkeurProvincies,
    });
  }

  const avgVulPct =
    vulValues.length > 0
      ? Math.round(
          (vulValues.reduce((s, v) => s + v, 0) / vulValues.length) * 10
        ) / 10
      : null;

  for (const a of adviseurs) {
    a.onderbezet =
      avgVulPct != null &&
      a.vulPct != null &&
      a.vulPct <= avgVulPct - ONDERBEZETTING_GAP_PP;
  }

  const onderbezet = adviseurs
    .filter((a) => a.onderbezet)
    .sort(
      (x, y) =>
        (x.vulPct ?? 100) - (y.vulPct ?? 100) ||
        y.vrij - x.vrij ||
        x.naam.localeCompare(y.naam, "nl")
    );

  const hotProvincies = new Set<NlProvincie>();
  for (const a of onderbezet) {
    for (const p of a.voorkeurProvincies) hotProvincies.add(p);
  }

  const snapshot: OnderbezettingSnapshot = {
    at: now.getTime(),
    avgVulPct,
    adviseurs,
    onderbezet,
    hotProvincies,
  };
  cache = { expiresAt: now.getTime() + CACHE_TTL_MS, snapshot };
  return snapshot;
}

/**
 * Zelfde filter als normale bak, maar leads in hot voorkeursgebieden eerst;
 * daarbinnen (en als er geen hot regio’s zijn) standaard sortBelQueue.
 */
export function sortOnderbezettingBelQueue(
  leads: Lead[],
  snapshot: OnderbezettingSnapshot
): Lead[] {
  const sorted = sortBelQueue(leads);
  if (snapshot.onderbezet.length === 0 || snapshot.hotProvincies.size === 0) {
    return sorted;
  }

  const underfilled = snapshot.onderbezet;
  const hot: Lead[] = [];
  const rest: Lead[] = [];
  for (const l of sorted) {
    if (leadInAnyVoorkeurGebied(l, underfilled)) hot.push(l);
    else rest.push(l);
  }

  const rankOf = (lead: Lead): number => {
    for (let i = 0; i < underfilled.length; i++) {
      if (leadInVoorkeurGebied(lead, underfilled[i])) return i;
    }
    return underfilled.length;
  };

  // Stable: rank first, then original sortBelQueue order (index).
  const hotIndexed = hot.map((l, i) => ({ l, i, rank: rankOf(l) }));
  hotIndexed.sort((a, b) => a.rank - b.rank || a.i - b.i);

  return [...hotIndexed.map((x) => x.l), ...rest];
}

export function clearOnderbezettingCache(): void {
  cache = null;
}
