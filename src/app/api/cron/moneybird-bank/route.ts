import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import { moneybirdConfigured } from "@/lib/moneybird/config";
import { syncMoneybirdBankPayments } from "@/lib/moneybird/sync-bank";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * GET /api/cron/moneybird-bank
 * Dagelijks: inkomende Moneybird-bankmutaties → CRM-factuur betaald.
 *
 * Auth: Authorization: Bearer CRON_SECRET (of ?secret=)
 * ?dry=1 → alleen matchen, niets schrijven
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers.get("authorization");
    const q = url.searchParams.get("secret");
    if (auth !== `Bearer ${secret}` && q !== secret) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const cfg = moneybirdConfigured();
  if (!cfg.ok) {
    return NextResponse.json(
      { ok: false, error: "Moneybird niet geconfigureerd", missing: cfg.missing },
      { status: 503 }
    );
  }

  const dryRun = url.searchParams.get("dry") === "1";

  try {
    const sb = getSupabaseAdmin();
    const result = await syncMoneybirdBankPayments(sb, { dryRun });
    return NextResponse.json({ dryRun, ...result });
  } catch (e) {
    console.error("cron moneybird-bank:", e);
    return NextResponse.json(
      {
        ok: false,
        error: e instanceof Error ? e.message : "Sync mislukt",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  return GET(req);
}
