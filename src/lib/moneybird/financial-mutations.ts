import { mbGet, mbPost } from "@/lib/moneybird/client";

export type MoneybirdMutationPayment = {
  id?: string;
  invoice_type?: string | null;
  invoice_id?: string | null;
  price?: string | null;
  payment_date?: string | null;
};

export type MoneybirdFinancialMutation = {
  id: string;
  date?: string | null;
  message?: string | null;
  amount?: string | number | null;
  amount_open?: string | number | null;
  state?: string | null;
  contra_account_name?: string | null;
  contra_account_number?: string | null;
  payments?: MoneybirdMutationPayment[] | null;
};

function encodeFilter(filter: string): string {
  return encodeURIComponent(filter);
}

/** Lijst mutaties; bij “too many” → sync-ids + batch fetch. */
export async function listFinancialMutations(opts: {
  filter: string;
  perPage?: number;
}): Promise<MoneybirdFinancialMutation[]> {
  const perPage = opts.perPage ?? 100;
  const q = `filter=${encodeFilter(opts.filter)}&per_page=${perPage}`;
  try {
    const rows = await mbGet<MoneybirdFinancialMutation[] | { error?: string }>(
      `/financial_mutations.json?${q}`
    );
    if (Array.isArray(rows)) return rows;
    if (rows && typeof rows === "object" && "error" in rows) {
      throw Object.assign(new Error(String(rows.error)), { status: 400 });
    }
    return [];
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    const tooMany = /too many financial mutations/i.test(msg);
    if (!tooMany) throw e;

    const ids = await mbGet<{ id: string; version?: number }[]>(
      `/financial_mutations/synchronization.json?filter=${encodeFilter(opts.filter)}`
    );
    const idList = (ids || []).map((x) => x.id).filter(Boolean);
    const out: MoneybirdFinancialMutation[] = [];
    for (let i = 0; i < idList.length; i += 100) {
      const chunk = idList.slice(i, i + 100);
      const batch = await mbPost<MoneybirdFinancialMutation[]>(
        `/financial_mutations/synchronization.json`,
        { ids: chunk }
      );
      if (Array.isArray(batch)) out.push(...batch);
    }
    return out;
  }
}

/** Inkomende bankmutaties (bedrag > 0) over recente periodes. */
export async function listIncomingBankMutations(opts?: {
  /** Moneybird period filters, default this_month + prev_month. */
  periods?: string[];
}): Promise<MoneybirdFinancialMutation[]> {
  const periods = opts?.periods || ["this_month", "prev_month"];
  const byId = new Map<string, MoneybirdFinancialMutation>();

  for (const period of periods) {
    for (const state of ["unprocessed", "processed"] as const) {
      try {
        const rows = await listFinancialMutations({
          filter: `period:${period},state:${state}`,
          perPage: 100,
        });
        for (const m of rows) {
          const amount = Number(m.amount);
          if (!Number.isFinite(amount) || amount <= 0) continue;
          if (m.id) byId.set(String(m.id), m);
        }
      } catch (e) {
        // prev_month/processed kan 400/too-many geven — skip die slice
        console.warn(
          "moneybird mutations",
          period,
          state,
          e instanceof Error ? e.message : e
        );
      }
    }
  }

  return [...byId.values()].sort((a, b) =>
    String(b.date || "").localeCompare(String(a.date || ""))
  );
}

export async function linkMutationToSalesInvoice(opts: {
  mutationId: string;
  salesInvoiceId: string;
  priceBase: number;
}): Promise<MoneybirdFinancialMutation> {
  return mbPost<MoneybirdFinancialMutation>(
    `/financial_mutations/${opts.mutationId}/link_booking.json`,
    {
      booking_type: "SalesInvoice",
      booking_id: opts.salesInvoiceId,
      price_base: Number(opts.priceBase).toFixed(2),
    }
  );
}
