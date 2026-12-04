-- Harde regio-lock: alleen afspraken in deze provincie(s) planbaar.
-- Leeg = geen lock (huidig gedrag). Niet-leeg = adviseur verborgen voor
-- planner als de lead buiten deze provincies valt.

alter table public.adviseurs
  add column if not exists voorkeur_alleen_provincies text[] not null default '{}';

comment on column public.adviseurs.voorkeur_alleen_provincies is
  'Harde lock: alleen planbaar voor leads in deze NL-provincies. Leeg = overal.';
