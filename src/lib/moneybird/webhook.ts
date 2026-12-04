import { createHmac, timingSafeEqual } from "crypto";

/**
 * Verifieer Moneybird-Signature header (HMAC-SHA256 van `{t}.{rawBody}`).
 * https://developer.moneybird.com/webhooks/verifying-signatures
 */
export function verifyMoneybirdSignature(
  rawBody: string | Buffer,
  header: string | null | undefined,
  secret: string,
  opts?: { maxAgeSeconds?: number; nowSec?: number }
): boolean {
  if (!header || !secret) return false;
  let t: string | null = null;
  const candidates: string[] = [];
  for (const part of header.split(",")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq);
    const value = trimmed.slice(eq + 1);
    if (key === "t") t = value;
    else if (key === "v1") candidates.push(value);
  }
  if (!t || !/^\d+$/.test(t) || candidates.length === 0) return false;

  const maxAge = opts?.maxAgeSeconds ?? 300;
  const now = opts?.nowSec ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(t)) > maxAge) return false;

  const bodyBuf = typeof rawBody === "string" ? Buffer.from(rawBody) : rawBody;
  const expectedHex = createHmac("sha256", secret)
    .update(t)
    .update(".")
    .update(bodyBuf)
    .digest("hex");
  const expected = Buffer.from(expectedHex, "utf8");

  return candidates.some((candidate) => {
    const received = Buffer.from(candidate.toLowerCase(), "utf8");
    return (
      received.length === expected.length &&
      timingSafeEqual(received, expected)
    );
  });
}

export type MoneybirdWebhookPayload = {
  action?: string;
  entity_type?: string;
  entity_id?: string | number;
  state?: string;
  webhook_token?: string;
  [key: string]: unknown;
};

export function isPaidSalesInvoiceEvent(action: string | undefined): boolean {
  if (!action) return false;
  return (
    action === "sales_invoice_state_changed_to_paid" ||
    action === "external_sales_invoice_state_changed_to_paid" ||
    (action.startsWith("sales_invoice_state_changed") &&
      action.endsWith("_to_paid"))
  );
}

export function isPartialPaymentEvent(action: string | undefined): boolean {
  return action === "payment_registered";
}
