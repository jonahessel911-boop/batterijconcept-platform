import { mbGet, mbPatch, mbPost } from "@/lib/moneybird/client";
import { moneybirdEnv } from "@/lib/moneybird/config";

export type MoneybirdSalesInvoice = {
  id: string;
  invoice_id?: string | null;
  state?: string | null;
  contact_id?: string | null;
  total_price_incl_tax?: string | null;
  total_paid?: string | null;
  total_unpaid?: string | null;
};

export type SalesInvoiceLineInput = {
  description: string;
  /** Prijs excl. btw per stuk. */
  priceExBtw: number;
  amount?: number | string;
};

export async function createSalesInvoice(opts: {
  contactId: string;
  reference?: string | null;
  invoiceDate?: string | null;
  dueDate?: string | null;
  currency?: string;
  lines: SalesInvoiceLineInput[];
}): Promise<MoneybirdSalesInvoice> {
  const { taxRateId, ledgerAccountId } = moneybirdEnv();
  if (!opts.lines.length) {
    throw new Error("Moneybird-factuur heeft minstens één regel nodig");
  }

  return mbPost<MoneybirdSalesInvoice>("/sales_invoices.json", {
    sales_invoice: {
      contact_id: opts.contactId,
      reference: opts.reference || undefined,
      invoice_date: opts.invoiceDate || undefined,
      due_date: opts.dueDate || undefined,
      currency: opts.currency || "EUR",
      details_attributes: opts.lines.map((line) => ({
        description: line.description,
        price: Number(line.priceExBtw).toFixed(2),
        amount: String(line.amount ?? "1"),
        tax_rate_id: taxRateId,
        ledger_account_id: ledgerAccountId,
      })),
    },
  });
}

export async function sendSalesInvoice(opts: {
  salesInvoiceId: string;
  emailAddress: string;
  emailMessage?: string;
}): Promise<MoneybirdSalesInvoice> {
  return mbPatch<MoneybirdSalesInvoice>(
    `/sales_invoices/${opts.salesInvoiceId}/send_invoice.json`,
    {
      sales_invoice_sending: {
        delivery_method: "Email",
        email_address: opts.emailAddress,
        email_message:
          opts.emailMessage ||
          "Hierbij ontvangt u uw factuur van Batterijconcept. Hartelijk dank.",
      },
    }
  );
}

export async function getSalesInvoice(
  salesInvoiceId: string
): Promise<MoneybirdSalesInvoice> {
  return mbGet<MoneybirdSalesInvoice>(
    `/sales_invoices/${salesInvoiceId}.json`
  );
}
