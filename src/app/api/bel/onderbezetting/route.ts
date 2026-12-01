import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSupabaseAdmin } from "@/lib/supabase";
import { errMessage } from "@/lib/errors";
import { COOKIE_NAME, verifySessionToken } from "@/lib/auth-session";
import {
  loadOnderbezettingSnapshot,
  ONDERBEZETTING_GAP_PP,
  type AdviseurVulling,
  type WeekVulling,
} from "@/lib/bel-onderbezetting";

export const runtime = "nodejs";

function weekInBalans(vuls: Array<number | null>): boolean {
  const nums = vuls.filter((v): v is number => v != null);
  if (nums.length < 2) return true;
  return Math.max(...nums) - Math.min(...nums) <= ONDERBEZETTING_GAP_PP;
}

function rankWeek(
  adviseurs: AdviseurVulling[],
  pick: (a: AdviseurVulling) => WeekVulling
) {
  return adviseurs
    .map((a) => {
      const w = pick(a);
      return {
        id: a.id,
        naam: a.naam,
        vulPct: w.vulPct,
        vrij: w.vrij,
        voorkeurProvincies: a.voorkeurProvincies,
      };
    })
    .filter((a) => a.vulPct != null)
    .sort(
      (x, y) =>
        (x.vulPct ?? 100) - (y.vulPct ?? 100) ||
        y.vrij - x.vrij ||
        x.naam.localeCompare(y.naam, "nl")
    )
    .slice(0, 5);
}

/**
 * GET /api/bel/onderbezetting
 * Snapshot voor de onderbezettingsbak: vul% deze + volgende week.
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

    const tekortDezeWeek = rankWeek(snapshot.adviseurs, (a) => a.dezeWeek);
    const tekortVolgendeWeek = rankWeek(
      snapshot.adviseurs,
      (a) => a.volgendeWeek
    );

    const dezeInBalans = weekInBalans(
      snapshot.adviseurs.map((a) => a.dezeWeek.vulPct)
    );
    const volgendeInBalans = weekInBalans(
      snapshot.adviseurs.map((a) => a.volgendeWeek.vulPct)
    );

    const avgFor = (rows: { vulPct: number | null }[]) => {
      const nums = rows
        .map((r) => r.vulPct)
        .filter((v): v is number => v != null);
      if (nums.length === 0) return null;
      return Math.round((nums.reduce((s, v) => s + v, 0) / nums.length) * 10) / 10;
    };

    return NextResponse.json({
      inBalans: snapshot.inBalans,
      prioHorizon: snapshot.prioHorizon,
      avgVulPct: snapshot.avgVulPct,
      dezeWeekKey: snapshot.dezeWeekKey,
      volgendeWeekKey: snapshot.volgendeWeekKey,
      dezeInBalans,
      volgendeInBalans,
      avgDezeWeek: avgFor(tekortDezeWeek),
      avgVolgendeWeek: avgFor(tekortVolgendeWeek),
      tekortDezeWeek,
      tekortVolgendeWeek,
      /** @deprecated gebruik tekortDezeWeek / tekortVolgendeWeek */
      tekort:
        snapshot.prioHorizon === "volgende_week"
          ? tekortVolgendeWeek
          : tekortDezeWeek,
    });
  } catch (e) {
    return NextResponse.json(
      { error: errMessage(e) || "Onderbezetting laden mislukt" },
      { status: 500 }
    );
  }
}
