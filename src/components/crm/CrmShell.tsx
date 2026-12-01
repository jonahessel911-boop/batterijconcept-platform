"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type {
  Adviseur,
  Afspraak,
  CrmTab,
  Factuur,
  Lead,
  LeadStatus,
  Offerte,
  Project,
} from "@/types/database";
import { getSupabaseBrowser, hasSupabaseConfig } from "@/lib/supabase";
import { findAdminAdviseurId } from "@/lib/admin-adviseur";
import { errMessage } from "@/lib/errors";
import { CrmHeader } from "./CrmHeader";
import { CrmSidebar } from "./CrmSidebar";
import { rememberCrmReturnUrl } from "./DetailChrome";
import {
  hasCrmBootstrapCache,
  readCrmBootstrapCache,
  readCrmSessionCache,
  writeCrmBootstrapCache,
  writeCrmSessionCache,
  clearCrmShellCache,
  CRM_RELOAD_EVENT,
} from "@/lib/crm-shell-cache";
import { LeadsTable } from "./LeadsTable";
import { SalesReferralActies } from "./SalesReferralActies";
import { OffertesTable, type HoldSalesOfferteInfo } from "./OffertesTable";
import { BackofficePanel } from "./BackofficePanel";
import { useBoViewStore, setBoViewStore } from "@/lib/bo-view-store";
import { FacturenTable } from "./FacturenTable";
import { AdviseurFacturenPanel } from "./AdviseurFacturenPanel";
import { PartnersPanel } from "./PartnersPanel";
import { PurchasingPanel } from "./PurchasingPanel";
import { EyePanel } from "./EyePanel";
import { RapportagePanel } from "./RapportagePanel";
import { VoiceAiPanel } from "./VoiceAiPanel";
import { AgendaPanel } from "./AgendaV2Panel";
import { PartnerAgendaPanel } from "./PartnerAgendaPanel";
import { BelPanel } from "./BelPanel";
import { RecruitmentPanel } from "./RecruitmentPanel";
import { InkomendPanel } from "./InkomendPanel";
import { InboxPanel } from "./InboxPanel";
import { LeadToevoegenModal } from "./LeadToevoegenModal";
import { CallPopupHost } from "./CallPopupHost";
import { LEAD_STATUSES, leadStatusLabel } from "@/lib/labels";
import {
  MAX_BELPOGINGEN,
  belpogingenOf,
  definitiefGeenContactDbHint,
  buildGeenContactOutcomePatch,
  inBelQueue,
  isTerugbelDue,
  isTerugbelForViewer,
} from "@/lib/bel-queue";
import {
  belUitkomstEventPayload,
  isBelTabAfboekStatus,
} from "@/lib/bel-uitkomst-log";
import { normalizeAfspraakSoort } from "@/lib/afspraak-soort";
import { appendLeadNotitie } from "@/lib/lead-notitie";
import {
  actiesVoorActiesTab,
  openBackofficeActies,
} from "@/lib/backoffice-acties";
import {
  agendaIsInstallatie,
  alleenEigenLeads,
  isBellerRol,
  isVoorkeursgebiedBeheerder,
  magBekijkAls,
  magTab,
  normalizeRol,
  tabsVoorRol,
  telefoonMatch,
  type GebruikerRol,
} from "@/lib/rollen";
import { InstellingenPanel } from "./InstellingenPanel";
import {
  isSimonAgendaVerborgenAdviseur,
  isSimonBeller,
} from "@/lib/ops-namen";
import { CRM_TABS } from "./TabNav";
import { PlanningAgenda } from "@/components/planning/PlanningAgenda";
import { NettoBoord } from "./NettoBoord";
import { SalesLeaderboardPanel } from "./SalesLeaderboardPanel";
import { MaandLeaderboardPanel } from "./MaandLeaderboardPanel";
import { AdminTakenPanel } from "./AdminTakenPanel";
import { TodayPanel } from "./TodayPanel";
import { WeekmeetingPanel } from "./WeekmeetingPanel";
import { AdviseursKaartPanel } from "./AdviseursKaartPanel";
import { AdviseursContactLijst } from "./AdviseursContactLijst";
import { AdviseurInstellingenPanel } from "./AdviseurInstellingenPanel";
import { magTodayDashboard } from "@/lib/admin-adviseur";
import { SalesCockpitPanel } from "./SalesCockpitPanel";
import { UitbetalingenOverzichtPanel } from "./UitbetalingenOverzichtPanel";

const VALID_TABS: CrmTab[] = [
  "today",
  "taken",
  "weekmeeting",
  "leads",
  "bellen",
  "agenda",
  "offertes",
  "netto",
  "leaderboard",
  "instroom",
  "projecten",
  "facturen",
  "uitbetalingen",
  "creditfacturen",
  "inkomend",
  "inbox",
  "purchasing",
  "eye",
  "sales_cockpit",
  "finance",
  "facturen_mailbox",
  "rapportage",
  "performance",
  "stuur",
  "ai",
  "voice_ai",
  "adviseurs",
  "partners",
  "instellingen",
];

const ADVISEUR_FILTER_KEY = "bc_adviseur_filter_v3";

function parseTab(value: string | null): CrmTab {
  // Oude URL-tab → Partners (creditfacturen zitten daar nu)
  if (value === "creditfacturen") return "partners";
  // Inkomend-mailfacturen-tab uit menu gehaald
  if (value === "inkomend") return "facturen";
  // Service / AI zitten onder Backoffice
  if (value === "service" || value === "ai") return "projecten";
  // Sales Manager zit onder Rapportage › Sales
  if (value === "sales_manager") return "rapportage";
  // Admin-tab verwijderd
  if (value === "admin") return "rapportage";
  if (value && VALID_TABS.includes(value as CrmTab)) return value as CrmTab;
  return "leads";
}

function parseLeadStatus(value: string | null): LeadStatus | "" {
  if (value && LEAD_STATUSES.includes(value as LeadStatus)) {
    return value as LeadStatus;
  }
  return "";
}

export function CrmShell() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchKey = searchParams.toString();
  const urlTab = parseTab(searchParams.get("tab"));
  const salesCockpitFullscreen =
    urlTab === "sales_cockpit" && searchParams.get("fs") === "1";
  const salesCockpitLiveWall =
    urlTab === "sales_cockpit" && searchParams.get("overview") === "live";
  const [tab, setTab] = useState<CrmTab>(urlTab);
  const [boView] = useBoViewStore();

  useEffect(() => {
    setTab(urlTab);
  }, [urlTab]);

  useEffect(() => {
    // Oude losse Service-tab → Backoffice › Service
    if (searchParams.get("tab") === "service") {
      setBoViewStore("service");
    }
  }, [searchKey, router]);

  useEffect(() => {
    rememberCrmReturnUrl();
  }, [tab, searchKey]);

  useEffect(() => {
    const pageNames: Partial<Record<CrmTab, string>> = {
      today: "Today",
      taken: "Agenda",
      weekmeeting: "Weekmeeting",
      leads: "Leads",
      bellen: "Bellen",
      agenda: "Agenda",
      offertes: "Offertes",
      netto: "Netto-boord",
      leaderboard: "Leaderboard",
      instroom: "Recruitment",
      projecten: "Backoffice",
      facturen: "Facturen",
      uitbetalingen: "Uitbetalingen",
      creditfacturen: "Creditfacturen",
      inkomend: "Inkomend",
      inbox: "Inbox",
      purchasing: "Purchasing",
      eye: "Eye",
      sales_cockpit: "Salescockpit",
      rapportage: "Rapportage",
      admin: "Admin",
      ai: "AI",
      voice_ai: "Voice AI",
      adviseurs: "Adviseurs",
      partners: "Business",
      instellingen: "Instellingen",
    };
    const name = pageNames[tab] || "CRM";
    document.title = `${name} · Batterijconcept CRM`;
    return () => {
      document.title = "Batterijconcept CRM";
    };
  }, [tab]);

  const statusFilter = parseLeadStatus(searchParams.get("status"));
  // Eerste render moet gelijk zijn aan de server. sessionStorage/localStorage
  // pas ná hydrate, anders gooit React de boom weg en blijft o.a. de
  // maandleaderboard op "Laden…" staan.
  const [leads, setLeads] = useState<Lead[]>([]);
  const [afspraken, setAfspraken] = useState<Afspraak[]>([]);
  const [offertes, setOffertes] = useState<Offerte[]>([]);
  const [projecten, setProjecten] = useState<Project[]>([]);
  const [facturen, setFacturen] = useState<Factuur[]>([]);
  const [instroomCount, setInstroomCount] = useState(0);
  const [adviseurs, setAdviseurs] = useState<Adviseur[]>([]);
  const [adviseurFilter, setAdviseurFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [addLeadOpen, setAddLeadOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false);
  const [adviseurFacturenPending, setAdviseurFacturenPending] = useState(0);
  const [inboxUnread, setInboxUnread] = useState(0);
  const [sessionUser, setSessionUser] = useState<{
    id: string;
    naam: string;
    email: string;
    rol: GebruikerRol;
    actief?: boolean;
    geblokkeerd?: boolean;
  } | null>(null);
  const [sessionReady, setSessionReady] = useState(false);

  useLayoutEffect(() => {
    const session = readCrmSessionCache();
    if (session) {
      setSessionUser(session);
      setSessionReady(true);
    }
    const boot = readCrmBootstrapCache();
    if (boot) {
      setLeads(boot.leads ?? []);
      setAfspraken(boot.afspraken ?? []);
      setOffertes(boot.offertes ?? []);
      setProjecten(boot.projecten ?? []);
      setFacturen(boot.facturen ?? []);
      setInstroomCount(boot.instroomCount ?? 0);
      setAdviseurs(boot.adviseurs ?? []);
      setLoading(false);
    }
    try {
      const filter = localStorage.getItem(ADVISEUR_FILTER_KEY) || "";
      if (filter) setAdviseurFilter(filter);
      if (localStorage.getItem("bc_crm_sidebar_rail_v1") === "1") {
        setSidebarCollapsed(true);
      }
    } catch {
      /* ignore */
    }
  }, []);
  const [impersonator, setImpersonator] = useState<{
    id: string;
    naam: string;
  } | null>(null);
  const [geblokkeerd, setGeblokkeerd] = useState(false);
  const [impersonateBusy, setImpersonateBusy] = useState(false);
  const orphanBackfillDone = useRef(false);

  // Nooit "admin" als fallback — tot sessie bekend is: geen tabs tonen
  const userRol: GebruikerRol | null = sessionUser
    ? normalizeRol(sessionUser.rol)
    : null;
  const visibleTabIds = userRol
    ? tabsVoorRol(userRol, { email: sessionUser?.email })
    : [];
  const visibleTabs = CRM_TABS.filter((t) => visibleTabIds.includes(t.id));

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(async () => {
      try {
        const res = await fetch("/api/auth/login");
        if (!res.ok) {
          if (!cancelled) setSessionReady(true);
          return;
        }
        const data = await res.json();
        if (!cancelled && data.adviseur) {
          const blocked = data.adviseur.geblokkeerd === true;
          const next = {
            id: data.adviseur.id,
            naam: data.adviseur.naam,
            email: (data.adviseur.email || "").trim(),
            rol: normalizeRol(data.adviseur.rol),
            actief: data.adviseur.actief !== false,
            geblokkeerd: blocked,
          };
          setSessionUser(next);
          writeCrmSessionCache(next);
          setGeblokkeerd(blocked);
          setImpersonator(
            data.impersonating
              ? {
                  id: data.impersonating.id as string,
                  naam: (data.impersonating.naam as string) || "Admin",
                }
              : null
          );
        }
      } catch {
        /* ignore */
      } finally {
        if (!cancelled) setSessionReady(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!userRol || !magTab(userRol, "inbox", { email: sessionUser?.email })) {
      setInboxUnread(0);
      return;
    }
    let cancelled = false;
    const load = () => {
      void fetch("/api/inbox?unread_only=1")
        .then((r) => r.json())
        .then((data) => {
          if (cancelled) return;
          if (typeof data.unread_count === "number") {
            setInboxUnread(data.unread_count);
          }
        })
        .catch(() => {
          if (!cancelled) setInboxUnread(0);
        });
    };
    load();
    const t = window.setInterval(load, 45_000);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      window.clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [userRol, sessionUser?.email]);

  // Adviseur: badge op Facturen met openstaande goedkeuringen
  useEffect(() => {
    if (userRol !== "adviseur") {
      setAdviseurFacturenPending(0);
      return;
    }
    let cancelled = false;
    void fetch("/api/adviseurs/creditfacturen/mijn")
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        const list = (data.facturen || []) as { status?: string }[];
        setAdviseurFacturenPending(
          list.filter((f) => f.status === "verzonden").length
        );
      })
      .catch(() => {
        if (!cancelled) setAdviseurFacturenPending(0);
      });
    return () => {
      cancelled = true;
    };
  }, [userRol]);

  // Rol: ongeldige tab → eerste toegestane tab
  useEffect(() => {
    if (!sessionUser || !userRol) return;
    if (magTab(userRol, tab, { email: sessionUser.email })) return;
    const first = visibleTabIds[0];
    if (!first) return;
    const params = new URLSearchParams(searchParams.toString());
    if (first === "leads") params.delete("tab");
    else params.set("tab", first);
    const qs = params.toString();
    const nextUrl = qs ? `/?${qs}` : "/";
    if (`/?${searchKey}` === nextUrl || (searchKey === "" && nextUrl === "/")) {
      return;
    }
    router.replace(nextUrl, { scroll: false });
  }, [sessionUser, userRol, tab, visibleTabIds, searchKey, router]);

  // Ongkoppelde leads eenmalig → Admin
  useEffect(() => {
    if (orphanBackfillDone.current) return;
    if (adviseurs.length === 0 || leads.length === 0) return;
    const adminId = findAdminAdviseurId(adviseurs);
    if (!adminId) return;
    const orphanIds = leads.filter((l) => !l.adviseur_id).map((l) => l.id);
    if (orphanIds.length === 0) {
      orphanBackfillDone.current = true;
      return;
    }

    orphanBackfillDone.current = true;
    const admin = adviseurs.find((a) => a.id === adminId);
    setLeads((prev) =>
      prev.map((l) =>
        l.adviseur_id
          ? l
          : {
              ...l,
              adviseur_id: adminId,
              adviseurs: admin
                ? { id: admin.id, naam: admin.naam }
                : l.adviseurs,
            }
      )
    );

    void (async () => {
      try {
        const sb = getSupabaseBrowser();
        await sb
          .from("leads")
          .update({ adviseur_id: adminId })
          .in("id", orphanIds);
      } catch {
        orphanBackfillDone.current = false;
      }
    })();
  }, [adviseurs, leads]);

  function changeAdviseurFilter(id: string) {
    setAdviseurFilter(id);
    try {
      if (id) localStorage.setItem(ADVISEUR_FILTER_KEY, id);
      else localStorage.removeItem(ADVISEUR_FILTER_KEY);
    } catch {
      /* ignore */
    }
  }

  // Adviseur: altijd eigen leads
  useEffect(() => {
    if (!sessionUser || !userRol || !alleenEigenLeads(userRol)) return;
    if (adviseurFilter === sessionUser.id) return;
    changeAdviseurFilter(sessionUser.id);
  }, [sessionUser, userRol, adviseurFilter]);

  // Geen “Bekijk als” (backoffice/beller/…): sticky localStorage-filter wissen.
  // Anders blijft alles leeg zonder UI om te resetten (zoals bij Tarik).
  useEffect(() => {
    if (!userRol) return;
    if (alleenEigenLeads(userRol)) return;
    if (magBekijkAls(userRol)) {
      if (!adviseurFilter) return;
      if (adviseurs.length === 0) return;
      if (!adviseurs.some((a) => a.id === adviseurFilter)) {
        changeAdviseurFilter("");
      }
      return;
    }
    if (adviseurFilter) changeAdviseurFilter("");
  }, [sessionUser, userRol, adviseurFilter, adviseurs]);

  function changeTab(next: CrmTab) {
    if (
      userRol &&
      !magTab(userRol, next, { email: sessionUser?.email })
    ) {
      return;
    }
    setTab(next);
    const params = new URLSearchParams(searchParams.toString());
    // Altijd expliciet tab zetten. Voor adviseurs is home = leaderboard;
    // tab wissen bij "leads" stuurde ze meteen weer terug naar de leaderboard.
    params.set("tab", next);
    if (next !== "projecten") params.delete("bo");
    const qs = params.toString();
    router.push(qs ? `/?${qs}` : "/", { scroll: false });
  }

  // Admin (jona@): start op Today; overige admins op Taken
  useEffect(() => {
    if (!sessionReady || userRol !== "admin") return;
    if (searchParams.get("tab")) return;
    if (searchParams.get("status")) return;
    if (searchParams.get("bo")) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set(
      "tab",
      magTodayDashboard(sessionUser?.email, sessionUser?.rol)
        ? "today"
        : "taken"
    );
    router.replace(`/?${params.toString()}`, { scroll: false });
  }, [sessionReady, userRol, sessionUser?.email, searchKey, router]);

  // Adviseur: start op maandleaderboard; inactief → agenda (afblokken)
  useEffect(() => {
    if (!sessionReady || userRol !== "adviseur") return;
    if (searchParams.get("tab")) return;
    if (searchParams.get("status")) return;
    if (searchParams.get("bo")) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set(
      "tab",
      sessionUser?.actief === false ? "agenda" : "leaderboard"
    );
    router.replace(`/?${params.toString()}`, { scroll: false });
  }, [sessionReady, userRol, sessionUser?.actief, searchKey, router]);

  function changeStatusFilter(next: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (!next) params.delete("status");
    else params.set("status", next);
    // Filter hoort bij leads — tab expliciet houden (adviseur-home ≠ leads)
    params.set("tab", "leads");
    const qs = params.toString();
    router.replace(qs ? `/?${qs}` : "/", { scroll: false });
  }

  const loadAdviseurs = useCallback(async () => {
    try {
      // Incl. inactief: agenda/afblokken; bel-systeem filtert zelf op actief.
      const res = await fetch("/api/adviseurs?include_inactive=1");
      const data = (await res.json().catch(() => ({}))) as {
        adviseurs?: Adviseur[];
      };
      if (res.ok) setAdviseurs(data.adviseurs || []);
    } catch {
      /* ignore */
    }
  }, []);

  const load = useCallback(async () => {
    if (!hasSupabaseConfig()) {
      setError("Koppel Supabase via .env.local om data te laden.");
      setLoading(false);
      return;
    }
    const hadCache = hasCrmBootstrapCache();
    if (!hadCache) setLoading(true);
    setError(null);
    try {
      // Primair: bootstrap + adviseurs parallel (zelfde einddata, kortere wait)
      const [boot, advRes] = await Promise.all([
        fetch("/api/crm/bootstrap", { cache: "no-store" }),
        fetch("/api/adviseurs?include_inactive=1", { cache: "no-store" }),
      ]);
      const bootData = await boot.json().catch(() => ({}));
      if (boot.ok) {
        const nextLeads = (bootData.leads as Lead[]) || [];
        const nextAfspraken = (bootData.afspraken as Afspraak[]) || [];
        const nextOffertes = (bootData.offertes as Offerte[]) || [];
        const nextProjecten = (bootData.projecten as Project[]) || [];
        const nextFacturen = (bootData.facturen as Factuur[]) || [];
        const nextInstroom = bootData.instroomCount || 0;
        setLeads(nextLeads);
        setAfspraken(nextAfspraken);
        setOffertes(nextOffertes);
        setProjecten(nextProjecten);
        setFacturen(nextFacturen);
        setInstroomCount(nextInstroom);
        let nextAdviseurs: Adviseur[] = [];
        const advData = await advRes.json().catch(() => ({}));
        if (advRes.ok) {
          nextAdviseurs = (advData.adviseurs as Adviseur[]) || [];
          setAdviseurs(nextAdviseurs);
        }
        // Nooit een volle cache overschrijven met totaal lege data
        const hasData =
          nextLeads.length +
            nextProjecten.length +
            nextFacturen.length +
            nextOffertes.length >
          0;
        if (hasData || !hasCrmBootstrapCache()) {
          writeCrmBootstrapCache({
            leads: nextLeads,
            afspraken: nextAfspraken,
            offertes: nextOffertes,
            projecten: nextProjecten,
            facturen: nextFacturen,
            instroomCount: nextInstroom,
            adviseurs: nextAdviseurs,
          });
        }
        return;
      }

      // Bootstrap mislukt (401/500): geen stille lege anon-fallback als we cache hebben
      if (hasCrmBootstrapCache()) {
        setError(
          (bootData as { error?: string }).error ||
            "Kon data niet vernieuwen — toon cache. Vernieuw of log opnieuw in."
        );
        return;
      }

      // Fallback: browser-client (anon)
      const sb = getSupabaseBrowser();
      const [l, a, o, p, f, sCount] = await Promise.all([
        sb.from("leads").select("*").order("created_at", { ascending: false }),
        sb
          .from("afspraken")
          .select(
            "id, start_at, end_at, status, adviseur_id, lead_id, soort, notities, created_at, updated_at, ingepland_door_id, annulering_code, herpland_van_afspraak_id, adviseurs!adviseur_id(naam, email)"
          )
          .order("start_at", { ascending: true }),
        sb
          .from("offertes")
          .select(
            "*, leads(naam, email, lead_number, postcode, huisnummer, plaats, adviseur_id), installatie_partners(id, naam)"
          )
          .order("created_at", { ascending: false }),
        sb
          .from("projecten")
          .select(
            "*, leads(naam, email, telefoon, lead_number, postcode, huisnummer, toevoeging, straat, plaats, status, adviseur_id, adviseurs!adviseur_id(id, naam)), installatie_partners(id, naam), verantwoordelijke:adviseurs!verantwoordelijke_id(id, naam, email), offertes(id, offerte_nummer, financiering_voorbehoud, aanbetaling_te_innen_inc, subtotaal_ex_btw, btw_bedrag, totaal_inc_btw, ondertekend_op)"
          )
          .order("created_at", { ascending: false }),
        sb
          .from("facturen")
          .select(
            "*, leads(naam, email, telefoon, lead_number), offertes(id, offerte_nummer)"
          )
          .order("created_at", { ascending: false }),
        sb.from("sollicitaties").select("id", { count: "exact", head: true }),
      ]);

      const firstErr = l.error || a.error || o.error || p.error || f.error;
      if (firstErr) throw firstErr;

      const nextLeads = (l.data as Lead[]) || [];
      const nextAfspraken = (a.data as unknown as Afspraak[]) || [];
      const nextOffertes = (o.data as Offerte[]) || [];
      const nextProjecten = (p.data as Project[]) || [];
      const nextFacturen = (f.data as Factuur[]) || [];
      const nextInstroom = sCount.count || 0;
      setLeads(nextLeads);
      setAfspraken(nextAfspraken);
      setOffertes(nextOffertes);
      setProjecten(nextProjecten);
      setFacturen(nextFacturen);
      setInstroomCount(nextInstroom);
      // Adviseurs parallel met anon-fallback (zelfde data)
      let nextAdviseurs: Adviseur[] = [];
      if (advRes.ok) {
        const advData = await advRes.json().catch(() => ({}));
        nextAdviseurs = (advData.adviseurs as Adviseur[]) || [];
        setAdviseurs(nextAdviseurs);
      } else {
        const advFallback = await fetch("/api/adviseurs?include_inactive=1");
        const advData = await advFallback.json().catch(() => ({}));
        if (advFallback.ok) {
          nextAdviseurs = (advData.adviseurs as Adviseur[]) || [];
          setAdviseurs(nextAdviseurs);
        }
      }
      writeCrmBootstrapCache({
        leads: nextLeads,
        afspraken: nextAfspraken,
        offertes: nextOffertes,
        projecten: nextProjecten,
        facturen: nextFacturen,
        instroomCount: nextInstroom,
        adviseurs: nextAdviseurs,
      });
    } catch (e) {
      setError(errMessage(e, "Kon data niet laden"));
    } finally {
      setLoading(false);
    }
  }, [loadAdviseurs]);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      void load();
    });
    return () => cancelAnimationFrame(id);
  }, [load]);

  useEffect(() => {
    const onReload = () => {
      void load();
    };
    window.addEventListener(CRM_RELOAD_EVENT, onReload);
    return () => window.removeEventListener(CRM_RELOAD_EVENT, onReload);
  }, [load]);

  const scopedLeads = useMemo(() => {
    // Tijdens sessie-load: geen lege lijst forceren (voorkomt leeg planbord/facturen)
    if (!userRol) return leads;
    // Adviseur: strikt alleen eigen leads
    if (alleenEigenLeads(userRol) && sessionUser?.id) {
      return leads.filter((l) => l.adviseur_id === sessionUser.id);
    }
    // Beller / backoffice: altijd teamdata (geen Bekijk-als-scope)
    if (isBellerRol(userRol) || userRol === "backoffice") {
      return leads;
    }
    // Alleen admin mag Bekijk-als filteren
    if (!magBekijkAls(userRol) || !adviseurFilter) return leads;
    const selected = adviseurs.find((a) => a.id === adviseurFilter);
    if (selected && isBellerRol(selected.rol)) {
      return leads.filter((l) => l.beller_id === adviseurFilter);
    }
    const adminId = findAdminAdviseurId(adviseurs);
    // Admin-view: ook nog niet gekoppelde leads (tot backfill klaar is)
    if (adminId && adviseurFilter === adminId) {
      return leads.filter(
        (l) => l.adviseur_id === adviseurFilter || !l.adviseur_id
      );
    }
    return leads.filter((l) => l.adviseur_id === adviseurFilter);
  }, [leads, adviseurFilter, adviseurs, userRol, sessionUser]);

  /**
   * Bellijst: gedeelde team-queue voor admin én beller.
   * Soft claim (BelPanel) voorkomt dat twee mensen dezelfde lead bellen.
   * “Bekijk als” mag de admin-bellijst niet leegtrekken.
   */
  const belLeads = useMemo(() => {
    if (!userRol) return [];
    if (alleenEigenLeads(userRol) && sessionUser?.id) {
      return leads.filter((l) => l.adviseur_id === sessionUser.id);
    }
    // Admin / beller / backoffice: volle bellijst
    return leads;
  }, [leads, userRol, sessionUser]);

  /** Simon (beller): alle planbare adviseurs, behalve Jan Pieter en Peter. */
  const simonAgendaVerborgenIds = useMemo(() => {
    if (!userRol || !sessionUser || !isBellerRol(userRol)) return undefined;
    if (!isSimonBeller(sessionUser)) return undefined;
    const ids = adviseurs
      .filter((a) => isSimonAgendaVerborgenAdviseur(a))
      .map((a) => a.id);
    return ids.length ? ids : undefined;
  }, [userRol, sessionUser, adviseurs]);

  const scopedLeadIds = useMemo(
    () => new Set(scopedLeads.map((l) => l.id)),
    [scopedLeads]
  );

  const filteredLeads = useMemo(() => {
    let list = scopedLeads;
    if (statusFilter) {
      list = list.filter((l) => l.status === statusFilter);
    }
    const q = search.trim().toLowerCase();
    if (!q) return list;

    const scored = list
      .map((l) => {
        let score = 0;
        if (telefoonMatch(l.telefoon, q)) {
          score += 100;
          const digits = q.replace(/\D/g, "");
          if (
            digits.length >= 3 &&
            (l.telefoon || "").replace(/\D/g, "").endsWith(digits)
          ) {
            score += 50;
          }
        }
        if (l.naam.toLowerCase().includes(q)) score += 40;
        if (l.lead_number.toLowerCase().includes(q)) score += 35;
        if (l.email?.toLowerCase().includes(q)) score += 25;
        if (l.postcode?.toLowerCase().includes(q)) score += 20;
        if (l.plaats?.toLowerCase().includes(q)) score += 15;
        if (l.utm_source?.toLowerCase().includes(q)) score += 5;
        if (l.lander?.toLowerCase().includes(q)) score += 5;
        if (l.campaign_name?.toLowerCase().includes(q)) score += 5;
        if (l.ad_name?.toLowerCase().includes(q)) score += 5;
        return { lead: l, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);
    return scored.map((x) => x.lead);
  }, [scopedLeads, search, statusFilter]);

  const scopedOffertes = useMemo(() => {
    if (!userRol) return offertes;
    const ownerMatch = (o: Offerte, ownerId: string) =>
      o.aangemaakt_door_id === ownerId ||
      scopedLeadIds.has(o.lead_id) ||
      o.leads?.adviseur_id === ownerId;
    // Adviseur: zelf gemaakt ÓF lead van jou (overzetten / collega schreef offerte).
    if (alleenEigenLeads(userRol) && sessionUser?.id) {
      return offertes.filter((o) => ownerMatch(o, sessionUser.id));
    }
    // Admin “Bekijk als”: door hen aangemaakt óf lead van hen
    if (magBekijkAls(userRol) && adviseurFilter) {
      return offertes.filter((o) => ownerMatch(o, adviseurFilter));
    }
    return offertes;
  }, [
    offertes,
    adviseurFilter,
    scopedLeadIds,
    userRol,
    sessionUser,
  ]);

  const offerteActieOpen = useMemo(() => {
    const m = new Map<string, boolean>();
    for (const o of offertes) {
      m.set(o.id, Boolean(o.actie_required));
    }
    return m;
  }, [offertes]);

  /** Offertes op HOLD SALES ACTIE — zichtbaar onder Offertes i.p.v. Projecten. */
  const holdSalesByOfferteId = useMemo(() => {
    const m = new Map<
      string,
      {
        projectId: string;
        notitie: string | null;
        projectNummer: string | null;
        klantNaam: string | null;
        adviseurId: string | null;
        adviseurNaam: string | null;
        deadlineAt: string | null;
      }
    >();
    for (const p of projecten) {
      if (p.status !== "hold_sales_actie" || !p.offerte_id) continue;
      const lead = p.leads as
        | {
            naam?: string | null;
            adviseur_id?: string | null;
            adviseurs?: { id?: string; naam?: string } | { id?: string; naam?: string }[] | null;
          }
        | null
        | undefined;
      const advRaw = lead?.adviseurs;
      const adv = Array.isArray(advRaw) ? advRaw[0] : advRaw;
      const adviseurId = lead?.adviseur_id || adv?.id || null;
      const adviseurNaam =
        adv?.naam ||
        (adviseurId
          ? adviseurs.find((a) => a.id === adviseurId)?.naam || null
          : null);
      m.set(p.offerte_id, {
        projectId: p.id,
        notitie: p.backoffice_notitie?.trim() || null,
        projectNummer: p.project_nummer || null,
        klantNaam: lead?.naam || null,
        adviseurId,
        adviseurNaam,
        deadlineAt: p.hold_sales_deadline_at || null,
      });
    }
    return m;
  }, [projecten, adviseurs]);

  /**
   * HOLD SALES ACTIE: alleen voor de adviseur-eigenaar van de offerte.
   * Admin / “Bekijk als” ziet en handelt geen HOLD — dat is sales-werk.
   */
  const holdSalesForOffertes = useMemo(() => {
    const empty = new Map<string, HoldSalesOfferteInfo>();
    if (!userRol || !alleenEigenLeads(userRol) || !sessionUser?.id) {
      return empty;
    }
    const m = new Map<string, HoldSalesOfferteInfo>();
    for (const o of scopedOffertes) {
      const hold = holdSalesByOfferteId.get(o.id);
      if (!hold) continue;
      // Eigenaar = adviseur op de lead (of zelf aangemaakt)
      const isOwner =
        o.leads?.adviseur_id === sessionUser.id ||
        o.aangemaakt_door_id === sessionUser.id ||
        hold.adviseurId === sessionUser.id;
      if (!isOwner) continue;
      m.set(o.id, hold);
    }
    return m;
  }, [userRol, sessionUser?.id, scopedOffertes, holdSalesByOfferteId]);

  const scopedProjecten = useMemo(() => {
    // Pas zichtbaar in backoffice nadat offerte-actie is afgerond
    let list = projecten.filter((p) => {
      if (!p.offerte_id) return true;
      return offerteActieOpen.get(p.offerte_id) !== true;
    });
    // Adviseur: alleen eigen orders (schouw/installatie/service)
    if (userRol && alleenEigenLeads(userRol) && sessionUser?.id) {
      list = list.filter((p) => scopedLeadIds.has(p.lead_id));
    } else if (adviseurFilter && userRol && magBekijkAls(userRol)) {
      list = list.filter((p) => scopedLeadIds.has(p.lead_id));
    }
    // Offerte-meta voor actietekst (Warmtefonds vs eigen middelen)
    return list.map((p) => {
      if (p.offertes || !p.offerte_id) return p;
      const o = offertes.find((x) => x.id === p.offerte_id);
      if (!o) return p;
      return {
        ...p,
        offertes: {
          id: o.id,
          offerte_nummer: o.offerte_nummer,
          financiering_voorbehoud: o.financiering_voorbehoud,
          aanbetaling_te_innen_inc: o.aanbetaling_te_innen_inc,
          subtotaal_ex_btw: o.subtotaal_ex_btw,
          btw_bedrag: o.btw_bedrag,
          totaal_inc_btw: o.totaal_inc_btw,
          ondertekend_op: o.ondertekend_op,
        },
        aanbetaling_te_innen_inc:
          p.aanbetaling_te_innen_inc ?? o.aanbetaling_te_innen_inc ?? null,
      };
    });
  }, [
    projecten,
    adviseurFilter,
    scopedLeadIds,
    offerteActieOpen,
    offertes,
    userRol,
    sessionUser,
  ]);

  const scopedFacturen = useMemo(() => {
    let list = facturen;
    if (userRol && alleenEigenLeads(userRol) && sessionUser?.id) {
      list = facturen.filter((f) => scopedLeadIds.has(f.lead_id));
    } else if (adviseurFilter && userRol && magBekijkAls(userRol)) {
      list = facturen.filter((f) => scopedLeadIds.has(f.lead_id));
    }
    return list.map((f) => {
      if (f.offertes?.offerte_nummer || !f.offerte_id) return f;
      const o = offertes.find((x) => x.id === f.offerte_id);
      if (!o) return f;
      return {
        ...f,
        offertes: { id: o.id, offerte_nummer: o.offerte_nummer },
      };
    });
  }, [facturen, adviseurFilter, scopedLeadIds, offertes, userRol, sessionUser]);

  const appointmentLeadIds = useMemo(() => {
    const ids = new Set<string>();
    const now = Date.now();
    for (const a of afspraken) {
      if (a.status === "geannuleerd" || a.status === "voltooid") continue;
      // Terugbel-afspraken: altijd uit de normale bellijst (aparte sectie tot afgehandeld)
      if (
        normalizeAfspraakSoort(a.soort) === "bel" ||
        normalizeAfspraakSoort(a.soort) === "warme_bel"
      ) {
        ids.add(a.lead_id);
        continue;
      }
      if (new Date(a.start_at).getTime() < now) continue;
      ids.add(a.lead_id);
    }
    return ids;
  }, [afspraken]);

  const terugbelDueCount = useMemo(() => {
    const viewerId = adviseurFilter || sessionUser?.id || null;
    const due = new Set(
      afspraken
        .filter(
          (a) => isTerugbelDue(a) && isTerugbelForViewer(a, viewerId)
        )
        .map((a) => a.lead_id)
    );
    return [...due].filter((id) => {
      const lead = belLeads.find((l) => l.id === id);
      return Boolean(lead?.telefoon?.trim());
    }).length;
  }, [afspraken, belLeads, adviseurFilter, sessionUser?.id]);

  const belQueueCount = useMemo(
    () =>
      belLeads.filter((l) => inBelQueue(l, appointmentLeadIds)).length +
      terugbelDueCount,
    [belLeads, appointmentLeadIds, terugbelDueCount]
  );

  const backofficeActieCount = useMemo(() => {
    // Geen projecten-tab → badge niet zichtbaar; zware scan overslaan (zelfde UX).
    if (
      !userRol ||
      !magTab(userRol, "projecten", { email: sessionUser?.email })
    ) {
      return 0;
    }
    return actiesVoorActiesTab(
      openBackofficeActies(scopedProjecten, scopedFacturen, new Date(), {
        leads: scopedLeads,
        afspraken,
        adviseurs,
      })
    ).length;
  }, [
    userRol,
    sessionUser?.email,
    scopedProjecten,
    scopedFacturen,
    scopedLeads,
    afspraken,
    adviseurs,
  ]);

  const counts = {
    bellen: belQueueCount,
    projecten: backofficeActieCount,
    ...(inboxUnread > 0 ? { inbox: inboxUnread } : {}),
    ...(userRol === "adviseur" && adviseurFacturenPending > 0
      ? { facturen: adviseurFacturenPending }
      : {}),
  };

  function openSignLink(o: Offerte) {
    if (!o.sign_token) return;
    window.open(`/offerte/${o.sign_token}`, "_blank");
  }

  async function updateLeadStatus(leadId: string, status: LeadStatus) {
    const current = leads.find((l) => l.id === leadId);
    if (!current) return;
    let notities = current.notities ?? null;
    if (status === "niet_gekwalificeerd") {
      const reden = window.prompt("Reden: niet goed gekwalificeerd");
      if (reden === null) return;
      if (!reden.trim()) {
        setError("Vul een reden in bij niet gekwalificeerd.");
        return;
      }
      notities = appendLeadNotitie(
        notities,
        `Niet gekwalificeerd: ${reden.trim()}`
      );
    }
    const gc =
      status === "geen_contact"
        ? buildGeenContactOutcomePatch(current)
        : null;
    const patch: Partial<Lead> = gc
      ? { ...gc.patch, notities }
      : { status, notities };
    setLeads((prev) =>
      prev.map((l) => (l.id === leadId ? { ...l, ...patch } : l))
    );
    try {
      const sb = getSupabaseBrowser();
      let { error: err } = await sb
        .from("leads")
        .update(patch)
        .eq("id", leadId);
      if (
        err &&
        (err.message?.includes("belpogingen_vandaag") || err.code === "42703")
      ) {
        const { belpogingen_vandaag: _, ...withoutDay } = patch;
        const retry = await sb
          .from("leads")
          .update(withoutDay)
          .eq("id", leadId);
        err = retry.error;
      }
      if (err) {
        const hint = definitiefGeenContactDbHint(err.message);
        if (hint) throw new Error(hint);
        throw err;
      }

      if (status === "niet_gekwalificeerd" || status === "deur_niet_open") {
        try {
          const open = await sb
            .from("afspraken")
            .select("id, status")
            .eq("lead_id", leadId)
            .eq("soort", "nieuw")
            .in("status", ["gepland", "bevestigd", "verzet"]);
          for (const a of open.data || []) {
            await sb
              .from("afspraken")
              .update({
                status: "geannuleerd",
                notities:
                  status === "deur_niet_open"
                    ? "Annulering: deur niet open"
                    : "Annulering: niet goed gekwalificeerd",
              })
              .eq("id", a.id);
          }
          if ((open.data || []).length > 0) {
            setAfspraken((prev) =>
              prev.map((a) =>
                a.lead_id === leadId &&
                a.soort === "nieuw" &&
                (a.status === "gepland" ||
                  a.status === "bevestigd" ||
                  a.status === "verzet")
                  ? { ...a, status: "geannuleerd" as const }
                  : a
              )
            );
          }
        } catch {
          /* non-blocking */
        }
      }

      if (status === "geen_contact" && gc) {
        try {
          const res = await fetch("/api/bel/mark-called", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              lead_id: leadId,
              status: gc.patch.status,
              eerste_gebeld: !current.eerste_gebeld_at,
            }),
          });
          const data = (await res.json().catch(() => ({}))) as {
            patch?: Partial<Lead>;
          };
          if (data.patch) {
            setLeads((prev) =>
              prev.map((l) =>
                l.id === leadId ? { ...l, ...data.patch } : l
              )
            );
          }
        } catch {
          /* non-blocking */
        }
      }

      const opgeslagenStatus = gc?.patch.status ?? status;
      void fetch(`/api/leads/${leadId}/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          soort: "status",
          titel: `Status → ${
            leadStatusLabel[opgeslagenStatus] || opgeslagenStatus
          }`,
          detail:
            status === "geen_contact" && gc
              ? `Belpoging ${gc.pogingen}/${MAX_BELPOGINGEN}${
                  gc.definitief ? " — definitief geen contact" : ""
                }`
              : status === "niet_gekwalificeerd"
                ? notities
                : null,
        }),
      }).catch(() => {});
      if (isBelTabAfboekStatus(status) || isBelTabAfboekStatus(opgeslagenStatus)) {
        void fetch(`/api/leads/${leadId}/events`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            belUitkomstEventPayload({
              gekozenStatus: status,
              opgeslagenStatus,
              pogingen: gc?.pogingen ?? belpogingenOf(current),
              maxPogingen: MAX_BELPOGINGEN,
              definitief: Boolean(gc?.definitief),
              bron: "leads",
              extraDetail:
                status === "niet_gekwalificeerd" ? notities : null,
            })
          ),
        }).catch(() => {});
      }

      if (gc?.sendGeenContactMail && current.email?.trim()) {
        void fetch(`/api/leads/${leadId}/geen-contact-mail`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ poging: gc.pogingen }),
        }).catch(() => {});
      }
      if (status === "foutief_nummer" && current.email?.trim()) {
        void fetch(`/api/leads/${leadId}/foutief-nummer-mail`, {
          method: "POST",
        }).catch(() => {});
      }

      // Sale-type syncen naar offerte + project (WF-logo/pad ↔ eigen middelen 50/50)
      if (status === "sale_eigen_middelen" || status === "sale_financiering") {
        const { aanbetalingVanOrder, EIGEN_MIDDELEN_AANBETALING_MODUS } =
          await import("@/lib/aanbetaling");
        const warmtefonds = status === "sale_financiering";
        const betaalwijze = warmtefonds ? "warmtefonds" : "eigen_middelen";
        const signed = offertes.filter(
          (o) => o.lead_id === leadId && o.status === "ondertekend"
        );
        let teInnen: number | null = null;
        for (const o of signed) {
          const eigenModus =
            !warmtefonds && o.aanbetaling_modus === "handmatig"
              ? "handmatig"
              : EIGEN_MIDDELEN_AANBETALING_MODUS;
          const saveModus = warmtefonds
            ? o.aanbetaling_modus || "btw"
            : eigenModus;
          const preview = aanbetalingVanOrder({
            subtotaalExBtw: Number(o.subtotaal_ex_btw) || 0,
            btwBedrag: Number(o.btw_bedrag) || 0,
            totaalIncBtw: Number(o.totaal_inc_btw) || 0,
            modus: saveModus,
            handmatigIncBtw: o.aanbetaling_bedrag_inc,
            financieringVoorbehoud: warmtefonds,
          });
          teInnen = preview.bedragIncBtw;
          const patchBody: Record<string, unknown> = {
            financiering_voorbehoud: warmtefonds,
            aanbetaling_modus: saveModus,
            aanbetaling_te_innen_inc: preview.bedragIncBtw,
            aanbetaling_bedrag_inc:
              saveModus === "handmatig" ? o.aanbetaling_bedrag_inc : null,
          };
          const res = await fetch(`/api/offertes/${o.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(patchBody),
          });
          if (!res.ok) {
            // Fallback zonder helft-modus als DB-migratie nog niet gedraaid is
            await sb
              .from("offertes")
              .update({
                financiering_voorbehoud: warmtefonds,
                aanbetaling_te_innen_inc: preview.bedragIncBtw,
              })
              .eq("id", o.id);
          }
        }
        setOffertes((prev) =>
          prev.map((o) =>
            o.lead_id === leadId && o.status === "ondertekend"
              ? {
                  ...o,
                  financiering_voorbehoud: warmtefonds,
                  aanbetaling_modus: warmtefonds
                    ? o.aanbetaling_modus || "btw"
                    : o.aanbetaling_modus === "handmatig"
                      ? "handmatig"
                      : EIGEN_MIDDELEN_AANBETALING_MODUS,
                  aanbetaling_te_innen_inc:
                    teInnen ?? o.aanbetaling_te_innen_inc,
                }
              : o
          )
        );
        const projectPatch: Record<string, unknown> = {
          betaalwijze,
          betaalwijze_gewijzigd_at: new Date().toISOString(),
          betaalwijze_reden: warmtefonds
            ? "Sale Warmtefonds"
            : "Sale eigen middelen",
        };
        if (teInnen != null) {
          projectPatch.aanbetaling_te_innen_inc = teInnen;
        }
        await sb.from("projecten").update(projectPatch).eq("lead_id", leadId);
        setProjecten((prev) =>
          prev.map((p) =>
            p.lead_id === leadId
              ? {
                  ...p,
                  betaalwijze,
                  aanbetaling_te_innen_inc:
                    teInnen ?? p.aanbetaling_te_innen_inc,
                  leads: p.leads
                    ? { ...p.leads, status }
                    : p.leads,
                }
              : p
          )
        );
      }
    } catch (e) {
      setError(errMessage(e, "Status bijwerken mislukt"));
      void load();
    }
  }

  async function updateLeadAdviseur(
    leadId: string,
    adviseurId: string | null
  ) {
    const adv = adviseurs.find((a) => a.id === adviseurId) || null;
    setLeads((prev) =>
      prev.map((l) =>
        l.id === leadId
          ? {
              ...l,
              adviseur_id: adviseurId,
              adviseurs: adv ? { id: adv.id, naam: adv.naam } : null,
            }
          : l
      )
    );
    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adviseur_id: adviseurId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          (data as { error?: string }).error || "Adviseur koppelen mislukt"
        );
      }
      if (adviseurId) {
        setAfspraken((prev) =>
          prev.map((a) =>
            a.lead_id === leadId &&
            (a.status === "gepland" ||
              a.status === "bevestigd" ||
              a.status === "verzet")
              ? { ...a, adviseur_id: adviseurId }
              : a
          )
        );
      }
    } catch (e) {
      const msg = errMessage(e, "Adviseur koppelen mislukt");
      setError(
        msg.includes("adviseur_id") || msg.includes("42703")
          ? "Voer eerst supabase/migrate-lead-adviseur.sql uit in Supabase (SQL Editor)."
          : msg
      );
      void load();
    }
  }

  async function updateLeadBeller(leadId: string, bellerId: string | null) {
    const bel = adviseurs.find((a) => a.id === bellerId) || null;
    setLeads((prev) =>
      prev.map((l) =>
        l.id === leadId
          ? {
              ...l,
              beller_id: bellerId,
              bellers: bel ? { id: bel.id, naam: bel.naam } : null,
            }
          : l
      )
    );
    try {
      const sb = getSupabaseBrowser();
      const { error: err } = await sb
        .from("leads")
        .update({ beller_id: bellerId })
        .eq("id", leadId);
      if (err) throw err;
    } catch (e) {
      const msg = errMessage(e, "Beller toewijzen mislukt");
      setError(
        msg.includes("beller_id") || msg.includes("42703")
          ? "Voer eerst supabase/migrate-beller-rol.sql uit in Supabase (SQL Editor)."
          : msg
      );
      void load();
    }
  }

  const filterLabel =
    adviseurs.find((a) => a.id === adviseurFilter)?.naam || null;

  const titles: Record<CrmTab, { title: string; sub: string }> = {
    today: {
      title: "Today",
      sub: "Hoe staat de dag ervoor",
    },
    taken: {
      title: "Agenda & taken",
      sub: "Persoonlijke agenda · taken en afspraken",
    },
    leads: {
      title: "Leads",
      sub: filterLabel
        ? `Leads van ${filterLabel}`
        : "Alle binnenkomende aanvragen",
    },
    bellen: {
      title: "Bellen",
      sub: "Gedeelde bellijst · 1 lead tegelijk per beller · daarna Volgende lead",
    },
    agenda: {
      title: userRol && agendaIsInstallatie(userRol)
        ? "Agenda installatie"
        : "Agenda",
      sub: userRol && agendaIsInstallatie(userRol)
        ? "Schouwen en installaties"
        : filterLabel
          ? `Agenda van ${filterLabel}`
          : "Plan afspraken en koppel adviseurs",
    },
    offertes: {
      title: "Offertes",
      sub: filterLabel
        ? `Sales van ${filterLabel}`
        : "Concept, verzonden en ondertekende offertes",
    },
    netto: {
      title: "Netto-boord",
      sub: filterLabel
        ? `Commissie & voortgang · ${filterLabel}`
        : "Sales, fases, commissie en creditfacturen",
    },
    leaderboard: {
      title:
        userRol === "adviseur" ? "Maandleaderboard" : "Sales Leaderboard",
      sub:
        userRol === "adviseur"
          ? "Ranking deze kalendermaand · sales, aanbetalingen, conversie, gelopen"
          : "Live sale-momenten bij ondertekende offertes",
    },
    weekmeeting: {
      title: "Weekmeeting",
      sub: "Weektargets, resultaat vorige week, aandachtspunten",
    },
    // Legacy tab → Rapportage › Sales (parseTab redirect)
    sales_manager: {
      title: "Sales",
      sub: "Via Rapportage › Sales",
    },
    instroom: {
      title: "Recruitment",
      sub: "Kanban + agenda · bevestigingsmail bij gesprek",
    },
    projecten: {
      title:
        boView === "agenda"
          ? "Planbord"
          : boView === "taken_agenda"
            ? "Taken agenda"
            : boView === "acties"
              ? "Acties"
              : boView === "service"
                ? "Service"
                : boView === "live"
                  ? "Live"
                  : boView === "bel_rapportage"
                    ? "Bel rapportage"
                    : "Projecten",
      sub:
        boView === "agenda"
          ? "Schouw, installatie en service per week"
          : boView === "taken_agenda"
            ? "Interne taken en agenda per backoffice-medewerker"
            : boView === "acties"
              ? backofficeActieCount > 0
                ? `${backofficeActieCount} openstaande ${backofficeActieCount === 1 ? "actie" : "acties"}`
                : "Herplannen, schouw, financiering en facturen"
              : boView === "service"
                ? "Service-desk · tickets inplannen op het planbord"
                : boView === "live"
                  ? "Recente leads · L→A op cohort binnenkomst · wanneer ingepland."
                  : boView === "bel_rapportage"
                    ? "Bel-conversie · periodefilter · dagoel = 2 weken vol plannen (+20% uitval)"
                    : filterLabel
                      ? `Backoffice van ${filterLabel}`
                      : "Backoffice in planning en uitvoering",
    },
    facturen: {
      title: "Facturen",
      sub:
        userRol === "adviseur"
          ? "Jouw selfbilling-facturen · goedkeuren voor uitbetaling"
          : filterLabel
            ? `Facturen van ${filterLabel}`
            : "Betalingen en openstaande posten",
    },
    uitbetalingen: {
      title: "Uitbetalingen",
      sub: "Commissie per persoon · groen uitbetaald · oranje open · blauw rest",
    },
    creditfacturen: {
      title: "Creditfacturen",
      sub: "Adviseurs en installatiepartners · versturen en goedkeuring",
    },
    inkomend: {
      title: "Inkomend",
      sub: "Maandmappen · mail wordt automatisch verwerkt",
    },
    inbox: {
      title: "Inbox",
      sub: "info@ · AI zet mails automatisch in de juiste map",
    },
    purchasing: {
      title: "Purchasing",
      sub: "Materiaal inkopen · schouw · betaling · Apex",
    },
    eye: {
      title: "Eye",
      sub: "Leest de operatie en wat er buiten de werkwijze valt",
    },
    sales_cockpit: {
      title: "Cockpit",
      sub: "Sales · periode en tabs",
    },
    finance: {
      title: "Finance",
      sub: "Uitbetalingen en kaspositie",
    },
    facturen_mailbox: {
      title: "Facturen mailbox",
      sub: "Inkomende factuurmails",
    },
    rapportage: {
      title: "Rapportage",
      sub: "Dashboard · Bellen · Leads · Financieel · Kaart",
    },
    performance: {
      title: "Performance",
      sub: "Marketing performance",
    },
    stuur: {
      title: "Stuur",
      sub: "Actieboard en sturing",
    },
    admin: {
      title: "Admin",
      sub: "Standaard- en persoonsdoelen voor adviseurs, bellers en installatiepartners",
    },
    ai: {
      title: "AI interface",
      sub: "Verborgen",
    },
    voice_ai: {
      title: "Voice AI",
      sub: "Huisbezoek-opnames · beluisteren · Straight Line feedback",
    },
    adviseurs: {
      title: "Adviseurs",
      sub: isVoorkeursgebiedBeheerder(sessionUser?.email)
        ? "Startadres · voorkeursgebied per adviseur"
        : userRol === "backoffice"
          ? "Naam · e-mail · telefoon · startadres"
          : "Dekking op de kaart · 1u-rijden straal · leads per maand",
    },
    partners: {
      title: "Business",
      sub: "Mensen · overeenkomsten · kosten · uitbetalingen",
    },
    instellingen: {
      title: "Instellingen",
      sub: "Profielfoto en persoonlijke voorkeuren",
    },
  };

  if (sessionReady && geblokkeerd) {
    return (
      <div className="crm-bg flex min-h-screen items-center justify-center px-4">
        <div className="w-full max-w-md border border-line bg-white p-6 text-center shadow-sm sm:p-8">
          <p className="font-display text-2xl font-semibold text-ink">
            Gebruiker geblokkeerd
          </p>
          <p className="mt-2 text-sm text-muted">
            Je account is geblokkeerd. Neem contact op met de beheerder als je
            denkt dat dit een vergissing is.
          </p>
          {sessionUser?.naam ? (
            <p className="mt-3 text-xs text-muted">{sessionUser.naam}</p>
          ) : null}
          <button
            type="button"
            onClick={() => {
              clearCrmShellCache();
              void fetch("/api/auth/login", { method: "DELETE" }).then(() => {
                router.replace("/login");
                router.refresh();
              });
            }}
            className="mt-6 w-full bg-[#0a4727] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#08381f]"
          >
            Uitloggen
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={[
        tab === "sales_cockpit" ? "sales-cockpit-shell" : "crm-bg",
        "flex flex-col",
        tab === "sales_cockpit"
          ? "h-dvh max-h-dvh overflow-hidden bg-[var(--wash)]"
          : tab === "voice_ai" ||
              tab === "instroom" ||
              tab === "partners" ||
              tab === "inbox" ||
              tab === "eye"
            ? "h-dvh max-h-dvh overflow-hidden"
            : "min-h-screen",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {tab === "sales_cockpit" ? null : (
      <CrmHeader
        onRefresh={load}
        loading={loading}
        adviseurs={adviseurs}
        selectedAdviseurId={adviseurFilter}
        onAdviseurChange={changeAdviseurFilter}
        activeTab={tab}
        onTabChange={changeTab}
        tabCounts={counts}
        tabs={visibleTabs}
        showBekijkAls={
          Boolean(userRol && magBekijkAls(userRol)) &&
          !impersonator &&
          tab !== "rapportage"
        }
        hideTabNav
        onOpenSidebar={() => setSidebarMobileOpen(true)}
        userName={sessionUser?.naam}
        userEmail={sessionUser?.email}
        userRol={userRol}
        onLogout={() => {
          clearCrmShellCache();
          void fetch("/api/auth/login", { method: "DELETE" }).then(() => {
            router.replace("/login");
            router.refresh();
          });
        }}
      />
      )}

      {impersonator ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#854D0E]/30 bg-[#FFF8D6] px-4 py-2.5 sm:px-6">
          <p className="text-sm text-[#854D0E]">
            Ingelogd als{" "}
            <span className="font-semibold">{sessionUser?.naam}</span>
            <span className="text-[#854D0E]/80">
              {" "}
              · via {impersonator.naam}
            </span>
          </p>
          <button
            type="button"
            disabled={impersonateBusy}
            onClick={() => {
              setImpersonateBusy(true);
              void fetch("/api/auth/impersonate", { method: "DELETE" })
                .then(async (res) => {
                  const data = await res.json().catch(() => ({}));
                  if (!res.ok) {
                    throw new Error(
                      (data as { error?: string }).error ||
                        "Terugkeren mislukt"
                    );
                  }
                  clearCrmShellCache();
                  window.location.href = "/";
                })
                .catch((e) => {
                  setError(
                    e instanceof Error ? e.message : "Terugkeren mislukt"
                  );
                  setImpersonateBusy(false);
                });
            }}
            className="border border-[#854D0E]/40 bg-white px-3 py-1.5 text-xs font-semibold text-[#854D0E] hover:bg-[#FFF8D6] disabled:opacity-60"
          >
            {impersonateBusy ? "Bezig…" : "Terug naar admin"}
          </button>
        </div>
      ) : null}

      <div className="flex min-h-0 min-w-0 w-full flex-1">
        {salesCockpitFullscreen ? null : (
          <CrmSidebar
            active={tab}
            onChange={changeTab}
            counts={counts}
            allowedTabs={visibleTabIds}
            collapsed={sidebarCollapsed}
            onToggleCollapsed={() => {
              setSidebarCollapsed((v) => {
                const next = !v;
                try {
                  localStorage.setItem(
                    "bc_crm_sidebar_rail_v1",
                    next ? "1" : "0"
                  );
                } catch {
                  /* ignore */
                }
                return next;
              });
            }}
            mobileOpen={sidebarMobileOpen}
            onMobileClose={() => setSidebarMobileOpen(false)}
            boCounts={{
              acties: backofficeActieCount,
            }}
            showOpvolgingsflow={userRol === "admin"}
          />
        )}

        <main
          className={[
            "flex min-h-0 min-w-0 flex-1 flex-col",
            tab === "leaderboard" ||
            tab === "voice_ai" ||
            tab === "inbox" ||
            tab === "eye" ||
            tab === "instroom" ||
            tab === "partners"
              ? "overflow-hidden px-0 py-0"
              : tab === "sales_cockpit"
                ? [
                    "sales-cockpit-shell-main",
                    salesCockpitLiveWall
                      ? "overflow-hidden bg-[var(--wash)] px-2 py-2 sm:px-3 sm:py-3"
                      : salesCockpitFullscreen
                        ? "overflow-auto bg-[var(--wash)] px-3 py-3 sm:px-5 sm:py-4"
                        : "overflow-auto bg-[var(--wash)] px-3 py-3 sm:px-4 sm:py-4 lg:px-5",
                  ].join(" ")
                : "overflow-auto px-3 py-4 sm:px-5 sm:py-6 lg:px-6 lg:py-8",
          ].join(" ")}
        >
        {tab !== "leaderboard" &&
        tab !== "voice_ai" &&
        tab !== "sales_cockpit" &&
        tab !== "inbox" &&
        tab !== "instroom" &&
        tab !== "partners" ? (
        <div className="mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-[1.4rem] font-semibold tracking-tight text-green-deeper sm:text-[1.75rem]">
              {titles[tab]?.title || "CRM"}
            </h1>
            <p className="mt-0.5 text-sm text-muted">{titles[tab]?.sub || ""}</p>
          </div>

          {tab === "leads" && (
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center sm:gap-3">
              <div className="relative w-full sm:w-64">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted/50">
                  ⌕
                </span>
                <input
                  type="search"
                  inputMode="search"
                  placeholder="Zoek naam, tel, lead ID…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full border border-line bg-white py-2.5 pl-8 pr-3 text-sm outline-none transition placeholder:text-muted/60 focus:border-green sm:py-2"
                />
              </div>
              <button
                type="button"
                onClick={() => setAddLeadOpen(true)}
                className="min-h-11 w-full bg-orange px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#e0651c] sm:min-h-0 sm:w-auto sm:py-2"
              >
                Lead toevoegen
              </button>
            </div>
          )}
        </div>
        ) : null}

        {error &&
        tab !== "leaderboard" &&
        tab !== "voice_ai" &&
        tab !== "sales_cockpit" && (
          <div className="mb-4 border border-[#C45A12]/30 bg-[#FFF0E6] px-4 py-3 text-sm text-[#C45A12]">
            {error}
          </div>
        )}

        <div
          className={[
            "flex min-h-0 min-w-0 flex-1 flex-col",
            tab === "sales_cockpit"
              ? salesCockpitLiveWall
                ? "overflow-hidden bg-transparent"
                : "overflow-visible bg-transparent"
              : "overflow-hidden",
            tab === "leaderboard"
              ? "border-0 bg-black"
              : tab === "voice_ai"
                ? "border-0 bg-wash"
                : tab === "sales_cockpit"
                  ? "border-0 bg-transparent"
                    : tab === "instroom" || tab === "partners"
                    ? "border-0 bg-white"
                    : "border border-line bg-white",
          ].join(" ")}
        >
          {userRol === "installateur" ? (
            <div className="px-6 py-16 text-center">
              <p className="font-display text-lg font-semibold text-ink">
                Installateur
              </p>
              <p className="mx-auto mt-2 max-w-md text-sm text-muted">
                Installateurs werken via het installatieportaal (aparte link per
                partner). Beheer installatiepartners onder Business als admin.
              </p>
            </div>
          ) : (
            <>
          <div
            className={[
              "flex min-h-0 min-w-0 flex-1 flex-col",
              tab === "voice_ai" ||
              tab === "leaderboard" ||
              tab === "instroom" ||
              tab === "partners" ||
              tab === "inbox" ||
              tab === "eye"
                ? "overflow-hidden"
                : tab === "sales_cockpit"
                  ? salesCockpitLiveWall
                    ? "flex flex-col overflow-hidden"
                    : "overflow-visible"
                  : "overflow-auto",
            ].join(" ")}
          >
            {(!sessionReady || !userRol) && !sessionUser ? (
              <p className="px-6 py-14 text-center text-sm text-muted">Laden…</p>
            ) : loading &&
              !hasCrmBootstrapCache() &&
              projecten.length === 0 &&
              leads.length === 0 &&
              tab !== "today" &&
              tab !== "weekmeeting" &&
              tab !== "instellingen" &&
              tab !== "taken" &&
              tab !== "partners" &&
              tab !== "adviseurs" &&
              tab !== "purchasing" &&
              tab !== "eye" &&
              tab !== "uitbetalingen" &&
              tab !== "ai" &&
              tab !== "voice_ai" &&
              tab !== "netto" &&
              tab !== "leaderboard" &&
              tab !== "instroom" &&
              tab !== "sales_cockpit" ? (
              <p className="px-6 py-14 text-center text-sm text-muted">Laden…</p>
            ) : !userRol ||
              !magTab(userRol, tab, { email: sessionUser?.email }) ? (
              <p className="px-6 py-14 text-center text-sm text-muted">
                Geen toegang tot dit menu.
              </p>
            ) : (
              <>
                {tab === "today" && <TodayPanel />}
                {tab === "weekmeeting" && <WeekmeetingPanel />}
                {tab === "instellingen" && <AdviseurInstellingenPanel />}
                {tab === "taken" && <AdminTakenPanel />}
                {tab === "leads" && (
                  <div>
                    <div className="px-4 pt-4 sm:px-5">
                      <SalesReferralActies />
                    </div>
                    <LeadsTable
                      leads={filteredLeads}
                      adviseurs={adviseurs}
                      afspraken={afspraken}
                      statusFilter={statusFilter}
                      onStatusFilterChange={changeStatusFilter}
                      onStatusChange={
                        userRol && alleenEigenLeads(userRol)
                          ? undefined
                          : updateLeadStatus
                      }
                      onAdviseurChange={
                        userRol && magBekijkAls(userRol)
                          ? updateLeadAdviseur
                          : undefined
                      }
                      onBellerChange={
                        userRol === "admin" ? updateLeadBeller : undefined
                      }
                      showBellerColumn={userRol === "admin"}
                    />
                  </div>
                )}
                {tab === "bellen" && (
                  <BelPanel
                    leads={belLeads}
                    afspraken={afspraken}
                    adviseurs={adviseurs}
                    appointmentLeadIds={appointmentLeadIds}
                    defaultAdviseurId={
                      isBellerRol(userRol)
                        ? sessionUser?.id
                        : alleenEigenLeads(userRol)
                          ? sessionUser?.id
                          : userRol === "backoffice" || userRol === "admin"
                            ? sessionUser?.id
                            : undefined
                    }
                    terugbelViewerId={
                      adviseurFilter || sessionUser?.id || undefined
                    }
                    lockAdviseur={userRol === "adviseur"}
                    onLeadUpdated={(id, patch) => {
                      setLeads((prev) => {
                        const i = prev.findIndex((l) => l.id === id);
                        if (i < 0) {
                          return patch && typeof patch === "object" && "id" in patch
                            ? [patch as Lead, ...prev]
                            : prev;
                        }
                        return prev.map((l) =>
                          l.id === id ? { ...l, ...patch } : l
                        );
                      });
                    }}
                    onAfspraakCreated={(afspraak) => {
                      setAfspraken((prev) => {
                        if (prev.some((a) => a.id === afspraak.id)) {
                          return prev.map((a) =>
                            a.id === afspraak.id ? { ...a, ...afspraak } : a
                          );
                        }
                        return [...prev, afspraak].sort(
                          (a, b) =>
                            new Date(a.start_at).getTime() -
                            new Date(b.start_at).getTime()
                        );
                      });
                    }}
                    onNeedReload={() => load()}
                  />
                )}
                {tab === "agenda" &&
                  (searchParams.get("partner_agenda") != null ? (
                    <PartnerAgendaPanel
                      initialPartnerId={
                        searchParams.get("partner_agenda") &&
                        searchParams.get("partner_agenda") !== "1"
                          ? searchParams.get("partner_agenda")
                          : null
                      }
                      projects={scopedProjecten}
                    />
                  ) : agendaIsInstallatie(userRol) ? (
                    <div className="p-5">
                      <PlanningAgenda
                        orders={scopedProjecten}
                        showPartner
                        linkHref={(event) => `/projecten/${event.order.id}`}
                        onOrderUpdated={(project) => {
                          setProjecten((prev) =>
                            prev.map((p) =>
                              p.id === project.id ? { ...p, ...project } : p
                            )
                          );
                        }}
                      />
                    </div>
                  ) : (
                    <div>
                      {(userRol === "admin" ||
                        userRol === "backoffice" ||
                        userRol === "sales_manager") && (
                        <div className="flex items-center justify-end border-b border-line px-4 py-2 sm:px-5">
                          <a
                            href={`/?tab=agenda&partner_agenda=1`}
                            className="text-xs font-semibold text-green-dark hover:underline"
                          >
                            Partner-agenda (afblokken)
                          </a>
                        </div>
                      )}
                      <AgendaPanel
                        key={
                          simonAgendaVerborgenIds?.join(",") ||
                          adviseurFilter ||
                          "all"
                        }
                        leads={scopedLeads}
                        afspraken={afspraken}
                        adviseurs={adviseurs}
                        defaultAdviseurId={
                          alleenEigenLeads(userRol)
                            ? sessionUser?.id
                            : adviseurFilter || undefined
                        }
                        excludedAdviseurIds={simonAgendaVerborgenIds}
                        onStatusChange={updateLeadStatus}
                        onBellerChange={
                          userRol === "admin" ? updateLeadBeller : undefined
                        }
                        showAdminSlots={
                          userRol === "admin" ||
                          userRol === "backoffice" ||
                          isBellerRol(userRol)
                        }
                        showConversie={
                          userRol === "admin" || userRol === "backoffice"
                        }
                      />
                    </div>
                  ))}
                {tab === "offertes" && (
                  <OffertesTable
                    offertes={scopedOffertes}
                    holdSalesByOfferteId={holdSalesForOffertes}
                    holdActieModus="adviseur"
                    sessionNaam={sessionUser?.naam || null}
                    onOpenSign={openSignLink}
                    onHoldReleased={(project) => {
                      setProjecten((prev) =>
                        prev.map((p) =>
                          p.id === project.id ? { ...p, ...project } : p
                        )
                      );
                    }}
                  />
                )}
                {tab === "netto" && (
                  <NettoBoord
                    adviseurId={
                      alleenEigenLeads(userRol)
                        ? sessionUser?.id
                        : adviseurFilter || undefined
                    }
                    lockAdviseur={alleenEigenLeads(userRol)}
                    projecten={scopedProjecten}
                    onProjectUpdated={(project) => {
                      setProjecten((prev) =>
                        prev.map((p) =>
                          p.id === project.id ? { ...p, ...project } : p
                        )
                      );
                    }}
                  />
                )}
                {tab === "leaderboard" &&
                  (userRol === "adviseur" ? (
                    <MaandLeaderboardPanel />
                  ) : (
                    <SalesLeaderboardPanel />
                  ))}
                {tab === "instroom" && (
                  <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    <div className="shrink-0 border-b border-line px-3 py-2 sm:px-5 sm:py-3">
                      <h1 className="font-display text-lg font-semibold tracking-tight text-green-deeper sm:text-[1.75rem]">
                        {titles.instroom.title}
                      </h1>
                      <p className="mt-0.5 hidden text-sm text-muted sm:block">
                        {titles.instroom.sub}
                      </p>
                    </div>
                    <div className="min-h-0 min-w-0 flex-1">
                      <RecruitmentPanel />
                    </div>
                  </div>
                )}
                {tab === "projecten" && (
                  <BackofficePanel
                    projecten={scopedProjecten}
                    facturen={scopedFacturen}
                    adviseurs={adviseurs}
                    leads={scopedLeads}
                    afspraken={afspraken}
                    adviseurId={sessionUser?.id || null}
                    sessionAdviseurId={sessionUser?.id || null}
                    sessionRol={sessionUser?.rol || null}
                    onProjectUpdated={(project) => {
                      setProjecten((prev) =>
                        prev.map((p) =>
                          p.id === project.id ? { ...p, ...project } : p
                        )
                      );
                    }}
                    onFactuurUpdated={(factuur) => {
                      setFacturen((prev) =>
                        prev.map((f) =>
                          f.id === factuur.id ? { ...f, ...factuur } : f
                        )
                      );
                    }}
                    onLeadUpdated={(id, patch) => {
                      setLeads((prev) =>
                        prev.map((l) => (l.id === id ? { ...l, ...patch } : l))
                      );
                    }}
                  />
                )}
                {tab === "facturen" &&
                  (userRol === "adviseur" ? (
                    <AdviseurFacturenPanel
                      onPendingChange={setAdviseurFacturenPending}
                    />
                  ) : (
                    <FacturenTable
                      facturen={scopedFacturen}
                      projecten={scopedProjecten}
                      showFinanceKpis={userRol === "admin"}
                    />
                  ))}
                {tab === "inkomend" && <InkomendPanel />}
                {tab === "inbox" && (
                  <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    <InboxPanel onUnreadChange={setInboxUnread} />
                  </div>
                )}
                {tab === "purchasing" && <PurchasingPanel />}
                {tab === "eye" && (
                  <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    <EyePanel />
                  </div>
                )}
                {tab === "uitbetalingen" && <UitbetalingenOverzichtPanel />}
                {tab === "sales_cockpit" && (
                  <SalesCockpitPanel
                    onOpenMenu={() => setSidebarMobileOpen(true)}
                  />
                )}
                {tab === "rapportage" && (
                  <RapportagePanel />
                )}
                {tab === "voice_ai" && <VoiceAiPanel />}
                {tab === "adviseurs" &&
                  (isVoorkeursgebiedBeheerder(sessionUser?.email) ? (
                    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                      <div className="shrink-0 border-b border-line px-4 py-3 sm:px-5">
                        <h1 className="font-display text-[1.4rem] font-semibold tracking-tight text-green-deeper sm:text-[1.75rem]">
                          {titles.adviseurs.title}
                        </h1>
                        <p className="mt-0.5 text-sm text-muted">
                          {titles.adviseurs.sub}
                        </p>
                      </div>
                      <div className="min-h-0 flex-1">
                        <InstellingenPanel
                          onAdviseursChange={loadAdviseurs}
                          teamOnly
                          hideListTabs
                          hideTeamRolFilter
                          forcedTeamRol="adviseur"
                          voorkeursgebiedOnly
                        />
                      </div>
                    </div>
                  ) : userRol === "backoffice" ? (
                    <AdviseursContactLijst adviseurs={adviseurs} />
                  ) : (
                    <AdviseursKaartPanel />
                  ))}
                {tab === "partners" && (
                  <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    <div className="shrink-0 border-b border-line px-4 py-3 sm:px-5">
                      <h1 className="font-display text-[1.4rem] font-semibold tracking-tight text-green-deeper sm:text-[1.75rem]">
                        {titles.partners.title}
                      </h1>
                      <p className="mt-0.5 text-sm text-muted">
                        {titles.partners.sub}
                      </p>
                    </div>
                    <div className="min-h-0 flex-1">
                      <PartnersPanel onAdviseursChange={loadAdviseurs} />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
            </>
          )}
        </div>
      </main>
      </div>

      <LeadToevoegenModal
        open={addLeadOpen}
        onClose={() => setAddLeadOpen(false)}
        defaultAdviseurId={
          userRol && alleenEigenLeads(userRol)
            ? sessionUser?.id
            : adviseurFilter || sessionUser?.id || undefined
        }
        onCreated={(lead) => {
          setLeads((prev) => [lead, ...prev]);
        }}
      />
      <CallPopupHost adviseurId={sessionUser?.id || null} />
    </div>
  );
}
