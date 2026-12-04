import type { SupabaseClient } from "@supabase/supabase-js";
import { formatEuro } from "@/lib/format";
import { logLeadEvent } from "@/lib/lead-events";
import { amsterdamDatePlusDays } from "@/lib/factuur-betaling";

/**
 * Zet CRM-factuur op betaald/deels_betaald na Moneybird-webhook.
 * Side-effects gelijk aan bunq/manual mark-paid.
 */
export async function markCrmFactuurFromMoneybird(
  sb: SupabaseClient,
  opts: {
    moneybirdSalesInvoiceId: string;
    status: "betaald" | "deels_betaald";
    betaaldOp?: string | null;
    note?: string | null;
  }
): Promise<{ ok: boolean; factuurId?: string; skipped?: string }> {
  const mbId = opts.moneybirdSalesInvoiceId.trim();
  if (!mbId) return { ok: false, skipped: "missing_moneybird_id" };

  const { data: factuur, error } = await sb
    .from("facturen")
    .select(
      "id, status, lead_id, project_id, factuur_nummer, bedrag_inc_btw, omschrijving, notities, moneybird_sales_invoice_id"
    )
    .eq("moneybird_sales_invoice_id", mbId)
    .maybeSingle();

  if (error) {
    if (
      error.code === "42703" ||
      error.message?.includes("moneybird_sales_invoice_id")
    ) {
      return { ok: false, skipped: "migratie_ontbreekt" };
    }
    console.error("moneybird mark paid lookup:", error.message);
    return { ok: false, skipped: error.message };
  }
  if (!factuur) return { ok: false, skipped: "factuur_niet_gevonden" };

  if (factuur.status === "betaald" && opts.status === "betaald") {
    return { ok: true, factuurId: factuur.id, skipped: "al_betaald" };
  }
  if (
    factuur.status !== "verzonden" &&
    factuur.status !== "deels_betaald" &&
    factuur.status !== "concept"
  ) {
    return { ok: true, factuurId: factuur.id, skipped: `status_${factuur.status}` };
  }

  const betaaldOp =
    opts.betaaldOp?.slice(0, 10) || amsterdamDatePlusDays(new Date(), 0);
  const autoNote =
    opts.note?.trim() ||
    `Auto-gematcht via Moneybird #${mbId} (${opts.status})`;
  const prev = (factuur.notities as string | null)?.trim();
  const patch: Record<string, unknown> = {
    status: opts.status,
    notities: prev ? `${prev}\n${autoNote}` : autoNote,
  };
  if (opts.status === "betaald") {
    patch.betaald_op = betaaldOp;
  }

  const { error: upErr } = await sb
    .from("facturen")
    .update(patch)
    .eq("id", factuur.id);

  if (upErr) {
    console.error("moneybird mark paid update:", upErr.message);
    return { ok: false, skipped: upErr.message };
  }

  if (opts.status === "betaald" && factuur.lead_id) {
    await logLeadEvent({
      leadId: factuur.lead_id,
      soort: "betaling",
      titel: `Factuur ${factuur.factuur_nummer || factuur.id.slice(0, 8)} betaald`,
      detail: [
        formatEuro(Number(factuur.bedrag_inc_btw || 0)),
        "incl. btw",
        "via Moneybird",
        factuur.omschrijving || null,
      ]
        .filter(Boolean)
        .join(" · "),
      meta: {
        factuur_id: factuur.id,
        bron: "moneybird",
        moneybird_sales_invoice_id: mbId,
      },
    });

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

    if (factuur.project_id) {
      try {
        const { maybeAdvanceProjectNaSchouw } = await import(
          "@/lib/project-na-schouw"
        );
        await maybeAdvanceProjectNaSchouw(sb, factuur.project_id);
      } catch {
        /* best-effort */
      }
    }
  }

  return { ok: true, factuurId: factuur.id };
}
