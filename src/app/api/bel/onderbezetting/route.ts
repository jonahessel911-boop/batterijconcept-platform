import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSupabaseAdmin } from "@/lib/supabase";
import { errMessage } from "@/lib/errors";
import { COOKIE_NAME, verifySessionToken } from "@/lib/auth-session";
import { loadOnderbezettingSnapshot } from "@/lib/bel-onderbezetting";

export const runtime = "nodejs";

/**
 * GET /api/bel/onderbezetting
 * Snapshot voor de onderbezettingsbak: adviseurs met laagste vul% eerst.
 */
export async function GET() {
  try {
    const jar = await cookies();
    const session = await verifySessionToken(jar.get(COOKIE_NAME)?.value);
    if (!session?.adviseurId) {
      return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
    }

    const sb = getSupabaseAdmin();
    const snapshot = await loadOnderbezettingSnapshot(sb);

    const ranked =
      snapshot.opVulPct.length > 0
        ? snapshot.opVulPct
        : snapshot.onderbezet;

    const tekort = ranked.slice(0, 8).map((a) => ({
      id: a.id,
      naam: a.naam,
      vulPct: a.vulPct,
      vrij: a.vrij,
      onderbezet: a.onderbezet,
      voorkeurProvincies: a.voorkeurProvincies,
    }));

    return NextResponse.json({
      inBalans: snapshot.inBalans,
      prioHorizon: snapshot.prioHorizon,
      avgVulPct: snapshot.avgVulPct,
      dezeWeekKey: snapshot.dezeWeekKey,
      volgendeWeekKey: snapshot.volgendeWeekKey,
      tekort,
    });
  } catch (e) {
    return NextResponse.json(
      { error: errMessage(e) || "Onderbezetting laden mislukt" },
      { status: 500 }
    );
  }
}
