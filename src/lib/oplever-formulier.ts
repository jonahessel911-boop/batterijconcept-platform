/** Opleverformulier installatie — checklist + handtekening monteur. */

import { formatSchouwAdres } from "@/lib/schouw-formulier";
import { validateSysteemSin } from "@/lib/systeem-sin";

export { formatSchouwAdres as formatOpleverAdres };

export const OPLEVER_PUNTEN = [
  {
    id: "bevestiging",
    label:
      "De batterij en bijbehorende apparatuur zijn stevig en correct bevestigd.",
  },
  {
    id: "montagevoorschriften",
    label:
      "De plaatsing voldoet aan de montagevoorschriften van de fabrikant, waaronder vrije ruimte en ventilatie.",
  },
  {
    id: "elektrisch",
    label:
      "De elektrische aansluiting, beveiligingen en aarding zijn gecontroleerd en akkoord bevonden.",
  },
  {
    id: "kabels",
    label:
      "Kabels en aansluitingen zijn correct bevestigd en netjes afgewerkt.",
  },
  {
    id: "labels",
    label: "Benodigde markeringen en labels zijn aangebracht.",
  },
  {
    id: "werkplek",
    label:
      "De werkplek is schoon achtergelaten en verpakkingsmateriaal is verwijderd.",
  },
  {
    id: "app",
    label: "De klant heeft toegang tot de app.",
  },
] as const;

export type OpleverPuntId = (typeof OPLEVER_PUNTEN)[number]["id"];

export const OPLEVER_AKKOORD_TEKST =
  "Ik ga akkoord met de installatie zoals die opgeleverd is.";

/** Planbord-soort + kop op het opleverformulier bij restpunten na installatie. */
export const SERVICE_VV_INSTALLATIE = "Service - VV Installatie";
export const VERVOLG_OPLEVERFORMULIER_LABEL = "Vervolginstallatie";

export type OpleverVervolgMateriaal = {
  id: string;
  label: string;
  aantal: number;
};

export function normalizeOpleverVervolgMaterialen(
  raw: unknown
): OpleverVervolgMateriaal[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((row, i) => {
      const r = row && typeof row === "object" ? (row as Record<string, unknown>) : {};
      const label = String(r.label ?? r.omschrijving ?? "").trim();
      const aantal = Math.max(1, Math.round(Number(r.aantal) || 1));
      const id = String(r.id ?? "").trim() || `svc-${i + 1}`;
      return { id, label, aantal };
    })
    .filter((r) => r.label);
}

export function isServiceVvInstallatie(
  notities?: string | null
): boolean {
  return (notities || "").trim().startsWith(SERVICE_VV_INSTALLATIE);
}

export function formatServiceVvNotitie(actie: string): string {
  const t = actie.trim();
  return t ? `${SERVICE_VV_INSTALLATIE}\n\n${t}` : SERVICE_VV_INSTALLATIE;
}

export type OpleverFormulierData = {
  klantNaam: string;
  adres: string;
  datum: string; // yyyy-MM-dd
  projectNummer: string;
  monteurNaam: string;
  /** Serienummer / SIN van de batterij. */
  sin: string;
  /** Afgevinkte opleverpunten (alle ids uit OPLEVER_PUNTEN verplicht). */
  afgevinkt: OpleverPuntId[];
  akkoord: boolean;
  /** data:image/png;base64,… */
  handtekeningDataUrl: string;
  opmerkingen: string;
  /** Restwerk → vervolginstallatie op hetzelfde project, geen serviceverzoek. */
  vervolgNodig: boolean;
  vervolgActie: string;
  /** Materiaal dat purchasing moet inkopen voor de vervolginstallatie. */
  vervolgMaterialen: OpleverVervolgMateriaal[];
  /** Uren die backoffice reserveert voor de vervolginstallatie. */
  vervolgUren: number | null;
  /** Klant kan de installatie gebruiken tot de vervolgafspraak. */
  vervolgOperationeel: boolean;
  /** Oud service-moment. Nieuwe formulieren plannen dit niet meer. */
  vervolgAt: string;
  vervolgMonteurId: string;
  vervolgMonteurNaam: string;
  vervolgServiceVerzoekId?: string;
};

export type OpleverInstallatieAfspraak = {
  at: string;
  monteurNaam?: string | null;
};

/** Opgeslagen opleverdata zonder handtekening (te groot / niet nodig in CRM). */
export type OpleverFormulierSnapshot = {
  datum: string;
  monteurNaam: string;
  sin: string;
  afgevinkt: OpleverPuntId[];
  opmerkingen: string;
  akkoord: boolean;
  vervolgNodig: boolean;
  vervolgActie: string;
  vervolgMaterialen: OpleverVervolgMateriaal[];
  vervolgUren: number | null;
  vervolgOperationeel: boolean;
  vervolgAt: string;
  vervolgMonteurNaam: string;
  vervolgServiceVerzoekId?: string;
  ingediendOp: string;
  /** Eerdere opleverformulieren op dit project. */
  geschiedenis: OpleverFormulierSnapshot[];
  /** Eerdere installatie-afspraken, vóór een herplanning. */
  afspraken: OpleverInstallatieAfspraak[];
};

export function snapshotOpleverFormulier(
  data: OpleverFormulierData
): OpleverFormulierSnapshot {
  return {
    datum: data.datum,
    monteurNaam: data.monteurNaam.trim(),
    sin: data.sin,
    afgevinkt: [...data.afgevinkt],
    opmerkingen: data.opmerkingen.trim(),
    akkoord: data.akkoord,
    vervolgNodig: data.vervolgNodig === true,
    vervolgActie: data.vervolgActie.trim(),
    vervolgMaterialen: normalizeOpleverVervolgMaterialen(data.vervolgMaterialen),
    vervolgUren:
      data.vervolgUren != null && Number.isFinite(Number(data.vervolgUren))
        ? Number(data.vervolgUren)
        : null,
    vervolgOperationeel: data.vervolgOperationeel === true,
    vervolgAt: data.vervolgAt.trim(),
    vervolgMonteurNaam: data.vervolgMonteurNaam.trim(),
    ingediendOp: "",
    geschiedenis: [],
    afspraken: [],
    ...(data.vervolgServiceVerzoekId
      ? { vervolgServiceVerzoekId: data.vervolgServiceVerzoekId }
      : {}),
  };
}

function parseUren(raw: unknown): number | null {
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseAfspraken(raw: unknown): OpleverInstallatieAfspraak[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((row): OpleverInstallatieAfspraak | null => {
      const r = row && typeof row === "object" ? (row as Record<string, unknown>) : {};
      const at = String(r.at || "").trim();
      if (!at) return null;
      const monteurNaam = String(r.monteurNaam || "").trim() || null;
      return { at, monteurNaam };
    })
    .filter((row): row is OpleverInstallatieAfspraak => row != null);
}

export function parseOpleverFormulierSnapshot(
  raw: unknown
): OpleverFormulierSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const afgevinkt = (
    Array.isArray(o.afgevinkt) ? o.afgevinkt.map((x) => String(x)) : []
  ).filter((id): id is OpleverPuntId =>
    OPLEVER_PUNTEN.some((p) => p.id === id)
  );
  return {
    datum: String(o.datum || "").trim(),
    monteurNaam: String(o.monteurNaam || "").trim(),
    sin: String(o.sin || "").trim(),
    afgevinkt,
    opmerkingen: String(o.opmerkingen || "").trim(),
    akkoord: o.akkoord === true || o.akkoord === "true",
    vervolgNodig: o.vervolgNodig === true || o.vervolgNodig === "true",
    vervolgActie: String(o.vervolgActie || "").trim(),
    vervolgMaterialen: normalizeOpleverVervolgMaterialen(o.vervolgMaterialen),
    vervolgUren: parseUren(o.vervolgUren),
    vervolgOperationeel:
      o.vervolgOperationeel === true || o.vervolgOperationeel === "true",
    vervolgAt: String(o.vervolgAt || "").trim(),
    vervolgMonteurNaam: String(o.vervolgMonteurNaam || "").trim(),
    vervolgServiceVerzoekId:
      String(o.vervolgServiceVerzoekId || "").trim() || undefined,
    ingediendOp: String(o.ingediendOp || "").trim(),
    geschiedenis: Array.isArray(o.geschiedenis)
      ? o.geschiedenis
          .map((item) => parseOpleverFormulierSnapshot(item))
          .filter((item): item is OpleverFormulierSnapshot => Boolean(item))
          .map((item) => ({ ...item, geschiedenis: [] }))
      : [],
    afspraken: parseAfspraken(o.afspraken),
  };
}

/** Nieuw formulier bewaart het vorige formulier en de eerdere afspraken. */
export function snapshotMetGeschiedenis(
  data: OpleverFormulierData,
  previousRaw: unknown
): OpleverFormulierSnapshot {
  const next = snapshotOpleverFormulier(data);
  next.ingediendOp = new Date().toISOString();
  const prev = parseOpleverFormulierSnapshot(previousRaw);
  if (!prev) return next;
  const { geschiedenis: ouder, ...rest } = prev;
  next.geschiedenis = [...ouder, { ...rest, geschiedenis: [] }];
  next.afspraken = prev.afspraken;
  return next;
}

/** Vorige installatie-afspraak bewaren voordat de datum wordt verzet. */
export function metGearchiveerdeAfspraak(
  raw: unknown,
  vorigeAt: string | null | undefined,
  monteurNaam?: string | null
): OpleverFormulierSnapshot | null {
  const snap = parseOpleverFormulierSnapshot(raw);
  if (!snap) return null;
  const at = (vorigeAt || "").trim();
  if (!at) return snap;
  if (snap.afspraken.some((a) => a.at === at)) return snap;
  return {
    ...snap,
    afspraken: [...snap.afspraken, { at, monteurNaam: monteurNaam?.trim() || null }],
  };
}

/**
 * Duur van een ingeplande vervolginstallatie.
 * Alleen als de afspraak ná het formulier is gezet.
 */
export function vervolgInstallatieDuurMinuten(project: {
  installatie_at?: string | null;
  oplever_formulier?: unknown;
}): number | null {
  const snap = parseOpleverFormulierSnapshot(project.oplever_formulier);
  if (!snap?.vervolgNodig || snap.vervolgUren == null) return null;
  if (!project.installatie_at || !snap.ingediendOp) return null;
  const afspraak = new Date(project.installatie_at).getTime();
  const formulier = new Date(snap.ingediendOp).getTime();
  if (!Number.isFinite(afspraak) || !Number.isFinite(formulier)) return null;
  if (afspraak <= formulier) return null;
  return Math.max(30, Math.round(snap.vervolgUren * 60));
}

/** Alleen de oplever-opmerking, niet de planningsnotitie van de installatie. */
export function relevanteOpleverNotitie(opts: {
  snapshot?: OpleverFormulierSnapshot | null;
  installatieNotities?: string | null;
}): string | null {
  const fromForm = opts.snapshot?.opmerkingen?.trim();
  if (fromForm) return fromForm;
  const n = (opts.installatieNotities || "").trim();
  if (!n) return null;
  const match = n.match(/(?:^|\n)\s*Oplever:\s*([\s\S]+)/i);
  const extracted = match?.[1]?.trim();
  return extracted || null;
}

export function emptyOpleverFormulier(
  prefill?: Partial<OpleverFormulierData>
): OpleverFormulierData {
  const today = new Date().toLocaleDateString("sv-SE", {
    timeZone: "Europe/Amsterdam",
  });
  return {
    klantNaam: "",
    adres: "",
    datum: today,
    projectNummer: "",
    monteurNaam: "",
    sin: "",
    afgevinkt: [],
    akkoord: false,
    handtekeningDataUrl: "",
    opmerkingen: "",
    vervolgNodig: false,
    vervolgActie: "",
    vervolgMaterialen: [],
    vervolgUren: null,
    vervolgOperationeel: false,
    vervolgAt: "",
    vervolgMonteurId: "",
    vervolgMonteurNaam: "",
    ...prefill,
  };
}

export function alleOpleverPuntenAfgevinkt(
  afgevinkt: readonly string[]
): boolean {
  const set = new Set(afgevinkt);
  return OPLEVER_PUNTEN.every((p) => set.has(p.id));
}

export function validateOpleverFormulier(
  data: OpleverFormulierData
): string | null {
  if (!data.klantNaam.trim()) return "Klantnaam is verplicht";
  if (!data.monteurNaam.trim()) return "Naam van de installateur is verplicht";
  const sinErr = validateSysteemSin(data.sin);
  if (sinErr) return sinErr;
  if (!alleOpleverPuntenAfgevinkt(data.afgevinkt)) {
    return "Vink alle opleverpunten af";
  }
  if (!data.akkoord) {
    return "Bevestig dat je akkoord gaat met de oplevering";
  }
  if (
    !data.handtekeningDataUrl.trim() ||
    !data.handtekeningDataUrl.startsWith("data:image")
  ) {
    return "Handtekening van de installateur is verplicht";
  }
  if (data.vervolgNodig) {
    if (!data.vervolgActie.trim()) {
      return "Beschrijf wat er nog moet gebeuren";
    }
    const uren = Number(data.vervolgUren);
    if (!Number.isFinite(uren) || uren <= 0) {
      return "Vul in hoeveel uur er gereserveerd moet worden";
    }
  }
  return null;
}

export type OpleverExtraWeergave = {
  actie: string | null;
  opmerking: string | null;
  wanneer: string | null;
  uren: number | null;
  operationeel: boolean;
  materialen: OpleverVervolgMateriaal[];
  ontbrekendePunten: string[];
};

function zelfdeOpleverTekst(a: string, b: string): boolean {
  const norm = (s: string) =>
    s
      .replace(/[/|\n]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

/**
 * Restpunt, extra materiaal of open opleverpunt uit de opgeslagen snapshot.
 * Lege of dubbele opmerking (zelfde tekst als de vervolgactie) valt weg.
 */
export function opleverExtraWeergave(
  raw: unknown
): OpleverExtraWeergave | null {
  const snap = parseOpleverFormulierSnapshot(raw);
  if (!snap) return null;
  const actie = snap.vervolgActie.trim();
  const opmerkingRaw = snap.opmerkingen.trim();
  const materialen = snap.vervolgMaterialen;
  const showVervolg =
    snap.vervolgNodig || Boolean(actie) || materialen.length > 0;
  const opmerking =
    opmerkingRaw && !zelfdeOpleverTekst(opmerkingRaw, actie)
      ? opmerkingRaw
      : "";
  const checked = new Set(snap.afgevinkt);
  const ontbrekendePunten =
    snap.afgevinkt.length > 0
      ? OPLEVER_PUNTEN.filter((p) => !checked.has(p.id)).map((p) => p.label)
      : [];
  if (!showVervolg && !opmerking && ontbrekendePunten.length === 0) {
    return null;
  }
  return {
    actie: showVervolg && actie ? actie : null,
    opmerking: opmerking || null,
    wanneer: showVervolg && snap.vervolgAt ? snap.vervolgAt : null,
    uren: showVervolg ? snap.vervolgUren : null,
    operationeel: showVervolg && snap.vervolgOperationeel,
    materialen: showVervolg ? materialen : [],
    ontbrekendePunten,
  };
}
