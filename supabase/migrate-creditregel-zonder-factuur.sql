-- Restcommissie (tranche B) hoort als regel op de weekfactuur,
-- zonder klantfactuur. factuur_id blijft uniek zolang hij gevuld is.

alter table public.adviseur_creditfactuur_regels
  alter column factuur_id drop not null;

do $$
begin
  if exists (
    select 1
    from pg_constraint
    where conname = 'adviseur_creditfactuur_regels_factuur_id_key'
      and conrelid = 'public.adviseur_creditfactuur_regels'::regclass
  ) then
    alter table public.adviseur_creditfactuur_regels
      drop constraint adviseur_creditfactuur_regels_factuur_id_key;
  end if;
end $$;

create unique index if not exists adviseur_creditfactuur_regels_factuur_id_key
  on public.adviseur_creditfactuur_regels (factuur_id)
  where factuur_id is not null;
