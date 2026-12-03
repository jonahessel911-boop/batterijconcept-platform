# Meta-advertenties — vaste structuur

Hoe wij campagnes, advertentiesets, advertenties en pixels inrichten.
Opgesteld 3 december 2026, afgeleid uit de bestaande actieve campagnes in beide accounts.
**Nieuwe campagnes volgen dit document. Wijkt er iets af, dan eerst overleggen.**

---

## 1. De twee accounts

| | BANEN | AD V1 |
|---|---|---|
| Account-id | `act_1612761207043144` | `act_1549885590103639` |
| Waarvoor | vacatures, recruitment | lead-gen thuisbatterijen |
| **Pixel** | `1648367720142834` | `1757855335532931` |
| Pixelgebeurtenis | `LEAD` | `LEAD` |
| Valuta / tijdzone | EUR / Europe/Amsterdam | EUR / Europe/Amsterdam |
| Minimum dagbudget | €0,92 | €0,92 |

**De pixels zijn verschillend. Nooit verwisselen.** Een banen-campagne met de leads-pixel
optimaliseert op de verkeerde conversies en verpest bovendien de data van de andere campagne.

Facebook-pagina voor beide: `1114140688459714` (De Dagelijkse Gids)
Instagram-account: `17841412466608660`

Higgsfield kan maar één account tegelijk gekoppeld hebben. Vóór elke wijziging eerst
controleren welk account gekoppeld staat.

---

## 2. Namen

### Campagne

**BANEN:** `JOBS / <FUNCTIE> / V<n> / <MAAND>`
- `JOBS / SALES / V1 / SEP`
- `JOBS / DEVELOPER / V1 / DEC`

**AD V1:** `<PRODUCT> - <LAND> - CAMPAIGN - V<n> - <VARIANT>`
- `BATTERIJ - NL - CAMPAIGN - V1 - ADV`
- `BATTERIJ - NL - CAMPAIGN - V1 - ZEELAND`

Let op: banen gebruikt schuine strepen met spaties, leads gebruikt streepjes. Zo gegroeid;
hou het per account consistent in plaats van beide gelijk te trekken.

Nooit "- Kopie" laten staan. Dupliceer je een campagne, hernoem hem meteen naar de volgende
versie: `V1` wordt `V2`, niet `V1 - Kopie - Kopie`.

### Advertentieset

- BANEN: `ADSET1`, `ADSET2`, …
- AD V1: `CBO ADSET 1`, `CBO ADSET 2`, …

Eén advertentieset per campagne, tenzij we bewust twee doelgroepen tegen elkaar testen.
Dan krijgt elke set een naam die het verschil benoemt, bijv. `ADSET1 - NL` / `ADSET2 - UTRECHT`.

### Advertentie

`AD1`, `AD2`, `AD3`, … Eén beeld per advertentie, in volgorde van aanmaken.

### Creative

`<eerste kop> <code>`, bijvoorbeeld `Bekijk of je in aanmerking komt --> dev-A1`

**Zet er zelf geen datum in.** Meta plakt bij aanmaken via de API automatisch een datum en
hash achter de naam. Doe je het zelf ook, dan staat de datum er dubbel in.

---

## 3. Vaste instellingen

### Campagneniveau

| Instelling | Waarde |
|---|---|
| Doel | `OUTCOME_LEADS` |
| Budget | **op campagneniveau (CBO)**, nooit op de advertentieset |
| Biedstrategie | `LOWEST_COST_WITHOUT_CAP` |
| Speciale advertentiecategorie | geen (`["NONE"]`) |
| Status bij aanmaken | `PAUSED` |

### Advertentieset

| Instelling | Waarde |
|---|---|
| Optimalisatie | `OFFSITE_CONVERSIONS` |
| Afrekenen op | `IMPRESSIONS` |
| Pixel | die van het account (zie tabel 1), gebeurtenis `LEAD` |
| Leeftijd | 18 tot 65 |
| Locatie | heel NL, tenzij anders afgesproken |
| Locatietypes | `frequently_in`, `home`, `recent` |
| Advantage-publiek | aan (`advantage_audience: 1`) |
| Merkveiligheid | `FACEBOOK_RELAXED`, `AN_RELAXED` |
| Attributie | **7 dagen klik, 1 dag weergave, 1 dag video** |
| Eigen budget | nee |
| Status bij aanmaken | `PAUSED` |

Een regiocampagne gebruikt `geo_locations.cities` met de Meta-stadcode en een straal in
kilometers. Utrecht = `1655882`. Zoek de code altijd op, raad hem nooit.

### Advertentie

| Instelling | Waarde |
|---|---|
| Knop | `LEARN_MORE` |
| `conversion_domain` | het domein van de landingspagina |
| Status bij aanmaken | `PAUSED` |

### Creative

| Onderdeel | Waarde |
|---|---|
| Teksten | **3 primary teksten** |
| Koppen | **3 koppen** |
| Combineren | asset feed, `DEGREES_OF_FREEDOM` |
| Weergegeven URL | gelijk aan de link |

Creative-verbeteringen van Meta:

**Aan:** helderheid en contrast, tekstoptimalisatie, inline comment, pac relaxation,
show destination blurbs

**Uit:** Advantage+ creative, enhance CTA, image animation, image templates,
image touchups, cv transformation, site extensions, tekstvertaling

---

## 4. Teksten

### Banen

Vaste openingsregel met `GEZOCHT:` plus een emoji, dan twee tot drie korte alinea's,
een rijtje met ✅, en een afsluitende vraag plus opdracht.

> GEZOCHT: 25 verduurzamingsadviseurs die willen knallen met thuisbatterijen! 🔋

Drie varianten op dezelfde invalshoek: (1) wie je bent, (2) je huidige situatie, (3) hoe je werkt.

Koppen: `Bekijk of je in aanmerking komt -->`, `Direct bekijken -->`, `Ontdek meer -->`

**Rustige toon.** Geen kapitalenhooks, geen 🚨 of ⚠️.

### Leads

Daar mág het schreeuwerig: emoji-hook in kapitalen, waarschuwende toon, "controleer eerst,
beslis daarna". Die twee stijlen niet door elkaar halen.

---

## 5. Volgorde bij lanceren

1. Beelden uploaden naar de mediabibliotheek van het juiste account (`provenance: generated` bij AI-beeld)
2. Campagne aanmaken — `PAUSED`
3. Advertentieset aanmaken — `PAUSED`
4. Advertenties aanmaken — `PAUSED`
5. Controleren of Meta alles overnam en niets is afgekeurd
6. **Akkoord vragen aan de eigenaar**
7. Aanzetten in deze volgorde: advertenties → advertentieset → campagne

Stap 7 in die volgorde, zodat er pas geld gaat lopen als alles klaarstaat.

---

## 6. Vragen die vooraf beantwoord moeten zijn

Nooit een campagne bouwen zonder deze vijf:

1. Welk account, dus welke pixel?
2. Wat is de landingspagina, en vuurt die echt een `LEAD`-gebeurtenis af?
3. Dagbudget?
4. Doelgroep: heel NL of een regio met straal?
5. Belooft de tekst iets dat de pagina ook waarmaakt?

Vuurt de pagina geen `LEAD` af, dan niet op conversies optimaliseren. Begin met
`LINK_CLICKS` en zet om zodra de pixel meet. Optimaliseren op een gebeurtenis die nooit
binnenkomt kost budget en levert niets.

---

## 7. Valkuilen in de Meta-API

Verzameld tijdens het bouwen van `JOBS / DEVELOPER / V1 / DEC`.

| Probleem | Oplossing |
|---|---|
| `SEE_DETAILS` als knop wordt geweigerd | gebruik `LEARN_MORE` |
| `standard_enhancements` wordt geweigerd | laat weg, zet de losse functies apart |
| Creative-naam krijgt dubbele datum | zet zelf geen datum in de naam |
| `conversion_domain` ontbreekt | altijd meegeven bij conversiecampagnes |
| Advantage-uitbreiding op leeftijd verdwijnt | normaal bij 18-65, dat is al het volle bereik |

---

## 8. Harde regels

- Campagnes, advertentiesets en advertenties worden **altijd op `PAUSED` aangemaakt**.
- Aanzetten gebeurt **alleen na een expliciete ja** van de eigenaar.
- Budgetten van lopende campagnes worden **nooit** gewijzigd zonder vraag.
- Geen klantgegevens naar Meta uploaden (aangepaste doelgroepen uit klantenlijsten).
- Bij testen geen events naar productiepixels sturen.
