-- Eye: één read-only SELECT/WITH, met tijdslimiet en rijlimiet.
-- Alleen service_role. set local transaction read only blokkeert schrijfacties.

create or replace function public.ai_sql_lezen(q text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  result jsonb;
  sql text;
begin
  sql := btrim(q);
  if sql !~* '^\s*(select|with)\s' or sql ~ ';\s*\S' then
    raise exception 'Alleen één SELECT/WITH-query toegestaan';
  end if;
  if sql ~* '\m(insert|update|delete|drop|alter|create|grant|revoke|truncate|copy|call|do|execute|vacuum|comment|pg_read_file|pg_ls_dir|lo_import|lo_export|dblink)\M' then
    raise exception 'Alleen lezen';
  end if;
  sql := regexp_replace(sql, ';+\s*$', '');
  set local transaction read only;
  set local statement_timeout = '8s';
  execute 'select coalesce(jsonb_agg(t), ''[]''::jsonb) from (select * from (' || sql || ') s limit 500) t'
    into result;
  return result;
end;
$$;

revoke all on function public.ai_sql_lezen(text) from public, anon, authenticated;
grant execute on function public.ai_sql_lezen(text) to service_role;
