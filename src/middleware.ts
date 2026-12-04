import { NextRequest, NextResponse } from "next/server";
import { COOKIE_NAME, verifySessionToken } from "@/lib/auth-session";

function isPublicPath(pathname: string): boolean {
  if (pathname === "/login") return true;
  if (pathname.startsWith("/werkenbij")) return true;
  if (pathname.startsWith("/offerte/")) return true;
  if (pathname.startsWith("/afspraak/")) return true;
  if (pathname.startsWith("/installatie/")) return true;
  if (pathname.startsWith("/warmtefonds/")) return true;
  if (pathname.startsWith("/track/")) return true;
  if (pathname.startsWith("/api/werkenbij")) return true;
  if (pathname.startsWith("/api/webhook/")) return true;
  if (pathname.startsWith("/api/webhooks/")) return true;
  if (pathname.startsWith("/api/unite/webhook")) return true;
  if (pathname.startsWith("/api/fonio/")) return true;
  if (pathname.startsWith("/api/cron/")) return true;
  if (pathname.startsWith("/api/tiktok/oauth")) return true;
  if (pathname.startsWith("/api/v1")) return true;
  if (pathname.startsWith("/api/auth/login")) return true;
  if (pathname.startsWith("/api/installatie-partners/google/callback"))
    return true;

  // Alleen klant manage-token routes (capability URL).
  // Staff: /api/afspraken/afboek, niet-gelopen-adviseur → sessie vereist.
  if (
    /^\/api\/afspraken\/[^/]+(?:\/(?:calendar|agenda-track))?\/?$/.test(
      pathname
    )
  ) {
    return true;
  }

  if (
    pathname.startsWith("/api/installatie/") &&
    pathname !== "/api/installatie/"
  ) {
    return true;
  }

  if (
    pathname.startsWith("/api/warmtefonds/") &&
    pathname !== "/api/warmtefonds/"
  ) {
    return true;
  }

  if (pathname.startsWith("/api/track/")) {
    return true;
  }

  if (pathname === "/api/email-preview/calendar") {
    return true;
  }

  if (/^\/api\/offertes\/[^/]+\/sign\/?$/.test(pathname)) {
    return true;
  }

  return false;
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // TikTok Ads redirect_uri is de site-root: ?auth_code=…&state=…
  const authCode = req.nextUrl.searchParams.get("auth_code");
  if (
    authCode &&
    (pathname === "/" || pathname === "/login")
  ) {
    const url = req.nextUrl.clone();
    url.pathname = "/api/tiktok/oauth";
    return NextResponse.redirect(url);
  }

  if (isPublicPath(pathname)) {
    if (pathname === "/login") {
      const token = req.cookies.get(COOKIE_NAME)?.value;
      if (await verifySessionToken(token)) {
        return NextResponse.redirect(new URL("/", req.url));
      }
    }
    return NextResponse.next();
  }

  const token = req.cookies.get(COOKIE_NAME)?.value;
  const session = await verifySessionToken(token);

  if (!session) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
    }
    const login = new URL("/login", req.url);
    if (pathname !== "/") {
      login.searchParams.set("next", pathname);
    }
    return NextResponse.redirect(login);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico)$).*)",
  ],
};
