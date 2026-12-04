import { NextRequest, NextResponse } from "next/server";
import { addMinutes, differenceInMinutes } from "date-fns";
import { getSupabaseAdmin } from "@/lib/supabase";
import { appBaseUrl, sendEmail } from "@/lib/email/postmark";
import { replyToForAfspraak } from "@/lib/email/adviseur-reply-to";
import {
  afspraakGeannuleerdAdviseurEmail,
  afspraakGeannuleerdKlantEmail,
} from "@/lib/email/templates";
import {
  afspraakBevestigingSequenceEmail,
  afspraakMailVars,
} from "@/lib/email/afspraak-sequence";
import {
  generateAvailableSlots,
  HUISBEZOEK_PLAN_DAYS_AHEAD,
} from "@/lib/slots";
import { blockingBusySlots, hasBlockingOverlap } from "@/lib/afspraak-busy";
import { syncLeadNaAfspraak } from "@/lib/afspraak-lead-status";
import {
  afspraakBlokkeertAgenda,
  afspraakDuurMinuten,
  afspraakMagOverBezetSlot,
  afspraakStuurtMail,
} from "@/lib/afspraak-soort";
import {
  filterSlotsByAfblokkingen,
  filterSlotsByStartdatum,
  filterSlotsByBeschikbaarheid,
  isBeforeStartdatum,
  isSlotAfgeblokt,
  loadAfblokkingen,
  loadSlotVrijgaven,
  loadUnavailableWeekKeys,
  weekKeyFromDate,
  weekKeyString,
  dayKeyAmsterdam,
} from "@/lib/adviseur-beschikbaarheid";
import { addDays, getISOWeekYear } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { AMSTERDAM_TZ, appendVerzetNotitie } from "@/lib/format";

export const runtime = "nodejs";

/** Minimale publieke afspraak-DTO (geen interne notities / PII buiten adres). */
function toPublicAfspraak(row: {
  id: string;
  start_at: string;
  end_at?: string | null;
  status: string;
  soort?: string | null;
  leads?: unknown;
  adviseurs?: unknown;
}) {
  const leadRaw = Array.isArray(row.leads) ? row.leads[0] : row.leads;
  const advRaw = Array.isArray(row.adviseurs)
    ? row.adviseurs[0]
    : row.adviseurs;
  const lead = (leadRaw || null) as {
    naam?: string | null;
    straat?: string | null;
    huisnummer?: string | null;
    toevoeging?: string | null;
    postcode?: string | null;
    plaats?: string | null;
  } | null;
  const adviseur = (advRaw || null) as { naam?: string | null } | null;

  return {
    id: row.id,
    start_at: row.start_at,
    end_at: row.end_at ?? null,
    status: row.status,
    soort: row.soort ?? null,
    leads: lead
      ? {
          naam: lead.naam ?? null,
          straat: lead.straat ?? null,
          huisnummer: lead.huisnummer ?? null,
          toevoeging: lead.toevoeging ?? null,
          postcode: lead.postcode ?? null,
          plaats: lead.plaats ?? null,
        }
      : null,
    adviseurs: adviseur ? { naam: adviseur.naam ?? null } : null,
  };
}

const PUBLIC_AFSPRAAK_SELECT =
  "id, adviseur_id, start_at, end_at, status, soort, leads(naam, straat, huisnummer, toevoeging, postcode, plaats), adviseurs!adviseur_id(naam, startdatum)";

/** GET /api/afspraken/[token] — publieke afspraak + slots */
export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ token: string }> }
) {
  const { token } = await ctx.params;
  try {
    const sb = getSupabaseAdmin();
    const { data: afspraak, error } = await sb
      .from("afspraken")
      .select(PUBLIC_AFSPRAAK_SELECT)
      .eq("manage_token", token)
      .single();

    if (error || !afspraak) {
      return NextResponse.json({ error: "Afspraak niet gevonden" }, { status: 404 });
    }

    const busy = await blockingBusySlots(
      sb,
      afspraak.adviseur_id,
      afspraak.id
    );

    const nowLocal = toZonedTime(new Date(), AMSTERDAM_TZ);
    const y = getISOWeekYear(nowLocal);
    const unavailable = await loadUnavailableWeekKeys(
      sb,
      afspraak.adviseur_id,
      [y - 1, y, y + 1]
    );
    const van = dayKeyAmsterdam(new Date());
    const tot = dayKeyAmsterdam(
      addDays(new Date(), HUISBEZOEK_PLAN_DAYS_AHEAD + 2)
    );
    const [afgeblokt, vrijgaven] = await Promise.all([
      loadAfblokkingen(sb, {
        adviseurIds: [afspraak.adviseur_id],
        van,
        tot,
      }),
      loadSlotVrijgaven(sb, {
        adviseurIds: [afspraak.adviseur_id],
        van,
        tot,
      }),
    ]);

    const startdatum =
      (afspraak.adviseurs as { startdatum?: string | null } | null)
        ?.startdatum ?? null;
    const slots = filterSlotsByStartdatum(
      filterSlotsByAfblokkingen(
        filterSlotsByBeschikbaarheid(
          generateAvailableSlots({
            busy,
            daysAhead: HUISBEZOEK_PLAN_DAYS_AHEAD,
            adviseurId: afspraak.adviseur_id,
          }).map((s) => ({
            start_at: s.start.toISOString(),
            end_at: s.end.toISOString(),
          })),
          unavailable
        ),
        afspraak.adviseur_id,
        afgeblokt,
        vrijgaven
      ),
      startdatum
    );

    return NextResponse.json({
      afspraak: toPublicAfspraak(afspraak),
      slots,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Fout";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/** POST /api/afspraken/[token] — { action: 'annuleer' | 'verzet', start_at? } */
export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ token: string }> }
) {
  const { token } = await ctx.params;
  let body: {
    action: "annuleer" | "verzet";
    start_at?: string;
    notitie?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Ongeldige JSON" }, { status: 400 });
  }

  try {
    const sb = getSupabaseAdmin();
    const { data: afspraak, error } = await sb
      .from("afspraken")
      .select(
        "*, leads(naam, email, lead_number), adviseurs!adviseur_id(naam, email)"
      )
      .eq("manage_token", token)
      .single();

    if (error || !afspraak) {
      return NextResponse.json({ error: "Afspraak niet gevonden" }, { status: 404 });
    }

    if (afspraak.status === "geannuleerd") {
      return NextResponse.json(
        { error: "Deze afspraak is al geannuleerd" },
        { status: 409 }
      );
    }

    if (body.action === "annuleer") {
      const annuleerNotitie = body.notitie?.trim() || "";
      if (annuleerNotitie.length < 3) {
        return NextResponse.json(
          { error: "Vul een reden in bij annuleren (min. 3 tekens)" },
          { status: 400 }
        );
      }

      const bestaande = (afspraak.notities as string | null)?.trim() || "";
      const samengevoegd = bestaande
        ? `${bestaande}\n\nAnnulering (klant): ${annuleerNotitie}`
        : `Annulering (klant): ${annuleerNotitie}`;

      const { error: cancelErr } = await sb
        .from("afspraken")
        .update({
          status: "geannuleerd",
          herinnering_verstuurd: true,
          notities: samengevoegd,
        })
        .eq("id", afspraak.id);

      if (cancelErr) {
        return NextResponse.json(
          { error: "Annuleren mislukt", detail: cancelErr.message },
          { status: 500 }
        );
      }

      const leadEmail = afspraak.leads?.email?.trim();
      if (leadEmail && afspraakStuurtMail(afspraak.soort)) {
        try {
          await sendEmail({
            to: leadEmail,
            subject: "Bevestiging: afspraak geannuleerd — Batterijconcept",
            html: afspraakGeannuleerdKlantEmail({
              naam: afspraak.leads?.naam || "klant",
              startAt: afspraak.start_at,
            }),
            tag: "afspraak-annulering-bevestiging",
            replyTo: await replyToForAfspraak(sb, {
              adviseurId: afspraak.adviseur_id,
              leadId: afspraak.lead_id,
              adviseurJoin: afspraak.adviseurs,
            }),
          });
        } catch (mailErr) {
          console.error("Annulering klant-bevestiging:", mailErr);
        }
      }

      // Mail naar de adviseur (persoonlijke mail, niet info@)
      const adviseurEmail = afspraak.adviseurs?.email?.trim();
      if (adviseurEmail) {
        try {
          const html = afspraakGeannuleerdAdviseurEmail({
            adviseurNaam: afspraak.adviseurs?.naam || "adviseur",
            klantNaam: afspraak.leads?.naam || "Klant",
            leadNumber: afspraak.leads?.lead_number,
            startAt: afspraak.start_at,
            reden: annuleerNotitie,
          });
          await sendEmail({
            to: adviseurEmail,
            subject: "Annulering afspraak",
            html,
            tag: "afspraak-geannuleerd-adviseur",
          });
        } catch (mailErr) {
          console.error("Annulering adviseur-mail:", mailErr);
        }
      }

      await syncLeadNaAfspraak(sb, afspraak.lead_id as string);

      try {
        const { logLeadEvent } = await import("@/lib/lead-events");
        const { formatDateTimeNl } = await import("@/lib/format");
        const { afspraakSoortLabel, normalizeAfspraakSoort } = await import(
          "@/lib/afspraak-soort"
        );
        const soortLabel =
          afspraakSoortLabel[normalizeAfspraakSoort(afspraak.soort)] ||
          "Afspraak";
        await logLeadEvent({
          leadId: afspraak.lead_id as string,
          soort: "afspraak",
          titel: `${soortLabel} geannuleerd`,
          detail: [
            formatDateTimeNl(afspraak.start_at as string),
            "Klant",
            `Reden: ${annuleerNotitie}`,
          ]
            .filter(Boolean)
            .join(" · "),
          meta: {
            afspraak_id: afspraak.id,
            status: "geannuleerd",
            reden: annuleerNotitie,
            bron: "klant",
          },
        });
      } catch {
        /* best-effort */
      }

      // Klant-annulering fysieke afspraak → status voor appointment setter (Bel)
      if (
        afspraak.lead_id &&
        afspraakBlokkeertAgenda(afspraak.soort)
      ) {
        const nowIso = new Date().toISOString();
        const { data: remaining } = await sb
          .from("afspraken")
          .select("id")
          .eq("lead_id", afspraak.lead_id)
          .neq("status", "geannuleerd")
          .neq("status", "voltooid")
          .gt("start_at", nowIso)
          .limit(1);
        if (!remaining?.length) {
          const { data: leadRow } = await sb
            .from("leads")
            .select("status")
            .eq("id", afspraak.lead_id)
            .maybeSingle();
          const protectedStatus = new Set([
            "deal",
            "sale_financiering",
            "sale_eigen_middelen",
            "geen_interesse",
            "geen_interesse_al_batterij",
            "geen_interesse_plugin",
            "geen_interesse_alleen_info",
            "geen_interesse_vertrouwt_niet",
            "offerte_afgewezen",
            "niet_gekwalificeerd",
          ]);
          if (leadRow && !protectedStatus.has(leadRow.status)) {
            try {
              const { activeerHerplanVoorBellen } = await import(
                "@/lib/email/herplan-mail"
              );
              await activeerHerplanVoorBellen(sb, afspraak.lead_id as string);
            } catch {
              /* non-blocking */
            }
            try {
              const { queueLeadMetaCapi } = await import("@/lib/meta-capi");
              queueLeadMetaCapi(afspraak.lead_id as string);
            } catch {
              /* optioneel */
            }
          }
        }
      }

      return NextResponse.json({ ok: true, status: "geannuleerd" });
    }

    if (body.action === "verzet") {
      if (!body.start_at) {
        return NextResponse.json(
          { error: "start_at is verplicht bij verzetten" },
          { status: 400 }
        );
      }
      const start = new Date(body.start_at);
      const wk = weekKeyFromDate(start);
      const unavailable = await loadUnavailableWeekKeys(
        sb,
        afspraak.adviseur_id,
        [wk.jaar]
      );
      if (unavailable.has(weekKeyString(wk.jaar, wk.week))) {
        return NextResponse.json(
          {
            error: `De adviseur is niet beschikbaar in week ${wk.week}`,
          },
          { status: 409 }
        );
      }

      const { data: adviseurMeta } = await sb
        .from("adviseurs")
        .select("startdatum")
        .eq("id", afspraak.adviseur_id)
        .maybeSingle();
      const startdatumVerzet =
        (adviseurMeta as { startdatum?: string | null } | null)?.startdatum ??
        null;
      if (isBeforeStartdatum(start, startdatumVerzet)) {
        return NextResponse.json(
          {
            error: `Deze adviseur start pas op ${String(startdatumVerzet).slice(0, 10)}`,
          },
          { status: 409 }
        );
      }

      const softSlot = afspraakMagOverBezetSlot(afspraak.soort);
      if (
        !softSlot &&
        (await isSlotAfgeblokt(sb, afspraak.adviseur_id, start))
      ) {
        return NextResponse.json(
          { error: "Dit tijdsblok is afgeblokt" },
          { status: 409 }
        );
      }

      const bestaandeDuur = differenceInMinutes(
        new Date(afspraak.end_at),
        new Date(afspraak.start_at)
      );
      const duurMin =
        bestaandeDuur > 0
          ? bestaandeDuur
          : afspraakDuurMinuten(afspraak.soort);
      const end = addMinutes(start, duurMin);

      if (!softSlot && afspraakBlokkeertAgenda(afspraak.soort)) {
        const overlap = await hasBlockingOverlap(sb, {
          adviseurId: afspraak.adviseur_id,
          start,
          end,
          excludeId: afspraak.id,
        });
        if (overlap) {
          return NextResponse.json(
            { error: "Dit tijdslot is niet meer beschikbaar" },
            { status: 409 }
          );
        }
      }

      const notities = appendVerzetNotitie(
        afspraak.notities as string | null,
        afspraak.start_at
      );
      const { data: updated, error: upErr } = await sb
        .from("afspraken")
        .update({
          start_at: start.toISOString(),
          end_at: end.toISOString(),
          status: "gepland",
          notities,
          herinnering_verstuurd: false,
          bevestiging_verstuurd: false,
          opwarm_verstuurd: false,
        })
        .eq("id", afspraak.id)
        .select(
          "*, leads(naam, email, lead_number, postcode, huisnummer, toevoeging, straat, plaats), adviseurs!adviseur_id(naam, email)"
        )
        .single();

      if (upErr || !updated) {
        // Soft-fail zonder opwarm-kolom
        if (upErr?.message?.includes("opwarm_verstuurd")) {
          const retry = await sb
            .from("afspraken")
            .update({
              start_at: start.toISOString(),
              end_at: end.toISOString(),
              status: "gepland",
              notities,
              herinnering_verstuurd: false,
              bevestiging_verstuurd: false,
            })
            .eq("id", afspraak.id)
            .select(
              "*, leads(naam, email, lead_number, postcode, huisnummer, toevoeging, straat, plaats), adviseurs!adviseur_id(naam, email)"
            )
            .single();
          if (retry.error || !retry.data) {
            return NextResponse.json(
              {
                error: "Verzetten mislukt",
                detail: retry.error?.message || upErr.message,
              },
              { status: 500 }
            );
          }
          return await afterVerzet(sb, retry.data);
        }
        return NextResponse.json(
          { error: "Verzetten mislukt", detail: upErr?.message },
          { status: 500 }
        );
      }

      return await afterVerzet(sb, updated);
    }

    return NextResponse.json({ error: "Onbekende action" }, { status: 400 });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Fout";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

async function afterVerzet(
  sb: ReturnType<typeof getSupabaseAdmin>,
  updated: {
    id: string;
    lead_id?: string;
    start_at: string;
    manage_token: string;
    soort?: string | null;
    leads?: {
      naam?: string | null;
      email?: string | null;
      postcode?: string | null;
      huisnummer?: string | null;
      toevoeging?: string | null;
      straat?: string | null;
      plaats?: string | null;
    } | null;
    adviseurs?: { naam?: string | null; email?: string | null } | null;
  }
) {
  if (updated.lead_id) {
    await syncLeadNaAfspraak(sb, updated.lead_id);
  }

  const email = updated.leads?.email;
  const manageUrl = `${appBaseUrl()}/afspraak/${updated.manage_token}`;
  let status = (updated as { status?: string }).status || "gepland";
  if (email && afspraakStuurtMail(updated.soort)) {
    const vars = afspraakMailVars({
      naam: updated.leads?.naam || "klant",
      startAt: updated.start_at,
      adviseurNaam: updated.adviseurs?.naam || "Batterijconcept",
      manageUrl,
      lead: updated.leads,
    });
    const sent = await sendEmail({
      to: email,
      subject: "Afspraak verzet — nieuwe bevestiging",
      html: afspraakBevestigingSequenceEmail(vars),
      tag: "afspraak-verzet",
      replyTo: await replyToForAfspraak(sb, {
        leadId: updated.lead_id,
        adviseurJoin: updated.adviseurs,
      }),
    });
    if (sent.ok) {
      status = "bevestigd";
      await sb
        .from("afspraken")
        .update({ bevestiging_verstuurd: true, status: "bevestigd" })
        .eq("id", updated.id);
    }
  }

  return NextResponse.json({
    ok: true,
    afspraak: toPublicAfspraak({
      id: updated.id,
      start_at: updated.start_at,
      end_at: (updated as { end_at?: string | null }).end_at ?? null,
      status,
      soort: updated.soort,
      leads: updated.leads,
      adviseurs: updated.adviseurs,
    }),
  });
}
