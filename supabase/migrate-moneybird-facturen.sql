-- Moneybird-koppeling op klantfacturen + webhook-idempotency.

begin;

alter table public.facturen
  add column if not exists moneybird_sales_invoice_id text,
  add column if not exists moneybird_contact_id text,
  add column if not exists moneybird_invoice_id text;

comment on column public.facturen.moneybird_sales_invoice_id is
  'Moneybird sales_invoice.id (intern).';
comment on column public.facturen.moneybird_contact_id is
  'Moneybird contact.id gekoppeld aan deze factuur.';
comment on column public.facturen.moneybird_invoice_id is
  'Moneybird leesbaar factuurnummer (invoice_id), na versturen.';

create unique index if not exists facturen_moneybird_sales_invoice_id_uidx
  on public.facturen (moneybird_sales_invoice_id)
  where moneybird_sales_invoice_id is not null;

create table if not exists public.moneybird_webhook_events (
  idempotency_key text primary key,
  action text,
  entity_type text,
  entity_id text,
  factuur_id uuid references public.facturen (id) on delete set null,
  processed_at timestamptz not null default now(),
  payload jsonb
);

comment on table public.moneybird_webhook_events is
  'Idempotency-log voor Moneybird webhook pushes.';

commit;
