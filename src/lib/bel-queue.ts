import { formatInTimeZone } from "date-fns-tz";
import type { Afspraak, Lead, LeadStatus } from "@/types/database";
import { isPrioOmplannenAfspraak } from "@/lib/prio-omplannen";
import { AMSTERDAM_TZ } from "@/lib/format";
import {
  afspraakBlokkeertAgenda,
  isTerugbelSoort,
  normalizeAfspraakSoort,
} from "@/lib/afspraak-soort";
import {
  NL_PROVINCIES,
  normalizeProvincieLabel,
  provincieVanPostcode,
  type NlProvincie,
} from "@/lib/postcode-provincie";

export const MAX_BELPOGINGEN = 3;
/** Herplannen (annuleringen-bak): zelfde plafond als normale bak (max 3 pogingen). */
export const MAX_HERPLAN_BELPOGINGEN = MAX_BELPOGINGEN;
export const MAX_BELPOGINGEN_PER_DAG = 1;
/** Verse bel-prio: aangemaakt in deze kalenderdagen (Amsterdam). */
export const VERS_BEL_DAGEN = 10;
/**
 * Nog in de verse laag zolang de 3 pogingen niet vol zijn.
 * 0, 1 of 2 blijven vóór de oude voorraad. Vanaf 3 gaat de lead eruit.
 */
export const VERS_BEL_MAX_POGINGEN = 2;
/** Minimale pauze tussen twee belpogingen op dezelfde dag (uren, Amsterdam). */
export const MIN_UREN_TUSSEN_BELPOGINGEN = 3;

const QUEUE_STATUSES: LeadStatus[] = [
  "nieuw",
  "geen_contact",
  "vervolg_geen_contact",
  /** Herplannen: appointment setter (beller), niet backoffice-Acties */
  "afspraak_afgezegd_klant",
  "deur_niet_open",
];

const ACTIEVE_AFSPRAAK = new Set(["gepland", "bevestigd", "verzet"]);

/** Leadstatussen die herplannen nodig hebben → voorrang in de bellijst. */
export const HERPLAN_BEL_STATUSES = new Set<LeadStatus>([
  "afspraak_afgezegd_klant",
  "deur_niet_open",
]);

const BEL_BLOKKEER_STATUS = new Set<LeadStatus>([
  "deal",
  "sale_financiering",
  "sale_eigen_middelen",
  "geen_interesse",
  "geen_interesse_al_batterij",
  "geen_interesse_plugin",
  "geen_interesse_alleen_info",
  "geen_interesse_vertrouwt_niet",
  "offerte_afgewezen",
  "niet_gekwalificeerd",
  "huurwoning",
  "foutief_nummer",
  "gegevens_niet_overeen",
  "definitief_geen_contact",
]);

/** Sollicitaties horen in Instroom, niet in de bel-queue. */
export function isSollicitatieLead(lead: Pick<Lead, "naam" | "bron">): boolean {
  const naam = (lead.naam || "").toLowerCase();
  if (naam.includes("sollicitant")) return true;
  const bron = (lead.bron || "").toLowerCase();
  if (
    bron.includes("sollicit") ||
    bron.includes("werkenbij") ||
    bron.includes("vacature")
  ) {
    return true;
  }
  return false;
}

export function belpogingenOf(lead: Pick<Lead, "belpogingen">): number {
  return Math.max(0, Number(lead.belpogingen) || 0);
}

export function amsterdamDayKey(d: Date | string): string {
  return formatInTimeZone(d, AMSTERDAM_TZ, "yyyy-MM-dd");
}

/** Belpogingen op de huidige Amsterdam-kalenderdag. */
export function belpogingenVandaagOf(
  lead: Pick<Lead, "laatst_gebeld_at" | "belpogingen_vandaag">
): number {
  if (!lead.laatst_gebeld_at) return 0;
  if (amsterdamDayKey(lead.laatst_gebeld_at) !== amsterdamDayKey(new Date())) {
    return 0;
  }
  const n = Number(lead.belpogingen_vandaag);
  if (Number.isFinite(n) && n > 0) return n;
  return 1;
}

/** Postgres weigert de nieuwe status tot de check-constraint is bijgewerkt. */
export function definitiefGeenContactDbHint(
  message: string | undefined
): string | null {
  if (!message) return null;
  if (
    message.includes("leads_status_check") ||
    message.includes("definitief_geen_contact")
  ) {
    return "Definitief geen contact staat nog niet in de database. Voer supabase/migrate-definitief-geen-contact.sql uit in Supabase.";
  }
  return null;
}

export function maxBelpogingenVoor(opts?: { herplan?: boolean }): number {
  return opts?.herplan ? MAX_HERPLAN_BELPOGINGEN : MAX_BELPOGINGEN;
}

export function geenContactPogingLabel(
  pogingen: number,
  opts?: { herplan?: boolean }
): string {
  const max = maxBelpogingenVoor(opts);
  const n = Math.min(Math.max(pogingen, 0), max);
  return `Geen contact ${n}/${max}`;
}

/**
 * Patch + mailvlag bij status «geen contact» (BelPanel én Leads-tab).
 * Elke keer dat je op geen contact zet = +1 belpoging.
 * Normaal: mail bij poging 1 en 3; 3e = definitief geen contact.
 * Herplan: mail bij elke poging; 5e = definitief geen contact.
 */
export function buildGeenContactOutcomePatch(
  lead: Pick<Lead, "belpogingen" | "belpogingen_vandaag" | "laatst_gebeld_at">,
  opts?: { herplan?: boolean }
): {
  patch: {
    status:
      | "geen_contact"
      | "definitief_geen_contact"
      | "afspraak_afgezegd_klant";
    belpogingen: number;
    belpogingen_vandaag: number;
    terugbellen: false;
    terugbel_notitie: null;
  };
  pogingen: number;
  definitief: boolean;
  sendGeenContactMail: boolean;
  herplan: boolean;
} {
  const herplan = Boolean(opts?.herplan);
  const max = maxBelpogingenVoor({ herplan });
  const pogingen = Math.min(belpogingenOf(lead) + 1, max);
  const vandaag = Math.min(
    belpogingenVandaagOf(lead) + 1,
    MAX_BELPOGINGEN_PER_DAG
  );
  const definitief = pogingen >= max;
  return {
    patch: {
      status: definitief
        ? "definitief_geen_contact"
        : herplan
          ? "afspraak_afgezegd_klant"
          : "geen_contact",
      belpogingen: pogingen,
      belpogingen_vandaag: vandaag,
      terugbellen: false,
      terugbel_notitie: null,
    },
    pogingen,
    definitief,
    sendGeenContactMail: herplan
      ? true
      : pogingen === 1 || pogingen === 3,
    herplan,
  };
}

/** Actieve terugbel-afspraak (bel / warme_bel) voor deze lead. */
export function activeBelAfspraak(
  afspraken: Afspraak[],
  leadId: string
): Afspraak | null {
  const list = afspraken
    .filter(
      (a) =>
        a.lead_id === leadId &&
        ACTIEVE_AFSPRAAK.has(a.status) &&
        isTerugbelSoort(a.soort)
    )
    .sort((a, b) => {
      // Warme terugbel eerst
      const aWarm = normalizeAfspraakSoort(a.soort) === "warme_bel" ? 1 : 0;
      const bWarm = normalizeAfspraakSoort(b.soort) === "warme_bel" ? 1 : 0;
      if (aWarm !== bWarm) return bWarm - aWarm;
      return (
        new Date(a.start_at).getTime() - new Date(b.start_at).getTime()
      );
    });
  return list[0] || null;
}

/**
 * Terugbel-afspraak die als chip bovenaan Bellen hoort (niet in de belwachtrij):
 * pas vanaf het geplande moment (`start_at`), tot afgevinkt/afgehandeld.
 */
export function isTerugbelDue(
  afspraak: Afspraak,
  now = new Date()
): boolean {
  if (!ACTIEVE_AFSPRAAK.has(afspraak.status)) return false;
  if (!isTerugbelSoort(afspraak.soort)) return false;
  const start = new Date(afspraak.start_at).getTime();
  if (Number.isNaN(start)) return false;
  return start <= now.getTime();
}

/**
 * Terugbel tonen voor wie hem moet bellen of zelf heeft ingepland:
 * - `adviseur_id` (toegewezen medewerker), of
 * - `ingepland_door_id` (wie de terugbel zette).
 * Zo ziet een beller wél eigen terugbels, maar geen afspraken van andere planners.
 */
export function isTerugbelForViewer(
  afspraak: Pick<Afspraak, "adviseur_id" | "ingepland_door_id">,
  viewerId: string | null | undefined
): boolean {
  if (!viewerId) return false;
  if (afspraak.adviseur_id === viewerId) return true;
  if (afspraak.ingepland_door_id === viewerId) return true;
  return false;
}

/** @deprecated alias — gebruik isTerugbelDue */
export function isTerugbelDueToday(
  afspraak: Afspraak,
  now = new Date()
): boolean {
  return isTerugbelDue(afspraak, now);
}

/** Nog te kort geleden gebeld voor een 2e poging vandaag. */
export function inBelCooldown(
  lead: Pick<Lead, "laatst_gebeld_at">,
  now = new Date()
): boolean {
  if (!lead.laatst_gebeld_at) return false;
  const last = new Date(lead.laatst_gebeld_at).getTime();
  if (Number.isNaN(last)) return false;
  const minMs = MIN_UREN_TUSSEN_BELPOGINGEN * 60 * 60 * 1000;
  return now.getTime() - last < minMs;
}

/**
 * Lead had een *nieuwe* fysieke afspraak die geannuleerd is en heeft
 * geen actieve toekomstige afspraak meer → uit de bellijst (herplannen via agenda).
 */
export function cancelledAppointmentLeadIds(
  afspraken: Afspraak[],
  now = new Date()
): Set<string> {
  const nowMs = now.getTime();
  const byLead = new Map<string, Afspraak[]>();
  for (const a of afspraken) {
    const list = byLead.get(a.lead_id) || [];
    list.push(a);
    byLead.set(a.lead_id, list);
  }

  const out = new Set<string>();
  for (const [leadId, list] of byLead) {
    const hasActiveFuture = list.some(
      (a) =>
        ACTIEVE_AFSPRAAK.has(a.status) &&
        new Date(a.start_at).getTime() >= nowMs
    );
    if (hasActiveFuture) continue;

    const hadCancelledNieuw = list.some(
      (a) =>
        a.status === "geannuleerd" &&
        normalizeAfspraakSoort(a.soort) === "nieuw"
    );
    if (hadCancelledNieuw) out.add(leadId);
  }
  return out;
}

/** Meest recente geannuleerde *nieuwe* afspraak van de lead. */
export function latestCancelledVisitAfspraak(
  afspraken: Afspraak[],
  leadId: string
): Afspraak | null {
  const list = afspraken
    .filter(
      (a) =>
        a.lead_id === leadId &&
        a.status === "geannuleerd" &&
        normalizeAfspraakSoort(a.soort) === "nieuw"
    )
    .sort(
      (a, b) =>
        new Date(b.updated_at || b.start_at).getTime() -
        new Date(a.updated_at || a.start_at).getTime()
    );
  return list[0] || null;
}

const ANNULERING_NOTE_RE =
  /Annulering\s*\(([^)]*)\)(?:\s*door\s+([^:]+))?:\s*([\s\S]+)$/i;

/** Haalt de annuleringsreden uit afspraak-notities, indien aanwezig. */
export function annuleringsNotitieFromAfspraak(
  afspraak: Pick<Afspraak, "notities"> | null | undefined
): string | null {
  const raw = afspraak?.notities?.trim();
  if (!raw) return null;
  const match = raw.match(ANNULERING_NOTE_RE);
  if (match?.[3]?.trim()) return match[3].trim();
  // Legacy zonder "door …"
  const legacy = raw.match(/Annulering\s*\([^)]*\):\s*([\s\S]+)$/i);
  if (legacy?.[1]?.trim()) return legacy[1].trim();
  if (/annulering/i.test(raw)) return raw;
  return null;
}

/** Wie de CRM-annulering deed, uit notitie `Annulering (CRM) door Naam: …`. */
export function annuleringsDoorFromAfspraak(
  afspraak: Pick<Afspraak, "notities"> | null | undefined
): string | null {
  const raw = afspraak?.notities?.trim();
  if (!raw) return null;
  const match = raw.match(ANNULERING_NOTE_RE);
  const door = match?.[2]?.trim();
  return door || null;
}

/** True als de notitie een klant-annulering is (`Annulering (klant): …`). */
export function isKlantAnnuleringAfspraak(
  afspraak: Pick<Afspraak, "notities" | "status"> | null | undefined
): boolean {
  if (!afspraak || afspraak.status !== "geannuleerd") return false;
  const raw = afspraak.notities?.trim() || "";
  if (!raw) return false;
  const match = raw.match(ANNULERING_NOTE_RE);
  const bron = (match?.[1] || "").trim().toLowerCase();
  if (bron === "klant") return true;
  // Legacy / token-route zonder exacte bron-tag
  return /annulering\s*\(\s*klant\s*\)/i.test(raw);
}

/** True als wij de afspraak zelf hebben afgezegd (`Annulering (CRM): …`). */
export function isCrmAnnuleringAfspraak(
  afspraak: Pick<Afspraak, "notities" | "status"> | null | undefined
): boolean {
  if (!afspraak || afspraak.status !== "geannuleerd") return false;
  const raw = afspraak.notities?.trim() || "";
  if (!raw) return false;
  return /annulering\s*\(\s*crm\s*\)/i.test(raw);
}

/**
 * Echte afzegging: klant of wij. Een verzetting is geen annulering —
 * die houdt dezelfde afspraak (of krijgt een latere vervanger).
 */
export function isAfzeggingAfspraak(
  afspraak: Pick<Afspraak, "notities" | "status" | "soort"> | null | undefined
): boolean {
  if (!afspraak || afspraak.status !== "geannuleerd") return false;
  if (!afspraakBlokkeertAgenda(afspraak.soort)) return false;
  return (
    isKlantAnnuleringAfspraak(afspraak) || isCrmAnnuleringAfspraak(afspraak)
  );
}

/** Meest recente fysieke afspraak (huisbezoek), ongeacht status. */
export function latestPhysicalAfspraak(
  afspraken: Afspraak[],
  leadId: string
): Afspraak | null {
  const list = afspraken
    .filter(
      (a) => a.lead_id === leadId && afspraakBlokkeertAgenda(a.soort)
    )
    .sort(
      (a, b) =>
        new Date(b.start_at).getTime() - new Date(a.start_at).getTime()
    );
  return list[0] || null;
}

/**
 * Na deze annulering is er een nieuwer huisbezoek (gepland, verzet of
 * al gelopen). Dan is de afspraak verplaatst, niet open om te herplannen.
 */
export function heeftVervangendHuisbezoek(
  afspraken: Afspraak[],
  cancelled: Afspraak
): boolean {
  const cancelStart = new Date(cancelled.start_at).getTime();
  const cancelCreated = cancelled.created_at
    ? new Date(cancelled.created_at).getTime()
    : cancelStart;
  const anchor = Math.min(
    Number.isNaN(cancelStart) ? cancelCreated : cancelStart,
    Number.isNaN(cancelCreated) ? cancelStart : cancelCreated
  );

  for (const a of afspraken) {
    if (a.lead_id !== cancelled.lead_id) continue;
    if (a.id === cancelled.id) continue;
    if (!afspraakBlokkeertAgenda(a.soort)) continue;
    if (a.status === "geannuleerd") continue;
    const startMs = new Date(a.start_at).getTime();
    const createdMs = a.created_at
      ? new Date(a.created_at).getTime()
      : startMs;
    if (startMs > anchor || createdMs > anchor) return true;
  }
  return false;
}

/**
 * Meest recente *klant*-annulering van een huisbezoek (niet CRM-door-ons).
 */
export function latestKlantAnnuleringAfspraak(
  afspraken: Afspraak[],
  leadId: string
): Afspraak | null {
  const list = afspraken
    .filter(
      (a) =>
        a.lead_id === leadId &&
        a.status === "geannuleerd" &&
        afspraakBlokkeertAgenda(a.soort) &&
        isKlantAnnuleringAfspraak(a) &&
        !isPrioOmplannenAfspraak(a)
    )
    .sort(
      (a, b) =>
        new Date(b.updated_at || b.start_at).getTime() -
        new Date(a.updated_at || a.start_at).getTime()
    );
  return list[0] || null;
}

/**
 * Moment waarop de klant annuleerde (updated_at van klant-cancel).
 * CRM-annuleringen tellen hier niet mee.
 */
export function annuleringMomentMs(
  afspraken: Afspraak[],
  leadId: string
): number {
  const latest = latestKlantAnnuleringAfspraak(afspraken, leadId);
  if (!latest) return 0;
  const raw = latest.updated_at || latest.start_at;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Annuleringen-bak: alleen als de *klant* het huisbezoek afzegde,
 * en er is daarna geen nieuw huisbezoek ingepland.
 * Zelfde belplafond als normale bak: max 3 pogingen totaal, 1× per dag.
 */
export function inAnnuleringBelQueue(
  lead: Lead,
  afspraken: Afspraak[],
  appointmentLeadIds?: Set<string>
): boolean {
  if (isSollicitatieLead(lead)) return false;
  if (!lead.telefoon?.trim()) return false;
  if (BEL_BLOKKEER_STATUS.has(lead.status)) return false;
  if (lead.status === "deur_niet_open") return false;
  if (appointmentLeadIds?.has(lead.id)) return false;
  if (belpogingenOf(lead) >= MAX_BELPOGINGEN) return false;
  if (belpogingenVandaagOf(lead) >= MAX_BELPOGINGEN_PER_DAG) return false;
  if (inBelCooldown(lead)) return false;

  if (inPrioOmplannenBelQueue(lead, afspraken, appointmentLeadIds)) {
    return false;
  }

  const latest = latestKlantAnnuleringAfspraak(afspraken, lead.id);
  if (!latest) return false;
  if (heeftVervangendHuisbezoek(afspraken, latest)) return false;
  return true;
}

export function latestPrioOmplannenAfspraak(
  afspraken: Afspraak[],
  leadId: string
): Afspraak | null {
  const list = afspraken
    .filter(
      (a) =>
        a.lead_id === leadId &&
        a.status === "geannuleerd" &&
        afspraakBlokkeertAgenda(a.soort) &&
        isPrioOmplannenAfspraak(a)
    )
    .sort(
      (a, b) =>
        new Date(b.updated_at || b.start_at).getTime() -
        new Date(a.updated_at || a.start_at).getTime()
    );
  return list[0] || null;
}

export function prioOmplannenMomentMs(
  afspraken: Afspraak[],
  leadId: string
): number {
  const latest = latestPrioOmplannenAfspraak(afspraken, leadId);
  if (!latest) return 0;
  const ms = new Date(latest.updated_at || latest.start_at).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

/** PRIO-bak: CRM-annulering met code prio_omplannen, nog geen nieuw huisbezoek. */
export function inPrioOmplannenBelQueue(
  lead: Lead,
  afspraken: Afspraak[],
  appointmentLeadIds?: Set<string>
): boolean {
  if (isSollicitatieLead(lead)) return false;
  if (!lead.telefoon?.trim()) return false;
  if (BEL_BLOKKEER_STATUS.has(lead.status)) return false;
  if (lead.status === "deur_niet_open") return false;
  if (appointmentLeadIds?.has(lead.id)) return false;
  if (belpogingenOf(lead) >= MAX_BELPOGINGEN) return false;
  if (belpogingenVandaagOf(lead) >= MAX_BELPOGINGEN_PER_DAG) return false;
  if (inBelCooldown(lead)) return false;

  const latest = latestPrioOmplannenAfspraak(afspraken, lead.id);
  if (!latest) return false;
  if (heeftVervangendHuisbezoek(afspraken, latest)) return false;
  return true;
}

export function sortPrioOmplannenBelQueue(
  leads: Lead[],
  afspraken: Afspraak[]
): Lead[] {
  return [...leads].sort((a, b) => {
    const aMs = prioOmplannenMomentMs(afspraken, a.id);
    const bMs = prioOmplannenMomentMs(afspraken, b.id);
    if (aMs !== bMs) return bMs - aMs;
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });
}

/**
 * Annuleringen: recentste *klant*-annulering eerst.
 * Na 1× bellen/afboeken valt de lead er vandaag uit → volgende nieuwste komt vooraan.
 */
export function sortAnnuleringBelQueue(
  leads: Lead[],
  afspraken: Afspraak[]
): Lead[] {
  return [...leads].sort((a, b) => {
    const aMs = annuleringMomentMs(afspraken, a.id);
    const bMs = annuleringMomentMs(afspraken, b.id);
    if (aMs !== bMs) return bMs - aMs;

    const aToday = belpogingenVandaagOf(a);
    const bToday = belpogingenVandaagOf(b);
    if (aToday !== bToday) return aToday - bToday;

    const aPog = belpogingenOf(a);
    const bPog = belpogingenOf(b);
    if (aPog !== bPog) return aPog - bPog;

    return (
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  });
}

/**
 * @deprecated Gebruik `inAnnuleringBelQueue`. De beller-filter is vervallen:
 * de bak is de gedeelde herplan-wachtrij.
 */
export function inAnnuleringQueueForBeller(
  lead: Lead,
  afspraken: Afspraak[],
  _bellerId: string,
  appointmentLeadIds?: Set<string>
): boolean {
  return inAnnuleringBelQueue(lead, afspraken, appointmentLeadIds);
}

/** Normale/provincie-bak: herplan-statussen eruit (die gaan via Annuleringen). */
export function inNormaleBelQueue(
  lead: Lead,
  appointmentLeadIds?: Set<string>
): boolean {
  if (isHerplanBelLead(lead)) return false;
  return inBelQueue(lead, appointmentLeadIds);
}

/**
 * Lead hoort bij terugbel-flow (niet voor bak Nieuwe bellers):
 * openstaande terugbel-afspraak en/of terugbellen-flag.
 */
export function isOpenTerugbelLead(
  lead: Pick<Lead, "id" | "terugbellen">,
  afspraken?: Afspraak[]
): boolean {
  if (lead.terugbellen) return true;
  if (afspraken && activeBelAfspraak(afspraken, lead.id)) return true;
  return false;
}

/**
 * Lead heeft ooit een (warme) terugbel-afspraak gehad — ook voltooid/geannuleerd.
 * Bak Nieuwe bellers moet koude leads houden, geen terugbel-cyclus.
 */
export function hasHadTerugbelAfspraak(
  leadId: string,
  afspraken: Afspraak[]
): boolean {
  return afspraken.some(
    (a) => a.lead_id === leadId && isTerugbelSoort(a.soort)
  );
}

/** Nieuwe-bellersbak: geen open terugbel én geen terugbel-historie. */
export function isLaagstePrioBelLead(
  lead: Pick<Lead, "id" | "terugbellen" | "terugbel_notitie">,
  afspraken: Afspraak[]
): boolean {
  if (isOpenTerugbelLead(lead, afspraken)) return false;
  if ((lead.terugbel_notitie || "").trim()) return false;
  if (hasHadTerugbelAfspraak(lead.id, afspraken)) return false;
  return true;
}

export function inBelQueue(
  lead: Lead,
  appointmentLeadIds?: Set<string>,
  /**
   * @deprecated Genegeerd. Herplan-statussen (`afspraak_afgezegd_klant` /
   * `deur_niet_open`) zitten in de bellijst (appointment setter), niet meer
   * als backoffice-Actie.
   */
  _cancelledAppointmentLeadIds?: Set<string>
): boolean {
  if (isSollicitatieLead(lead)) return false;
  if (!lead.telefoon?.trim()) return false;
  if (BEL_BLOKKEER_STATUS.has(lead.status)) return false;
  if (appointmentLeadIds?.has(lead.id)) return false;

  if (!QUEUE_STATUSES.includes(lead.status)) return false;
  if (lead.status === "na_afspraak") return false;
  if (lead.status === "afspraak") return false;
  if (lead.status === "vervolg_fysiek" || lead.status === "vervolg_tel") {
    return false;
  }
  if (belpogingenOf(lead) >= MAX_BELPOGINGEN) return false;
  if (belpogingenVandaagOf(lead) >= MAX_BELPOGINGEN_PER_DAG) return false;
  if (inBelCooldown(lead)) return false;
  return true;
}

export function isHerplanBelLead(lead: Pick<Lead, "status">): boolean {
  return HERPLAN_BEL_STATUSES.has(lead.status as LeadStatus);
}

/** Kalenderdagen sinds aanmaak, Amsterdam. 0 = vandaag. */
export function belLeadLeeftijdDagen(
  createdAt: string,
  now = new Date()
): number {
  const created = amsterdamDayKey(createdAt);
  const today = amsterdamDayKey(now);
  const [cy, cm, cd] = created.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  const ms = Date.UTC(ty, tm - 1, td) - Date.UTC(cy, cm - 1, cd);
  return Math.round(ms / 86_400_000);
}

/**
 * Vooraan de belbak: ≤ 10 dagen oud én nog geen 3 pogingen.
 * Binnen die laag wint de nieuwste aanmelding. Een gemiste oproep
 * zakt niet naar de oude voorraad, maar een latere aanmelding gaat er wel voor.
 */
export function isVersBelLead(
  lead: Pick<Lead, "created_at" | "belpogingen">,
  now = new Date()
): boolean {
  if (!lead.created_at) return false;
  if (belpogingenOf(lead) > VERS_BEL_MAX_POGINGEN) return false;
  const age = belLeadLeeftijdDagen(lead.created_at, now);
  return age >= 0 && age <= VERS_BEL_DAGEN;
}

/** Positieve mailintent (AI) → boven verse leads in claim-next / BelPanel. */
export function isMailPositiefBelLead(
  lead: Pick<Lead, "mail_positief_at">
): boolean {
  return Boolean(lead.mail_positief_at);
}

export function sortBelQueue(leads: Lead[], now = new Date()): Lead[] {
  return [...leads].sort((a, b) => {
    // 0) Positieve e-mailintent — altijd eerst
    const aMail = isMailPositiefBelLead(a) ? 1 : 0;
    const bMail = isMailPositiefBelLead(b) ? 1 : 0;
    if (aMail !== bMail) return bMail - aMail;
    if (aMail && bMail) {
      const aAt = new Date(a.mail_positief_at || 0).getTime();
      const bAt = new Date(b.mail_positief_at || 0).getTime();
      if (aAt !== bAt) return bAt - aAt;
    }

    const aVers = isVersBelLead(a, now) ? 1 : 0;
    const bVers = isVersBelLead(b, now) ? 1 : 0;
    if (aVers !== bVers) return bVers - aVers;

    if (aVers && bVers) {
      return (
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    }

    const aHerplan = isHerplanBelLead(a) ? 1 : 0;
    const bHerplan = isHerplanBelLead(b) ? 1 : 0;
    if (aHerplan !== bHerplan) return bHerplan - aHerplan;

    const aToday = belpogingenVandaagOf(a);
    const bToday = belpogingenVandaagOf(b);
    if (aToday !== bToday) return aToday - bToday;

    const aUncalled = a.laatst_gebeld_at ? 0 : 1;
    const bUncalled = b.laatst_gebeld_at ? 0 : 1;
    if (aUncalled !== bUncalled) return bUncalled - aUncalled;

    if (!a.laatst_gebeld_at && !b.laatst_gebeld_at) {
      return (
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    }

    const aCalled = new Date(a.laatst_gebeld_at || 0).getTime();
    const bCalled = new Date(b.laatst_gebeld_at || 0).getTime();
    if (aCalled !== bCalled) return aCalled - bCalled;

    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });
}

/** Omgekeerde normale belvolgorde: laagste prio / oudste eerst (bak nieuwe bellers). */
export function sortBelQueueLaagstePrio(
  leads: Lead[],
  now = new Date()
): Lead[] {
  return sortBelQueue(leads, now).reverse();
}

export function isNlProvincie(v: unknown): v is NlProvincie {
  return (
    typeof v === "string" &&
    (NL_PROVINCIES as readonly string[]).includes(v)
  );
}

/** Postcode uit leadvelden (postcode, anders uit plaats/straat). */
export function leadPostcodeDigits(
  lead: Pick<Lead, "postcode" | "plaats" | "straat">
): string | null {
  const direct = (lead.postcode || "").trim();
  if (direct) {
    const m = direct.replace(/[^0-9A-Za-z]/g, "").match(/(\d{4})/);
    if (m) return m[1];
  }
  for (const raw of [lead.plaats, lead.straat]) {
    const t = (raw || "").trim();
    if (!t) continue;
    const m = t.match(/\b(\d{4})\s*[A-Za-z]{0,2}\b/);
    if (m) return m[1];
  }
  return null;
}

/** Lead hoort bij de gekozen provincie-belbak (via postcode). */
export function leadInProvincie(
  lead: Pick<Lead, "postcode" | "plaats" | "straat">,
  provincie: string | null | undefined
): boolean {
  // Geen filter → alles mag
  if (!provincie) return true;
  // Ongeldige provincie → niets matchen (nooit per ongeluk heel NL)
  if (!isNlProvincie(provincie)) return false;
  const pc = leadPostcodeDigits(lead);
  if (!pc) return false;
  return normalizeProvincieLabel(provincieVanPostcode(pc)) === provincie;
}

export function telHref(telefoon: string): string {
  const compact = telefoon.replace(/[^\d+]/g, "");
  return `tel:${compact}`;
}
