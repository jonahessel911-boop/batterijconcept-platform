import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { COOKIE_NAME, verifySessionToken } from "@/lib/auth-session";
import { isAdminAdviseur, isAdminEmail } from "@/lib/admin-adviseur";
import { checkApexVoorraad } from "@/lib/apex-voorraad";
import { errMessage } from "@/lib/errors";

export const runtime = "nodejs";

async function requirePurchasingAccess() {
  const jar = await cookies();
  const raw = await verifySessionToken(jar.get(COOKIE_NAME)?.value);
  if (!raw) return { error: "Niet ingelogd", status: 401 as const };
  const { resolveLiveSession } = await import("@/lib/auth-require-admin");
  const session = await resolveLiveSession(raw);
  const mag =
    session.rol === "admin" ||
    session.rol === "backoffice" ||
    isAdminEmail(session.email) ||
    isAdminAdviseur({ naam: session.naam, email: session.email });
  if (!mag) {
    return {
      error: `Geen toegang (rol: ${session.rol})`,
      status: 403 as const,
    };
  }
  return { session };
}

/**
 * POST /api/inkoop/voorraad
 * Checkt of de regels op voorraad zijn bij Apex (Shopify product.js).
 */
export async function POST(req: NextRequest) {
  const access = await requirePurchasingAccess();
  if ("error" in access) {
    return NextResponse.json(
      { error: access.error },
      { status: access.status }
    );
  }
  try {
    const body = (await req.json()) as {
      items?: { key?: string; sku?: string | null; label?: string }[];
    };
    const items = (Array.isArray(body.items) ? body.items : [])
      .slice(0, 40)
      .map((item) => ({
        key: String(item.key || "").trim(),
        sku: item.sku ?? null,
        label: String(item.label || "").trim(),
      }))
      .filter((item) => item.key && item.label);
    if (items.length === 0) {
      return NextResponse.json(
        { error: "Geen producten om te checken." },
        { status: 400 }
      );
    }
    const result = await checkApexVoorraad(items);
    return NextResponse.json({ items: result });
  } catch (e) {
    return NextResponse.json({ error: errMessage(e) }, { status: 500 });
  }
}
