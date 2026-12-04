-- Max één bedankt-voor-betaling-mail per klantfactuur.

begin;

alter table public.facturen
  add column if not exists betaald_mail_sent_at timestamptz;

comment on column public.facturen.betaald_mail_sent_at is
  'Moment waarop de bedankmail voor betaling is verstuurd (of geclaimd). Voorkomt dubbele mails via webhook/bunq/cron.';

commit;
