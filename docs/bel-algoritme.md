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

**Provincie-bak** = zelfde sortering, maar alleen leads in de gekozen provincie (via postcode).

**Annuleringen / PRIO omplannen** = aparte pools (klant-afzegging vs. backoffice-PRIO), niet via de normale lead-status-wachtrij.

---

## 3. Bak “Onderbezetting”

Doel: eerst bel-aandacht naar regio’s waar adviseurs **duidelijk te weinig agenda-vulling** hebben. Als de vulling weer in de buurt van het gemiddelde ligt, gedraagt de bak zich weer als de normale belbak.

### Stap A — Vulpercentage per adviseur

Over de komende **±14 dagen**, voor elke planbare adviseur:

- **Beschikbaar** = open planblokken (na week-uit, afblokkingen, startdatum).
- **Geboekt** = huisbezoeken die die blokken bezetten.
- **Vul%** = geboekt ÷ beschikbaar × 100  
  (alleen meegeteld als er genoeg blokken zijn, min. 4).

Landelijk **gemiddelde vul%** = gemiddelde over die adviseurs.

**Onderbezet** = vul% minstens **15 procentpunt onder** dat gemiddelde.

### Stap B — Voorkeursgebied van de adviseur

Elke adviseur heeft een voorkeursgebied (instelbaar bij de adviseur):

| Onderdeel | Default | Betekenis |
|-----------|---------|-----------|
| **Centrum** | Startadres | Home-provincie hoort er altijd bij. |
| **Straal** | **60 min** (keuze 45/60/75/90) | Geschatte max-rijtijd (geen live Maps). Provincies waarvan het middelpunt binnen die schatting valt, tellen mee. |
| **Extra provincies** | leeg | Hard erbij, ook als ze buiten de straal liggen. |

Een lead “hoort bij” een adviseur als de **provincie van de lead-postcode** in diens voorkeursgebied zit.

### Stap C — Prioriteit in deze bak

1. Bepaal welke adviseurs **onderbezet** zijn.
2. Leads in hun voorkeursgebied komen **eerst**.
3. Daarbinnen: eerst leads van de **meest** onderbezette adviseur, daarna de rest.
4. Binnen zo’n groep: **zelfde sortering als de normale bak** (mail positief → vers → …).
5. Leads buiten alle hot gebieden: daarna, weer met normale sortering.
6. Zijn er **geen** duidelijk onderbezette adviseurs (of geen belbare leads in die gebieden)? → **puur normale belvolgorde**.

Zo trek je de lege agenda’s bij zonder de standaard belkwaliteit (verse leads, mail-intent) overboord te gooien.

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
    ├─ Provincie ───────────► zelfde prioriteit, 1 provincie
    ├─ Onderbezetting ──────► eerst hot voorkeursgebieden,
    │                         anders standaard prioriteit
    ├─ Annuleringen ────────► klant-cancels herplannen
    └─ PRIO omplannen ──────► backoffice-PRIO herplannen
```

**Standaard prioriteit:** mail positief → verse leads → weinig/oud belpogingen.  
**Onderbezetting:** vul% ver onder gemiddelde → leads in voorkeursgebied (straal + extras) eerst, tot de vulling weer recht is.
