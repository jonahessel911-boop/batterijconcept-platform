import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import { moneybirdWebhookSecret } from "@/lib/moneybird/config";
import { getSalesInvoice } from "@/lib/moneybird/sales-invoices";
import { markCrmFactuurFromMoneybird } from "@/lib/moneybird/mark-paid";
import {
  isPaidSalesInvoiceEvent,
  isPartialPaymentEvent,
  verifyMoneybirdSignature,
  type MoneybirdWebhookPayload,
} from "@/lib/moneybird/webhook";

export const runtime = "nodejs";

/**
 * POST /api/webhooks/moneybird
 *
 * Registreer in Moneybird (settings scope):
 *   url = https://…/api/webhooks/moneybird
 *   enabled_events = sales_invoice_state_changed_to_paid, payment_registered
 * Bewaar response.secret als MONEYBIRD_WEBHOOK_SECRET.
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const secret = moneybirdWebhookSecret();
  const signature = req.headers.get("moneybird-signature");
  const allowUnsigned =
    process.env.MONEYBIRD_WEBHOOK_ALLOW_UNSIGNED === "1";

  if (secret) {
    if (!verifyMoneybirdSignature(rawBody, signature, secret)) {
      return NextResponse.json({ error: "Ongeldige signature" }, { status: 401 });
    }
  } else if (!allowUnsigned) {
    // Zonder secret toch 200: Moneybird checkt de URL bij registratie.
    // Zet MONEYBIRD_WEBHOOK_SECRET zodra de webhook is aangemaakt.
    console.warn(
      "moneybird webhook: MONEYBIRD_WEBHOOK_SECRET ontbreekt — unsigned toegestaan tot secret is gezet"
    );
  }

  let payload: MoneybirdWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as MoneybirdWebhookPayload;
  } catch {
    return NextResponse.json({ error: "Ongeldige JSON" }, { status: 400 });
  }

  const action = String(payload.action || "");
  const entityId = String(payload.entity_id || "");
  const entityType = String(payload.entity_type || "");
  const idempotencyKey =
    req.headers.get("idempotency-key")?.trim() ||
    `${action}:${entityType}:${entityId}:${rawBody.slice(0, 64)}`;

  const sb = getSupabaseAdmin();

  // Idempotency
  const { data: existing } = await sb
    .from("moneybird_webhook_events")
    .select("idempotency_key")
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();
  if (existing) {
    return NextResponse.json({ ok: true, duplicate: true });
  }

  let factuurId: string | undefined;
  let result: { ok: boolean; skipped?: string } = { ok: true };

  try {
    if (isPaidSalesInvoiceEvent(action) && entityId) {
      // Bevestig state bij Moneybird (best-effort)
      try {
        const inv = await getSalesInvoice(entityId);
        if (inv.state && inv.state !== "paid") {
          result = { ok: true, skipped: `state_${inv.state}` };
        } else {
          const marked = await markCrmFactuurFromMoneybird(sb, {
            moneybirdSalesInvoiceId: entityId,
            status: "betaald",
          });
          factuurId = marked.factuurId;
          result = marked;
        }
      } catch {
        const marked = await markCrmFactuurFromMoneybird(sb, {
          moneybirdSalesInvoiceId: entityId,
          status: "betaald",
        });
        factuurId = marked.factuurId;
        result = marked;
      }
    } else if (isPartialPaymentEvent(action) && entityId) {
      // payment_registered: entity kan Payment zijn — probeer sales invoice uit payload
      const salesInvoiceId =
        String(
          (payload as { entity?: { invoice_id?: string | number } }).entity
            ?.invoice_id ||
            (payload as { sales_invoice_id?: string | number })
              .sales_invoice_id ||
            ""
        ) || entityId;

      try {
        const inv = await getSalesInvoice(salesInvoiceId);
        const state = String(inv.state || "");
        if (state === "paid") {
          const marked = await markCrmFactuurFromMoneybird(sb, {
            moneybirdSalesInvoiceId: salesInvoiceId,
            status: "betaald",
          });
          factuurId = marked.factuurId;
          result = marked;
        } else if (state === "pending_payment" || state === "open" || state === "reminded" || state === "late") {
          const unpaid = Number(inv.total_unpaid || 0);
          const paid = Number(inv.total_paid || 0);
          if (paid > 0 && unpaid > 0) {
            const marked = await markCrmFactuurFromMoneybird(sb, {
              moneybirdSalesInvoiceId: salesInvoiceId,
              status: "deels_betaald",
            });
            factuurId = marked.factuurId;
            result = marked;
          } else {
            result = { ok: true, skipped: "geen_deels_bedrag" };
          }
        } else {
          result = { ok: true, skipped: `state_${state || "onbekend"}` };
        }
      } catch (e) {
        console.error("moneybird payment_registered:", e);
        result = { ok: true, skipped: "payment_lookup_mislukt" };
      }
    } else {
      result = { ok: true, skipped: "ignored_action" };
    }
  } catch (e) {
    console.error("moneybird webhook:", e);
    // 200 zodat Moneybird niet eindeloos retry't op codebugs; log wel
    result = {
      ok: false,
      skipped: e instanceof Error ? e.message : "webhook_fout",
    };
  }

  await sb
    .from("moneybird_webhook_events")
    .insert({
      idempotency_key: idempotencyKey,
      action: action || null,
      entity_type: entityType || null,
      entity_id: entityId || null,
      factuur_id: factuurId || null,
      payload,
    })
    .then(({ error }) => {
      if (error && !error.message?.includes("moneybird_webhook_events")) {
        console.error("moneybird_webhook_events:", error.message);
      }
    });

  return NextResponse.json({
    action,
    factuur_id: factuurId || null,
    ok: result.ok,
    skipped: result.skipped || null,
  });
}

export async function GET() {
  return NextResponse.json({
    endpoint: "/api/webhooks/moneybird",
    method: "POST",
    events: [
      "sales_invoice_state_changed_to_paid",
      "payment_registered",
    ],
    auth: "Moneybird-Signature + MONEYBIRD_WEBHOOK_SECRET",
  });
}
