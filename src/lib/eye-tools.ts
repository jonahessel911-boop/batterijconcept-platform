import { addWeeks } from "date-fns";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { sqlLezen } from "@/lib/eye-sql";
import { getSupabaseAdmin } from "@/lib/supabase";
import { errMessage } from "@/lib/errors";
import { resolveProjectStatusLabel } from "@/lib/labels";
import { FINANCIERING_STATUS_LABEL_KORT } from "@/lib/financiering-status";
import { parseSchouwFaseAfwijking } from "@/lib/schouw-offerte-fase";
import { AMSTERDAM_TZ } from "@/lib/format";
import { fetchAllRows } from "@/lib/supabase-fetch-all";
import { buildBelRapportage } from "@/lib/bel-rapportage";
import {
  isHuisbezoekAfspraak,
  type BelConversieAfspraak,
  type BelConversieLead,
} from "@/lib/bel-conversie";
import type { Betaalwijze } from "@/types/database";

export type EyeTable = {
  title: string;
  columns: string[];
  rows: string[][];
};

export type EyeToolResult = {
  summary: string;
  data: unknown;
  tables?: EyeTable[];
};

const WERKWIJZE = {
  sporen: [
    "Uitvoering zit in projecten.status: schouw → materiaal → installatie → oplevering → afronding.",
    "Geld zit in facturen (concept, verzonden, deels betaald, betaald, vervallen). Volledig betaald is afgeleid, geen aparte orderstatus.",
    "Warmtefonds zit in financiering_status en loopt parallel. Bij WF is restfactuur_verstuurd in de UI de WF-declaratie, niet de EM-restfactuur.",
  ],
  warmtefonds:
    "Opstarten → afwachten WF → declaratie → schouw → declaratie betaald → materiaal → installatie ingepland → installatie voltooid (opleverformulier) → after sale / afgerond.",
  eigen_middelen:
    "Opstarten (aanbetaling) → schouw → restfactuur → materiaal → installatie → oplevering → afronding.",
  poorten: [
    "Schouw voltooid = schouwformulier. Installatie voltooid = opleverformulier (Opleveringsrapport). Foto en video zijn voor de monteur, niet de statuspoort.",
    "S5 is 1-fase, T10 is 3-fase. Wijkt de schouw af van de offerte, dan hoort er een backoffice-actie te zijn en mag purchasing die regel niet nieuw op besteld zetten.",
    "Buiten het pad: schouw of installatie in het verleden terwijl de status nog niet zo ver is, facturen die open blijven, materiaal nog te kopen terwijl de installatie eraan komt, open service, fase-afwijking.",
  ],
};

export const EYE_TOOLS = [
  {
    name: "sql_lezen",
    description:
      "Voert één read-only SELECT of WITH uit en geeft maximaal 500 rijen. Tel en groepeer in SQL. Gebruik dit voor totalen, weken, conversie en afwijkingen. Niet voor één project: daar is project_dossier.",
    input_schema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Eén SELECT of WITH. Geen puntkomma in het midden.",
        },
        doel: {
          type: "string",
          description: "Hooguit acht woorden. Dit wordt de tabeltitel.",
        },
      },
      required: ["query", "doel"],
      additionalProperties: false,
    },
  },
  {
    name: "project_dossier",
    description:
      "Leest één project volledig: status, schouw, installatie, inkoop, facturen, taken, service en de recente leadtijdlijn.",
    input_schema: {
      type: "object",
      properties: {
        project_nummer: { type: "string" },
      },
      required: ["project_nummer"],
      additionalProperties: false,
    },
  },
  {
    name: "operatie_scan",
    description:
      "Leest wat buiten de werkwijze valt of nog open staat: installatie voorbij zonder oplevering, schouw voorbij zonder afronding, open facturen, schouw/offerte-fase, installatie binnen 7 dagen met nog te kopen materiaal, open service.",
    input_schema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "zoek",
    description:
      "Zoekt orders en facturen op projectnummer, factuurnummer of klantnaam.",
    input_schema: {
      type: "object",
      properties: {
        q: {
          type: "string",
          description: "Zoekterm, bijvoorbeeld 0176, PRJ-2026-0045 of een achternaam.",
        },
      },
      required: ["q"],
    },
  },
  {
    name: "project",
    description:
      "Leest één order: status, Warmtefonds-spoor, schouw, installatie, inkoop en de facturen van die order.",
    input_schema: {
      type: "object",
      properties: {
        project_nummer: { type: "string" },
        id: { type: "string" },
      },
    },
  },
  {
    name: "facturen",
    description:
      "Leest facturen. Filter op nummer, status of tekst in de omschrijving (declaratie, warmtefonds).",
    input_schema: {
      type: "object",
      properties: {
        nummer: { type: "string" },
        status: {
          type: "string",
          enum: ["concept", "verzonden", "betaald", "deels_betaald", "vervallen"],
        },
        tekst: { type: "string" },
        alleen_open: { type: "boolean" },
      },
    },
  },
  {
    name: "werkwijze",
    description:
      "Leest de huidige werkwijze: Warmtefonds versus eigen middelen, schouw, inkoop, installatie en facturen.",
    input_schema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
] as const;

export function eyeLeesRegel(
  name: string,
  input: Record<string, unknown>
): string {
  const q = typeof input.q === "string" ? input.q.trim() : "";
  const nummer =
    typeof input.project_nummer === "string" ? input.project_nummer.trim() : "";
  const factuur = typeof input.nummer === "string" ? input.nummer.trim() : "";
  if (name === "operatie_scan") {
    return "Leest orders, facturen, schouw, installatie en service";
  }
  if (name === "zoek") return q ? `Zoekt “${q}”` : "Zoekt in orders en facturen";
  if (name === "project") {
    return nummer ? `Leest order ${nummer}` : "Leest één order";
  }
  if (name === "facturen") {
    return factuur ? `Leest factuur ${factuur}` : "Leest facturen";
  }
  if (name === "sql_lezen") {
    const doel = typeof input.doel === "string" ? input.doel.trim() : "";
    return doel ? `Leest · ${doel.slice(0, 140)}` : "Leest de database";
  }
  if (name === "project_dossier") {
    return nummer ? `Leest dossier ${nummer}` : "Leest een projectdossier";
  }
  if (name === "werkwijze") return "Leest de werkwijze";
  return name;
}

function clean(raw: unknown, max = 80): string {
  return String(raw ?? "")
    .replace(/[%_,]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function cleanSql(raw: unknown): string {
  return String(raw ?? "").trim().slice(0, 8000);
}

function firstJoin<T>(v: T | T[] | null | undefined): T | null {
  if (v == null) return null;
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

function dag(iso: string | null | undefined): string | null {
  if (!iso) return null;
  return iso.slice(0, 16).replace("T", " ");
}

function naamVan(value: unknown): string | null {
  const row = firstJoin(
    value as { naam?: string | null } | { naam?: string | null }[] | null
  );
  return row?.naam?.trim() || null;
}

function leadNaam(row: { leads?: unknown }): string | null {
  return naamVan(row.leads);
}

function statusLabel(
  status: string | null | undefined,
  betaalwijze?: string | null
): string {
  return resolveProjectStatusLabel(status, {
    betaalwijze: betaalwijze ?? null,
  });
}

function finLabel(value: string | null | undefined): string | null {
  if (!value) return null;
  return (
    FINANCIERING_STATUS_LABEL_KORT[
      value as keyof typeof FINANCIERING_STATUS_LABEL_KORT
    ] || value
  );
}

function teKopenAantal(checks: unknown): number {
  if (!checks || typeof checks !== "object") return 0;
  let n = 0;
  for (const [key, value] of Object.entries(checks as Record<string, unknown>)) {
    if (key.startsWith("__")) continue;
    if (value === false || value === "te_kopen") n += 1;
  }
  return n;
}

type OrderRij = {
  project_nummer: string | null;
  klant: string | null;
  status: string | null;
  betaalwijze: string | null;
  wanneer?: string | null;
  extra?: string | null;
};

function orderRij(
  row: Record<string, unknown>,
  wanneer?: string | null,
  extra?: string | null
): OrderRij {
  const betaalwijze = (row.betaalwijze as string | null) ?? null;
  return {
    project_nummer: (row.project_nummer as string | null) ?? null,
    klant: leadNaam(row),
    status: statusLabel(row.status as string | null, betaalwijze),
    betaalwijze,
    wanneer: wanneer ?? null,
    extra: extra ?? null,
  };
}

export async function runEyeTool(
  name: string,
  input: Record<string, unknown>
): Promise<EyeToolResult> {
  if (name === "werkwijze") {
    return {
      summary: "Werkwijze gelezen: WF, eigen middelen, schouw, inkoop, facturen",
      data: WERKWIJZE,
    };
  }
  try {
    if (name === "operatie_scan") return await operatieScan();
    if (name === "zoek") return await zoek(clean(input.q));
    if (name === "project") {
      return await leesProject({
        projectNummer: clean(input.project_nummer, 40),
        id: clean(input.id, 40),
      });
    }
    if (name === "facturen") return await leesFacturen(input);
    if (name === "sql_lezen") {
      return await sqlLezen(cleanSql(input.query), clean(input.doel, 200));
    }
    if (name === "project_dossier") {
      return await leesDossier(clean(input.project_nummer, 40));
    }
  } catch (e) {
    const message = errMessage(e, "Lezen mislukt");
    return { summary: message, data: { fout: message } };
  }
  return {
    summary: `Onbekende leesactie ${name}`,
    data: { fout: "Onbekende tool" },
  };
}

async function operatieScan(): Promise<EyeToolResult> {
  const sb = getSupabaseAdmin();
  const nu = new Date();
  const over7 = new Date(nu.getTime() + 7 * 24 * 60 * 60 * 1000);
  const nuIso = nu.toISOString();
  const over7Iso = over7.toISOString();
  const klaar =
    "(installatie_voltooid,after_sale,review_gevraagd,afgerond,service,annulering,hold_sales_actie)";

  const [installatie, schouw, facturen, service, binnenkort, fase] =
    await Promise.all([
      sb
        .from("projecten")
        .select(
          "project_nummer, status, betaalwijze, installatie_at, leads(naam)"
        )
        .lt("installatie_at", nuIso)
        .not("status", "in", klaar)
        .order("installatie_at", { ascending: true })
        .limit(20),
      sb
        .from("projecten")
        .select("project_nummer, status, betaalwijze, schouw_at, leads(naam)")
        .lt("schouw_at", nuIso)
        .in("status", [
          "schouwweek_inplannen",
          "opstarten_voltooid_afwachten_wf",
          "schouw_inplannen",
          "schouwdag_ingepland",
        ])
        .order("schouw_at", { ascending: true })
        .limit(20),
      sb
        .from("facturen")
        .select(
          "factuur_nummer, status, bedrag_inc_btw, vervaldatum, omschrijving, betaald_op, projecten(project_nummer, betaalwijze), leads(naam)"
        )
        .in("status", ["verzonden", "deels_betaald", "vervallen"])
        .order("vervaldatum", { ascending: true })
        .limit(20),
      sb
        .from("service_verzoeken")
        .select(
          "onderwerp, created_at, projecten(project_nummer, status), leads(naam)"
        )
        .eq("status", "open")
        .order("created_at", { ascending: true })
        .limit(15),
      sb
        .from("projecten")
        .select(
          "project_nummer, status, betaalwijze, installatie_at, materiaal_checks, leads(naam)"
        )
        .gte("installatie_at", nuIso)
        .lte("installatie_at", over7Iso)
        .limit(40),
      sb
        .from("projecten")
        .select("project_nummer, status, betaalwijze, materiaal_checks, leads(naam)")
        .filter("materiaal_checks->>__schouw_fase_afwijking", "neq", "")
        .limit(15),
    ]);

  const fouten = [installatie, schouw, facturen, service, binnenkort, fase]
    .map((r) => r.error?.message)
    .filter(Boolean);

  const materiaalOpen = (binnenkort.data || [])
    .map((row) => {
      const n = teKopenAantal(row.materiaal_checks);
      if (n === 0) return null;
      return orderRij(
        row as Record<string, unknown>,
        dag(row.installatie_at as string | null),
        `${n} regel${n === 1 ? "" : "s"} nog te kopen`
      );
    })
    .filter(Boolean)
    .slice(0, 15);

  const faseRijen = (fase.error ? [] : fase.data || [])
    .map((row) => {
      const afw = parseSchouwFaseAfwijking(
        row.materiaal_checks as Record<string, unknown> | null
      );
      if (!afw) return null;
      return orderRij(row as Record<string, unknown>, null, afw.regel);
    })
    .filter(Boolean);

  const data = {
    nu: dag(nuIso),
    installatie_voorbij_niet_opgeleverd: (installatie.data || []).map((row) =>
      orderRij(
        row as Record<string, unknown>,
        dag(row.installatie_at as string | null)
      )
    ),
    schouw_voorbij_niet_afgerond: (schouw.data || []).map((row) =>
      orderRij(row as Record<string, unknown>, dag(row.schouw_at as string | null))
    ),
    open_facturen: (facturen.data || []).map((row) => ({
      factuur_nummer: row.factuur_nummer,
      status: row.status,
      bedrag_inc_btw: row.bedrag_inc_btw,
      vervaldatum: row.vervaldatum,
      omschrijving: row.omschrijving,
      klant: leadNaam(row),
      project_nummer: leadNaamProject(row.projecten),
    })),
    materiaal_nog_te_kopen_voor_installatie: materiaalOpen,
    schouw_wijkt_af_van_offerte: faseRijen,
    open_service: (service.data || []).map((row) => ({
      onderwerp: row.onderwerp,
      sinds: dag(row.created_at as string | null),
      klant: leadNaam(row),
      project_nummer: leadNaamProject(row.projecten),
    })),
    leesfouten: fouten,
  };

  const summary = [
    `${data.installatie_voorbij_niet_opgeleverd.length} installaties voorbij zonder oplevering`,
    `${data.schouw_voorbij_niet_afgerond.length} schouwen voorbij`,
    `${data.open_facturen.length} open facturen`,
    `${data.materiaal_nog_te_kopen_voor_installatie.length} installaties met nog te kopen materiaal`,
    `${data.schouw_wijkt_af_van_offerte.length} fase-afwijkingen`,
    `${data.open_service.length} open serviceverzoeken`,
  ].join(" · ");

  return { summary, data };
}

function leadNaamProject(projecten: unknown): string | null {
  const project = firstJoin(
    projecten as
      | { project_nummer?: string | null }
      | { project_nummer?: string | null }[]
      | null
  );
  return project?.project_nummer ?? null;
}

async function zoek(q: string): Promise<EyeToolResult> {
  if (q.length < 2) {
    return {
      summary: "Zoekterm is te kort",
      data: { fout: "Minimaal 2 tekens" },
    };
  }
  const sb = getSupabaseAdmin();
  const like = `%${q}%`;
  const [orders, opNaam, opNummer, opTekst] = await Promise.all([
    sb
      .from("projecten")
      .select(
        "id, project_nummer, status, betaalwijze, financiering_status, leads(naam, plaats)"
      )
      .ilike("project_nummer", like)
      .limit(8),
    sb
      .from("leads")
      .select("id, naam, plaats")
      .ilike("naam", like)
      .limit(8),
    sb
      .from("facturen")
      .select(
        "factuur_nummer, status, bedrag_inc_btw, omschrijving, betaald_op, projecten(project_nummer, status, betaalwijze), leads(naam)"
      )
      .ilike("factuur_nummer", like)
      .limit(8),
    sb
      .from("facturen")
      .select(
        "factuur_nummer, status, bedrag_inc_btw, omschrijving, betaald_op, projecten(project_nummer, status, betaalwijze), leads(naam)"
      )
      .ilike("omschrijving", like)
      .limit(8),
  ]);

  const leadIds = (opNaam.data || []).map((l) => l.id);
  const viaLead =
    leadIds.length === 0
      ? { data: [], error: null }
      : await sb
          .from("projecten")
          .select(
            "id, project_nummer, status, betaalwijze, financiering_status, lead_id, leads(naam, plaats)"
          )
          .in("lead_id", leadIds)
          .limit(12);

  const fout = [
    orders.error,
    opNaam.error,
    opNummer.error,
    opTekst.error,
    viaLead.error,
  ]
    .map((e) => e?.message)
    .filter(Boolean);

  const gezien = new Set<string>();
  const factuurBron = [...(opNummer.data || []), ...(opTekst.data || [])].filter(
    (row) => {
      const key = String(row.factuur_nummer || "");
      if (!key || gezien.has(key)) return false;
      gezien.add(key);
      return true;
    }
  );

  const projecten = dedupe(
    [...(orders.data || []), ...(viaLead.data || [])].map((row) => ({
      id: row.id,
      project_nummer: row.project_nummer,
      klant: leadNaam(row),
      status: statusLabel(row.status, row.betaalwijze),
      betaalwijze: row.betaalwijze,
      financiering: finLabel(row.financiering_status),
    }))
  );

  const factuurRijen = factuurBron.map((row) => ({
    factuur_nummer: row.factuur_nummer,
    status: row.status,
    bedrag_inc_btw: row.bedrag_inc_btw,
    omschrijving: row.omschrijving,
    betaald_op: dag(row.betaald_op),
    klant: leadNaam(row),
    project_nummer: leadNaamProject(row.projecten),
  }));

  return {
    summary: `${projecten.length} orders · ${factuurRijen.length} facturen voor “${q}”`,
    data: { q, projecten, facturen: factuurRijen, leesfouten: fout },
  };
}

function dedupe<T extends { id: string }>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    if (seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
}

async function leesProject(args: {
  projectNummer: string;
  id: string;
}): Promise<EyeToolResult> {
  if (!args.projectNummer && !args.id) {
    return {
      summary: "Geen ordernummer",
      data: { fout: "project_nummer of id is verplicht" },
    };
  }
  const sb = getSupabaseAdmin();
  let q = sb
    .from("projecten")
    .select(
      "id, project_nummer, status, titel, betaalwijze, financiering_status, financiering_status_at, schouw_at, schouw_week, schouw_jaar, installatie_at, installatie_voltooid_at, service_at, materiaal_leverdatum, materiaal_checks, inkoop_leverancier_status, warmtefonds_aangevraagd_at, warmtefonds_uitbetaald_at, opleverdatum, backoffice_notitie, leads(naam, plaats, telefoon, status), offertes(offerte_nummer, totaal_inc_btw, financiering_voorbehoud)"
    );
  q = args.id ? q.eq("id", args.id) : q.eq("project_nummer", args.projectNummer);
  const { data, error } = await q.maybeSingle();
  if (error) throw error;
  if (!data) {
    return { summary: "Order niet gevonden", data: { gevonden: false } };
  }

  const { data: facturen, error: fErr } = await sb
    .from("facturen")
    .select(
      "factuur_nummer, status, bedrag_inc_btw, factuurdatum, vervaldatum, betaald_op, omschrijving"
    )
    .eq("project_id", data.id)
    .order("factuurdatum", { ascending: false })
    .limit(20);
  if (fErr) throw fErr;

  const afw = parseSchouwFaseAfwijking(
    data.materiaal_checks as Record<string, unknown> | null
  );
  const betaalwijze = data.betaalwijze as Betaalwijze | null;
  const offerte = firstJoin(
    data.offertes as
      | {
          offerte_nummer?: string | null;
          totaal_inc_btw?: number | null;
          financiering_voorbehoud?: boolean | null;
        }
      | null
  );

  const kort = {
    project_nummer: data.project_nummer,
    klant: leadNaam(data),
    titel: data.titel,
    status: statusLabel(data.status, betaalwijze),
    status_key: data.status,
    betaalwijze,
    financiering: finLabel(data.financiering_status),
    financiering_status_at: dag(data.financiering_status_at),
    schouw_at: dag(data.schouw_at),
    schouw_week: data.schouw_week,
    schouw_jaar: data.schouw_jaar,
    installatie_at: dag(data.installatie_at),
    installatie_voltooid_at: dag(data.installatie_voltooid_at),
    service_at: dag(data.service_at),
    materiaal_leverdatum: data.materiaal_leverdatum,
    nog_te_kopen: teKopenAantal(data.materiaal_checks),
    inkoop_leverancier_status: data.inkoop_leverancier_status,
    fase_afwijking: afw?.regel ?? null,
    warmtefonds_aangevraagd_at: dag(data.warmtefonds_aangevraagd_at),
    warmtefonds_uitbetaald_at: dag(data.warmtefonds_uitbetaald_at),
    opleverdatum: data.opleverdatum,
    offerte_nummer: offerte?.offerte_nummer ?? null,
    offerte_totaal_inc_btw: offerte?.totaal_inc_btw ?? null,
    notitie: data.backoffice_notitie
      ? String(data.backoffice_notitie).slice(0, 400)
      : null,
    facturen: facturen || [],
  };

  return {
    summary: `${kort.project_nummer || "Order"} · ${kort.klant || "onbekende klant"} · ${kort.status}`,
    data: kort,
  };
}

async function leesDossier(nummer: string): Promise<EyeToolResult> {
  if (!nummer) {
    return {
      summary: "Geen projectnummer",
      data: { fout: "project_nummer is verplicht" },
    };
  }
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("projecten")
    .select(
      "id, project_nummer, lead_id, offerte_id, status, titel, betaalwijze, financiering_status, created_at, schouw_at, installatie_at, installatie_voltooid_at, materiaal_leverdatum, materiaal_checks, inkoop_leverancier_status, schouw_notities, hold_sales_deadline_at, oplever_formulier, btw_terugvragen_aangevraagd_at, overstap_dynamische_leverancier_at, review_gevraagd_at, warmtefonds_aangevraagd_at, warmtefonds_uitbetaald_at, leads(naam, plaats, telefoon, status), offertes(offerte_nummer, totaal_inc_btw)"
    )
    .eq("project_nummer", nummer)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { summary: "Project niet gevonden", data: { gevonden: false } };

  const [facturen, taken, service, regels] = await Promise.all([
    sb
      .from("facturen")
      .select(
        "factuur_nummer, status, bedrag_inc_btw, factuurdatum, betaald_op, omschrijving, credit_van_factuur_id"
      )
      .eq("project_id", data.id)
      .order("factuurdatum", { ascending: false })
      .limit(20),
    sb
      .from("project_taken")
      .select(
        "titel, afdeling, status, due_at, auto_key, verantwoordelijke:adviseurs!verantwoordelijke_id(naam)"
      )
      .eq("project_id", data.id)
      .order("due_at", { ascending: true })
      .limit(40),
    sb
      .from("service_verzoeken")
      .select("onderwerp, status, created_at, afgehandeld_op")
      .eq("project_id", data.id)
      .order("created_at", { ascending: false })
      .limit(15),
    data.offerte_id
      ? sb
          .from("offerte_regels")
          .select("omschrijving")
          .eq("offerte_id", data.offerte_id)
          .limit(30)
      : Promise.resolve({ data: [], error: null }),
  ]);
  for (const res of [facturen, taken, service, regels]) {
    if (res.error) throw res.error;
  }

  let tijdlijn: { soort: string; titel: string; created_at: string }[] = [];
  if (data.lead_id) {
    const events = await sb
      .from("lead_events")
      .select("soort, titel, created_at")
      .eq("lead_id", data.lead_id)
      .order("created_at", { ascending: false })
      .limit(25);
    if (events.error) throw events.error;
    tijdlijn = (events.data || []).map((row) => ({
      soort: row.soort,
      titel: row.titel,
      created_at: row.created_at,
    }));
  }

  const snap = data.oplever_formulier as Record<string, unknown> | null;
  const betaalwijze = data.betaalwijze as Betaalwijze | null;
  const dossier = {
    project_nummer: data.project_nummer,
    klant: leadNaam(data),
    titel: data.titel,
    status: statusLabel(data.status, betaalwijze),
    status_key: data.status,
    betaalwijze,
    financiering: finLabel(data.financiering_status),
    sale_at: dag(data.created_at),
    schouw_at: dag(data.schouw_at),
    installatie_at: dag(data.installatie_at),
    installatie_voltooid_at: dag(data.installatie_voltooid_at),
    materiaal_leverdatum: data.materiaal_leverdatum,
    nog_te_kopen: teKopenAantal(data.materiaal_checks),
    inkoop_leverancier_status: data.inkoop_leverancier_status,
    schouw_notities: data.schouw_notities
      ? String(data.schouw_notities).slice(0, 500)
      : null,
    hold_sales_deadline_at: dag(data.hold_sales_deadline_at),
    oplever_vervolg: snap
      ? {
          vervolgNodig: snap.vervolgNodig ?? null,
          vervolgActie: snap.vervolgActie ?? null,
        }
      : null,
    btw_terugvragen_aangevraagd_at: dag(data.btw_terugvragen_aangevraagd_at),
    overstap_dynamische_leverancier_at: dag(
      data.overstap_dynamische_leverancier_at
    ),
    review_gevraagd_at: dag(data.review_gevraagd_at),
    warmtefonds_aangevraagd_at: dag(data.warmtefonds_aangevraagd_at),
    warmtefonds_uitbetaald_at: dag(data.warmtefonds_uitbetaald_at),
    facturen: facturen.data || [],
    taken: (taken.data || []).map((row) => ({
      titel: row.titel,
      afdeling: row.afdeling,
      status: row.status,
      due_at: dag(row.due_at),
      auto_key: row.auto_key,
      verantwoordelijke: naamVan(
        (row as { verantwoordelijke?: unknown }).verantwoordelijke
      ),
    })),
    service: service.data || [],
    offerte_regels: (regels.data || []).map((row) => row.omschrijving),
    lead_tijdlijn: tijdlijn,
  };

  return {
    summary: `${dossier.project_nummer || nummer} · ${dossier.klant || "onbekende klant"} · ${dossier.status}`,
    data: dossier,
  };
}

async function leesFacturen(input: Record<string, unknown>): Promise<EyeToolResult> {
  const sb = getSupabaseAdmin();
  const nummer = clean(input.nummer, 40);
  const tekst = clean(input.tekst, 60);
  const status = clean(input.status, 30);
  const alleenOpen = input.alleen_open === true;
  let q = sb
    .from("facturen")
    .select(
      "factuur_nummer, status, bedrag_inc_btw, factuurdatum, vervaldatum, betaald_op, omschrijving, projecten(project_nummer, status, betaalwijze, financiering_status), leads(naam)"
    )
    .order("factuurdatum", { ascending: false })
    .limit(20);
  if (nummer) q = q.ilike("factuur_nummer", `%${nummer}%`);
  if (tekst) q = q.ilike("omschrijving", `%${tekst}%`);
  if (status) q = q.eq("status", status);
  if (alleenOpen) q = q.in("status", ["verzonden", "deels_betaald", "vervallen"]);
  const { data, error } = await q;
  if (error) throw error;
  const rijen = (data || []).map((row) => {
    const project = firstJoin(
      row.projecten as
        | {
            project_nummer?: string | null;
            status?: string | null;
            betaalwijze?: string | null;
            financiering_status?: string | null;
          }
        | null
    );
    return {
      factuur_nummer: row.factuur_nummer,
      status: row.status,
      bedrag_inc_btw: row.bedrag_inc_btw,
      factuurdatum: row.factuurdatum,
      vervaldatum: row.vervaldatum,
      betaald_op: dag(row.betaald_op),
      omschrijving: row.omschrijving,
      klant: leadNaam(row),
      project_nummer: project?.project_nummer ?? null,
      orderstatus: project
        ? statusLabel(project.status, project.betaalwijze)
        : null,
      financiering: finLabel(project?.financiering_status),
    };
  });
  return {
    summary: `${rijen.length} facturen gelezen`,
    data: { facturen: rijen },
  };
}

function ymdAmsterdam(date: Date): string {
  return formatInTimeZone(date, AMSTERDAM_TZ, "yyyy-MM-dd");
}

function amsDag(ymd: string, end: boolean): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const local = new Date(y, m - 1, d, end ? 23 : 0, end ? 59 : 0, end ? 59 : 0, end ? 999 : 0);
  return fromZonedTime(local, AMSTERDAM_TZ).toISOString();
}

function bereiktAantal(gebeld: number, geenContact: number): number {
  return Math.max(0, gebeld - geenContact);
}

function conversieOpBereikt(ingepland: number, bereikt: number): number | null {
  if (bereikt <= 0) return null;
  return (ingepland / bereikt) * 100;
}

function belCijfers(row: {
  gebeld: number;
  ingepland: number;
  geenInteresse: number;
  geenContact: number;
  geannuleerd: number;
  omgepland: number;
  annuleringsPct: number | null;
  leadToAppt: number | null;
}) {
  const bereikt = bereiktAantal(row.gebeld, row.geenContact);
  return {
    gebeld: row.gebeld,
    bereikt,
    ingepland: row.ingepland,
    geen_interesse: row.geenInteresse,
    geen_contact: row.geenContact,
    geannuleerd: row.geannuleerd,
    omgepland: row.omgepland,
    uitval_pct: row.annuleringsPct,
    conversie_bereikt_pct: conversieOpBereikt(row.ingepland, bereikt),
    lead_naar_afspraak_pct: row.leadToAppt,
  };
}

async function leesBellen(input: Record<string, unknown>): Promise<EyeToolResult> {
  const raw = Number(input.weken);
  const weken = Number.isFinite(raw)
    ? Math.min(12, Math.max(1, Math.round(raw)))
    : 6;
  const endYmd = ymdAmsterdam(new Date());
  const startYmd = ymdAmsterdam(addWeeks(new Date(), -weken));
  const padStart = new Date(
    new Date(amsDag(startYmd, false)).getTime() - 12 * 3600 * 1000
  ).toISOString();
  const padEnd = new Date(
    new Date(amsDag(endYmd, true)).getTime() + 12 * 3600 * 1000
  ).toISOString();
  const sb = getSupabaseAdmin();

  const leadSelect =
    "id, naam, lead_number, status, postcode, bron, laatst_gebeld_at, laatst_gebeld_door, bel_claimed_by, beller_id";
  const afspraakSelect =
    "id, lead_id, created_at, start_at, status, soort, adviseur_id, ingepland_door_id";

  const [leads, afspraken, adviseursRes] = await Promise.all([
    fetchAllRows<BelConversieLead>(
      (from, to) =>
        sb
          .from("leads")
          .select(leadSelect)
          .gte("laatst_gebeld_at", padStart)
          .lte("laatst_gebeld_at", padEnd)
          .order("id", { ascending: true })
          .range(from, to),
      { maxPages: 8 }
    ),
    fetchAllRows<BelConversieAfspraak>(
      (from, to) =>
        sb
          .from("afspraken")
          .select(afspraakSelect)
          .gte("created_at", padStart)
          .lte("created_at", padEnd)
          .order("id", { ascending: true })
          .range(from, to),
      { maxPages: 8 }
    ),
    sb
      .from("adviseurs")
      .select("id, naam, rol, actief, email")
      .eq("actief", true),
  ]);
  if (adviseursRes.error) throw adviseursRes.error;

  let alleLeads = leads;
  const hebben = new Set(alleLeads.map((l) => l.id));
  const missen = [
    ...new Set(
      afspraken
        .filter((a) => isHuisbezoekAfspraak(a))
        .map((a) => a.lead_id)
        .filter((id) => id && !hebben.has(id))
    ),
  ];
  for (let i = 0; i < missen.length; i += 200) {
    const chunk = missen.slice(i, i + 200);
    const { data: extra, error } = await sb
      .from("leads")
      .select(leadSelect)
      .in("id", chunk);
    if (error) throw error;
    if (extra?.length) alleLeads = alleLeads.concat(extra as BelConversieLead[]);
  }

  const rapport = buildBelRapportage({
    startYmd,
    endYmd,
    leads: alleLeads,
    afspraken,
    adviseurs: (adviseursRes.data || []).map((a) => ({
      id: a.id as string,
      naam: a.naam as string,
      rol: (a.rol as string | null) ?? null,
      actief: Boolean(a.actief),
      email: (a.email as string | null) ?? null,
    })),
  });

  const { data: uitkomsten, error: uitErr } = await sb
    .from("lead_events")
    .select("lead_id, titel, detail, created_at")
    .in("soort", ["bel", "warme_bel"])
    .gte("created_at", padStart)
    .order("created_at", { ascending: false })
    .limit(25);
  if (uitErr) throw uitErr;

  const uitLeadIds = [
    ...new Set(
      (uitkomsten || [])
        .map((row) => row.lead_id as string | null)
        .filter((id): id is string => Boolean(id))
    ),
  ];
  const uitNamen = new Map<string, string>();
  if (uitLeadIds.length > 0) {
    const { data: naamRijen, error: naamErr } = await sb
      .from("leads")
      .select("id, naam")
      .in("id", uitLeadIds);
    if (naamErr) throw naamErr;
    for (const row of naamRijen || []) {
      if (row.naam) uitNamen.set(row.id as string, String(row.naam));
    }
  }

  const wekenRijen = rapport.series.map((week) => ({
    label: week.label,
    van: week.startYmd,
    tot: week.endYmd,
    ...belCijfers(week),
    bellers: [...week.bellers]
      .sort((a, b) => b.gebeld - a.gebeld)
      .slice(0, 8)
      .map((b) => ({
        naam: b.label,
        ...belCijfers(b),
      })),
  }));

  const recente = (uitkomsten || []).map((row) => ({
    wanneer: dag(row.created_at as string),
    titel: row.titel,
    detail: row.detail ? String(row.detail).slice(0, 180) : null,
    klant: row.lead_id ? uitNamen.get(row.lead_id as string) || null : null,
  }));

  const t = rapport.totals;
  return {
    summary: `${weken} weken beldata · ${t.gebeld} gebeld · ${t.ingepland} ingepland · ${t.geenContact} geen contact`,
    data: {
      van: startYmd,
      tot: endYmd,
      totaal: belCijfers(t),
      weken: wekenRijen,
      recente_uitkomsten: recente,
      toelichting:
        "Conversie = ingepland gedeeld door bereikte leads. Bereikt = gebeld min geen contact. Niet delen door het totaal gebeld. Uitval is geannuleerd gedeeld door ingepland plus geannuleerd. De tabellen staan al in het scherm. Schrijf alleen een Advies-regel en hooguit twee zinnen.",
    },
    tables: belTabellen(wekenRijen, belCijfers(t)),
  };
}

function celPct(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return "—";
  return `${value.toLocaleString("nl-NL", { maximumFractionDigits: 1 })}%`;
}

function celGetal(value: number): string {
  return value.toLocaleString("nl-NL");
}

function belTabellen(
  wekenRijen: {
    label: string;
    gebeld: number;
    ingepland: number;
    bereikt: number;
    geen_contact: number;
    geen_interesse: number;
    geannuleerd: number;
    conversie_bereikt_pct: number | null;
    uitval_pct: number | null;
    bellers: {
      naam: string;
      gebeld: number;
      ingepland: number;
      geen_contact: number;
      geannuleerd: number;
    }[];
  }[],
  totaal: {
    gebeld: number;
    ingepland: number;
    bereikt: number;
    geen_contact: number;
    geen_interesse: number;
    geannuleerd: number;
    conversie_bereikt_pct: number | null;
    uitval_pct: number | null;
  }
): EyeTable[] {
  const kolommen = [
    "Week",
    "Gebeld",
    "Bereikt",
    "Ingepland",
    "Conversie",
    "Geen contact",
    "Geen interesse",
    "Uitval",
  ];
  const rij = (label: string, row: typeof totaal) => [
    label,
    celGetal(row.gebeld),
    celGetal(row.bereikt),
    celGetal(row.ingepland),
    celPct(row.conversie_bereikt_pct),
    celGetal(row.geen_contact),
    celGetal(row.geen_interesse),
    celPct(row.uitval_pct),
  ];

  const perBeller = new Map<
    string,
    { gebeld: number; ingepland: number; geen_contact: number; geannuleerd: number }
  >();
  for (const week of wekenRijen) {
    for (const beller of week.bellers) {
      const huidig = perBeller.get(beller.naam) || {
        gebeld: 0,
        ingepland: 0,
        geen_contact: 0,
        geannuleerd: 0,
      };
      huidig.gebeld += beller.gebeld;
      huidig.ingepland += beller.ingepland;
      huidig.geen_contact += beller.geen_contact;
      huidig.geannuleerd += beller.geannuleerd;
      perBeller.set(beller.naam, huidig);
    }
  }

  const bellerRijen = [...perBeller.entries()]
    .filter(([, row]) => row.gebeld > 0)
    .sort((a, b) => b[1].gebeld - a[1].gebeld)
    .slice(0, 10)
    .map(([naam, row]) => {
      const bereikt = bereiktAantal(row.gebeld, row.geen_contact);
      const uitvalBasis = row.ingepland + row.geannuleerd;
      return [
        naam,
        celGetal(row.gebeld),
        celGetal(bereikt),
        celGetal(row.ingepland),
        celPct(conversieOpBereikt(row.ingepland, bereikt)),
        celGetal(row.geen_contact),
        celPct(uitvalBasis ? (row.geannuleerd / uitvalBasis) * 100 : null),
      ];
    });

  return [
    {
      title: "Per week · conversie op bereikt",
      columns: kolommen,
      rows: [
        ...wekenRijen.map((week) => rij(week.label, week)),
        rij("Totaal", totaal),
      ],
    },
    {
      title: "Per beller · conversie op bereikt",
      columns: [
        "Beller",
        "Gebeld",
        "Bereikt",
        "Ingepland",
        "Conversie",
        "Geen contact",
        "Uitval",
      ],
      rows: bellerRijen,
    },
  ];
}
