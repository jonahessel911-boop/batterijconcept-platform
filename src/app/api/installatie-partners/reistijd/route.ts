import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import { errMessage } from "@/lib/errors";
import { adresRegel } from "@/lib/format";
import { resolvePartnerStartAdres } from "@/lib/start-adres";
import { travelTimeBetween } from "@/lib/travel-time";

export const runtime = "nodejs";

type AdresLead = {
  straat?: string | null;
  huisnummer?: string | null;
  toevoeging?: string | null;
  postcode?: string | null;
  plaats?: string | null;
};

function kortVertrek(address: string, label: string | null): string {
  if (label) return label;
  return address
    .replace(/,?\s*Nederland$/i, "")
    .replace(/,?\s*België$/i, "")
    .replace(/,?\s*Belgium$/i, "")
    .trim();
}

/**
 * GET /api/installatie-partners/reistijd
 *   ?partner_id=&lead_id=&project_id=
 * Eén rit van het partner-vertrekadres naar de klant, gekoppeld aan elk actief team.
 */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const partnerId = p.get("partner_id")?.trim() || "";
  const leadId = p.get("lead_id")?.trim() || "";
  const projectId = p.get("project_id")?.trim() || "";
  if (!partnerId) {
    return NextResponse.json(
      { error: "partner_id is verplicht" },
      { status: 400 }
    );
  }

  try {
    const sb = getSupabaseAdmin();
    const { data: partner, error: partnerErr } = await sb
      .from("installatie_partners")
      .select("id, naam, start_adres, actief")
      .eq("id", partnerId)
      .maybeSingle();
    if (partnerErr) throw partnerErr;
    if (!partner || partner.actief === false) {
      return NextResponse.json(
        { error: "Installateur niet gevonden" },
        { status: 404 }
      );
    }

    let lead: AdresLead | null = null;
    if (leadId) {
      const { data, error } = await sb
        .from("leads")
        .select("straat, huisnummer, toevoeging, postcode, plaats")
        .eq("id", leadId)
        .maybeSingle();
      if (error) throw error;
      lead = data;
    } else if (projectId) {
      const { data, error } = await sb
        .from("projecten")
        .select(
          "leads(straat, huisnummer, toevoeging, postcode, plaats)"
        )
        .eq("id", projectId)
        .maybeSingle();
      if (error) throw error;
      const raw = data?.leads as AdresLead | AdresLead[] | null;
      lead = Array.isArray(raw) ? raw[0] || null : raw;
    }

    const bestemming = lead ? adresRegel(lead) : "";
    if (!bestemming || bestemming === "—") {
      return NextResponse.json(
        { error: "Geen adres op de klant" },
        { status: 400 }
      );
    }

    const start = resolvePartnerStartAdres(
      (partner as { start_adres?: string | null }).start_adres
    );
    const { data: koppels, error: koppelErr } = await sb
      .from("installatie_partner_koppels")
      .select("id, naam")
      .eq("partner_id", partnerId)
      .eq("actief", true)
      .order("naam");
    if (koppelErr) throw koppelErr;

    let minuten: number | null = null;
    let afstand: string | null = null;
    try {
      const leg = await travelTimeBetween(start.address, bestemming);
      minuten = Math.max(0, Math.ceil(leg.durationSec / 60));
      afstand = leg.distanceText;
    } catch {
      minuten = null;
      afstand = null;
    }

    const vertrek = kortVertrek(start.address, start.label);
    return NextResponse.json({
      vertrek,
      vertrek_fallback: start.isFallback,
      bestemming,
      minuten,
      afstand,
      koppels: ((koppels || []) as { id: string; naam: string | null }[]).map(
        (k) => ({
          id: k.id,
          naam: (k.naam || "").trim() || "Team",
          vertrek,
          minuten,
          afstand,
        })
      ),
    });
  } catch (e) {
    return NextResponse.json(
      { error: errMessage(e, "Reistijd laden mislukt") },
      { status: 500 }
    );
  }
}
