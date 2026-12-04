import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import { requireBackofficeSession } from "@/lib/auth-require-backoffice";
import { moneybirdEnabled } from "@/lib/moneybird/client";
import { getSalesInvoice } from "@/lib/moneybird/sales-invoices";
import { markCrmFactuurFromMoneybird } from "@/lib/moneybird/mark-paid";

export const runtime = "nodejs";

/**
 * POST /api/moneybird/sync-paid
 * Vanger: open CRM-facturen met Moneybird-id opnieuw checken (als webhook miste).
 */
export async function POST() {
  const auth = await requireBackofficeSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!moneybirdEnabled()) {
    return NextResponse.json(
      { error: "Moneybird niet geconfigureerd" },
      { status: 503 }
    );
  }

  const sb = getSupabaseAdmin();
  const { data: rows, error } = await sb
    .from("facturen")
    .select("id, moneybird_sales_invoice_id, status")
    .not("moneybird_sales_invoice_id", "is", null)
    .in("status", ["verzonden", "deels_betaald"])
    .limit(100);

  if (error) {
    return NextResponse.json(
      { error: error.message },
      { status: 500 }
    );
  }

  const results: {
    factuur_id: string;
    moneybird_id: string;
    ok: boolean;
    skipped?: string;
  }[] = [];

  for (const row of rows || []) {
    const mbId = String(row.moneybird_sales_invoice_id || "");
    if (!mbId) continue;
    try {
      const inv = await getSalesInvoice(mbId);
      const state = String(inv.state || "");
      if (state === "paid") {
        const r = await markCrmFactuurFromMoneybird(sb, {
          moneybirdSalesInvoiceId: mbId,
          status: "betaald",
        });
        results.push({
          factuur_id: row.id,
          moneybird_id: mbId,
          ok: r.ok,
          skipped: r.skipped,
        });
      } else {
        const unpaid = Number(inv.total_unpaid || 0);
        const paid = Number(inv.total_paid || 0);
        if (paid > 0 && unpaid > 0) {
          const r = await markCrmFactuurFromMoneybird(sb, {
            moneybirdSalesInvoiceId: mbId,
            status: "deels_betaald",
          });
          results.push({
            factuur_id: row.id,
            moneybird_id: mbId,
            ok: r.ok,
            skipped: r.skipped,
          });
        } else {
          results.push({
            factuur_id: row.id,
            moneybird_id: mbId,
            ok: true,
            skipped: `state_${state || "onbekend"}`,
          });
        }
      }
    } catch (e) {
      results.push({
        factuur_id: row.id,
        moneybird_id: mbId,
        ok: false,
        skipped: e instanceof Error ? e.message : "fout",
      });
    }
  }

  return NextResponse.json({
    ok: true,
    checked: results.length,
    results,
  });
}
