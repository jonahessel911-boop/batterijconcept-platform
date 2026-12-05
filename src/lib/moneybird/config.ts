/**
 * Moneybird-integratie (klantfacturen + betaald-webhooks).
 *
 * Env:
 *   MONEYBIRD_TOKEN
 *   MONEYBIRD_ADMINISTRATION_ID
 *   MONEYBIRD_TAX_RATE_ID          — BTW 21% (of passend tarief)
 *   MONEYBIRD_LEDGER_ACCOUNT_ID    — omzet-grootboek
 *   MONEYBIRD_WEBHOOK_SECRET       — signing secret van webhook-registratie
 *   MONEYBIRD_PILOT_SOORT          — default "all" (klant-verkoopfacturen; credits nooit)
 *                                    "aanbetaling" = alleen aanbetalingsfacturen
 */

export type MoneybirdPilotSoort = "aanbetaling" | "all";

export function moneybirdConfigured(): { ok: boolean; missing: string[] } {
  const missing: string[] = [];
  if (!process.env.MONEYBIRD_TOKEN?.trim()) missing.push("MONEYBIRD_TOKEN");
  if (!process.env.MONEYBIRD_ADMINISTRATION_ID?.trim()) {
    missing.push("MONEYBIRD_ADMINISTRATION_ID");
  }
  if (!process.env.MONEYBIRD_TAX_RATE_ID?.trim()) {
    missing.push("MONEYBIRD_TAX_RATE_ID");
  }
  if (!process.env.MONEYBIRD_LEDGER_ACCOUNT_ID?.trim()) {
    missing.push("MONEYBIRD_LEDGER_ACCOUNT_ID");
  }
  return { ok: missing.length === 0, missing };
}

export function moneybirdWebhookSecret(): string | null {
  return process.env.MONEYBIRD_WEBHOOK_SECRET?.trim() || null;
}

export function moneybirdPilotSoort(): MoneybirdPilotSoort {
  const raw = (process.env.MONEYBIRD_PILOT_SOORT || "all")
    .trim()
    .toLowerCase();
  return raw === "aanbetaling" ? "aanbetaling" : "all";
}

export function moneybirdEnv() {
  return {
    token: process.env.MONEYBIRD_TOKEN?.trim() || "",
    administrationId: process.env.MONEYBIRD_ADMINISTRATION_ID?.trim() || "",
    taxRateId: process.env.MONEYBIRD_TAX_RATE_ID?.trim() || "",
    ledgerAccountId: process.env.MONEYBIRD_LEDGER_ACCOUNT_ID?.trim() || "",
  };
}
