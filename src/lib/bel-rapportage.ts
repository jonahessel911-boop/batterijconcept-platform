/**
 * Bel/callcenter-rapportage:zelfde week/maand-structuur als marketing/sales,
 * met bel-conversieketen (gebeld → ingepland / L→A) per beller.
 */

import { addDays, addWeeks, format } from "date-fns";
import { formatInTimeZone, fromZonedTime, toZonedTime } from "date-fns-tz";
import { nl } from "date-fns/locale";
import { isAdminEmail } from "@/lib/admin-adviseur";
import { AMSTERDAM_TZ } from "@/lib/format";
import { isGeenInteresseStatus } from "@/lib/labels";
import { round2, safeDiv } from "@/lib/management-dashboard/periods";
import { normalizeRol } from "@/lib/rollen";
import {
  attributedBellerIdForLead,
  eersteNieuwAnyStatusIdPerLead,
  huisbezoekLeadIdsOpDag,
  inAmsterdamDayRange,
  isBrutoNieuwHuisbezoekBooking,
  isHuisbezoekAfspraak,
  isHuisbezoekSoort,
  type BelConversieAfspraak,
  type BelConversieLead,
} from "@/lib/bel-conversie";
import {
  formatSchouwWeekLabel,
  schouwWeekFromDate,
  schouwWeekToMondayIso,
  schouwWeekValue,
} from "@/lib/schouw-week";

export type BelMetrics = {
  gebeld: number;
  /**
   * Bruto ingepland: eerste `nieuw`-bookings (incl. later geannuleerd).
   * Basis voor alle bel-rapportage conversies (gebeld→ingepland, bereikt→…).
   */
  ingepland: number;
  geenInteresse: number;
  geenContact: number;
  /** Geannuleerde 1e huisbezoeken die in de periode zijn ingezet */
  geannuleerd: number;
  /** PRIO omplannen — in bruto-ingepland, niet in uitval */
  omgepland: number;
  /**
   * Uitval % = geannuleerd ÷ ingepland (bruto).
   */
  annuleringsPct: number | null;
  /** Non-nieuw L→A % (zelfde definitie als bel-conversie UI) */
  leadToAppt: number | null;
  /** bruto: ingepland / gebeld */
  conv_gebeld_ingepland_pct: number | null;
};

export type BelBellerRow = BelMetrics & {
  key: string;
  label: string;
};

export type BelWeekBucket = BelMetrics & {
  weekKey: string;
  label: string;
  startYmd: string;
  endYmd: string;
  bellers: BelBellerRow[];
};

export type BelMonthBucket = BelMetrics & {
  monthKey: string;
  label: string;
  startYmd: string;
  endYmd: string;
  weeks: BelWeekBucket[];
};

export type BelRapportage = {
  startYmd: string;
  endYmd: string;
  periodLabel: string;
  totals: BelMetrics;
  series: BelWeekBucket[];
  months: BelMonthBucket[];
};

/** Vooruitblik: huisbezoeken met start_at in de komende N dagen, per ISO-week. */
export type BelPipelineWeek = {
  weekKey: string;
  label: string;
  /** Dagen van deze week die in het agenda-venster vallen */
  startYmd: string;
  endYmd: string;
  /**
   * Aantal huisbezoeken in deze bezoek-week die in het boekingsvenster
   * (afgelopen `bookedDays`) zijn ingepland.
   */
  count: number;
};

export type BelIngeplandPipeline = {
  fromYmd: string;
  toYmd: string;
  days: number;
  /** Totaal actief in agenda (komende `days`), ongeacht wanneer geboekt. */
  total: number;
  /**
   * Van die komende bezoeken: hoeveel zijn in de afgelopen `bookedDays`
   * geboekt (created_at) — som van weeks[].count.
   */
  geboektLaatsteDagen: number;
  /** Breedte van het boekingsvenster (created_at). */
  bookedDays: number;
  /** Startdatum (ymd) van het “afgelopen N dagen” boekingsvenster. */
  geboektVanYmd: string;
  weeks: BelPipelineWeek[];
};

/**
 * Agenda-vooruitblik: huisbezoeken met start in de komende `days` dagen.
 * Weekkaarten + `geboektLaatsteDagen` = alleen wat in de afgelopen
 * `bookedDays` is ingepland (created_at), gesplitst per bezoek-week.
 */
export function buildBelIngeplandPipeline(opts: {
  afspraken: BelConversieAfspraak[];
  /** Agenda-venster vooruit (start_at), default 14. */
  days?: number;
  /** Boekingsvenster terug (created_at), default 7. */
  bookedDays?: number;
  now?: Date;
  /** Optioneel: alleen afspraken van deze beller (ingepland_door of adviseur). */
  bellerId?: string | null;
}): BelIngeplandPipeline {
  const days = Math.max(1, opts.days ?? 14);
  const bookedDays = Math.max(1, opts.bookedDays ?? 7);
  const now = opts.now ?? new Date();
  const fromYmd = ymdAmsterdam(toZonedTime(now, AMSTERDAM_TZ));
  const toYmd = shiftYmd(fromYmd, days - 1);
  const geboektVanYmd = shiftYmd(fromYmd, -(bookedDays - 1));
  const filter = opts.bellerId?.trim() || null;
  const { start: rangeStart, end: rangeEnd } = (() => {
    const [fy, fm, fd] = fromYmd.split("-").map(Number);
    const [ty, tm, td] = toYmd.split("-").map(Number);
    return {
      start: fromZonedTime(new Date(fy, fm - 1, fd, 0, 0, 0, 0), AMSTERDAM_TZ),
      end: fromZonedTime(new Date(ty, tm - 1, td, 23, 59, 59, 999), AMSTERDAM_TZ),
    };
  })();
  const { start: bookStart, end: bookEnd } = (() => {
    const [by, bm, bd] = geboektVanYmd.split("-").map(Number);
    const [fy, fm, fd] = fromYmd.split("-").map(Number);
    return {
      start: fromZonedTime(new Date(by, bm - 1, bd, 0, 0, 0, 0), AMSTERDAM_TZ),
      end: fromZonedTime(new Date(fy, fm - 1, fd, 23, 59, 59, 999), AMSTERDAM_TZ),
    };
  })();

  const agendaCounts = new Map<string, number>();
  const geboektCounts = new Map<string, number>();
  let geboektLaatsteDagen = 0;
  for (const a of opts.afspraken) {
    if (!isHuisbezoekAfspraak(a)) continue;
    if (!a.start_at) continue;
    if (!inAmsterdamDayRange(a.start_at, rangeStart, rangeEnd)) continue;
    if (filter) {
      const door = (a.ingepland_door_id || a.adviseur_id || "").trim();
      if (door !== filter) continue;
    }
    const w = schouwWeekFromDate(a.start_at);
    const key = schouwWeekValue(w.jaar, w.week);
    agendaCounts.set(key, (agendaCounts.get(key) || 0) + 1);
    if (
      a.created_at &&
      inAmsterdamDayRange(a.created_at, bookStart, bookEnd)
    ) {
      geboektLaatsteDagen += 1;
      geboektCounts.set(key, (geboektCounts.get(key) || 0) + 1);
    }
  }

  const weeks: BelPipelineWeek[] = [];
  let cursor = fromYmd;
  const seen = new Set<string>();
  while (cursor <= toYmd) {
    const info = schouwWeekFromDate(noonAmsterdamFromYmd(cursor));
    const key = schouwWeekValue(info.jaar, info.week);
    if (!seen.has(key)) {
      seen.add(key);
      const monday = String(
        schouwWeekToMondayIso(info.jaar, info.week)
      ).slice(0, 10);
      const sunday = shiftYmd(monday, 6);
      const winStart = monday < fromYmd ? fromYmd : monday;
      const winEnd = sunday > toYmd ? toYmd : sunday;
      weeks.push({
        weekKey: key,
        label: formatSchouwWeekLabel(info.jaar, info.week),
        startYmd: winStart,
        endYmd: winEnd,
        count: geboektCounts.get(key) || 0,
      });
    }
    cursor = shiftYmd(cursor, 1);
  }

  const total = [...agendaCounts.values()].reduce((s, n) => s + n, 0);
  return {
    fromYmd,
    toYmd,
    days,
    total,
    geboektLaatsteDagen,
    bookedDays,
    geboektVanYmd,
    weeks,
  };
}

type Acc = {
  gebeld: number;
  ingepland: number;
  geenInteresse: number;
  geenContact: number;
  geannuleerd: number;
  omgepland: number;
  nonNieuwGebeld: number;
  nonNieuwIngepland: number;
};

function newAcc(): Acc {
  return {
    gebeld: 0,
    ingepland: 0,
    geenInteresse: 0,
    geenContact: 0,
    geannuleerd: 0,
    omgepland: 0,
    nonNieuwGebeld: 0,
    nonNieuwIngepland: 0,
  };
}

function addAcc(a: Acc, b: Acc): Acc {
  return {
    gebeld: a.gebeld + b.gebeld,
    ingepland: a.ingepland + b.ingepland,
    geenInteresse: a.geenInteresse + b.geenInteresse,
    geenContact: a.geenContact + b.geenContact,
    geannuleerd: a.geannuleerd + b.geannuleerd,
    omgepland: a.omgepland + b.omgepland,
    nonNieuwGebeld: a.nonNieuwGebeld + b.nonNieuwGebeld,
    nonNieuwIngepland: a.nonNieuwIngepland + b.nonNieuwIngepland,
  };
}

function finalizeMetrics(a: Acc): BelMetrics {
  const l2a = safeDiv(a.nonNieuwIngepland, a.nonNieuwGebeld);
  const bruto = safeDiv(a.ingepland, a.gebeld);
  // ingepland is bruto (incl. later geannuleerd) → uitval = geannuleerd ÷ ingepland
  const uitval = safeDiv(a.geannuleerd, a.ingepland);
  return {
    gebeld: a.gebeld,
    ingepland: a.ingepland,
    geenInteresse: a.geenInteresse,
    geenContact: a.geenContact,
    geannuleerd: a.geannuleerd,
    omgepland: a.omgepland,
    annuleringsPct: uitval != null ? round2(uitval * 100) : null,
    leadToAppt: l2a != null ? round2(l2a * 100) : null,
    conv_gebeld_ingepland_pct: bruto != null ? round2(bruto * 100) : null,
  };
}

function isGeenContactStatus(status: string | null | undefined): boolean {
  const s = (status || "").trim().toLowerCase();
  return (
    s === "geen_contact" ||
    s === "definitief_geen_contact" ||
    s === "vervolg_geen_contact"
  );
}

/** Geen interesse + andere harde negatieve bel-uitkomsten. */
export function isNegatieveBelAfboeking(
  status: string | null | undefined
): boolean {
  if (isGeenInteresseStatus(status)) return true;
  const s = (status || "").trim().toLowerCase();
  return (
    s === "foutief_nummer" ||
    s === "gegevens_niet_overeen" ||
    s === "huurwoning" ||
    s === "niet_gekwalificeerd"
  );
}

/**
 * Bel-KPI's voor één datumvenster (zelfde definitie als weekbuckets in
 * buildBelRapportage). Geschikt voor vandaag / week / maand snapshots.
 */
export function buildBelMetricsForRange(opts: {
  startYmd: string;
  endYmd: string;
  leads: BelConversieLead[];
  afspraken: BelConversieAfspraak[];
  huisbezoekHistorie?: BelConversieAfspraak[];
  adviseurs: {
    id: string;
    naam: string;
    rol?: string | null;
    actief?: boolean;
    email?: string | null;
  }[];
  bellerId?: string | null;
}): BelMetrics {
  const historie = opts.huisbezoekHistorie ?? opts.afspraken;
  const { start } = amsDayBounds(opts.startYmd);
  const { end } = amsDayBounds(opts.endYmd);

  const allowedCallerIds = new Set<string>();
  const skipNonCallerIds = new Set<string>();
  const activeBellerIds: string[] = [];
  for (const a of opts.adviseurs) {
    const rol = normalizeRol(a.rol);
    if (rol === "admin" || isAdminEmail(a.email)) {
      skipNonCallerIds.add(a.id);
      continue;
    }
    if (rol === "beller" || rol === "backoffice") {
      allowedCallerIds.add(a.id);
      if (a.actief !== false) activeBellerIds.push(a.id);
    } else {
      skipNonCallerIds.add(a.id);
    }
  }
  const soloBellerId =
    activeBellerIds.length === 1 ? activeBellerIds[0] : null;
  const orphanFallback = soloBellerId || null;
  const filterBeller = opts.bellerId?.trim() || null;

  const eersteIds = eersteNieuwAnyStatusIdPerLead(historie);
  const ingeplandIds = huisbezoekLeadIdsOpDag(
    opts.afspraken,
    start,
    end,
    historie,
    null,
    { includeGeannuleerd: true }
  );

  const ingeplandDoorByLead = new Map<string, string>();
  for (const a of opts.afspraken) {
    if (!isBrutoNieuwHuisbezoekBooking(a)) continue;
    if (eersteIds.get(a.lead_id) !== a.id) continue;
    const door = (a.ingepland_door_id || "").trim();
    if (!door || !a.created_at) continue;
    if (!inAmsterdamDayRange(a.created_at, start, end)) continue;
    if (!ingeplandDoorByLead.has(a.lead_id)) {
      ingeplandDoorByLead.set(a.lead_id, door);
    }
  }

  const acc = newAcc();
  for (const l of opts.leads) {
    const gebeldDag = inAmsterdamDayRange(l.laatst_gebeld_at, start, end);
    const ingeplandDag = ingeplandIds.has(l.id);
    if (!gebeldDag && !ingeplandDag) continue;

    const isIngepland = ingeplandIds.has(l.id);
    const belId =
      attributedBellerIdForLead({
        lead: l,
        isIngepland,
        ingeplandDoorId: ingeplandDoorByLead.get(l.id),
        fallbackBellerId: orphanFallback,
        skipAdminIds: skipNonCallerIds,
      }) || "__onbekend__";
    if (filterBeller && belId !== filterBeller) continue;

    acc.gebeld += 1;
    if (isIngepland) {
      acc.ingepland += 1;
    } else if (isNegatieveBelAfboeking(l.status)) {
      acc.geenInteresse += 1;
    } else if (isGeenContactStatus(l.status)) {
      acc.geenContact += 1;
    }

    const status = (l.status || "").trim().toLowerCase();
    if (status && status !== "nieuw") {
      acc.nonNieuwGebeld += 1;
      if (isIngepland) acc.nonNieuwIngepland += 1;
    }
  }

  for (const a of opts.afspraken) {
    if (!isHuisbezoekSoort(a)) continue;
    if (a.status !== "geannuleerd") continue;
    if (!a.created_at) continue;
    if (!inAmsterdamDayRange(a.created_at, start, end)) continue;

    const isPrio = (a.annulering_code || "") === "prio_omplannen";
    const door = (a.ingepland_door_id || "").trim();
    let belId = door || "";
    if (!belId || skipNonCallerIds.has(belId)) {
      belId = orphanFallback || "__onbekend__";
    }
    if (!allowedCallerIds.has(belId) && belId !== "__onbekend__") {
      belId = orphanFallback || "__onbekend__";
    }
    if (filterBeller && belId !== filterBeller) continue;

    if (isPrio) acc.omgepland += 1;
    else acc.geannuleerd += 1;
  }

  return finalizeMetrics(acc);
}

function ymdAmsterdam(d: Date): string {
  return formatInTimeZone(d, AMSTERDAM_TZ, "yyyy-MM-dd");
}

function noonAmsterdamFromYmd(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return fromZonedTime(new Date(y, m - 1, d, 12, 0, 0, 0), AMSTERDAM_TZ);
}

function shiftYmd(ymd: string, deltaDays: number): string {
  return ymdAmsterdam(addDays(noonAmsterdamFromYmd(ymd), deltaDays));
}

function amsDayBounds(ymd: string): { start: Date; end: Date } {
  const [y, m, d] = ymd.split("-").map(Number);
  return {
    start: fromZonedTime(new Date(y, m - 1, d, 0, 0, 0, 0), AMSTERDAM_TZ),
    end: fromZonedTime(new Date(y, m - 1, d, 23, 59, 59, 999), AMSTERDAM_TZ),
  };
}

/** Default: 12 ISO-weken t/m vandaag (Amsterdam). */
export function defaultBelRange(now = new Date()): {
  startYmd: string;
  endYmd: string;
} {
  const today = ymdAmsterdam(toZonedTime(now, AMSTERDAM_TZ));
  const endInfo = schouwWeekFromDate(noonAmsterdamFromYmd(today));
  const endMonday = String(
    schouwWeekToMondayIso(endInfo.jaar, endInfo.week)
  ).slice(0, 10);
  const startMonday = ymdAmsterdam(
    addWeeks(noonAmsterdamFromYmd(endMonday), -11)
  );
  return { startYmd: startMonday, endYmd: today };
}

function listWeekWindows(
  startYmd: string,
  endYmd: string
): { weekKey: string; label: string; startYmd: string; endYmd: string }[] {
  const out: {
    weekKey: string;
    label: string;
    startYmd: string;
    endYmd: string;
  }[] = [];
  let cursor = startYmd;
  const endInfo = schouwWeekFromDate(noonAmsterdamFromYmd(endYmd));
  const lastKey = schouwWeekValue(endInfo.jaar, endInfo.week);
  for (let i = 0; i < 60; i++) {
    const info = schouwWeekFromDate(noonAmsterdamFromYmd(cursor));
    const weekKey = schouwWeekValue(info.jaar, info.week);
    const mon = String(schouwWeekToMondayIso(info.jaar, info.week)).slice(
      0,
      10
    );
    const sun = shiftYmd(mon, 6);
    out.push({
      weekKey,
      label: formatSchouwWeekLabel(info.jaar, info.week),
      startYmd: mon,
      endYmd: sun > endYmd ? endYmd : sun,
    });
    if (weekKey === lastKey) break;
    cursor = shiftYmd(mon, 7);
  }
  return out;
}

function monthKeyFromYmd(ymd: string): string {
  return ymd.slice(0, 7);
}

function monthLabel(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  const d = fromZonedTime(new Date(y, m - 1, 1, 12, 0, 0), AMSTERDAM_TZ);
  return formatInTimeZone(d, AMSTERDAM_TZ, "MMMM yyyy", { locale: nl });
}

export function buildBelRapportage(opts: {
  startYmd: string;
  endYmd: string;
  leads: BelConversieLead[];
  afspraken: BelConversieAfspraak[];
  huisbezoekHistorie?: BelConversieAfspraak[];
  adviseurs: {
    id: string;
    naam: string;
    rol?: string | null;
    actief?: boolean;
    email?: string | null;
  }[];
  /** Alleen deze beller (lock voor rol=beller) */
  bellerId?: string | null;
}): BelRapportage {
  const { startYmd, endYmd } = opts;
  const historie = opts.huisbezoekHistorie ?? opts.afspraken;

  // Alleen beller/backoffice in bel-regels; adviseurs/admin krijgen geen credit.
  const allowedCallerIds = new Set<string>();
  const skipNonCallerIds = new Set<string>();
  const naamById = new Map<string, string>();
  const activeBellerIds: string[] = [];
  for (const a of opts.adviseurs) {
    naamById.set(a.id, a.naam);
    const rol = normalizeRol(a.rol);
    if (rol === "admin" || isAdminEmail(a.email)) {
      skipNonCallerIds.add(a.id);
      continue;
    }
    if (rol === "beller" || rol === "backoffice") {
      allowedCallerIds.add(a.id);
      if (a.actief !== false) activeBellerIds.push(a.id);
    } else {
      skipNonCallerIds.add(a.id);
    }
  }
  const soloBellerId =
    activeBellerIds.length === 1 ? activeBellerIds[0] : null;
  const orphanFallback = soloBellerId || null;
  const filterBeller = opts.bellerId?.trim() || null;

  const weeks = listWeekWindows(startYmd, endYmd);
  const weekAcc = new Map<string, Acc>();
  const weekBelAcc = new Map<string, Map<string, Acc>>();
  for (const w of weeks) {
    weekAcc.set(w.weekKey, newAcc());
    weekBelAcc.set(w.weekKey, new Map());
  }

  function ensureBel(weekKey: string, belId: string): Acc {
    const map = weekBelAcc.get(weekKey)!;
    if (!map.has(belId)) map.set(belId, newAcc());
    return map.get(belId)!;
  }

  for (const w of weeks) {
    const { start } = amsDayBounds(w.startYmd);
    const { end } = amsDayBounds(w.endYmd);
    const eersteIds = eersteNieuwAnyStatusIdPerLead(historie);
    const ingeplandIds = huisbezoekLeadIdsOpDag(
      opts.afspraken,
      start,
      end,
      historie,
      null,
      { includeGeannuleerd: true }
    );

    const ingeplandDoorByLead = new Map<string, string>();
    for (const a of opts.afspraken) {
      if (!isBrutoNieuwHuisbezoekBooking(a)) continue;
      if (eersteIds.get(a.lead_id) !== a.id) continue;
      const door = (a.ingepland_door_id || "").trim();
      if (!door || !a.created_at) continue;
      if (!inAmsterdamDayRange(a.created_at, start, end)) continue;
      if (!ingeplandDoorByLead.has(a.lead_id)) {
        ingeplandDoorByLead.set(a.lead_id, door);
      }
    }

    const byId = new Map<string, BelConversieLead>();
    for (const l of opts.leads) {
      const gebeldDag = inAmsterdamDayRange(l.laatst_gebeld_at, start, end);
      const ingeplandDag = ingeplandIds.has(l.id);
      if (!gebeldDag && !ingeplandDag) continue;
      byId.set(l.id, l);
    }

    const wa = weekAcc.get(w.weekKey)!;

    for (const l of byId.values()) {
      const isIngepland = ingeplandIds.has(l.id);
      const belId =
        attributedBellerIdForLead({
          lead: l,
          isIngepland,
          ingeplandDoorId: ingeplandDoorByLead.get(l.id),
          fallbackBellerId: orphanFallback,
          skipAdminIds: skipNonCallerIds,
        }) || "__onbekend__";

      if (filterBeller && belId !== filterBeller) continue;

      const aa = ensureBel(w.weekKey, belId);
      wa.gebeld += 1;
      aa.gebeld += 1;

      if (isIngepland) {
        wa.ingepland += 1;
        aa.ingepland += 1;
      } else if (isNegatieveBelAfboeking(l.status)) {
        wa.geenInteresse += 1;
        aa.geenInteresse += 1;
      } else if (isGeenContactStatus(l.status)) {
        wa.geenContact += 1;
        aa.geenContact += 1;
      }

      const status = (l.status || "").trim().toLowerCase();
      if (status && status !== "nieuw") {
        wa.nonNieuwGebeld += 1;
        aa.nonNieuwGebeld += 1;
        if (isIngepland) {
          wa.nonNieuwIngepland += 1;
          aa.nonNieuwIngepland += 1;
        }
      }
    }

    // Uitval: nieuw-huisbezoeken die deze beller in de week inzette en die
    // geannuleerd zijn (ongeacht herplanning erna).
    for (const a of opts.afspraken) {
      if (!isHuisbezoekSoort(a)) continue;
      if (a.status !== "geannuleerd") continue;
      if (!a.created_at) continue;
      if (!inAmsterdamDayRange(a.created_at, start, end)) continue;

      const isPrio = (a.annulering_code || "") === "prio_omplannen";

      const door = (a.ingepland_door_id || "").trim();
      let belId = door || "";
      if (!belId || skipNonCallerIds.has(belId)) {
        belId = orphanFallback || "__onbekend__";
      }
      if (!allowedCallerIds.has(belId) && belId !== "__onbekend__") {
        belId = orphanFallback || "__onbekend__";
      }
      if (filterBeller && belId !== filterBeller) continue;

      const aa = ensureBel(w.weekKey, belId);
      if (isPrio) {
        wa.omgepland += 1;
        aa.omgepland += 1;
      } else {
        wa.geannuleerd += 1;
        aa.geannuleerd += 1;
      }
    }
  }

  const series: BelWeekBucket[] = weeks.map((w) => {
    const acc = weekAcc.get(w.weekKey) || newAcc();
    const bells = weekBelAcc.get(w.weekKey) || new Map();
    const bellerRows: BelBellerRow[] = [...bells.entries()]
      .filter(
        ([key]) => key === "__onbekend__" || allowedCallerIds.has(key)
      )
      .map(([key, a]) => ({
        key,
        label:
          key === "__onbekend__"
            ? "Onbekend"
            : naamById.get(key) || key,
        ...finalizeMetrics(a),
      }))
      .filter(
        (r) =>
          r.gebeld > 0 ||
          r.ingepland > 0 ||
          r.geenInteresse > 0 ||
          r.geenContact > 0 ||
          r.geannuleerd > 0 ||
          r.omgepland > 0
      )
      .sort(
        (a, b) =>
          b.ingepland - a.ingepland ||
          b.gebeld - a.gebeld ||
          a.label.localeCompare(b.label, "nl")
      );
    return {
      weekKey: w.weekKey,
      label: w.label,
      startYmd: w.startYmd,
      endYmd: w.endYmd,
      ...finalizeMetrics(acc),
      bellers: bellerRows,
    };
  });

  const monthMap = new Map<string, BelWeekBucket[]>();
  for (const wk of series) {
    const mk = monthKeyFromYmd(wk.startYmd);
    if (!monthMap.has(mk)) monthMap.set(mk, []);
    monthMap.get(mk)!.push(wk);
  }

  const months: BelMonthBucket[] = [...monthMap.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([monthKey, weekList]) => {
      const sorted = [...weekList].sort((a, b) =>
        b.startYmd.localeCompare(a.startYmd)
      );
      const sum = sorted.reduce((s, w) => {
        // Reconstruct Acc from metrics is lossy for nonNieuw — re-sum via weekAcc
        const a = weekAcc.get(w.weekKey) || newAcc();
        return addAcc(s, a);
      }, newAcc());
      return {
        monthKey,
        label: monthLabel(monthKey),
        startYmd: sorted[sorted.length - 1]?.startYmd || startYmd,
        endYmd: sorted[0]?.endYmd || endYmd,
        ...finalizeMetrics(sum),
        weeks: sorted,
      };
    });

  const totals = finalizeMetrics(
    series.reduce((s, w) => addAcc(s, weekAcc.get(w.weekKey) || newAcc()), newAcc())
  );

  const periodLabel =
    startYmd === endYmd
      ? startYmd
      : `${format(noonAmsterdamFromYmd(startYmd), "d MMM", { locale: nl })} – ${format(noonAmsterdamFromYmd(endYmd), "d MMM yyyy", { locale: nl })}`;

  return {
    startYmd,
    endYmd,
    periodLabel,
    totals,
    series,
    months,
  };
}
