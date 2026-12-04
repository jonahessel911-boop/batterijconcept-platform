import type { SupabaseClient } from "@supabase/supabase-js";
import {
  extractPaymentRefs,
  type OpenFactuur,
} from "@/lib/bunq/match";
import { moneybirdEnabled } from "@/lib/moneybird/client";
import {
  linkMutationToSalesInvoice,
  listIncomingBankMutations,
  type MoneybirdFinancialMutation,
} from "@/lib/moneybird/financial-mutations";
import { markCrmFactuurFromMoneybird } from "@/lib/moneybird/mark-paid";
import { formatEuro } from "@/lib/format";
import { logLeadEvent } from "@/lib/lead-events";
import { amsterdamDatePlusDays } from "@/lib/factuur-betaling";

export type MoneybirdBankSyncResult = {
  ok: boolean;
  checked: number;
  matched: number;
  linkedInMoneybird: number;
  alreadyPaid: number;
  unmatched: number;
  errors: string[];
  matches: {
    mutation_id: string;
    amount: number;
    factuur_id: string;
    factuur_nummer: string;
  }[];
};

function amountsMatch(paid: number, invoice: number, tolerance = 0.05): boolean {
  return Math.abs(paid - invoice) <= tolerance;
}

function normalizeNummer(n: string): string {
  return n.toUpperCase().replace(/\s+/g, "").replace(/–/g, "-");
}

function mutationDescription(m: MoneybirdFinancialMutation): string {
  return [m.message, m.contra_account_name, m.contra_account_number]
    .filter(Boolean)
    .join(" ");
}

type MatchableFactuur = OpenFactuur & {
  lead_id?: string | null;
  project_id?: string | null;
  omschrijving?: string | null;
  notities?: string | null;
  moneybird_sales_invoice_id?: string | null;
};

/**
 * Match inkomende Moneybird-mutatie op openstaande CRM-factuur.
 * Zelfde logica als bunq: kenmerk in omschrijving + bedrag ≈ factuur.
 */
export function matchMutationToFactuur<T extends OpenFactuur>(
  m: MoneybirdFinancialMutation,
  facturen: T[]
): T | null {
  const paid = Number(m.amount);
  if (!Number.isFinite(paid) || paid <= 0) return null;

  const description = mutationDescription(m);
  const refs = extractPaymentRefs(description).map(normalizeNummer);
  const desc = description.toUpperCase().replace(/\s+/g, "");

  const candidates = facturen.filter((f) => {
    if (!amountsMatch(paid, Number(f.bedrag_inc_btw))) return false;
    const fac = normalizeNummer(f.factuur_nummer);
    const off = f.offerte_nummer
      ? normalizeNummer(f.offerte_nummer)
      : null;
    if (refs.includes(fac) || (off && refs.includes(off))) return true;
    if (desc.includes(fac.replace(/-/g, "")) || desc.includes(fac)) return true;
    if (off && (desc.includes(off.replace(/-/g, "")) || desc.includes(off))) {
      return true;
    }
    return false;
  });

  if (candidates.length === 1) return candidates[0];
  if (candidates.length > 1) {
    const byFac = candidates.find((f) =>
      refs.includes(normalizeNummer(f.factuur_nummer))
    );
    return byFac || candidates[0];
  }

  // Fallback: exact bedrag + unieke open factuur (geen kenmerk)
  const byAmount = facturen.filter((f) =>
    amountsMatch(paid, Number(f.bedrag_inc_btw))
  );
  if (byAmount.length === 1) return byAmount[0];
  return null;
}

async function markFactuurPaidFromMutation(
  sb: SupabaseClient,
  factuur: MatchableFactuur,
  m: MoneybirdFinancialMutation
): Promise<boolean> {
  const betaaldOp = (m.date || amsterdamDatePlusDays(new Date(), 0)).slice(
    0,
    10
  );
  const autoNote = [
    `Auto-gematcht via Moneybird bank #${m.id}`,
    m.contra_account_name ? `van ${m.contra_account_name}` : null,
    m.message ? m.message.slice(0, 80) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const { data: current } = await sb
    .from("facturen")
    .select("id, status, lead_id, project_id, factuur_nummer, bedrag_inc_btw, omschrijving, notities, moneybird_sales_invoice_id")
    .eq("id", factuur.id)
    .maybeSingle();

  if (!current) return false;
  if (current.status === "betaald") return false;

  const prev = (current.notities as string | null)?.trim();
  const { error } = await sb
    .from("facturen")
    .update({
      status: "betaald",
      betaald_op: betaaldOp,
      notities: prev ? `${prev}\n${autoNote}` : autoNote,
    })
    .eq("id", factuur.id)
    .in("status", ["verzonden", "deels_betaald", "concept"]);

  if (error) {
    console.error("moneybird bank mark paid:", error.message);
    return false;
  }

  if (current.lead_id) {
    await logLeadEvent({
      leadId: current.lead_id,
      soort: "betaling",
      titel: `Factuur ${current.factuur_nummer || factuur.factuur_nummer} betaald`,
      detail: [
        formatEuro(Number(current.bedrag_inc_btw ?? factuur.bedrag_inc_btw)),
        "incl. btw",
        "via Moneybird bank",
        current.omschrijving || null,
      ]
        .filter(Boolean)
        .join(" · "),
      meta: {
        factuur_id: factuur.id,
        bron: "moneybird_bank",
        moneybird_mutation_id: m.id,
      },
    });
  }

  try {
    const { ensureNettoAanbetalingCreditfactuur } = await import(
      "@/lib/netto-creditfactuur"
    );
    await ensureNettoAanbetalingCreditfactuur(sb, factuur.id);
  } catch {
    /* best-effort */
  }
  try {
    const { notifyKlantFactuurBetaald } = await import(
      "@/lib/factuur-betaald-mail"
    );
    await notifyKlantFactuurBetaald(sb, factuur.id);
  } catch {
    /* best-effort */
  }
  if (current.project_id) {
    try {
      const { maybeAdvanceProjectNaSchouw } = await import(
        "@/lib/project-na-schouw"
      );
      await maybeAdvanceProjectNaSchouw(sb, current.project_id);
    } catch {
      /* best-effort */
    }
  }

  return true;
}

/**
 * Dagelijks: haal inkomende Moneybird-bankmutaties op en markeer
 * matchende open CRM-facturen als betaald.
 *
 * Match: bedrag ≈ factuur + kenmerk (FAC/OFF) in message/naam,
 * of uniek bedrag onder open facturen.
 * Als de CRM-factuur al een Moneybird sales_invoice_id heeft → ook linken in MB.
 */
export async function syncMoneybirdBankPayments(
  sb: SupabaseClient,
  opts?: { dryRun?: boolean }
): Promise<MoneybirdBankSyncResult> {
  const dryRun = opts?.dryRun === true;
  const result: MoneybirdBankSyncResult = {
    ok: true,
    checked: 0,
    matched: 0,
    linkedInMoneybird: 0,
    alreadyPaid: 0,
    unmatched: 0,
    errors: [],
    matches: [],
  };

  if (!moneybirdEnabled()) {
    result.ok = false;
    result.errors.push("Moneybird niet geconfigureerd");
    return result;
  }

  const mutations = await listIncomingBankMutations();
  result.checked = mutations.length;

  const { data: openRows, error } = await sb
    .from("facturen")
    .select(
      "id, factuur_nummer, bedrag_inc_btw, status, lead_id, project_id, omschrijving, notities, moneybird_sales_invoice_id, offerte_id, offertes(offerte_nummer)"
    )
    .in("status", ["verzonden", "deels_betaald"])
    .is("credit_van_factuur_id", null)
    .limit(500);

  if (error) {
    result.ok = false;
    result.errors.push(error.message);
    return result;
  }

  const openFacturen: MatchableFactuur[] = (openRows || []).map((r) => {
    const offRaw = r.offertes as
      | { offerte_nummer?: string | null }
      | { offerte_nummer?: string | null }[]
      | null;
    const off = Array.isArray(offRaw) ? offRaw[0] : offRaw;
    return {
      id: r.id as string,
      factuur_nummer: String(r.factuur_nummer || ""),
      bedrag_inc_btw: Number(r.bedrag_inc_btw || 0),
      status: String(r.status || ""),
      offerte_nummer: off?.offerte_nummer || null,
      lead_id: (r.lead_id as string | null) || null,
      project_id: (r.project_id as string | null) || null,
      omschrijving: (r.omschrijving as string | null) || null,
      notities: (r.notities as string | null) || null,
      moneybird_sales_invoice_id:
        (r.moneybird_sales_invoice_id as string | null) || null,
    };
  });

  // 1) Mutaties die al aan een MB-sales-invoice hangen
  for (const m of mutations) {
    const pays = (m.payments || []).filter(
      (p) =>
        p.invoice_type === "SalesInvoice" ||
        p.invoice_type === "ExternalSalesInvoice"
    );
    for (const p of pays) {
      const invId = String(p.invoice_id || "");
      if (!invId) continue;
      if (dryRun) {
        result.matched += 1;
        continue;
      }
      const marked = await markCrmFactuurFromMoneybird(sb, {
        moneybirdSalesInvoiceId: invId,
        status: "betaald",
        betaaldOp: m.date || p.payment_date || null,
        note: `Auto via Moneybird bankmutatie #${m.id}`,
      });
      if (marked.skipped === "al_betaald") result.alreadyPaid += 1;
      else if (marked.ok && marked.factuurId) {
        result.matched += 1;
        result.matches.push({
          mutation_id: m.id,
          amount: Number(m.amount),
          factuur_id: marked.factuurId,
          factuur_nummer: invId,
        });
      }
    }
  }

  // 2) Match op kenmerk/bedrag voor nog open CRM-facturen
  const stillOpen = openFacturen.filter((f) => f.status !== "betaald");
  const usedFactuurIds = new Set(result.matches.map((x) => x.factuur_id));

  for (const m of mutations) {
    // Skip als al via payment-link gedaan
    if ((m.payments || []).some((p) => p.invoice_id)) continue;

    const available = stillOpen.filter((f) => !usedFactuurIds.has(f.id));
    const hit = matchMutationToFactuur(m, available);
    if (!hit) {
      result.unmatched += 1;
      continue;
    }

    if (dryRun) {
      result.matched += 1;
      result.matches.push({
        mutation_id: m.id,
        amount: Number(m.amount),
        factuur_id: hit.id,
        factuur_nummer: hit.factuur_nummer,
      });
      usedFactuurIds.add(hit.id);
      continue;
    }

    const ok = await markFactuurPaidFromMutation(sb, hit, m);
    if (!ok) {
      result.alreadyPaid += 1;
      continue;
    }
    result.matched += 1;
    usedFactuurIds.add(hit.id);
    result.matches.push({
      mutation_id: m.id,
      amount: Number(m.amount),
      factuur_id: hit.id,
      factuur_nummer: hit.factuur_nummer,
    });

    const mbInv =
      hit.moneybird_sales_invoice_id ||
      (
        await sb
          .from("facturen")
          .select("moneybird_sales_invoice_id")
          .eq("id", hit.id)
          .maybeSingle()
      ).data?.moneybird_sales_invoice_id;

    if (mbInv) {
      try {
        await linkMutationToSalesInvoice({
          mutationId: m.id,
          salesInvoiceId: String(mbInv),
          priceBase: Number(m.amount),
        });
        result.linkedInMoneybird += 1;
      } catch (e) {
        result.errors.push(
          `link ${m.id}: ${e instanceof Error ? e.message : "fout"}`
        );
      }
    }
  }

  return result;
}
