import { mbGet, mbPost } from "@/lib/moneybird/client";

export type MoneybirdWebhook = {
  id: string;
  url?: string | null;
  enabled_events?: string[] | null;
  token?: string | null;
  secret?: string | null;
  deactivated_at?: string | null;
  last_http_status?: number | string | null;
};

export const MONEYBIRD_PAYMENT_EVENTS = [
  "sales_invoice_state_changed_to_paid",
  "payment_registered",
] as const;

export function moneybirdWebhookUrl(baseUrl?: string | null): string {
  const base = (
    baseUrl ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://platform.batterijconcept.nl"
  )
    .trim()
    .replace(/\/$/, "");
  return `${base}/api/webhooks/moneybird`;
}

export async function listMoneybirdWebhooks(): Promise<MoneybirdWebhook[]> {
  const rows = await mbGet<MoneybirdWebhook[] | { error?: string }>(
    "/webhooks.json"
  );
  return Array.isArray(rows) ? rows : [];
}

export async function createMoneybirdWebhook(opts: {
  url: string;
  enabledEvents?: string[];
}): Promise<MoneybirdWebhook> {
  return mbPost<MoneybirdWebhook>("/webhooks.json", {
    url: opts.url,
    enabled_events: opts.enabledEvents || [...MONEYBIRD_PAYMENT_EVENTS],
  });
}
