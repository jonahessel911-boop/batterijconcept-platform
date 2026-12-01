import { apexProductHandle, apexProductUrl } from "@/lib/apex-product-url";
import { inkoopProductImageFor } from "@/lib/inkoop-product-images";

const APEX_PRODUCT_JS = "https://apexpowersupplies.com/products";

export type ApexVoorraadItem = {
  key: string;
  naam: string;
  available: boolean | null;
  url: string | null;
  variantId: string | null;
};

type ShopifyProductJs = {
  available?: boolean;
  variants?: { id?: number; available?: boolean }[];
};

type ApexProductInfo = {
  available: boolean | null;
  variantId: string | null;
};

async function productInfo(handle: string): Promise<ApexProductInfo> {
  const res = await fetch(`${APEX_PRODUCT_JS}/${handle}.js`, {
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  if (!res.ok) return { available: null, variantId: null };
  const data = (await res.json()) as ShopifyProductJs;
  const variants = data.variants || [];
  const gekozen = variants.find((variant) => variant.available) || variants[0];
  const available =
    variants.length > 0
      ? variants.some((variant) => variant.available === true)
      : typeof data.available === "boolean"
        ? data.available
        : null;
  return {
    available,
    variantId: gekozen?.id != null ? String(gekozen.id) : null,
  };
}

/** Eén Apex-winkelwagen met alle regels. */
export function apexCartUrl(
  lines: { variantId: string | null; aantal: number }[]
): string | null {
  const qty = new Map<string, number>();
  for (const line of lines) {
    if (!line.variantId) continue;
    const n = Math.max(1, Math.round(line.aantal || 1));
    qty.set(line.variantId, (qty.get(line.variantId) || 0) + n);
  }
  if (qty.size === 0) return null;
  const path = [...qty.entries()].map(([id, n]) => `${id}:${n}`).join(",");
  return `https://apexpowersupplies.com/cart/${path}`;
}

/** Live voorraad via de publieke Apex/Shopify-productfeed. */
export async function checkApexVoorraad(
  items: { key: string; sku?: string | null; label: string }[]
): Promise<ApexVoorraadItem[]> {
  const cache = new Map<string, Promise<ApexProductInfo>>();
  return Promise.all(
    items.map(async (item) => {
      const foto = inkoopProductImageFor(item.sku, item.label);
      const handle = apexProductHandle(item.sku, item.label);
      let info: ApexProductInfo = { available: null, variantId: null };
      if (handle) {
        let pending = cache.get(handle);
        if (!pending) {
          pending = productInfo(handle);
          cache.set(handle, pending);
        }
        info = await pending;
      }
      return {
        key: item.key,
        naam: foto?.naam || item.label,
        available: info.available,
        variantId: info.variantId,
        url: handle ? apexProductUrl(item.sku, item.label) : null,
      };
    })
  );
}
