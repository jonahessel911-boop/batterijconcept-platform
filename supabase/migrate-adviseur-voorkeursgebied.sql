-- Voorkeursgebied voor bel-prioriteit / onderbezettingsbak.
-- Centrum = start_adres. Straal = geschatte max-rijtijd (geen live Maps).
-- Extra provincies = hard erbij, ook buiten de straal.

alter table public.adviseurs
  add column if not exists voorkeur_straal_min integer not null default 60;

alter table public.adviseurs
  add column if not exists voorkeur_extra_provincies text[] not null default '{}';

comment on column public.adviseurs.voorkeur_straal_min is
  'Geschatte max-rijtijd (minuten) vanaf start_adres voor voorkeursgebied; default 60.';

comment on column public.adviseurs.voorkeur_extra_provincies is
  'Extra NL-provincies die altijd tot het voorkeursgebied horen (naast straal).';

-- Straal binnen redelijke grenzen houden
alter table public.adviseurs
  drop constraint if exists adviseurs_voorkeur_straal_min_check;

alter table public.adviseurs
  add constraint adviseurs_voorkeur_straal_min_check
  check (voorkeur_straal_min >= 30 and voorkeur_straal_min <= 180);
