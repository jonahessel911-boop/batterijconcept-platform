"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { InstallatiePartner, Project } from "@/types/database";
import { recommendedSchouwWeekForProject } from "@/lib/backoffice-acties";
import { AMSTERDAM_TZ, formatDateTimeNl } from "@/lib/format";
import {
  INSTALLATIE_BEZIG_TOT_LABEL,
} from "@/lib/planning-duur";
import { formatInTimeZone } from "date-fns-tz";
import { nl } from "date-fns/locale";
import {
  Building2,
  Calendar,
  CalendarRange,
  Check,
  Settings,
  Users,
  Wrench,
} from "lucide-react";
import {
  formatProjectSchouwWeek,
  isSchouwdagDefinitief,
  parseSchouwWeekValue,
  schouwWeekFromDate,
  schouwWeekValue,
  upcomingSchouwWeekOptions,
} from "@/lib/schouw-week";
import { PartnerSlotPicker } from "@/components/crm/PartnerSlotPicker";

type AfspraakSoort = "schouwweek" | "schouwdag" | "installatie" | "service";

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function initialWeekValue(project: Project): string {
  if (project.schouw_jaar && project.schouw_week) {
    return schouwWeekValue(project.schouw_jaar, project.schouw_week);
  }
  if (project.schouw_at) {
    const { jaar, week } = schouwWeekFromDate(project.schouw_at);
    return schouwWeekValue(jaar, week);
  }
  const def = recommendedSchouwWeekForProject(project);
  return schouwWeekValue(def.jaar, def.week);
}

function mailSummary(mails: {
  klant?: {
    ok?: boolean;
    skipped?: boolean;
    error?: string;
    wijziging?: boolean;
  };
  partner?: { ok?: boolean; skipped?: boolean; error?: string };
}): { ok: string; warn: string | null } {
  const parts: string[] = [];
  const warns: string[] = [];
  if (mails.klant?.ok)
    parts.push(
      mails.klant.wijziging ? "klant (wijziging afspraak)" : "klant"
    );
  else if (mails.klant?.skipped)
    warns.push(mails.klant.error || "geen klantmail");
  else if (mails.klant?.error) warns.push(`klant: ${mails.klant.error}`);

  if (mails.partner?.ok) parts.push("installateur");
  else if (mails.partner?.skipped)
    warns.push(mails.partner.error || "geen partnermail");
  else if (mails.partner?.error) warns.push(`partner: ${mails.partner.error}`);

  return {
    ok:
      parts.length > 0
        ? `Bevestiging verstuurd naar ${parts.join(" + ")}.`
        : "Afspraak opgeslagen.",
    warn: warns.length ? warns.join(" · ") : null,
  };
}

type PlannedRow = {
  key: string;
  type: string;
  wanneer: string;
  partner: string;
  notities: string | null;
  detail?: string | null;
};

function plannedRows(project: Project): PlannedRow[] {
  const partner =
    project.installatie_partners?.naam || project.monteur || "—";
  const rows: PlannedRow[] = [];

  const weekLabel = formatProjectSchouwWeek(project);
  const dagDefinitief = isSchouwdagDefinitief(project);

  if (project.schouw_at && dagDefinitief) {
    rows.push({
      key: "schouwdag",
      type: "Schouwdag",
      wanneer: formatDateTimeNl(project.schouw_at),
      partner,
      notities: project.schouw_notities?.trim() || null,
      detail: weekLabel,
    });
  } else if (project.schouw_jaar && project.schouw_week) {
    rows.push({
      key: "schouwweek",
      type: "Schouwweek",
      wanneer: weekLabel || `Week ${project.schouw_week} · ${project.schouw_jaar}`,
      partner,
      notities: project.schouw_notities?.trim() || null,
      detail: "Exacte dag nog niet vastgelegd",
    });
  } else if (project.schouw_at) {
    rows.push({
      key: "schouw-at",
      type: "Schouw",
      wanneer: formatDateTimeNl(project.schouw_at),
      partner,
      notities: project.schouw_notities?.trim() || null,
    });
  }

  if (project.installatie_at) {
    rows.push({
      key: "installatie",
      type: "Installatie",
      wanneer: formatDateTimeNl(project.installatie_at),
      partner,
      notities: project.installatie_notities?.trim() || null,
    });
  }

  if (project.service_at) {
    rows.push({
      key: "service",
      type: "Service",
      wanneer: formatDateTimeNl(project.service_at),
      partner,
      notities: project.service_notities?.trim() || null,
    });
  }

  return rows;
}

export function ProjectAgendaAfspraakSection({
  project,
  onChanged,
  openSoortRequest = null,
}: {
  project: Project;
  onChanged: () => void;
  /** Verhoog/zet om formulier te openen met dit type (bijv. vanuit Volgende stap). */
  openSoortRequest?: { soort: AfspraakSoort; nonce: number } | null;
}) {
  const weekOptions = useMemo(() => upcomingSchouwWeekOptions(60), []);
  const [open, setOpen] = useState(false);
  const [soort, setSoort] = useState<AfspraakSoort>("schouwweek");
  const [partners, setPartners] = useState<InstallatiePartner[]>([]);
  const [schouwWeek, setSchouwWeek] = useState(() =>
    initialWeekValue(project)
  );
  const [schouwAtIso, setSchouwAtIso] = useState<string | null>(
    isSchouwdagDefinitief(project) ? project.schouw_at || null : null
  );
  const [installatieAtIso, setInstallatieAtIso] = useState<string | null>(
    project.installatie_at || null
  );
  const [serviceAt, setServiceAt] = useState(
    toDatetimeLocalValue(project.service_at)
  );
  const [partnerId, setPartnerId] = useState(
    project.installatie_partner_id || ""
  );
  const [koppelId, setKoppelId] = useState(
    project.installatie_koppel_id || ""
  );
  const [koppelNaam, setKoppelNaam] = useState("");
  const [notities, setNotities] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const selectedPartner = useMemo(
    () => partners.find((p) => p.id === partnerId) || null,
    [partners, partnerId]
  );

  const rows = useMemo(() => plannedRows(project), [project]);

  const loadPartners = useCallback(async () => {
    try {
      const res = await fetch("/api/installatie-partners");
      const data = await res.json().catch(() => ({}));
      const list = (data.partners as InstallatiePartner[]) || [];
      setPartners(list);
      setPartnerId((prev) => {
        if (prev) return prev;
        if (project.installatie_partner_id) return project.installatie_partner_id;
        return list[0]?.id || "";
      });
    } catch {
      /* ignore */
    }
  }, [project.installatie_partner_id]);

  useEffect(() => {
    const id = requestAnimationFrame(() => void loadPartners());
    return () => cancelAnimationFrame(id);
  }, [loadPartners]);

  useEffect(() => {
    if (!openSoortRequest) return;
    setSoort(openSoortRequest.soort);
    setOpen(true);
    setError(null);
    setOkMsg(null);
    const t = window.setTimeout(() => {
      document
        .getElementById("project-afspraken")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 50);
    return () => window.clearTimeout(t);
  }, [openSoortRequest]);

  useEffect(() => {
    setSchouwWeek(initialWeekValue(project));
    setSchouwAtIso(
      isSchouwdagDefinitief(project) ? project.schouw_at || null : null
    );
    setInstallatieAtIso(project.installatie_at || null);
    setServiceAt(toDatetimeLocalValue(project.service_at));
    if (project.installatie_partner_id) {
      setPartnerId(project.installatie_partner_id);
    }
    setKoppelId(project.installatie_koppel_id || "");
    setKoppelNaam("");
  }, [
    project.id,
    project.schouw_at,
    project.schouw_jaar,
    project.schouw_week,
    project.installatie_at,
    project.service_at,
    project.installatie_partner_id,
    project.installatie_koppel_id,
  ]);

  const schouwSelectOptions = useMemo(() => {
    const base = [...weekOptions];
    if (schouwWeek && !base.some((o) => o.value === schouwWeek)) {
      const parsed = parseSchouwWeekValue(schouwWeek);
      if (parsed) {
        base.unshift({
          value: schouwWeek,
          label:
            formatProjectSchouwWeek({
              schouw_jaar: parsed.jaar,
              schouw_week: parsed.week,
            }) || schouwWeek,
          jaar: parsed.jaar,
          week: parsed.week,
        });
      }
    }
    return base;
  }, [weekOptions, schouwWeek]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setOkMsg(null);
    try {
      if (!partnerId) throw new Error("Kies een installatiepartner");

      if (soort === "schouwweek" || soort === "schouwdag") {
        const payload: Record<string, unknown> = {
          installatie_partner_id: partnerId,
          schouw_notities: notities.trim() || null,
        };

        if (soort === "schouwdag") {
          if (!schouwAtIso) {
            throw new Error("Kies een schouw-slot");
          }
          const parsed = new Date(schouwAtIso);
          if (Number.isNaN(parsed.getTime())) {
            throw new Error("Ongeldige schouwdatum");
          }
          payload.schouw_at = parsed.toISOString();
          const derived = schouwWeekFromDate(parsed);
          payload.schouw_jaar = derived.jaar;
          payload.schouw_week = derived.week;
        } else {
          const opt = schouwSelectOptions.find((o) => o.value === schouwWeek);
          if (!opt) throw new Error("Kies een schouwweek");
          payload.schouw_jaar = opt.jaar;
          payload.schouw_week = opt.week;
        }

        const res = await fetch(`/api/projecten/${project.id}/schouw`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(
            (data as { error?: string }).error || "Inplannen mislukt"
          );
        }
        const summary = mailSummary(
          (data as { mails?: Parameters<typeof mailSummary>[0] }).mails || {}
        );
        setOkMsg(
          `${
            soort === "schouwdag"
              ? (data as { mails?: { klant?: { wijziging?: boolean } } }).mails
                  ?.klant?.wijziging
                ? "Schouwdag gewijzigd"
                : "Schouwdag ingepland"
              : "Schouwweek ingepland"
          }. ${summary.ok}`
        );
        if (summary.warn) setError(summary.warn);
        setOpen(false);
        setNotities("");
        onChanged();
        return;
      }

      if (soort === "service") {
        if (!serviceAt.trim()) {
          throw new Error("Kies servicedatum + tijd");
        }
        const parsed = new Date(serviceAt);
        if (Number.isNaN(parsed.getTime())) {
          throw new Error("Ongeldige servicedatum");
        }
        const res = await fetch(`/api/projecten/${project.id}/service`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            service_at: parsed.toISOString(),
            installatie_partner_id: partnerId,
            service_notities: notities.trim() || null,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(
            (data as { error?: string }).error || "Inplannen mislukt"
          );
        }
        const summary = mailSummary(
          (data as { mails?: Parameters<typeof mailSummary>[0] }).mails || {}
        );
        setOkMsg(`Service-afspraak ingepland. ${summary.ok}`);
        if (summary.warn) setError(summary.warn);
        setOpen(false);
        setNotities("");
        onChanged();
        return;
      }

      if (!installatieAtIso) {
        throw new Error("Kies een installatie-slot");
      }
      const parsed = new Date(installatieAtIso);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error("Ongeldige installatiedatum");
      }
      const res = await fetch(`/api/projecten/${project.id}/installatie`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          installatie_at: parsed.toISOString(),
          installatie_partner_id: partnerId,
          installatie_notities: notities.trim() || null,
          installatie_koppel_id:
            koppelId || project.installatie_koppel_id || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          (data as { error?: string }).error || "Inplannen mislukt"
        );
      }
      const summary = mailSummary(
        (data as { mails?: Parameters<typeof mailSummary>[0] }).mails || {}
      );
      setOkMsg(
        `${
          (data as { mails?: { klant?: { wijziging?: boolean } } }).mails?.klant
            ?.wijziging
            ? "Installatie gewijzigd"
            : "Installatie ingepland"
        }. ${summary.ok}`
      );
      if (summary.warn) setError(summary.warn);
      setOpen(false);
      setNotities("");
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fout");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="project-afspraken" className="scroll-mt-4 border border-line bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div>
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
            Afspraken
          </h2>
          {selectedPartner ? (
            <p className="mt-0.5 text-xs text-muted">{selectedPartner.naam}</p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => {
            setOpen((v) => {
              const next = !v;
              if (next && isSchouwdagDefinitief(project)) {
                setSoort("schouwdag");
              }
              return next;
            });
            setError(null);
            setOkMsg(null);
          }}
          className="bg-orange px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#e0651c]"
        >
          {open ? "Sluiten" : "+ Afspraak"}
        </button>
      </div>

      {(okMsg || error) && !open ? (
        <div className="space-y-1 border-b border-line px-4 py-2.5">
          {okMsg ? (
            <p className="text-sm text-green-dark">{okMsg}</p>
          ) : null}
          {error ? <p className="text-sm text-[#C45A12]">{error}</p> : null}
        </div>
      ) : null}

      {open ? (
        <form
          onSubmit={(e) => void submit(e)}
          className="space-y-3 border-b border-line px-4 py-4"
        >
          {soort === "installatie" ? null : (
            <p className="text-xs text-muted">
              {soort === "schouwdag" && isSchouwdagDefinitief(project)
                ? "Pas datum en tijd van de schouw aan. De klant krijgt een mail ‘Wijziging schouwafspraak’."
                : "Plan een schouw of service. Klant en installateur krijgen een bevestigingsmail."}
            </p>
          )}

          <div className="grid gap-3 lg:grid-cols-[minmax(12rem,16rem)_1fr] lg:items-end">
            <label className="block text-[11px] font-semibold text-ink">
              Installateur
              <span className="mt-1.5 flex h-10 items-center gap-2 rounded-lg border border-line bg-white px-2.5">
                <Building2 className="size-4 shrink-0 text-muted" />
                <select
                  value={partnerId}
                  onChange={(e) => {
                    setPartnerId(e.target.value);
                    if (soort === "installatie") {
                      setKoppelId("");
                      setKoppelNaam("");
                      setInstallatieAtIso(null);
                    }
                  }}
                  className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none"
                >
                  <option value="">Kies installateur…</option>
                  {partners.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.naam}
                    </option>
                  ))}
                </select>
              </span>
            </label>

            <fieldset>
              <legend className="text-[11px] font-semibold text-ink">
                Type afspraak
              </legend>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {(
                  [
                    ["schouwweek", "Schouwweek", CalendarRange],
                    ["schouwdag", "Schouwdag", Calendar],
                    ["installatie", "Installatie", Wrench],
                    ["service", "Service", Settings],
                  ] as const
                ).map(([id, label, Icon]) => {
                  const active = soort === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSoort(id)}
                      className={[
                        "inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium",
                        active
                          ? "border-green bg-green-soft text-green-dark"
                          : "border-line bg-white text-ink hover:bg-wash",
                      ].join(" ")}
                    >
                      <Icon className="size-4" />
                      {label}
                      {active ? <Check className="size-3.5" /> : null}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </div>

          {soort === "schouwweek" ? (
            <label className="block text-[10px] font-semibold uppercase text-muted">
              Schouwweek
              <select
                required
                value={schouwWeek}
                onChange={(e) => setSchouwWeek(e.target.value)}
                className="mt-1 w-full border border-line bg-white px-2.5 py-2 text-sm outline-none focus:border-green"
              >
                <option value="">Kies week…</option>
                {schouwSelectOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {soort === "schouwdag" ? (
            <PartnerSlotPicker
              partnerId={partnerId}
              soort="schouw"
              leadId={project.lead_id}
              projectId={project.id}
              excludeProjectId={project.id}
              value={schouwAtIso}
              onPartnerChange={(pid) => {
                setPartnerId(pid);
                setSchouwAtIso(null);
              }}
              onChange={setSchouwAtIso}
              disabled={busy}
            />
          ) : null}

          {soort === "installatie" ? (
            <PartnerSlotPicker
              partnerId={partnerId}
              soort="installatie"
              leadId={project.lead_id}
              projectId={project.id}
              excludeProjectId={project.id}
              showBest
              koppelId={koppelId || null}
              lockBestToPartner={Boolean(project.schouw_at)}
              afterIso={project.schouw_at || null}
              value={installatieAtIso}
              onPartnerChange={(pid) => {
                setPartnerId(pid);
                setInstallatieAtIso(null);
                setKoppelId("");
                setKoppelNaam("");
              }}
              onChange={(iso, slot) => {
                setInstallatieAtIso(iso);
                if (slot?.koppel_id) {
                  setKoppelId(slot.koppel_id);
                  setKoppelNaam(slot.koppel_naam || "");
                } else if (!iso) {
                  setKoppelNaam("");
                }
              }}
              disabled={busy}
            />
          ) : null}

          {soort === "service" ? (
            <label className="block text-[10px] font-semibold uppercase text-muted">
              Servicedatum + tijd
              <input
                type="datetime-local"
                required
                value={serviceAt}
                onChange={(e) => setServiceAt(e.target.value)}
                className="mt-1 w-full border border-line bg-white px-2.5 py-2 text-sm outline-none focus:border-green"
              />
            </label>
          ) : null}

          <label className="block text-[11px] font-semibold text-ink">
            Notities (optioneel)
            <textarea
              value={notities}
              onChange={(e) => setNotities(e.target.value)}
              rows={2}
              placeholder="Bijv. meterkast, parkeerplek, extra materiaal…"
              className="mt-1.5 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none focus:border-green"
            />
          </label>

          {error ? <p className="text-sm text-[#C45A12]">{error}</p> : null}
          {okMsg ? <p className="text-sm text-green-dark">{okMsg}</p> : null}

          {(() => {
            const submitLabel = busy
              ? "Bezig…"
              : soort === "schouwweek"
                ? "Schouwweek inplannen"
                : soort === "schouwdag"
                  ? isSchouwdagDefinitief(project)
                    ? "Schouwdag wijzigen en klant mailen"
                    : "Schouwdag inplannen"
                  : soort === "service"
                    ? "Service inplannen"
                    : project.installatie_at
                      ? "Installatie wijzigen en klant mailen"
                      : "Installatie inplannen";
            const actions = (
              <>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-lg border border-line bg-white px-3 py-2 text-sm font-semibold text-ink hover:bg-wash"
                >
                  Annuleren
                </button>
                <button
                  type="submit"
                  disabled={busy || !partnerId}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-green px-3 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
                >
                  {soort === "installatie" ? (
                    <Calendar className="size-4" />
                  ) : null}
                  {submitLabel}
                </button>
              </>
            );
            const gekozenDag = installatieAtIso
              ? formatInTimeZone(
                  new Date(installatieAtIso),
                  AMSTERDAM_TZ,
                  "EEEE d MMMM",
                  { locale: nl }
                )
              : "";
            if (soort === "installatie" && installatieAtIso && koppelNaam) {
              return (
                <div className="flex flex-wrap items-center gap-3 rounded-lg border border-green/30 bg-green-soft px-3 py-2.5">
                  <Calendar className="size-4 shrink-0 text-green-dark" />
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">
                      Geselecteerde afspraak
                    </p>
                    <p className="text-sm font-semibold capitalize text-ink">
                      Installatie – {gekozenDag} · {INSTALLATIE_BEZIG_TOT_LABEL}
                    </p>
                  </div>
                  <p className="inline-flex items-center gap-1.5 text-sm text-ink">
                    <Users className="size-4 text-green-dark" />
                    {koppelNaam}
                  </p>
                  <div className="ml-auto flex gap-2">{actions}</div>
                </div>
              );
            }
            return <div className="flex justify-end gap-2 pt-1">{actions}</div>;
          })()}
        </form>
      ) : null}

      {rows.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted">
          Nog geen schouw, installatie of service gepland voor deze klant.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[28rem] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-line bg-wash/80 text-[11px] font-semibold text-muted">
                <th className="px-4 py-2.5 font-semibold text-ink">Type</th>
                <th className="px-3 py-2.5 font-semibold text-ink">Wanneer</th>
                <th className="px-3 py-2.5 font-semibold text-ink">
                  Installateur
                </th>
                <th className="px-3 py-2.5 font-semibold text-ink">Notitie</th>
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-b border-line last:border-b-0">
                  <td className="px-4 py-3 align-top">
                    <p className="font-semibold text-ink">{r.type}</p>
                    {r.detail ? (
                      <p className="mt-0.5 text-[11px] text-muted">{r.detail}</p>
                    ) : null}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 align-top text-ink">
                    {r.wanneer}
                  </td>
                  <td className="px-3 py-3 align-top text-ink">{r.partner}</td>
                  <td className="max-w-[14rem] px-3 py-3 align-top text-muted">
                    {r.notities ? (
                      <span className="whitespace-pre-wrap text-ink/90">
                        {r.notities}
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-3 py-3 align-top text-right">
                    {r.key === "schouwdag" || r.key === "installatie" ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (r.key === "installatie") {
                            setSoort("installatie");
                            setInstallatieAtIso(project.installatie_at || null);
                            setNotities(project.installatie_notities || "");
                          } else {
                            setSoort("schouwdag");
                            setNotities(project.schouw_notities || "");
                          }
                          setOpen(true);
                          setError(null);
                          setOkMsg(null);
                        }}
                        className="text-xs font-semibold text-green-dark hover:underline"
                      >
                        Wijzigen
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
