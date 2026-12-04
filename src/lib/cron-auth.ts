import { NextResponse } from "next/server";

/**
 * Fail-closed cron auth.
 * Zonder CRON_SECRET → 503 (niet open laten).
 * Accepteert Authorization: Bearer <secret> (voorkeur)
 * of ?secret= (legacy / sommige schedulers).
 */
export function requireCronSecret(req: Request):
  | { ok: true }
  | { ok: false; response: NextResponse } {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "CRON_SECRET niet geconfigureerd" },
        { status: 503 }
      ),
    };
  }

  const auth = req.headers.get("authorization");
  const q = new URL(req.url).searchParams.get("secret");
  if (auth === `Bearer ${secret}` || q === secret) {
    return { ok: true };
  }

  return {
    ok: false,
    response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
  };
}
