import { formatInTimeZone } from "date-fns-tz";
import { nl } from "date-fns/locale";
import { formatSchouwWeekLabel, schouwWeekFromDate } from "@/lib/schouw-week";
import { getSupabaseAdmin } from "@/lib/supabase";

export type SqlTabel = {
  title: string;
  columns: string[];
  rows: string[][];
};

const VERBODEN =
  /\b(insert|update|delete|drop|alter|create|grant|revoke|truncate|copy|call|do|execute|vacuum|comment|pg_read_file|pg_ls_dir|lo_import|lo_export|dblink)\b/i;

export function oogSqlFout(query: string): string | null {
  const sql = query.trim().replace(/;+\s*$/, "");
  if (!sql) return "Lege query";
  if (!/^(select|with)\b/i.test(sql)) return "Alleen een SELECT of WITH";
  if (sql.includes(";")) return "Eén query, zonder puntkomma in het midden";
  if (VERBODEN.test(sql)) return "Alleen lezen";
  return null;
}

export async function sqlLezen(
  query: string,
  doel: string
): Promise<{ summary: string; data: unknown; tables?: SqlTabel[] }> {
  const fout = oogSqlFout(query);
  if (fout) return { summary: fout, data: { fout } };

  const sql = query.trim().replace(/;+\s*$/, "");
  const sb = getSupabaseAdmin();
  const { data, error } = await sb.rpc("ai_sql_lezen", { q: sql });
  if (error) {
    return {
      summary: error.message,
      data: { fout: error.message, doel },
    };
  }

  const rijen = Array.isArray(data) ? data : [];
  const table = tabelVanRijen(doel || "Query", rijen);
  return {
    summary: doel
      ? `${doel} · ${rijen.length} rijen`
      : `${rijen.length} rijen`,
    data: { doel, rijen: rijen.slice(0, 80) },
    tables: table ? [table] : undefined,
  };
}

export function tabelVanRijen(title: string, rijen: unknown[]): SqlTabel | null {
  const objecten = rijen.filter(
    (row): row is Record<string, unknown> =>
      Boolean(row) && typeof row === "object" && !Array.isArray(row)
  );
  if (objecten.length === 0) return null;
  const keys = Object.keys(objecten[0]).slice(0, 12);
  if (keys.length === 0) return null;

  const jaarKey = keys.find(isJaarKolom);
  const weekKey = keys.find(isWeekKolom);
  const startKey = keys.find(isWeekStartKolom);
  const toonWeek = Boolean(weekKey || startKey);
  const rest = keys.filter(
    (key) =>
      key !== weekKey &&
      key !== startKey &&
      !(toonWeek && key === jaarKey)
  );
  const columns = [
    ...(toonWeek ? ["Week"] : []),
    ...rest.map(kolomnaam),
  ];

  return {
    title: title.slice(0, 80),
    columns,
    rows: objecten.slice(0, 40).map((row) => {
      const cells = rest.map((key) => cel(row[key], key));
      if (!toonWeek) return cells;
      const label = weekKey
        ? weekCel(row, jaarKey, weekKey, startKey)
        : weekUitStart(startKey ? row[startKey] : null);
      return [label, ...cells];
    }),
  };
}

function sleutel(key: string): string {
  return key.toLowerCase().replace(/\s+/g, "_");
}

function isJaarKolom(key: string): boolean {
  return /^(jaar|year|iso_year|isojaar)$/.test(sleutel(key));
}

function isWeekKolom(key: string): boolean {
  return /^(iso_?week|week|weeknr|week_nr|weeknummer)$/.test(sleutel(key));
}

function isWeekStartKolom(key: string): boolean {
  return /^(week_start|weekstart|start)$/.test(sleutel(key));
}

function weekCel(
  row: Record<string, unknown>,
  jaarKey: string | undefined,
  weekKey: string,
  startKey: string | undefined
): string {
  const week = alsGetal(row[weekKey]);
  const jaar = jaarKey ? alsGetal(row[jaarKey]) : null;
  if (week == null) return "—";
  if (jaar != null && week >= 1 && week <= 53) {
    try {
      return formatSchouwWeekLabel(jaar, week)
        .replace(" · ", " ")
        .replace(/ \d{4}$/, "");
    } catch {
      /* val terug op het weeknummer */
    }
  }
  const dag = startKey ? dagVan(row[startKey]) : null;
  return dag ? `Week ${week} (${dag})` : `Week ${week}`;
}

function weekUitStart(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(value)) return "—";
  try {
    const { week } = schouwWeekFromDate(value.slice(0, 10));
    const dag = dagVan(value);
    return dag ? `Week ${week} (${dag})` : `Week ${week}`;
  } catch {
    return value.slice(0, 10);
  }
}

function dagVan(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(value)) return null;
  const datum = new Date(`${value.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(datum.getTime())) return null;
  return formatInTimeZone(datum, "Europe/Amsterdam", "d MMM", { locale: nl });
}

function alsGetal(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim())) {
    return Number(value);
  }
  return null;
}

const KOLOM: Record<string, string> = {
  gebeld: "Gebeld",
  bereikt: "Bereikt",
  ingepland: "Ingepland",
  geen_contact: "Geen contact",
  foutief_nummer: "Foutief nr",
  bereik_pct: "Bereik %",
  conversie_op_bereikt_pct: "Conversie",
  conversie: "Conversie",
};

function kolomnaam(key: string): string {
  const naam = sleutel(key);
  if (KOLOM[naam]) return KOLOM[naam];
  const woorden = naam.replace(/_pct$/, " %").replace(/_/g, " ");
  return woorden.charAt(0).toUpperCase() + woorden.slice(1);
}

function cel(value: unknown, key: string): string {
  if (value == null) return "—";
  if (typeof value === "number") {
    const tekst =
      Number.isInteger(value) && Math.abs(value) < 10000
        ? String(value)
        : value.toLocaleString("nl-NL", { maximumFractionDigits: 1 });
    if (/pct|procent|conversie/i.test(key) && !tekst.endsWith("%")) {
      return `${tekst}%`;
    }
    return tekst;
  }
  if (typeof value === "string") return value.length > 80 ? `${value.slice(0, 77)}…` : value;
  return JSON.stringify(value).slice(0, 80);
}
