import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import { errMessage } from "@/lib/errors";
import { sendEmail } from "@/lib/email/postmark";
import { replyToForLeadAdviseur } from "@/lib/email/adviseur-reply-to";
import {
  LEAD_GEEN_CONTACT_1_SUBJECT,
  LEAD_GEEN_CONTACT_3_SUBJECT,
  leadGeenContact1Email,
  leadGeenContact3Email,
} from "@/lib/email/aanmeld-mail";
import { herplanGeprobeerdTeBellenEmail } from "@/lib/email/templates";
import { logLeadEvent } from "@/lib/lead-events";
import {
  MAX_BELPOGINGEN,
  MAX_HERPLAN_BELPOGINGEN,
} from "@/lib/bel-queue";

export const runtime = "nodejs";

/**
 * POST /api/leads/[id]/geen-contact-mail
 * Body: { poging: number, herplan?: boolean }
 * Normaal: mail bij poging 1 of 3.
 * Herplan: “we hebben je geprobeerd te bellen” (elke poging).
 */
export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const { id } = await ctx.params;
  let body: { poging?: number; herplan?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Ongeldige JSON" }, { status: 400 });
  }

  const herplan = Boolean(body.herplan);
  const max = herplan ? MAX_HERPLAN_BELPOGINGEN : MAX_BELPOGINGEN;
  const poging = Number(body.poging);
  if (!Number.isFinite(poging) || poging < 1 || poging > max) {
    return NextResponse.json(
      { error: `poging moet tussen 1 en ${max} liggen` },
      { status: 400 }
    );
  }
  if (!herplan && poging !== 1 && poging !== 3) {
    return NextResponse.json(
      { error: "poging moet 1 of 3 zijn" },
      { status: 400 }
    );
  }

  try {
    const sb = getSupabaseAdmin();
    const { data: lead, error } = await sb
      .from("leads")
      .select("id, naam, email")
      .eq("id", id)
      .maybeSingle();

    if (error) throw error;
    if (!lead) {
      return NextResponse.json({ error: "Lead niet gevonden" }, { status: 404 });
    }

    const email = (lead.email || "").trim();
    if (!email) {
      return NextResponse.json(
        { ok: false, skipped: true, reason: "geen_email" },
        { status: 200 }
      );
    }

    const naam = lead.naam || "klant";
    let subject: string;
    let html: string;
    let tag: string;
    let titel: string;

    if (herplan) {
      subject = "We hebben je geprobeerd te bellen — Batterijconcept";
      html = herplanGeprobeerdTeBellenEmail({ naam });
      tag = `lead-herplan-geen-contact-${poging}`;
      titel = `Herplan geen-contact mail #${poging} verstuurd`;
    } else {
      const isFirst = poging === 1;
      subject = isFirst
        ? LEAD_GEEN_CONTACT_1_SUBJECT
        : LEAD_GEEN_CONTACT_3_SUBJECT;
      html = isFirst
        ? leadGeenContact1Email({ naam })
        : leadGeenContact3Email({ naam });
      tag = isFirst ? "lead-geen-contact-1" : "lead-geen-contact-3";
      titel = isFirst
        ? "Geen-contact mail #1 verstuurd"
        : "Geen-contact mail #3 verstuurd";
    }

    const result = await sendEmail({
      to: email,
      subject,
      html,
      tag,
      replyTo: await replyToForLeadAdviseur(sb, id),
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error || "Mail versturen mislukt" },
        { status: 502 }
      );
    }

    await logLeadEvent({
      leadId: id,
      soort: "contact",
      titel,
      detail: subject,
      meta: { poging, herplan, tag, messageId: result.messageId || null },
    });

    return NextResponse.json({
      ok: true,
      poging,
      herplan,
      messageId: result.messageId,
    });
  } catch (e) {
    return NextResponse.json(
      { error: errMessage(e, "Geen-contact mail mislukt") },
      { status: 500 }
    );
  }
}
