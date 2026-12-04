import assert from "node:assert/strict";
import {
  DEFAULT_VOORKEUR_STRAAL_MIN,
  adviseurHardAllowedForLead,
  clampVoorkeurStraalMin,
  effectiveVoorkeurProvincies,
  homeProvincieFromStartAdres,
  leadInVoorkeurGebied,
  normalizeExtraProvincies,
} from "./adviseur-voorkeursgebied";
import { sortOnderbezettingBelQueue } from "./bel-onderbezetting";
import type { Lead } from "@/types/database";
import type {
  AdviseurVulling,
  OnderbezettingSnapshot,
  WeekVulling,
} from "./bel-onderbezetting";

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

assert.equal(
  adviseurHardAllowedForLead({ postcode: "9711" }, {}),
  true
);
assert.equal(
  adviseurHardAllowedForLead(
    { postcode: "8901" }, // Fryslân
    { voorkeur_alleen_provincies: ["Fryslân"] }
  ),
  true
);
assert.equal(
  adviseurHardAllowedForLead(
    { postcode: "3511" }, // Utrecht
    { voorkeur_alleen_provincies: ["Fryslân"] }
  ),
  false
);
assert.equal(
  leadInVoorkeurGebied(
    { postcode: "6221" },
    { ...utrechtAdv, voorkeur_alleen_provincies: ["Fryslân"] }
  ),
  false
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

function week(
  vulPct: number | null,
  weekKey = "2026-W49"
): WeekVulling {
  return {
    weekKey,
    beschikbaar: 20,
    geboekt: vulPct == null ? 0 : Math.round((vulPct / 100) * 20),
    vrij: vulPct == null ? 20 : 20 - Math.round((vulPct / 100) * 20),
    vulPct,
  };
}

function adv(
  partial: Partial<AdviseurVulling> & {
    id: string;
    naam: string;
    voorkeurProvincies: AdviseurVulling["voorkeurProvincies"];
    dezeWeek: WeekVulling;
    volgendeWeek: WeekVulling;
  }
): AdviseurVulling {
  const active = partial.vulPct != null
    ? partial
    : { vulPct: partial.dezeWeek.vulPct };
  return {
    start_adres: null,
    voorkeur_straal_min: 60,
    voorkeur_extra_provincies: [],
    beschikbaar: partial.dezeWeek.beschikbaar,
    geboekt: partial.dezeWeek.geboekt,
    vrij: partial.dezeWeek.vrij,
    onderbezet: false,
    ...partial,
    vulPct: active.vulPct ?? partial.dezeWeek.vulPct,
  };
}

const lim = adv({
  id: "adv-lim",
  naam: "Lim",
  start_adres: "6221 AA Maastricht",
  voorkeurProvincies: ["Limburg"],
  dezeWeek: week(20),
  volgendeWeek: week(80, "2026-W50"),
  vulPct: 20,
  onderbezet: true,
});
const utr = adv({
  id: "adv-utr",
  naam: "Utr",
  start_adres: "3511 AA Utrecht",
  voorkeurProvincies: ["Utrecht"],
  dezeWeek: week(70),
  volgendeWeek: week(25, "2026-W50"),
  vulPct: 70,
  onderbezet: false,
});

const leads = [
  lead({
    id: "l-utr",
    postcode: "3511",
    created_at: "2026-11-28T10:00:00+01:00",
  }),
  lead({
    id: "l-lim",
    postcode: "6221",
    created_at: "2026-11-10T10:00:00+01:00",
  }),
];

// Deze week uit balans → Limburg (20%) eerst
const dezeWeek: OnderbezettingSnapshot = {
  at: Date.now(),
  avgVulPct: 45,
  adviseurs: [lim, utr],
  onderbezet: [lim],
  opVulPct: [lim, utr],
  inBalans: false,
  prioHorizon: "deze_week",
  dezeWeekKey: "2026-W49",
  volgendeWeekKey: "2026-W50",
  hotProvincies: new Set(["Limburg", "Utrecht"]),
};
assert.equal(
  sortOnderbezettingBelQueue(leads, dezeWeek)[0]?.id,
  "l-lim",
  "deze week: laagste vul% eerst"
);

// Deze week in balans, volgende week niet → Utrecht (25% volgende week) eerst
const limNext = adv({
  ...lim,
  dezeWeek: week(55),
  volgendeWeek: week(80, "2026-W50"),
  vulPct: 80,
  onderbezet: false,
});
const utrNext = adv({
  ...utr,
  dezeWeek: week(60),
  volgendeWeek: week(25, "2026-W50"),
  vulPct: 25,
  onderbezet: true,
});
const volgendeWeek: OnderbezettingSnapshot = {
  at: Date.now(),
  avgVulPct: 52.5,
  adviseurs: [limNext, utrNext],
  onderbezet: [utrNext],
  opVulPct: [utrNext, limNext],
  inBalans: false,
  prioHorizon: "volgende_week",
  dezeWeekKey: "2026-W49",
  volgendeWeekKey: "2026-W50",
  hotProvincies: new Set(["Limburg", "Utrecht"]),
};
assert.equal(
  sortOnderbezettingBelQueue(leads, volgendeWeek)[0]?.id,
  "l-utr",
  "volgende week: laagste vul% eerst als deze week ok is"
);

const balanced: OnderbezettingSnapshot = {
  ...dezeWeek,
  inBalans: true,
  prioHorizon: "balans",
  onderbezet: [],
  hotProvincies: new Set(),
};
assert.equal(
  sortOnderbezettingBelQueue(leads, balanced)[0]?.id,
  "l-utr",
  "in balans: normale verse-first sort"
);

console.log("adviseur-voorkeursgebied.test.ts ok");
