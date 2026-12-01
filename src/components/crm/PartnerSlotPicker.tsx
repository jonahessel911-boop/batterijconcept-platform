"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { addDays, format } from "date-fns";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { nl } from "date-fns/locale";
import { AMSTERDAM_TZ, formatDateTimeNl } from "@/lib/format";
import type { PartnerVenster } from "@/lib/partner-slots";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { cn } from "cn";
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Users,
} from "lucide-react";
import {
  INSTALLATIE_BEZIG_TOT_LABEL,
  INSTALLATIE_BEZIG_TOT_UITLEG,
} from "@/lib/planning-duur";

export type PartnerSlotOption = {
  start_at: string;
  end_at: string;
  venster: PartnerVenster;
  beschikbaar: boolean;
  reason?: string;
  bezet?: number;
  capaciteit?: number;
  koppel_id?: string | null;
  koppel_naam?: string | null;
  reistijd_min?: number | null;
  reistijd_vanaf?:
    | "vorige_installatie"
    | "vorige_schouw"
    | "startadres"
    | null;
  reistijd_label?: string | null;
};

export type PartnerDagStopInfo = {
  soort: "schouw" | "installatie";
  start_at: string;
  naam: string | null;
  plaats: string | null;
  adres: string | null;
  project_nummer: string | null;
};

type InstallatieDagTeam = {
  id: string;
  naam: string;
  gepland: boolean;
};

type InstallatieDag = {
  dag: string;
  gepland: number;
  totaal: number;
  koppels: InstallatieDagTeam[];
};

export type BestPartnerSlotOption = {
  slot_id: string;
  start_at: string;
  end_at: string;
  venster: PartnerVenster;
  label_kort: string;
  label_nl?: string;
  partner_id: string;
  partner_naam: string;
  reistijd_min: number | null;
  reistijd_vanaf_startadres: boolean;
  reistijd_vanaf?:
    | "vorige_schouw"
    | "vorige_installatie"
    | "startadres"
    | null;
  reistijd_naar_volgende_min?: number | null;
  start_adres_fallback?: boolean;
  vorige?: PartnerDagStopInfo | null;
  volgende?: PartnerDagStopInfo | null;
  koppel_id?: string | null;
  koppel_naam?: string | null;
  vrije_koppel_namen?: string[];
  week_vrij?: number | null;
  week_totaal?: number | null;
};

type Props = {
  partnerId: string;
  soort: "schouw" | "installatie";
  leadId?: string | null;
  /** Voor cross-partner beste momenten (2 weken) */
  projectId?: string | null;
  excludeProjectId?: string | null;
  /** Beperk tot één dag (yyyy-MM-dd), bijv. vanuit planbord-klik */
  dayKey?: string | null;
  /** Installatie: alleen dit team telt voor de 1-per-dag-regel */
  koppelId?: string | null;
  value: string | null;
  onChange: (isoStart: string | null, slot?: PartnerSlotOption | null) => void;
  /** Wordt aangeroepen als beste-slot een andere partner kiest */
  onPartnerChange?: (partnerId: string) => void;
  daysAhead?: number;
  disabled?: boolean;
  /** Alleen slots na deze ISO (installatie-opvolg na schouw) */
  afterIso?: string | null;
  /** Toon “Beste momenten” (default: ja als project/lead bekend en geen dayKey) */
  showBest?: boolean;
  /** Beperk beste momenten tot huidige partner (default: false = alle partners) */
  lockBestToPartner?: boolean;
  /** Compacte layout (focusmodus Acties — past in één viewport) */
  compact?: boolean;
  /** Max aantal beste-momenten (default 5) */
  bestLimit?: number;
};

function dayKeyOf(iso: string): string {
  return formatInTimeZone(new Date(iso), AMSTERDAM_TZ, "yyyy-MM-dd");
}

function dayChipLabel(dk: string): string {
  return formatInTimeZone(new Date(`${dk}T12:00:00`), AMSTERDAM_TZ, "EEE d MMM", {
    locale: nl,
  });
}

function dayWeekday(dk: string): string {
  return formatInTimeZone(new Date(`${dk}T12:00:00`), AMSTERDAM_TZ, "EEE", {
    locale: nl,
  });
}

function dayNumber(dk: string): string {
  return formatInTimeZone(new Date(`${dk}T12:00:00`), AMSTERDAM_TZ, "d", {
    locale: nl,
  });
}

function dagKort(dk: string): { wd: string; num: string; mon: string } {
  const date = new Date(`${dk}T12:00:00`);
  const wd = formatInTimeZone(date, AMSTERDAM_TZ, "EEEEEE", { locale: nl });
  const mon = formatInTimeZone(date, AMSTERDAM_TZ, "MMM", { locale: nl }).replace(
    ".",
    ""
  );
  return {
    wd: wd.charAt(0).toUpperCase() + wd.slice(1),
    num: formatInTimeZone(date, AMSTERDAM_TZ, "d"),
    mon,
  };
}

function dayFullLabel(dk: string): string {
  return formatInTimeZone(
    new Date(`${dk}T12:00:00`),
    AMSTERDAM_TZ,
    "EEEE d MMMM",
    { locale: nl }
  );
}

function timeLabel(iso: string): string {
  return formatInTimeZone(new Date(iso), AMSTERDAM_TZ, "HH:mm");
}

function amsterdamDatetimeLocalValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return formatInTimeZone(d, AMSTERDAM_TZ, "yyyy-MM-dd'T'HH:mm");
}

function amsterdamDatetimeLocalToIso(raw: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(raw);
  if (!m) return null;
  return fromZonedTime(
    new Date(
      Number(m[1]),
      Number(m[2]) - 1,
      Number(m[3]),
      Number(m[4]),
      Number(m[5]),
      0
    ),
    AMSTERDAM_TZ
  ).toISOString();
}

function stopSoortLabel(soort: "schouw" | "installatie"): string {
  return soort === "installatie" ? "installatie" : "schouw";
}

function reistijdRegel(opts: {
  min: number | null | undefined;
  vanaf?:
    | "vorige_schouw"
    | "vorige_installatie"
    | "startadres"
    | null;
  vanafStart?: boolean;
  vorige?: PartnerDagStopInfo | null;
}): string | null {
  if (opts.min == null) return null;
  if (opts.vorige) {
    const waar = opts.vorige.plaats || opts.vorige.naam || "vorige klus";
    return `~${opts.min} min vanaf vorige ${stopSoortLabel(opts.vorige.soort)} (${waar})`;
  }
  if (opts.vanaf === "startadres" || opts.vanafStart) {
    return `~${opts.min} min vanaf startadres`;
  }
  if (opts.vanaf === "vorige_installatie") {
    return `~${opts.min} min vanaf vorige installatie`;
  }
  if (opts.vanaf === "vorige_schouw") {
    return `~${opts.min} min vanaf vorige schouw`;
  }
  return `~${opts.min} min rijden`;
}

async function readJsonSafe(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function PartnerSlotPicker({
  partnerId,
  soort,
  leadId,
  projectId,
  excludeProjectId,
  dayKey,
  koppelId,
  value,
  onChange,
  onPartnerChange,
  daysAhead = 28,
  disabled,
  afterIso = null,
  showBest,
  lockBestToPartner = false,
  compact = false,
  bestLimit,
}: Props) {
  const bestCap = bestLimit ?? 5;
  const [slots, setSlots] = useState<PartnerSlotOption[]>([]);
  const [installatieDagen, setInstallatieDagen] = useState<InstallatieDag[]>(
    []
  );
  const [gekozenTeamId, setGekozenTeamId] = useState<string | null>(null);
  const [reis, setReis] = useState<{
    vertrek: string;
    minuten: number | null;
    afstand: string | null;
  } | null>(null);
  const [reisLoading, setReisLoading] = useState(false);
  const [reisFout, setReisFout] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(
    dayKey || null
  );
  const [bestSlots, setBestSlots] = useState<BestPartnerSlotOption[]>([]);
  const [bestLoading, setBestLoading] = useState(
    () => showBest ?? Boolean((projectId || leadId) && !dayKey)
  );
  const [bestNote, setBestNote] = useState<string | null>(null);
  const [kalenderOpen, setKalenderOpen] = useState(Boolean(dayKey));
  const wantBest =
    showBest ?? Boolean((projectId || leadId) && !dayKey);
  const delayKalender = soort !== "installatie" && wantBest && !dayKey;

  const range = useMemo(() => {
    if (dayKey) return { van: dayKey, tot: dayKey };
    const van = format(new Date(), "yyyy-MM-dd");
    const tot = format(addDays(new Date(), daysAhead), "yyyy-MM-dd");
    return { van, tot };
  }, [daysAhead, dayKey]);

  const load = useCallback(async () => {
    if (!partnerId) {
      setSlots([]);
      return;
    }
    if (delayKalender && !kalenderOpen) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        partner_id: partnerId,
        van: range.van,
        tot: range.tot,
        soort,
      });
      if (leadId && soort !== "installatie") params.set("lead_id", leadId);
      if (excludeProjectId) params.set("exclude_project_id", excludeProjectId);
      const res = await fetch(
        `/api/installatie-partners/slots?${params.toString()}`
      );
      const data = await readJsonSafe(res);
      if (!res.ok) {
        throw new Error(
          (typeof data.error === "string" && data.error) ||
            "Slots laden mislukt. Probeer opnieuw."
        );
      }
      setSlots(
        ((data.slots || data.beschikbaar || []) as PartnerSlotOption[])
      );
      setInstallatieDagen(
        soort === "installatie" && Array.isArray(data.installatie_dagen)
          ? (data.installatie_dagen as InstallatieDag[])
          : []
      );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Slots laden mislukt. Probeer opnieuw."
      );
      setSlots([]);
      setInstallatieDagen([]);
    } finally {
      setLoading(false);
    }
  }, [
    partnerId,
    range.van,
    range.tot,
    soort,
    leadId,
    excludeProjectId,
    delayKalender,
    kalenderOpen,
  ]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadBest = useCallback(async () => {
    if (!wantBest) {
      setBestSlots([]);
      setBestNote(null);
      return;
    }
    setBestSlots([]);
    setBestNote(null);
    setBestLoading(true);
    try {
      const params = new URLSearchParams({
        soort,
        days: "14",
        limit: String(bestCap),
      });
      if (projectId) params.set("project_id", projectId);
      else if (leadId) params.set("lead_id", leadId);
      if (lockBestToPartner && partnerId) {
        params.set("partner_id", partnerId);
      }
      if (afterIso) params.set("after", afterIso);
      const res = await fetch(`/api/best-partner-slots?${params.toString()}`);
      const data = await readJsonSafe(res);
      if (!res.ok) {
        setBestSlots([]);
        setBestNote(null);
        return;
      }
      setBestSlots((data.slots || []) as BestPartnerSlotOption[]);
      setBestNote(typeof data.note === "string" ? data.note : null);
    } catch {
      setBestSlots([]);
      setBestNote(null);
    } finally {
      setBestLoading(false);
    }
  }, [
    wantBest,
    soort,
    projectId,
    leadId,
    partnerId,
    afterIso,
    lockBestToPartner,
    bestCap,
  ]);

  useEffect(() => {
    void loadBest();
  }, [loadBest]);

  // dayKey van buitenaf (planbord) wint
  useEffect(() => {
    if (dayKey) setSelectedDay(dayKey);
  }, [dayKey]);

  function pickBest(b: BestPartnerSlotOption) {
    if (b.partner_id !== partnerId) {
      onPartnerChange?.(b.partner_id);
    }
    onChange(b.start_at, {
      start_at: b.start_at,
      end_at: b.end_at,
      venster: b.venster,
      beschikbaar: true,
      reistijd_min: b.reistijd_min,
      reistijd_vanaf:
        b.reistijd_vanaf ||
        (b.reistijd_vanaf_startadres ? "startadres" : null),
      reistijd_label: reistijdRegel({
        min: b.reistijd_min,
        vanaf: b.reistijd_vanaf,
        vanafStart: b.reistijd_vanaf_startadres,
        vorige: b.vorige,
      }),
      koppel_id: b.koppel_id || null,
    });
  }

  function pickSlot(s: PartnerSlotOption) {
    if (disabled) return;
    if (s.beschikbaar === false) {
      const reden = s.reason?.trim() || "Bezet of afgeblokt";
      const ok = window.confirm(
        `${reden}.\n\nToch dit slot overschrijven en inplannen?`
      );
      if (!ok) return;
    }
    onChange(s.start_at, s);
  }

  const days = useMemo(() => {
    const map = new Map<string, PartnerSlotOption[]>();
    for (const s of slots) {
      const key = dayKeyOf(s.start_at);
      const list = map.get(key) || [];
      list.push(s);
      map.set(key, list);
    }
    return [...map.entries()].map(([dk, daySlots]) => {
      const sorted = daySlots.sort((a, b) =>
        a.start_at.localeCompare(b.start_at)
      );
      return {
        dayKey: dk,
        slots: sorted,
        freeCount: sorted.filter((s) => s.beschikbaar !== false).length,
      };
    });
  }, [slots]);

  // Zonder vaste dayKey: kies eerste dag met vrije slots, anders eerste dag / value
  useEffect(() => {
    if (dayKey) return;
    if (days.length === 0) {
      setSelectedDay(null);
      return;
    }
    setSelectedDay((prev) => {
      if (value) {
        const fromValue = dayKeyOf(value);
        if (days.some((d) => d.dayKey === fromValue)) return fromValue;
      }
      if (prev && days.some((d) => d.dayKey === prev)) return prev;
      const firstFree = days.find((d) => d.freeCount > 0);
      return (firstFree || days[0])!.dayKey;
    });
  }, [days, dayKey, value]);

  useEffect(() => {
    if (soort !== "installatie" || dayKey) return;
    if (installatieDagen.length === 0) return;
    setSelectedDay((prev) => {
      if (value) {
        const fromValue = dayKeyOf(value);
        if (installatieDagen.some((d) => d.dag === fromValue)) return fromValue;
      }
      if (prev && installatieDagen.some((d) => d.dag === prev)) return prev;
      const open = installatieDagen.find((d) => d.gepland < d.totaal);
      return (open || installatieDagen[0]).dag;
    });
  }, [soort, dayKey, installatieDagen, value]);

  const daySlots = useMemo(() => {
    if (!selectedDay) return [];
    return days.find((d) => d.dayKey === selectedDay)?.slots || [];
  }, [days, selectedDay]);

  const ochtendSlots = useMemo(
    () => daySlots.filter((s) => s.venster === "ochtend"),
    [daySlots]
  );
  const middagSlots = useMemo(
    () => daySlots.filter((s) => s.venster === "middag"),
    [daySlots]
  );

  const selectedSlot = useMemo(
    () => slots.find((s) => s.start_at === value) || null,
    [slots, value]
  );

  function pickDay(dk: string) {
    setSelectedDay(dk);
    // Wissel van dag → wis tijdkeuze als die op een andere dag zat
    if (value && dayKeyOf(value) !== dk) {
      onChange(null, null);
    }
  }

  useEffect(() => {
    setReis(null);
    setReisFout(null);
  }, [partnerId, leadId, projectId]);

  const installatieMaanden = useMemo(() => {
    const keys: string[] = [];
    for (const d of installatieDagen) {
      const key = d.dag.slice(0, 7);
      if (!keys.includes(key)) keys.push(key);
    }
    return keys;
  }, [installatieDagen]);

  if (!partnerId) {
    return (
      <p className="text-sm text-muted">Kies eerst een installatiepartner.</p>
    );
  }

  const lockedToDay = Boolean(dayKey);
  const selectedBest =
    bestSlots.find((b) => b.start_at === value) || null;
  const gekozenReis =
    reistijdRegel({
      min: selectedSlot?.reistijd_min ?? selectedBest?.reistijd_min,
      vanaf: selectedSlot?.reistijd_vanaf ?? selectedBest?.reistijd_vanaf,
      vanafStart: selectedBest?.reistijd_vanaf_startadres,
      vorige: selectedBest?.vorige,
    }) || selectedSlot?.reistijd_label;

  function kiesInstallatieTeam(dag: string, teamId: string) {
    setGekozenTeamId(teamId);
    const start = fromZonedTime(`${dag}T08:00:00`, AMSTERDAM_TZ);
    const end = fromZonedTime(`${dag}T12:00:00`, AMSTERDAM_TZ);
    onChange(start.toISOString(), {
      start_at: start.toISOString(),
      end_at: end.toISOString(),
      venster: "ochtend",
      beschikbaar: true,
      koppel_id: teamId,
      koppel_naam:
        installatieDagen
          .find((d) => d.dag === dag)
          ?.koppels.find((k) => k.id === teamId)?.naam || null,
    });
  }

  const gekozenInstallatieDag =
    installatieDagen.find((d) => d.dag === (dayKey || selectedDay)) || null;

  const zichtbareMaand = (dayKey || selectedDay || installatieDagen[0]?.dag || "").slice(
    0,
    7
  );
  const maandIndex = installatieMaanden.indexOf(zichtbareMaand);
  const dagenInMaand = dayKey
    ? installatieDagen.filter((d) => d.dag === dayKey)
    : installatieDagen;

  async function haalReistijdOp() {
    if (!partnerId || reisLoading) return;
    setReisLoading(true);
    setReisFout(null);
    try {
      const params = new URLSearchParams({ partner_id: partnerId });
      if (leadId) params.set("lead_id", leadId);
      if (projectId) params.set("project_id", projectId);
      const res = await fetch(
        `/api/installatie-partners/reistijd?${params.toString()}`
      );
      const data = await readJsonSafe(res);
      if (!res.ok) {
        throw new Error(
          (typeof data.error === "string" && data.error) ||
            "Reistijd laden mislukt"
        );
      }
      setReis({
        vertrek:
          typeof data.vertrek === "string" && data.vertrek
            ? data.vertrek
            : "Vertrekadres",
        minuten: typeof data.minuten === "number" ? data.minuten : null,
        afstand: typeof data.afstand === "string" ? data.afstand : null,
      });
    } catch (e) {
      setReis(null);
      setReisFout(e instanceof Error ? e.message : "Reistijd laden mislukt");
    } finally {
      setReisLoading(false);
    }
  }

  function gaNaarInstallatieMaand(dir: -1 | 1) {
    const next = installatieMaanden[maandIndex + dir];
    if (!next) return;
    const dagen = installatieDagen.filter((d) => d.dag.startsWith(next));
    const open = dagen.find((d) => d.gepland < d.totaal) || dagen[0];
    if (open) pickDay(open.dag);
  }

  const installatieKalender = loading ? (
    <p className="text-sm text-muted">Teams laden…</p>
  ) : error ? (
    <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
      {error}
    </p>
  ) : installatieDagen.length === 0 ? (
    <p className="text-sm text-muted">Geen installatiedagen.</p>
  ) : (
    <div className="space-y-4">
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
            Selecteer datum
          </p>
          {!dayKey && zichtbareMaand ? (
            <div className="flex items-center gap-1 text-sm font-medium text-ink">
              <button
                type="button"
                disabled={disabled || maandIndex <= 0}
                onClick={() => gaNaarInstallatieMaand(-1)}
                className="rounded-md p-1 hover:bg-wash disabled:opacity-30"
                aria-label="Vorige maand"
              >
                <ChevronLeft className="size-4" />
              </button>
              <span className="min-w-[8.5rem] text-center capitalize">
                {formatInTimeZone(
                  new Date(`${zichtbareMaand}-01T12:00:00`),
                  AMSTERDAM_TZ,
                  "MMMM yyyy",
                  { locale: nl }
                )}
              </span>
              <button
                type="button"
                disabled={
                  disabled || maandIndex < 0 || maandIndex >= installatieMaanden.length - 1
                }
                onClick={() => gaNaarInstallatieMaand(1)}
                className="rounded-md p-1 hover:bg-wash disabled:opacity-30"
                aria-label="Volgende maand"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
          ) : null}
        </div>
        {!dayKey ? (
          <div className="-mx-0.5 overflow-x-auto px-0.5">
            <div className="flex gap-1.5">
              {dagenInMaand.map((d) => {
                const active = (dayKey || selectedDay) === d.dag;
                const vrij = Math.max(0, d.totaal - d.gepland);
                const vol = d.totaal > 0 && vrij === 0;
                const kort = dagKort(d.dag);
                return (
                  <button
                    key={d.dag}
                    type="button"
                    disabled={disabled}
                    onClick={() => pickDay(d.dag)}
                    className={cn(
                      "flex w-[4.4rem] shrink-0 flex-col items-center rounded-lg border px-1 py-2",
                      active
                        ? "border-green bg-green text-white"
                        : vol
                          ? "border-line bg-wash text-muted"
                          : "border-line bg-white text-ink hover:bg-wash"
                    )}
                  >
                    <span className="text-[11px] font-medium leading-none">
                      {kort.wd}
                    </span>
                    <span className="mt-1 text-[13px] font-semibold leading-none">
                      {kort.num} {kort.mon}
                    </span>
                    <span
                      className={cn(
                        "mt-1 text-[11px] leading-none",
                        active ? "text-white/90" : "text-muted"
                      )}
                    >
                      {vrij} vrij
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
      {gekozenInstallatieDag ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-ink">
              Beschikbare teams
              <span className="font-medium capitalize text-muted">
                {" "}
                – {dayFullLabel(gekozenInstallatieDag.dag)}
              </span>
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={disabled || reisLoading}
                onClick={() => void haalReistijdOp()}
                className="rounded-lg border border-line bg-white px-2.5 py-1 text-xs font-semibold text-ink hover:bg-wash disabled:opacity-50"
              >
                {reisLoading ? "Laden…" : "Ophalen"}
              </button>
              <p className="inline-flex items-center gap-1.5 text-xs font-medium text-green-dark">
                <span className="size-1.5 rounded-full bg-green" />
                {Math.max(
                  0,
                  gekozenInstallatieDag.totaal - gekozenInstallatieDag.gepland
                )}{" "}
                van {gekozenInstallatieDag.totaal} teams beschikbaar
              </p>
            </div>
          </div>
          <p className="text-xs text-muted">{INSTALLATIE_BEZIG_TOT_UITLEG}</p>
          {reisFout ? (
            <p className="text-xs text-[#C45A12]">{reisFout}</p>
          ) : null}
          {gekozenInstallatieDag.koppels.length === 0 ? (
            <p className="text-sm text-muted">Geen actieve teams.</p>
          ) : (
            <div className="space-y-1.5">
              {gekozenInstallatieDag.koppels.map((team) => {
                const startIso = fromZonedTime(
                  `${gekozenInstallatieDag.dag}T08:00:00`,
                  AMSTERDAM_TZ
                ).toISOString();
                const selected =
                  value === startIso && (koppelId || gekozenTeamId) === team.id;
                if (team.gepland) {
                  return (
                    <div
                      key={team.id}
                      className="flex items-center gap-3 rounded-lg border border-line bg-wash px-3 py-2.5 text-sm text-muted"
                    >
                      <span className="size-4 shrink-0 rounded-full border border-line bg-white" />
                      <Users className="size-4 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{team.naam}</span>
                        {reis ? (
                          <span className="block truncate text-[11px]">
                            Vanaf {reis.vertrek}
                            {reis.minuten != null ? ` · ${reis.minuten} min` : ""}
                            {reis.afstand ? ` · ${reis.afstand}` : ""}
                          </span>
                        ) : null}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line bg-white px-2 py-0.5 text-[11px]">
                        <Calendar className="size-3" />
                        Gepland
                      </span>
                    </div>
                  );
                }
                return (
                  <button
                    key={team.id}
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      kiesInstallatieTeam(gekozenInstallatieDag.dag, team.id)
                    }
                    className={cn(
                      "flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left text-sm",
                      selected
                        ? "border-green bg-green-soft text-ink"
                        : "border-line bg-white text-ink hover:bg-wash"
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-4 shrink-0 items-center justify-center rounded-full border",
                        selected ? "border-green bg-green" : "border-line bg-white"
                      )}
                    >
                      {selected ? (
                        <span className="size-1.5 rounded-full bg-white" />
                      ) : null}
                    </span>
                    <Users
                      className={cn(
                        "size-4 shrink-0",
                        selected ? "text-green-dark" : "text-muted"
                      )}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {team.naam}
                      </span>
                      {reis ? (
                        <span className="block truncate text-[11px] font-normal text-muted">
                          Vanaf {reis.vertrek}
                          {reis.minuten != null ? ` · ${reis.minuten} min` : " · reistijd onbekend"}
                          {reis.afstand ? ` · ${reis.afstand}` : ""}
                        </span>
                      ) : null}
                    </span>
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums",
                        selected
                          ? "border-green/40 bg-white text-green-dark"
                          : "border-line bg-wash text-ink"
                      )}
                    >
                      <Clock className="size-3" />
                      {INSTALLATIE_BEZIG_TOT_LABEL}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );

  const kalender = soort === "installatie" ? installatieKalender : loading ? (
    <p className="text-sm text-muted-foreground">Slots laden…</p>
  ) : error ? (
    <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
      {error}
    </p>
  ) : slots.length === 0 ? (
    <p className="text-sm text-muted-foreground">
      Geen slots
      {dayKey ? " op deze dag" : ` in de komende ${daysAhead} dagen`}.
    </p>
  ) : (
        <div className="space-y-3">
          {!lockedToDay ? (
            <div className="-mx-0.5 overflow-x-auto px-0.5">
              <div className="flex gap-1">
                {days.map((d) => {
                  const active = selectedDay === d.dayKey;
                  const empty = d.freeCount === 0;
                  return (
                    <button
                      key={d.dayKey}
                      type="button"
                      disabled={disabled}
                      onClick={() => pickDay(d.dayKey)}
                      className={cn(
                        "flex w-11 shrink-0 flex-col items-center rounded-lg border py-1.5 transition",
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : empty
                            ? "border-border bg-wash/50 text-muted-foreground"
                            : "border-border bg-background text-foreground hover:border-primary"
                      )}
                    >
                      <span className="text-[10px] font-medium capitalize leading-none">
                        {dayWeekday(d.dayKey)}
                      </span>
                      <span className="mt-1 text-sm font-semibold leading-none tabular-nums">
                        {dayNumber(d.dayKey)}
                      </span>
                      <span
                        className={cn(
                          "mt-1.5 size-1.5 rounded-full",
                          active
                            ? "bg-primary-foreground/90"
                            : empty
                              ? "bg-border"
                              : "bg-primary"
                        )}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          ) : selectedDay ? (
            <p className="text-sm font-medium capitalize text-foreground">
              {dayFullLabel(selectedDay)}
            </p>
          ) : null}

          {selectedDay ? (
            <div>
              {soort === "installatie" ? (
                <div className="grid grid-cols-2 gap-2">
                  {daySlots.map((s) => {
                    const selected = value === s.start_at;
                    const busySlot = s.beschikbaar === false;
                    return (
                      <button
                        key={s.start_at}
                        type="button"
                        disabled={disabled}
                        title={
                          busySlot
                            ? `${s.reason || "Bezet"} — klik om te overschrijven`
                            : undefined
                        }
                        onClick={() => pickSlot(s)}
                        className={cn(
                          "rounded-lg border px-3 py-3 text-left transition",
                          selected
                            ? "border-primary bg-primary text-primary-foreground"
                            : busySlot
                              ? "border-destructive/30 bg-destructive/10 text-destructive hover:border-destructive"
                              : "border-border bg-background hover:border-primary"
                        )}
                      >
                        <span className="block text-sm font-semibold">
                          {s.venster === "ochtend" ? "Ochtend" : "Middag"}
                          {busySlot ? " · vol" : ""}
                        </span>
                        <span
                          className={cn(
                            "mt-0.5 block text-xs",
                            selected
                              ? "text-primary-foreground/80"
                              : "text-muted-foreground"
                          )}
                        >
                          {s.venster === "ochtend"
                            ? "08:00–12:00"
                            : "13:00–17:00"}
                          {s.capaciteit
                            ? ` · ${s.bezet ?? 0}/${s.capaciteit} bezet`
                            : ""}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-3">
                  {(
                    [
                      ["ochtend", "Ochtend", ochtendSlots],
                      ["middag", "Middag", middagSlots],
                    ] as const
                  ).map(([id, label, list]) =>
                    list.length === 0 ? null : (
                      <div key={id}>
                        <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">
                          {label}
                        </p>
                        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
                          {list.map((s) => {
                            const selected = value === s.start_at;
                            const busySlot = s.beschikbaar === false;
                            return (
                              <Button
                                key={s.start_at}
                                type="button"
                                variant={selected ? "default" : "outline"}
                                size="sm"
                                disabled={disabled}
                                title={
                                  busySlot
                                    ? `${s.reason || "Bezet"} — klik om te overschrijven`
                                    : undefined
                                }
                                onClick={() => pickSlot(s)}
                                className={cn(
                                  "tabular-nums",
                                  busySlot &&
                                    !selected &&
                                    "border-destructive/30 bg-destructive/10 text-destructive"
                                )}
                              >
                                {timeLabel(s.start_at)}
                              </Button>
                            );
                          })}
                        </div>
                      </div>
                    )
                  )}
                </div>
              )}

              {daySlots.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Geen slots op deze dag.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
  );

  const besteZichtbaar =
    soort === "installatie"
      ? bestSlots.filter((b) => b.venster === "ochtend")
      : bestSlots;

  return (
    <div className="min-w-0 space-y-2">
      {soort === "installatie" ? null : (
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Beste 5 schouwmomenten
        </p>
        <button
          type="button"
          disabled={loading || bestLoading || disabled}
          onClick={() => {
            void load();
            void loadBest();
          }}
          className="shrink-0 text-[11px] font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-40"
        >
          {loading || bestLoading ? "Laden…" : "Vernieuwen"}
        </button>
      </div>
      )}

      {value && soort !== "installatie" ? (
        <div
          className={cn(
            "flex items-start justify-between gap-2 rounded-lg border px-3 py-2.5",
            soort !== "installatie" && selectedSlot?.beschikbaar === false
              ? "border-destructive/30 bg-destructive/10 text-destructive"
              : "border-primary/25 bg-primary/5 text-foreground"
          )}
        >
          <div className="min-w-0">
            <p className="text-sm font-semibold">
              {formatDateTimeNl(value)}
              {soort !== "installatie" && selectedSlot?.beschikbaar === false ? (
                <span className="ml-1.5 font-normal text-muted-foreground">
                  overschrijving
                </span>
              ) : null}
            </p>
            {soort === "installatie" &&
            (selectedBest?.koppel_naam ||
              gekozenInstallatieDag?.koppels.find(
                (k) => k.id === (koppelId || gekozenTeamId)
              )?.naam) ? (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {selectedBest?.koppel_naam ||
                  gekozenInstallatieDag?.koppels.find(
                    (k) => k.id === (koppelId || gekozenTeamId)
                  )?.naam}
              </p>
            ) : soort === "schouw" && gekozenReis ? (
              <p className="mt-0.5 text-xs text-muted-foreground">{gekozenReis}</p>
            ) : null}
            {soort !== "installatie" &&
            selectedSlot?.beschikbaar === false &&
            selectedSlot.reason ? (
              <p className="mt-0.5 text-xs">{selectedSlot.reason}</p>
            ) : null}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={disabled}
            onClick={() => onChange(null, null)}
          >
            Wissen
          </Button>
        </div>
      ) : null}

      {soort !== "installatie" && wantBest ? (
        <div>
          {bestLoading ? (
            <p className="text-sm text-muted-foreground">
              Beste momenten berekenen (reistijd + dagroute)…
            </p>
          ) : besteZichtbaar.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {bestNote || "Geen vrije momenten — kies een andere tijd hieronder."}
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              {besteZichtbaar.map((b) => {
                const selected = value === b.start_at;
                const dag = formatInTimeZone(
                  new Date(b.start_at),
                  AMSTERDAM_TZ,
                  "EEE d MMM",
                  { locale: nl }
                );
                const tijd = formatInTimeZone(
                  new Date(b.start_at),
                  AMSTERDAM_TZ,
                  "HH:mm"
                );
                const namen = (
                  b.vrije_koppel_namen?.length
                    ? b.vrije_koppel_namen
                    : b.koppel_naam
                      ? [b.koppel_naam]
                      : []
                ).filter(Boolean);
                const extra = Math.max(0, namen.length - 1);
                const detail =
                  soort === "installatie"
                    ? [namen[0], extra > 0 ? `+${extra}` : ""]
                        .filter(Boolean)
                        .join(" ")
                    : b.reistijd_min != null
                      ? `~${b.reistijd_min} min`
                      : "";
                const meta =
                  soort === "installatie"
                    ? b.week_vrij != null
                      ? `${b.week_vrij} vrij`
                      : b.reistijd_min != null
                        ? `~${b.reistijd_min} min`
                        : ""
                    : !lockBestToPartner
                      ? b.partner_naam
                      : "";
                return (
                  <button
                    key={b.slot_id}
                    type="button"
                    disabled={disabled}
                    title={
                      soort === "installatie"
                        ? [namen.join(", "), meta].filter(Boolean).join(" · ")
                        : detail
                    }
                    onClick={() => pickBest(b)}
                    className={cn(
                      "flex h-9 w-full items-center gap-2 border px-2 text-left",
                      selected
                        ? "border-[#0D9488] bg-[#E6F7F5] text-[#0F766E]"
                        : "border-line bg-white text-ink hover:bg-wash"
                    )}
                  >
                    <span className="w-[5.4rem] shrink-0 text-[12px] font-semibold capitalize">
                      {dag}
                    </span>
                    <span className="w-11 shrink-0 text-[13px] font-semibold tabular-nums">
                      {tijd}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[12px]">
                      {detail}
                    </span>
                    {meta ? (
                      <span className="shrink-0 text-[11px] font-medium text-muted">
                        {meta}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {soort === "installatie" ? (
        installatieKalender
      ) : lockedToDay ? (
        kalender
      ) : (
        <Collapsible open={kalenderOpen} onOpenChange={setKalenderOpen}>
          <CollapsibleTrigger
            disabled={disabled}
            className="flex w-full items-center justify-between rounded-lg border border-border bg-wash/40 px-3 py-2 text-left text-sm font-medium text-foreground hover:bg-wash"
            onClick={() => {
              if (!kalenderOpen) setLoading(true);
            }}
          >
            Andere tijden
            <ChevronDown
              className={cn(
                "size-4 text-muted-foreground transition",
                kalenderOpen && "rotate-180"
              )}
            />
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-3">
            {kalenderOpen ? kalender : null}
          </CollapsibleContent>
        </Collapsible>
      )}

      {soort === "installatie" ? null : (
      <label className="mt-3 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        Of kies zelf datum en tijd
        <input
          type="datetime-local"
          disabled={disabled}
          value={amsterdamDatetimeLocalValue(value)}
          onChange={(e) => {
            const raw = e.target.value;
            if (!raw) {
              onChange(null, null);
              return;
            }
            const iso = amsterdamDatetimeLocalToIso(raw);
            if (iso) onChange(iso, null);
          }}
          className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
        />
      </label>
      )}
    </div>
  );
}
