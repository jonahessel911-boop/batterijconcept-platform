# Subagents — Batterijconcept

Deze map bevat de subagents (subdevelopers) die binnen elke Claude Code-sessie op deze repo
aangeroepen kunnen worden.

## Het patroon

Claude Code kent geen hiërarchie van "hoofdsessie met subsessies" in de UI. In plaats daarvan:

- Een **hoofdsessie** is een gewone sessie met een eigen naam, bijvoorbeeld `Developer 1`.
  Je maakt die aan via het plusje, of een bestaande sessie maakt hem aan.
- De **subdevelopers** zijn de agents in deze map. De hoofdsessie zet ze aan het werk — ook
  meerdere tegelijk, parallel — en houdt zelf het overzicht.

## Huidige subdevelopers

| Agent            | Voorkeurslane                                             |
| ---------------- | --------------------------------------------------------- |
| `subdeveloper-1` | Frontend/UI: `src/app` pagina's, `src/components`, portals |
| `subdeveloper-2` | Backend/data: `src/app/api`, `src/lib`, Supabase           |
| `subdeveloper-3` | Kwaliteit: lint, typecheck, build, review, bugs natrekken  |

De lanes zijn een voorkeur, geen grens: elke subdeveloper kan elke dev-taak aan. Ze bepalen vooral
welke subagent als eerste wordt voorgesteld voor een bepaalde taak.

## Domeinagents

Naast de subdevelopers zijn er agents voor een vakgebied. Die kennen hun eigen hoek van de
repo en hun eigen guardrails.

| Agent       | Domein                                                                  |
| ----------- | ----------------------------------------------------------------------- |
| `marketing` | Leads, Meta en TikTok, ad spend, attributie, marketingrapportage         |
| `finance`   | Facturen, creditfacturen, uitbetalingen, commissie, Warmtefonds, cashflow |
| `operations`| Planning, installaties, schouw, uitvoering                               |
| `rapportage`| Dashboards en cijferoverzichten over de domeinen heen                    |

## Zo roep je ze aan

Zeg in de hoofdsessie wat er moet gebeuren en aan wie, bijvoorbeeld:

> Laat subdeveloper-1 de factuur-detailpagina opknappen en subdeveloper-2 tegelijk de
> factuur-API nakijken.

## Een subdeveloper toevoegen of aanpassen

Elke agent is één `.md`-bestand met frontmatter (`name`, `description`) en daaronder de instructies.
Kopieer een bestaand bestand, pas naam en lane aan, en commit het. De `description` bepaalt wanneer
de agent wordt voorgesteld — hou die concreet.

## Harde regels

Alle subdevelopers hebben dezelfde guardrails, overgenomen uit `AGENTS.md`:

- Geen statussen, facturen of Warmtefonds-records in de gedeelde productie-DB wijzigen zonder vraag.
- Geen deploy (push naar `main`) zonder expliciete ja.
- Geen checks uitzetten om groen te worden.
