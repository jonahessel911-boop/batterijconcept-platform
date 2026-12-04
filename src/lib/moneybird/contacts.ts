import { mbGet, mbPost } from "@/lib/moneybird/client";

export type MoneybirdContact = {
  id: string;
  customer_id?: string | null;
  company_name?: string | null;
  firstname?: string | null;
  lastname?: string | null;
  email?: string | null;
};

export type CrmContactInput = {
  /** Eigen sleutel in Moneybird customer_id (lead-id). */
  customerId: string;
  naam: string;
  email?: string | null;
  telefoon?: string | null;
  straat?: string | null;
  huisnummer?: string | null;
  toevoeging?: string | null;
  postcode?: string | null;
  plaats?: string | null;
};

function splitNaam(naam: string): { firstname: string; lastname: string } {
  const parts = naam.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstname: "Klant", lastname: "-" };
  if (parts.length === 1) return { firstname: parts[0], lastname: "-" };
  return {
    firstname: parts[0],
    lastname: parts.slice(1).join(" "),
  };
}

export async function findContactByCustomerId(
  customerId: string
): Promise<MoneybirdContact | null> {
  const id = customerId.trim();
  if (!id) return null;
  try {
    return await mbGet<MoneybirdContact>(
      `/contacts/customer_id/${encodeURIComponent(id)}.json`
    );
  } catch (e) {
    const status = (e as { status?: number })?.status;
    if (status === 404) return null;
    throw e;
  }
}

export async function createContact(
  input: CrmContactInput
): Promise<MoneybirdContact> {
  const { firstname, lastname } = splitNaam(input.naam);
  const address1 = [input.straat, input.huisnummer, input.toevoeging]
    .filter(Boolean)
    .join(" ")
    .trim();

  return mbPost<MoneybirdContact>("/contacts.json", {
    contact: {
      customer_id: input.customerId,
      firstname,
      lastname,
      email: input.email?.trim() || undefined,
      phone: input.telefoon?.trim() || undefined,
      address1: address1 || undefined,
      zipcode: input.postcode?.trim() || undefined,
      city: input.plaats?.trim() || undefined,
      country: "NL",
    },
  });
}

/** Zoek of maak contact; customer_id = lead UUID. */
export async function ensureContact(
  input: CrmContactInput
): Promise<MoneybirdContact> {
  const existing = await findContactByCustomerId(input.customerId);
  if (existing?.id) return existing;
  return createContact(input);
}
