import type { SupabaseClient } from "@supabase/supabase-js";
import { isAanbetalingFactuurOmschrijving } from "@/lib/aanbetaling";
import {
  moneybirdEnabled,
  MoneybirdError,
} from "@/lib/moneybird/client";
import { moneybirdPilotSoort } from "@/lib/moneybird/config";
import { ensureContact } from "@/lib/moneybird/contacts";
import {
  createSalesInvoice,
  sendSalesInvoice,
  type MoneybirdSalesInvoice,
} from "@/lib/moneybird/sales-invoices";

export type MoneybirdSendResult =
  | {
      ok: true;
      salesInvoice: MoneybirdSalesInvoice;
      contactId: string;
      usedMoneybird: true;
    }
  | { ok: true; usedMoneybird: false; reason: string }
  | { ok: false; error: string };

type FactuurRow = {
  id: string;
  lead_id: string;
  factuur_nummer: string;
  omschrijving: string | null;
  bedrag_ex_btw: number;
  bedrag_inc_btw: number;
  btw_bedrag: number;
  factuurdatum: string;
  vervaldatum: string | null;
  credit_van_factuur_id?: string | null;
  moneybird_sales_invoice_id?: string | null;
  /** Voor Moneybird-referentie / bankmatch (OFF-…). */
  offerte_nummer?: string | null;
};

type LeadRow = {
  id?: string;
  naam?: string | null;
  email?: string | null;
  telefoon?: string | null;
  straat?: string | null;
  huisnummer?: string | null;
  toevoeging?: string | null;
  postcode?: string | null;
  plaats?: string | null;
};

/**
 * Klant-verkoopfacturen via Moneybird (als geconfigureerd).
 * Credits / selfbilling blijven Postmark. Env MONEYBIRD_PILOT_SOORT=aanbetaling
 * beperkt tot alleen aanbetalingen.
 */
export function shouldSendViaMoneybird(factuur: {
  omschrijving?: string | null;
  credit_van_factuur_id?: string | null;
}): boolean {
  if (!moneybirdEnabled()) return false;
  if (factuur.credit_van_factuur_id) return false;
  const pilot = moneybirdPilotSoort();
  if (pilot === "all") return true;
  return isAanbetalingFactuurOmschrijving(factuur.omschrijving);
}

export async function sendFactuurViaMoneybird(
  sb: SupabaseClient,
  factuur: FactuurRow,
  lead: LeadRow | null | undefined,
  opts?: { dueDate?: string | null }
): Promise<MoneybirdSendResult> {
  if (!shouldSendViaMoneybird(factuur)) {
    return { ok: true, usedMoneybird: false, reason: "buiten_pilot" };
  }
  if (!lead?.email?.trim()) {
    return { ok: false, error: "Lead heeft geen e-mailadres" };
  }
  if (!factuur.lead_id) {
    return { ok: false, error: "Factuur zonder lead" };
  }

  try {
    let salesInvoice: MoneybirdSalesInvoice;
    let contactId: string;

    if (factuur.moneybird_sales_invoice_id) {
      // Al aangemaakt: opnieuw versturen
      salesInvoice = await sendSalesInvoice({
        salesInvoiceId: factuur.moneybird_sales_invoice_id,
        emailAddress: lead.email.trim(),
      });
      contactId = String(salesInvoice.contact_id || "");
    } else {
      const contact = await ensureContact({
        customerId: factuur.lead_id,
        naam: lead.naam || "Klant",
        email: lead.email,
        telefoon: lead.telefoon,
        straat: lead.straat,
        huisnummer: lead.huisnummer,
        toevoeging: lead.toevoeging,
        postcode: lead.postcode,
        plaats: lead.plaats,
      });
      contactId = contact.id;

      const description =
        (factuur.omschrijving || "").trim() ||
        `Factuur ${factuur.factuur_nummer}`;
      const priceEx = Number(factuur.bedrag_ex_btw);
      if (!Number.isFinite(priceEx) || priceEx <= 0) {
        return {
          ok: false,
          error: "Moneybird: bedrag excl. btw ontbreekt of is 0",
        };
      }

      const off = (factuur.offerte_nummer || "").trim();
      const reference = off
        ? `${factuur.factuur_nummer} · ${off}`
        : factuur.factuur_nummer;

      salesInvoice = await createSalesInvoice({
        contactId: contact.id,
        reference,
        invoiceDate: factuur.factuurdatum || undefined,
        dueDate: opts?.dueDate || factuur.vervaldatum || undefined,
        lines: [
          {
            description,
            priceExBtw: priceEx,
            amount: 1,
          },
        ],
      });

      salesInvoice = await sendSalesInvoice({
        salesInvoiceId: salesInvoice.id,
        emailAddress: lead.email.trim(),
      });
    }

    const patch: Record<string, unknown> = {
      moneybird_sales_invoice_id: salesInvoice.id,
      moneybird_contact_id: contactId || null,
    };
    if (salesInvoice.invoice_id) {
      patch.moneybird_invoice_id = String(salesInvoice.invoice_id);
    }

    const { error: upErr } = await sb
      .from("facturen")
      .update(patch)
      .eq("id", factuur.id);

    if (upErr) {
      console.error("moneybird ids opslaan:", upErr.message);
      // Factuur staat al in MB — toch ok teruggeven met warning in log
    }

    return {
      ok: true,
      usedMoneybird: true,
      salesInvoice,
      contactId,
    };
  } catch (e) {
    if (e instanceof MoneybirdError) {
      return { ok: false, error: e.message };
    }
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Moneybird versturen mislukt",
    };
  }
}
