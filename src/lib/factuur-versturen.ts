import { getSupabaseAdmin } from "@/lib/supabase";
import { buildFactuurPdf } from "@/lib/pdf-factuur";
import { sendEmail } from "@/lib/email/postmark";
import { factuurVerzondenEmail } from "@/lib/email/templates";
import { formatDateShort, formatEuro } from "@/lib/format";
import {
  COMPANY_ACCOUNT_NAME,
  FACTUUR_BETAALTERMIJN_CREDIT_DAGEN,
  FACTUUR_BETAALTERMIJN_WARMTEFONDS_RESTANT_DAGEN,
  amsterdamDatePlusDays,
  factuurBetaaltermijnDagen,
  ibanVoorKlantfactuur,
} from "@/lib/factuur-betaling";
import { companyInfo } from "@/lib/pdf-brand";
import { selectFactuurById } from "@/lib/factuur-query";
import { loadOfferteKortingEx } from "@/lib/offerte-regels";

export type VerstuurFactuurResult =
  | { ok: true; factuur: unknown; messageId?: string }
  | { ok: false; error: string; status: number };

/**
 * Mail de factuur-PDF naar de klant en zet de status.
 * Creditfactuur: status betaald (niets te innen) en geboekt in de btw.
 */
export async function verstuurFactuurNaarKlant(
  factuurId: string
): Promise<VerstuurFactuurResult> {
  const sb = getSupabaseAdmin();
  const loaded = await selectFactuurById(sb, factuurId);
  if (!loaded.data) {
    return { ok: false, error: "Factuur niet gevonden", status: 404 };
  }

  let offerte: {
    offerte_nummer: string;
    subtotaal_ex_btw: number;
    btw_bedrag: number;
    totaal_inc_btw: number;
  } | null = null;
  if (loaded.data.offerte_id) {
    const { data: o } = await sb
      .from("offertes")
      .select("offerte_nummer, subtotaal_ex_btw, btw_bedrag, totaal_inc_btw")
      .eq("id", loaded.data.offerte_id)
      .maybeSingle();
    offerte = o;
  }
  const factuur = { ...loaded.data, offertes: offerte };

  const {
    isRestantFactuurOmschrijving,
    magWarmtefondsRestantFactuur,
  } = await import("@/lib/aanbetaling");
  const { resolveFinancieringStatus } = await import(
    "@/lib/financiering-status"
  );
  const isRestant = isRestantFactuurOmschrijving(factuur.omschrijving);
  let isWarmtefondsRestant = false;
  let wfFinancieringStatus: string | null = null;

  if (isRestant && factuur.project_id) {
    const { data: project } = await sb
      .from("projecten")
      .select(
        "id, status, betaalwijze, financiering_status, offertes(financiering_voorbehoud)"
      )
      .eq("id", factuur.project_id)
      .maybeSingle();
    const offJoin = project?.offertes as
      | { financiering_voorbehoud?: boolean | null }
      | { financiering_voorbehoud?: boolean | null }[]
      | null
      | undefined;
    const off = Array.isArray(offJoin) ? offJoin[0] : offJoin;
    const isWf =
      Boolean(off?.financiering_voorbehoud) ||
      project?.betaalwijze === "warmtefonds";
    const fs = project ? resolveFinancieringStatus(project) : null;
    wfFinancieringStatus = fs;
    if (isWf && fs !== "afgewezen") {
      isWarmtefondsRestant = true;
      if (!magWarmtefondsRestantFactuur(fs)) {
        return {
          ok: false,
          error:
            "Restantfactuur Warmtefonds pas versturen na goedkeuring van de aanvraag",
          status: 409,
        };
      }
    }
  }

  const email = factuur.leads?.email as string | null | undefined;
  if (!email) {
    return { ok: false, error: "Lead heeft geen e-mailadres", status: 400 };
  }

  const creditVanRaw = factuur.credit_van as
    | { id: string; factuur_nummer: string }
    | { id: string; factuur_nummer: string }[]
    | null;
  const creditVan = Array.isArray(creditVanRaw) ? creditVanRaw[0] : creditVanRaw;
  const isCredit = Boolean(factuur.credit_van_factuur_id);
  const creditVanNummer = creditVan?.factuur_nummer || null;

  const betaaltermijnDagen = isCredit
    ? FACTUUR_BETAALTERMIJN_CREDIT_DAGEN
    : isWarmtefondsRestant
      ? FACTUUR_BETAALTERMIJN_WARMTEFONDS_RESTANT_DAGEN
      : factuurBetaaltermijnDagen({
          factuurdatum: factuur.factuurdatum,
          vervaldatum: factuur.vervaldatum,
        });
  const vervaldatum = amsterdamDatePlusDays(new Date(), betaaltermijnDagen);
  const todayYmd = amsterdamDatePlusDays(new Date(), 0);

  // Klant-verkoopfacturen via Moneybird (credits blijven Postmark).
  let usedMoneybird = false;
  let moneybirdMessageId: string | undefined;
  {
    const { sendFactuurViaMoneybird, shouldSendViaMoneybird } = await import(
      "@/lib/moneybird/sync-send"
    );
    if (shouldSendViaMoneybird(factuur)) {
      const mb = await sendFactuurViaMoneybird(
        sb,
        {
          id: factuurId,
          lead_id: factuur.lead_id as string,
          factuur_nummer: factuur.factuur_nummer,
          omschrijving: factuur.omschrijving,
          bedrag_ex_btw: Number(factuur.bedrag_ex_btw),
          bedrag_inc_btw: Number(factuur.bedrag_inc_btw),
          btw_bedrag: Number(factuur.btw_bedrag),
          factuurdatum: todayYmd,
          vervaldatum,
          credit_van_factuur_id: factuur.credit_van_factuur_id,
          moneybird_sales_invoice_id:
            (factuur as { moneybird_sales_invoice_id?: string | null })
              .moneybird_sales_invoice_id || null,
          offerte_nummer: offerte?.offerte_nummer || null,
        },
        factuur.leads as {
          naam?: string | null;
          email?: string | null;
          telefoon?: string | null;
          straat?: string | null;
          huisnummer?: string | null;
          toevoeging?: string | null;
          postcode?: string | null;
          plaats?: string | null;
        } | null,
        { dueDate: vervaldatum }
      );
      if (!mb.ok) {
        return { ok: false, error: mb.error, status: 502 };
      }
      if (mb.usedMoneybird) {
        usedMoneybird = true;
        moneybirdMessageId = mb.salesInvoice.id;
      }
    }
  }

  if (!usedMoneybird) {
    const factuurVoorPdf = {
      ...factuur,
      status: "verzonden" as const,
      vervaldatum,
    };

    const kortingEx = await loadOfferteKortingEx(
      sb,
      factuur.offerte_id as string | null
    );
    const blob = await buildFactuurPdf({
      factuur: factuurVoorPdf,
      lead: factuur.leads,
      offerte,
      creditVanNummer,
      kortingEx,
    });
    const pdfBytes = Buffer.from(await blob.arrayBuffer());
    const filename = `${isCredit ? "credit-" : ""}${factuur.factuur_nummer}.pdf`;

    let trackUrl: string | null = null;
    try {
      const offerteId = factuur.offerte_id as string | null;
      if (offerteId) {
        const { ensureOfferteTrackToken } = await import(
          "@/lib/ensure-track-token"
        );
        const { data: offTrack } = await sb
          .from("offertes")
          .select("id, track_token")
          .eq("id", offerteId)
          .maybeSingle();
        if (offTrack?.id) {
          const trackToken = await ensureOfferteTrackToken(
            sb,
            offTrack.id,
            offTrack.track_token
          );
          if (trackToken) {
            const { appBaseUrl } = await import("@/lib/email/postmark");
            trackUrl = `${appBaseUrl()}/track/${trackToken}`;
          }
        }
      }
    } catch {
      /* track optioneel */
    }

    const co = companyInfo();
    const html = factuurVerzondenEmail({
      naam: factuur.leads?.naam || "klant",
      factuurNummer: factuur.factuur_nummer,
      bedrag: formatEuro(factuur.bedrag_inc_btw),
      vervaldatum: formatDateShort(vervaldatum),
      betaaltermijnDagen,
      iban: isCredit ? null : ibanVoorKlantfactuur(factuur),
      accountName: co.accountName || COMPANY_ACCOUNT_NAME,
      betalingskenmerk: offerte?.offerte_nummer || factuur.factuur_nummer,
      isCredit,
      creditVanNummer,
      trackUrl,
    });

    const sent = await sendEmail({
      to: email,
      subject: isCredit
        ? `Creditfactuur ${factuur.factuur_nummer}${
            creditVanNummer ? ` (${creditVanNummer})` : ""
          } — Batterijconcept`
        : `Factuur ${factuur.factuur_nummer} — Batterijconcept`,
      html,
      tag: isCredit ? "creditfactuur-verzonden" : "factuur-verzonden",
      attachments: [
        {
          name: filename,
          contentType: "application/pdf",
          content: pdfBytes,
        },
      ],
    });

    if (!sent.ok) {
      return {
        ok: false,
        error: sent.error || "Mail versturen mislukt",
        status: 500,
      };
    }
    moneybirdMessageId = sent.messageId;
  }

  const { data: updated, error: upErr } = await sb
    .from("facturen")
    .update(
      isCredit
        ? {
            status: "betaald",
            betaald_op: todayYmd,
            factuurdatum: todayYmd,
            vervaldatum: null,
          }
        : {
            status: "verzonden",
            factuurdatum: todayYmd,
            vervaldatum,
          }
    )
    .eq("id", factuurId)
    .select("*, leads(naam, email, telefoon, lead_number)")
    .single();

  if (upErr) {
    console.error("Factuur status update:", upErr);
  }

  const updatedWithCredit = updated
    ? {
        ...updated,
        credit_van: Array.isArray(factuur.credit_van)
          ? factuur.credit_van[0]
          : factuur.credit_van,
        credit_van_factuur_id: factuur.credit_van_factuur_id,
      }
    : updated;

  let origineelVervallen = false;
  if (isCredit && factuur.credit_van_factuur_id) {
    const { data: vervallen } = await sb
      .from("facturen")
      .update({ status: "vervallen" })
      .eq("id", factuur.credit_van_factuur_id)
      .in("status", ["verzonden", "deels_betaald"])
      .select("id");
    origineelVervallen = Boolean(vervallen?.length);
  }

  if (!isCredit && isRestant && factuur.project_id) {
    await sb
      .from("projecten")
      .update({ status: "restfactuur_verstuurd" })
      .eq("id", factuur.project_id)
      .in("status", [
        "schouwweek_inplannen",
        "aanbetaling_verstuurd",
        "aanbetaling_betaald",
        "warmtefonds_afspraak_ingepland",
        "warmtefonds_aangevraagd",
        "warmtefonds_in_behandeling",
        "warmtefonds_goedgekeurd",
        "opstarten_voltooid_afwachten_wf",
        "schouwdag_ingepland",
        "schouw_voltooid",
        "restfactuur_verstuurd",
        "schouwweek_gepland",
        "schouw_aanbetaling",
        "schouw_in_afwachting",
        "schouw_gepland",
        "btw_factuur_eruit",
      ]);

    if (
      isWarmtefondsRestant &&
      wfFinancieringStatus &&
      wfFinancieringStatus !== "uitbetaald" &&
      wfFinancieringStatus !== "afgewezen" &&
      wfFinancieringStatus !== "wacht_op_betaling"
    ) {
      await sb
        .from("projecten")
        .update({ financiering_status: "wacht_op_betaling" })
        .eq("id", factuur.project_id);
    }
  }

  const leadId = factuur.lead_id as string | null | undefined;
  if (leadId) {
    const { logLeadEvent } = await import("@/lib/lead-events");
    const { isAanbetalingFactuurOmschrijving } = await import(
      "@/lib/aanbetaling"
    );
    const nr = factuur.factuur_nummer || factuurId.slice(0, 8);
    const bedrag = Number(factuur.bedrag_inc_btw || 0);
    const isAanb = isAanbetalingFactuurOmschrijving(factuur.omschrijving);
    const soortLabel = isCredit
      ? "Creditfactuur"
      : isAanb
        ? "Aanbetalingsfactuur"
        : "Factuur";
    await logLeadEvent({
      leadId,
      soort: "factuur",
      titel: `${soortLabel} ${nr} verstuurd`,
      detail: [
        `Naar ${email}`,
        bedrag > 0 ? `${formatEuro(bedrag)} incl. btw` : null,
        factuur.omschrijving,
      ]
        .filter(Boolean)
        .join(" · "),
      meta: {
        factuur_id: factuurId,
        factuur_nummer: nr,
        message_id: moneybirdMessageId,
        is_credit: isCredit,
        is_aanbetaling: isAanb,
        via_moneybird: usedMoneybird,
      },
    });

    if (isCredit && origineelVervallen && factuur.credit_van_factuur_id) {
      await logLeadEvent({
        leadId,
        soort: "factuur",
        titel: `Oorspronkelijke factuur vervallen (credit ${nr})`,
        detail: creditVanNummer ? `Was: ${creditVanNummer}` : null,
        meta: {
          factuur_id: factuur.credit_van_factuur_id,
          credit_factuur_id: factuurId,
        },
      });
    }
  }

  return {
    ok: true,
    factuur: updatedWithCredit,
    messageId: moneybirdMessageId,
  };
}
