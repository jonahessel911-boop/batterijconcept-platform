# Bel-algoritme — prioritering & bakken

Korte uitleg van hoe leads in de Bel-tab worden gekozen en in welke volgorde. Bedoeld voor bellers, planners en product.

---

## 1. Wat gebeurt er als je belt?

1. Je kiest een **belbak**.
2. Het systeem zoekt de eerste passende lead en zet er een **soft claim** op (±4 minuten, verlengd door heartbeat). Andere bellers krijgen die lead niet.
3. Jij belt / plant / boekt af. Daarna: volgende lead.

Alle bakken (behalve annuleringen/PRIO) delen dezelfde **basisregels** wie überhaupt belbaar is. Alleen de **volgorde** (en bij provincie: het filter) verschilt.

### Wie komt in de normale pool?

| Wel | Niet |
|-----|------|
| Status `nieuw`, `geen_contact`, `vervolg_geen_contact` | Deal, geen interesse, fout nummer, definitief geen contact, enz. |
| Heeft telefoonnummer | Sollicitatie-leads |
| Max. **3** belpogingen totaal, **1** per dag | Al een actieve toekomstige huisbezoek-/terugbelafspraak |
| Min. **3 uur** sinds laatste belpoging vandaag | Leads die in de annuleringen- of PRIO-bak horen |

---

## 2. Standaard prioriteit (normale belbak)

Binnen de pool sorteert het systeem zo (hoogste laag wint):

| # | Laag | Regel |
|---|------|--------|
| 1 | **Mail positief** | Lead heeft positieve e-mailintent → altijd eerst (nieuwste intent eerst). |
| 2 | **Vers** | Aangemaakt ≤ **10 dagen**, nog ≤ **2** belpogingen → nieuwste eerst. |
| 3 | Rest | Minder pogingen vandaag → nog nooit gebeld → langst geleden gebeld → anders nieuwste aanmelding. |

**Normale bak** = deze sortering, landelijk, zonder regio-sturing.

**Nieuwe bellers** = zelfde pool, **omgekeerde** sortering (laagste prio / oudste eerst), maar **zonder** leads met terugbel-flag/-notitie of terugbel-historie in de koude wachtrij. Bedoeld voor trainingsbellers.

**Terugbelchips** staan bovenaan de belpagina (ook vóór bakkeuze), vanaf de **Amsterdam-dag** van het geplande moment, tot afgevinkt. Alleen als jij de terugbel **toegewezen kreeg** of **zelf hebt ingepland** — niet die van andere planners.

**Provincie-bak** = zelfde sortering als normaal, maar alleen leads in de gekozen provincie (via postcode).

**Annuleringen / PRIO omplannen** = aparte pools (klant-afzegging vs. backoffice-PRIO), niet via de normale lead-status-wachtrij.

---

## 3. Bak “Onderbezetting”

Doel: eerst bel-aandacht naar regio’s waar adviseurs **duidelijk te weinig agenda-vulling** hebben. Als de vulling weer in de buurt van het gemiddelde ligt, gedraagt de bak zich weer als de normale belbak.

### Stap A — Vulpercentage per ISO-week

Per planbare adviseur, apart voor **deze week** en **volgende week**:

- **Beschikbaar** = open planblokken in die week (na week-uit, afblokkingen; verleden telt niet mee).
- **Geboekt** = huisbezoeken die die blokken bezetten.
- **Vul%** = geboekt ÷ beschikbaar × 100  
  (alleen meegeteld als er genoeg blokken zijn, min. 4).

**In balans (per week)** = verschil hoogste−laagste vul% ≤ **15 procentpunt**.

### Stap B — Voorkeursgebied van de adviseur

Elke adviseur heeft een voorkeursgebied (instelbaar bij de adviseur):

| Onderdeel | Default | Betekenis |
|-----------|---------|-----------|
| **Centrum** | Startadres | Home-provincie hoort er altijd bij. |
| **Straal** | **60 min** (keuze 45/60/75/90) | Geschatte max-rijtijd (geen live Maps). Provincies waarvan het middelpunt binnen die schatting valt, tellen mee. |
| **Extra provincies** | leeg | Soft: hard erbij, ook als ze buiten de straal liggen. |
| **Alleen deze provincie(s)** | leeg | **Hard lock:** alleen planbaar in deze provincies; elders niet zichtbaar voor de planner. |

Een lead “hoort bij” een adviseur (soft) als de **provincie van de lead-postcode** in diens voorkeursgebied zit. Met harde lock geldt dat eerst.

### Stap C — Prioriteit in deze bak

1. **Eerst deze week.** Verschillen de vul%’s deze week? → leads van de **laagste vul%** eerst.
2. **Anders volgende week.** Is deze week in balans maar volgende week niet? → zelfde logica op volgende week.
3. **Beide in balans** → **puur normale belvolgorde**.
4. Binnen dezelfde vul%: **zelfde sortering als de normale bak** (mail positief → vers → …).

Zo krijgt de leegste agenda **deze week** altijd voorrang; pas als die week recht is, stuurt volgende week.

---

## 4. Wat stuurt deze bak níet?

- **Welke adviseur** je boekt, blijft via beste slots (reistijd + lege agenda). De bak kiest alleen **welke lead** je krijgt.
- Geen harde “mag alleen in eigen straal boeken”.
- Annuleringen en PRIO blijven aparte bakken.

---

## 5. Kort overzicht

```
Belbak kiezen
    │
    ├─ Normaal ─────────────► standaard prioriteit (landelijk)
    ├─ Nieuwe bellers ──────► omgekeerde standaard prioriteit
    ├─ Provincie ───────────► zelfde prioriteit, 1 provincie
    ├─ Onderbezetting ──────► eerst deze week (laagste vul%),
    │                         anders volgende week; bij balans → standaard
    ├─ Annuleringen ────────► klant-cancels herplannen
    └─ PRIO omplannen ──────► backoffice-PRIO herplannen
```

**Standaard prioriteit:** mail positief → verse leads → weinig/oud belpogingen.  
**Nieuwe bellers:** precies die volgorde omgedraaid (oudste / laagste prio eerst).  
**Onderbezetting:** altijd eerst **deze week** op laagste vul%; is die week in balans → **volgende week**; anders normale volgorde.
