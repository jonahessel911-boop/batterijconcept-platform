/**
 * Registreer / toon de Moneybird payment-webhook.
 *
 *   npx tsx scripts/configure-moneybird-webhook.ts
 *   npx tsx scripts/configure-moneybird-webhook.ts --create
 *
 * Vereist: MONEYBIRD_TOKEN + MONEYBIRD_ADMINISTRATION_ID
 * (TAX_RATE / LEDGER mogen later; alleen settings-scope nodig voor list/create).
 *
 * Bij --create: print MONEYBIRD_WEBHOOK_SECRET (alleen één keer zichtbaar) —
 * zet die in Vercel + .env.local.
 */

import { readFileSync, existsSync } from "fs";
import { resolve } from "path";
import {
  createMoneybirdWebhook,
  listMoneybirdWebhooks,
  moneybirdWebhookUrl,
  MONEYBIRD_PAYMENT_EVENTS,
} from "../src/lib/moneybird/webhooks-api";

function loadEnv() {
  for (const file of [".env.local", ".env"]) {
    const p = resolve(process.cwd(), file);
    if (!existsSync(p)) continue;
    for (const line of readFileSync(p, "utf8").split("\n")) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (!m || process.env[m[1]]) continue;
      let v = m[2].trim();
      if (
        (v.startsWith('"') && v.endsWith('"')) ||
        (v.startsWith("'") && v.endsWith("'"))
      ) {
        v = v.slice(1, -1);
      }
      process.env[m[1]] = v;
    }
  }
}

async function main() {
  loadEnv();
  const create = process.argv.includes("--create");
  const url = moneybirdWebhookUrl();

  if (!process.env.MONEYBIRD_TOKEN?.trim()) {
    console.error("MONEYBIRD_TOKEN ontbreekt in .env.local");
    process.exit(1);
  }
  if (!process.env.MONEYBIRD_ADMINISTRATION_ID?.trim()) {
    console.error("MONEYBIRD_ADMINISTRATION_ID ontbreekt in .env.local");
    process.exit(1);
  }

  // list/create hoeven geen tax/ledger — tijdelijk dummies zodat client enabled is
  if (!process.env.MONEYBIRD_TAX_RATE_ID?.trim()) {
    process.env.MONEYBIRD_TAX_RATE_ID = "webhook-setup";
  }
  if (!process.env.MONEYBIRD_LEDGER_ACCOUNT_ID?.trim()) {
    process.env.MONEYBIRD_LEDGER_ACCOUNT_ID = "webhook-setup";
  }

  console.log("Target URL:", url);

  const existing = await listMoneybirdWebhooks();
  const match = existing.filter((w) => (w.url || "").replace(/\/$/, "") === url);

  if (match.length) {
    console.log(`\nBestaande webhook(s) op deze URL (${match.length}):`);
    for (const w of match) {
      console.log({
        id: w.id,
        events: w.enabled_events,
        deactivated_at: w.deactivated_at,
        last_http_status: w.last_http_status,
      });
    }
    if (!create) {
      console.log(
        "\nAl geregistreerd. Secret zie je niet opnieuw — alleen bij create."
      );
      console.log("Gebruik --create alleen als je een nieuwe webhook nodig hebt.");
      return;
    }
  } else {
    console.log("\nGeen webhook op deze URL gevonden.");
  }

  if (!create) {
    console.log("\nRun met --create om te registreren:");
    console.log("  npx tsx scripts/configure-moneybird-webhook.ts --create");
    console.log("Events:", MONEYBIRD_PAYMENT_EVENTS.join(", "));
    return;
  }

  const created = await createMoneybirdWebhook({ url });
  console.log("\nWebhook aangemaakt:");
  console.log({
    id: created.id,
    url: created.url,
    events: created.enabled_events,
  });
  if (created.secret) {
    console.log("\nZet dit in Vercel + .env.local (secret is maar één keer zichtbaar):");
    console.log(`MONEYBIRD_WEBHOOK_SECRET=${created.secret}`);
  } else {
    console.warn("Geen secret in response — check Moneybird UI.");
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
