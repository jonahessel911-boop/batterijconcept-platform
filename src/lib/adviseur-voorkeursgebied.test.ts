import assert from "node:assert/strict";
import {
  DEFAULT_VOORKEUR_STRAAL_MIN,
  clampVoorkeurStraalMin,
  effectiveVoorkeurProvincies,
  homeProvincieFromStartAdres,
  leadInVoorkeurGebied,
  normalizeExtraProvincies,
} from "./adviseur-voorkeursgebied";
import { sortOnderbezettingBelQueue } from "./bel-onderbezetting";
import type { Lead } from "@/types/database";
import type { OnderbezettingSnapshot } from "./bel-onderbezetting";

assert.equal(clampVoorkeurStraalMin(null), DEFAULT_VOORKEUR_STRAAL_MIN);
assert.equal(clampVoorkeurStraalMin(20), 30);
assert.equal(clampVoorkeurStraalMin(200), 180);
assert.equal(clampVoorkeurStraalMin(75), 75);

assert.deepEqual(normalizeExtraProvincies(["Gelderland", "gelderland", "X"]), [
  "Gelderland",
]);

assert.equal(
  homeProvincieFromStartAdres("Alfred Nobellaan 68, 3731 DW De Bilt"),
  "Utrecht"
);

const utrechtAdv = {
  id: "a1",
  start_adres: "3731 DW De Bilt",
  voorkeur_straal_min: 60,
  voorkeur_extra_provincies: ["Limburg"],
};
const geb = effectiveVoorkeurProvincies(utrechtAdv);
assert.ok(geb.has("Utrecht"));
assert.ok(geb.has("Limburg")); // extra

const wide = effectiveVoorkeurProvincies({
  ...utrechtAdv,
  voorkeur_straal_min: 180,
  voorkeur_extra_provincies: [],
});
assert.ok(
  wide.size > geb.size || wide.has("Gelderland") || wide.has("Noord-Holland"),
  "grotere straal dekt meer provincies"
);

assert.equal(
  leadInVoorkeurGebied({ postcode: "6221" }, utrechtAdv), // Limburg
  true
);
assert.equal(
  leadInVoorkeurGebied({ postcode: "9711" }, utrechtAdv), // Groningen
  geb.has("Groningen")
);

function lead(partial: Partial<Lead> & { id: string; postcode: string }): Lead {
  return {
    naam: partial.naam || partial.id,
    status: "nieuw",
    telefoon: "0612345678",
    belpogingen: 0,
    created_at: "2026-11-20T10:00:00+01:00",
    ...partial,
  } as Lead;
}

const lim = {
  id: "adv-lim",
  naam: "Lim",
  start_adres: "6221 AA Maastricht",
  voorkeur_straal_min: 60,
  voorkeur_extra_provincies: [] as string[],
  beschikbaar: 20,
  geboekt: 4,
  vrij: 16,
  vulPct: 20,
  onderbezet: true,
  voorkeurProvincies: ["Limburg" as const],
};
const utr = {
  id: "adv-utr",
  naam: "Utr",
  start_adres: "3511 AA Utrecht",
  voorkeur_straal_min: 60,
  voorkeur_extra_provincies: [] as string[],
  beschikbaar: 20,
  geboekt: 14,
  vrij: 6,
  vulPct: 70,
  onderbezet: false,
  voorkeurProvincies: ["Utrecht" as const],
};

const snapshot: OnderbezettingSnapshot = {
  at: Date.now(),
  avgVulPct: 45,
  adviseurs: [lim, utr],
  onderbezet: [lim],
  opVulPct: [lim, utr], // laagste vul% eerst
  inBalans: false,
  hotProvincies: new Set(["Limburg", "Utrecht"]),
};

const leads = [
  lead({
    id: "l-utr",
    postcode: "3511",
    created_at: "2026-11-28T10:00:00+01:00",
  }),
  lead({
    id: "l-lim",
    postcode: "6221",
    created_at: "2026-11-10T10:00:00+01:00", // ouder
  }),
];

const sorted = sortOnderbezettingBelQueue(leads, snapshot);
assert.equal(sorted[0]?.id, "l-lim", "laagste vul% (Limburg 20%) altijd eerst");
assert.equal(sorted[1]?.id, "l-utr");

const balanced: OnderbezettingSnapshot = {
  ...snapshot,
  inBalans: true,
  onderbezet: [],
  hotProvincies: new Set(),
};
const sortedBalanced = sortOnderbezettingBelQueue(leads, balanced);
assert.equal(
  sortedBalanced[0]?.id,
  "l-utr",
  "in balans: normale verse-first sort"
);

console.log("adviseur-voorkeursgebied.test.ts ok");
