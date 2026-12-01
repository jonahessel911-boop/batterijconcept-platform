/**
 * Productfoto’s voor standaard Alpha ESS-accessoires (Apex).
 * Gebruikt in purchasing-popup en inkooplijst.
 */

export type InkoopProductImage = {
  key: string;
  sku: string;
  naam: string;
  imageSrc: string;
};

/** Producten met foto + naam zoals ze bij Apex in de shop staan. */
export const INKOOP_PRODUCT_IMAGES: InkoopProductImage[] = [
  {
    key: "omv-t10",
    sku: "smile-g3-t10-inv",
    naam: "AlphaESS Smile G3 10 kW omvormer (3-fase)",
    imageSrc:
      "https://cdn.shopify.com/s/files/1/0956/2203/7891/files/AlphaESS_Smile_G3_10_kW_omvormer.png?v=1768225029",
  },
  {
    key: "omv-s5",
    sku: "smile-g3-s5-inv",
    naam: "AlphaESS Smile G3 5 kW omvormer (1-fase)",
    imageSrc:
      "https://cdn.shopify.com/s/files/1/0956/2203/7891/files/AlphaESSSMILEG3S5omvormer.png?v=1768224148",
  },
  {
    key: "bat-9.3",
    sku: "smile-g3-bat-9.3s",
    naam: "AlphaESS BAT 9.3 kWh",
    imageSrc:
      "https://cdn.shopify.com/s/files/1/0956/2203/7891/files/AlphaESSBAT9.3S.png?v=1767879694",
  },
  {
    key: "baseplate",
    sku: "smile-3g-baseplate",
    naam: "Alpha ESS Baseplate G3 Universal",
    imageSrc: "/inkoop/baseplate.png",
  },
  {
    key: "wallbracket",
    sku: "smile-g3-s5-wall-bracket",
    naam: "Alpha ESS Smile G3 S5 inverter wall bracket",
    imageSrc: "/inkoop/wallbracket.png",
  },
  {
    key: "meter-dtsu",
    sku: "alpha-ess-dtsu-3ct-100a",
    naam: "Alpha ESS Meter DTSU 3CT 100A",
    imageSrc: "/inkoop/meter-dtsu.png",
  },
  {
    key: "koppelkabel",
    sku: "smile-g3-kabelset-9.3",
    naam: "Koppelkabel",
    imageSrc: "/inkoop/koppelkabel.png",
  },
];

function normalize(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, "-");
}

/** Match op SKU of naam → productfoto. */
export function inkoopProductImageFor(
  sku?: string | null,
  naam?: string | null
): InkoopProductImage | null {
  const skuKey = sku ? normalize(sku) : "";
  if (skuKey) {
    const bySku = INKOOP_PRODUCT_IMAGES.find(
      (p) => normalize(p.sku) === skuKey
    );
    if (bySku) return bySku;
  }
  const n = (naam || "").toLowerCase();
  if (!n && !skuKey) return null;
  if (/wall\s*bracket|wandbeugel|muurbeugel/.test(n)) {
    return INKOOP_PRODUCT_IMAGES.find((p) => p.key === "wallbracket") || null;
  }
  if (/baseplate|basisplaat/.test(n)) {
    return INKOOP_PRODUCT_IMAGES.find((p) => p.key === "baseplate") || null;
  }
  if (/dtsu|meter/.test(n)) {
    return INKOOP_PRODUCT_IMAGES.find((p) => p.key === "meter-dtsu") || null;
  }
  if (/koppelkabel|kabelset/.test(n)) {
    return INKOOP_PRODUCT_IMAGES.find((p) => p.key === "koppelkabel") || null;
  }
  const blob = `${skuKey} ${n}`;
  const omvormer = /omvormer|inverter/.test(n);
  if (omvormer && /t10|10\s*kw|ae-g3-t10|3-fase/.test(blob)) {
    return INKOOP_PRODUCT_IMAGES.find((p) => p.key === "omv-t10") || null;
  }
  if (omvormer && /s5|5\s*kw|ae-g3-s5|1-fase/.test(blob)) {
    return INKOOP_PRODUCT_IMAGES.find((p) => p.key === "omv-s5") || null;
  }
  if (/batter/.test(n) && !omvormer && /9[.,]3|alpha|ae-g3|\bbat\b/.test(blob)) {
    return INKOOP_PRODUCT_IMAGES.find((p) => p.key === "bat-9.3") || null;
  }
  return null;
}
