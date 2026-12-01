-- Bij ondertekenen: lead direct naar deal (niet wachten op agenda-afboek).
-- Sale-statussen blijven staan.

create or replace function public.lead_naar_deal_bij_getekende_offerte()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'ondertekend'
     and new.lead_id is not null
     and (tg_op = 'INSERT' or old.status is distinct from 'ondertekend')
  then
    update public.leads
    set status = 'deal'
    where id = new.lead_id
      and status not in ('sale_financiering', 'sale_eigen_middelen', 'deal');
  end if;
  return new;
end;
$$;

drop trigger if exists offertes_lead_naar_deal on public.offertes;

create trigger offertes_lead_naar_deal
after insert or update of status on public.offertes
for each row
execute function public.lead_naar_deal_bij_getekende_offerte();
