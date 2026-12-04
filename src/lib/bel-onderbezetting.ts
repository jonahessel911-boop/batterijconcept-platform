/**
 * Onderbezettingsbak: prioriteer leads op vul% per ISO-week.
 * Eerst deze week; als die in balans is → volgende week; anders normale belvolgorde.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, getISOWeekYear } from "date-fns";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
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
  leadInVoorkeurGebied,
  normalizeExtraProvincies,
  type AdviseurVoorkeurInput,
} from "@/lib/adviseur-voorkeursgebied";
import { sortBelQueue } from "@/lib/bel-queue";
import { AMSTERDAM_TZ } from "@/lib/format";
import type { NlProvincie } from "@/lib/postcode-provincie";
import {
  schouwWeekFromDate,
  schouwWeekToMondayIso,
  schouwWeekValue,
} from "@/lib/schouw-week";
import {
  AFSPRAAK_DUUR_MINUTEN,
  generateDayBlocks,
  type BusySlot,
} from "@/lib/slots";
import type { Lead } from "@/types/database";

/** Max verschil (pp) waarbij een week “in balans” is. */
export const ONDERBEZETTING_GAP_PP = 15;

/** Min. beschikbare blokken voordat vul% meetelt. */
export const ONDERBEZETTING_MIN_BLOKKEN = 4;

/** @deprecated Horizon is per ISO-week; constant blijft voor imports. */
export const ONDERBEZETTING_HORIZON_DAYS = 14;

export type WeekVulling = {
  weekKey: string;
  beschikbaar: number;
  geboekt: number;
  vrij: number;
  vulPct: number | null;
};

export type AdviseurVulling = AdviseurVoorkeurInput & {
  id: string;
  naam: string;
  /** @deprecated gebruik actieve horizon (dezeWeek / volgendeWeek). */
  beschikbaar: number;
  geboekt: number;
  vrij: number;
  /** Vul% van de actieve prio-horizon (deze of volgende week). */
  vulPct: number | null;
  onderbezet: boolean;
  voorkeurProvincies: NlProvincie[];
  dezeWeek: WeekVulling;
  volgendeWeek: WeekVulling;
};

export type OnderbezettingPrioHorizon =
  | "deze_week"
  | "volgende_week"
  | "balans";

export type OnderbezettingSnapshot = {
  at: number;
  avgVulPct: number | null;
  adviseurs: AdviseurVulling[];
  onderbezet: AdviseurVulling[];
  /** Adviseurs gesorteerd op actieve-horizon vul% (laagste eerst). */
  opVulPct: AdviseurVulling[];
  /** true als zowel deze als volgende week in balans zijn. */
  inBalans: boolean;
  /** Welke week de prio stuurt. */
  prioHorizon: OnderbezettingPrioHorizon;
  dezeWeekKey: string;
  volgendeWeekKey: string;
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

function amsDayStart(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return fromZonedTime(new Date(y, m - 1, d, 0, 0, 0, 0), AMSTERDAM_TZ);
}

function amsDayEnd(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return fromZonedTime(new Date(y, m - 1, d, 23, 59, 59, 999), AMSTERDAM_TZ);
}

function isoWeekBounds(now: Date): {
  deze: { key: string; fromYmd: string; toYmd: string };
  volgende: { key: string; fromYmd: string; toYmd: string };
} {
  const info = schouwWeekFromDate(now);
  const mondayIso = schouwWeekToMondayIso(info.jaar, info.week);
  const mondayYmd = dayKeyAmsterdam(mondayIso);
  const sundayYmd = dayKeyAmsterdam(
    addDays(amsDayStart(mondayYmd), 6)
  );
  const nextMondayYmd = dayKeyAmsterdam(
    addDays(amsDayStart(mondayYmd), 7)
  );
  const nextInfo = schouwWeekFromDate(amsDayStart(nextMondayYmd));
  const nextSundayYmd = dayKeyAmsterdam(
    addDays(amsDayStart(nextMondayYmd), 6)
  );
  return {
    deze: {
      key: schouwWeekValue(info.jaar, info.week),
      fromYmd: mondayYmd,
      toYmd: sundayYmd,
    },
    volgende: {
      key: schouwWeekValue(nextInfo.jaar, nextInfo.week),
      fromYmd: nextMondayYmd,
      toYmd: nextSundayYmd,
    },
  };
}

function countVullingInWeek(opts: {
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
  weekKey: string;
  weekFromYmd: string;
  weekToYmd: string;
}): WeekVulling {
  const weekStart = amsDayStart(opts.weekFromYmd);
  const weekEnd = amsDayEnd(opts.weekToYmd);
  // Geen verleden: vanaf nu, of vanaf weekstart als die in de toekomst ligt.
  const fromDate =
    weekStart.getTime() > opts.now.getTime() ? weekStart : opts.now;

  const blocks = generateDayBlocks({
    daysAhead: 16,
    busy: opts.busy,
    fromDate,
    adviseurId: opts.adviseur.id,
  });

  let beschikbaar = 0;
  let geboekt = 0;
  for (const b of blocks) {
    if (b.start.getTime() > weekEnd.getTime()) continue;
    if (b.start.getTime() < weekStart.getTime()) continue;
    const wk = weekKeyFromDate(b.start);
    if (weekKeyString(wk.jaar, wk.week) !== opts.weekKey) continue;
    if (isBeforeStartdatum(b.start, opts.adviseur.startdatum)) continue;
    if (opts.unavailable.has(opts.weekKey)) continue;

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

  const vrij = Math.max(0, beschikbaar - geboekt);
  const vulPct =
    beschikbaar >= ONDERBEZETTING_MIN_BLOKKEN
      ? Math.round((geboekt / beschikbaar) * 1000) / 10
      : null;

  return {
    weekKey: opts.weekKey,
    beschikbaar,
    geboekt,
    vrij,
    vulPct,
  };
}

function weekInBalans(vuls: Array<number | null>): boolean {
  const nums = vuls.filter((v): v is number => v != null);
  if (nums.length < 2) return true;
  return Math.max(...nums) - Math.min(...nums) <= ONDERBEZETTING_GAP_PP;
}

export async function loadOnderbezettingSnapshot(
  sb: SupabaseClient,
  opts?: { now?: Date; bypassCache?: boolean }
): Promise<OnderbezettingSnapshot> {
  const now = opts?.now ?? new Date();
  if (!opts?.bypassCache && cache && cache.expiresAt > now.getTime()) {
    return cache.snapshot;
  }

  const weeks = isoWeekBounds(now);
  const empty: OnderbezettingSnapshot = {
    at: now.getTime(),
    avgVulPct: null,
    adviseurs: [],
    onderbezet: [],
    opVulPct: [],
    inBalans: true,
    prioHorizon: "balans",
    dezeWeekKey: weeks.deze.key,
    volgendeWeekKey: weeks.volgende.key,
    hotProvincies: new Set(),
  };

  const selectFull =
    "id, naam, email, actief, geblokkeerd, rol, bel_planning, start_adres, startdatum, start_vanaf_huis_maandag, voorkeur_straal_min, voorkeur_extra_provincies, voorkeur_alleen_provincies";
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
        msg.includes("voorkeur_extra") ||
        msg.includes("voorkeur_alleen")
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
    voorkeur_alleen_provincies?: string[] | null;
  };

  const planbaar = (advRows as AdvRow[]).filter((a) => isPlanbaarAdviseur(a));
  const ids = planbaar.map((a) => a.id);
  if (ids.length === 0) {
    cache = { expiresAt: now.getTime() + CACHE_TTL_MS, snapshot: empty };
    return empty;
  }

  const z = toZonedTime(now, AMSTERDAM_TZ);
  const y = getISOWeekYear(z);
  const van = dayKeyAmsterdam(now);
  const tot = weeks.volgende.toYmd;
  const totEnd = amsDayEnd(tot);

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
        .lte("start_at", totEnd.toISOString())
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

  for (const a of planbaar) {
    const busy = busyFromAfspraken(afspraken, a.id);
    const unavailable = unavailableByAdviseur.get(a.id) || new Set();
    const common = {
      adviseur: a,
      busy,
      unavailable,
      afblok,
      vrijgave,
      now,
    };
    const dezeWeek = countVullingInWeek({
      ...common,
      weekKey: weeks.deze.key,
      weekFromYmd: weeks.deze.fromYmd,
      weekToYmd: weeks.deze.toYmd,
    });
    const volgendeWeek = countVullingInWeek({
      ...common,
      weekKey: weeks.volgende.key,
      weekFromYmd: weeks.volgende.fromYmd,
      weekToYmd: weeks.volgende.toYmd,
    });

    const voorkeur: AdviseurVoorkeurInput = {
      id: a.id,
      start_adres: a.start_adres,
      voorkeur_straal_min: clampVoorkeurStraalMin(a.voorkeur_straal_min),
      voorkeur_extra_provincies: normalizeExtraProvincies(
        a.voorkeur_extra_provincies
      ),
      voorkeur_alleen_provincies: normalizeExtraProvincies(
        a.voorkeur_alleen_provincies
      ),
    };
    const voorkeurProvincies = [...effectiveVoorkeurProvincies(voorkeur)];

    adviseurs.push({
      ...voorkeur,
      id: a.id,
      naam: a.naam,
      beschikbaar: dezeWeek.beschikbaar,
      geboekt: dezeWeek.geboekt,
      vrij: dezeWeek.vrij,
      vulPct: dezeWeek.vulPct,
      onderbezet: false,
      voorkeurProvincies,
      dezeWeek,
      volgendeWeek,
    });
  }

  const dezeInBalans = weekInBalans(adviseurs.map((a) => a.dezeWeek.vulPct));
  const volgendeInBalans = weekInBalans(
    adviseurs.map((a) => a.volgendeWeek.vulPct)
  );

  let prioHorizon: OnderbezettingPrioHorizon;
  if (!dezeInBalans) prioHorizon = "deze_week";
  else if (!volgendeInBalans) prioHorizon = "volgende_week";
  else prioHorizon = "balans";

  for (const a of adviseurs) {
    const active =
      prioHorizon === "volgende_week" ? a.volgendeWeek : a.dezeWeek;
    a.beschikbaar = active.beschikbaar;
    a.geboekt = active.geboekt;
    a.vrij = active.vrij;
    a.vulPct = active.vulPct;
  }

  const activeVuls = adviseurs
    .map((a) => a.vulPct)
    .filter((v): v is number => v != null);
  const avgVulPct =
    activeVuls.length > 0
      ? Math.round(
          (activeVuls.reduce((s, v) => s + v, 0) / activeVuls.length) * 10
        ) / 10
      : null;

  for (const a of adviseurs) {
    a.onderbezet =
      prioHorizon !== "balans" &&
      avgVulPct != null &&
      a.vulPct != null &&
      a.vulPct <= avgVulPct - ONDERBEZETTING_GAP_PP;
  }

  const byVul = (x: AdviseurVulling, y: AdviseurVulling) =>
    (x.vulPct ?? 100) - (y.vulPct ?? 100) ||
    y.vrij - x.vrij ||
    x.naam.localeCompare(y.naam, "nl");

  const opVulPct = adviseurs.filter((a) => a.vulPct != null).sort(byVul);
  const onderbezet = adviseurs.filter((a) => a.onderbezet).sort(byVul);
  const inBalans = prioHorizon === "balans";

  const prioAdviseurs = inBalans ? [] : opVulPct;
  const hotProvincies = new Set<NlProvincie>();
  for (const a of prioAdviseurs) {
    for (const p of a.voorkeurProvincies) hotProvincies.add(p);
  }

  const snapshot: OnderbezettingSnapshot = {
    at: now.getTime(),
    avgVulPct,
    adviseurs,
    onderbezet,
    opVulPct,
    inBalans,
    prioHorizon,
    dezeWeekKey: weeks.deze.key,
    volgendeWeekKey: weeks.volgende.key,
    hotProvincies,
  };
  cache = { expiresAt: now.getTime() + CACHE_TTL_MS, snapshot };
  return snapshot;
}

/**
 * Laagste vul% op de actieve horizon (deze week, anders volgende week).
 * Bij balans → normale belvolgorde.
 */
export function sortOnderbezettingBelQueue(
  leads: Lead[],
  snapshot: OnderbezettingSnapshot
): Lead[] {
  const sorted = sortBelQueue(leads);
  const ranked =
    snapshot.opVulPct?.length > 0
      ? snapshot.opVulPct
      : snapshot.onderbezet;
  if (snapshot.inBalans || ranked.length === 0) {
    return sorted;
  }

  const bestVulPct = (lead: Lead): number => {
    let best = Number.POSITIVE_INFINITY;
    for (const a of ranked) {
      if (a.vulPct == null) continue;
      if (leadInVoorkeurGebied(lead, a)) {
        best = Math.min(best, a.vulPct);
      }
    }
    return best;
  };

  const indexed = sorted.map((l, i) => ({
    l,
    i,
    vul: bestVulPct(l),
  }));
  indexed.sort((a, b) => {
    const aHit = Number.isFinite(a.vul);
    const bHit = Number.isFinite(b.vul);
    if (aHit !== bHit) return aHit ? -1 : 1;
    if (a.vul !== b.vul) return a.vul - b.vul;
    return a.i - b.i;
  });

  return indexed.map((x) => x.l);
}

export function clearOnderbezettingCache(): void {
  cache = null;
}
