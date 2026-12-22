alter table public.marketing_meta_connection
  add column if not exists page_id text,
  add column if not exists ad_account_id text;
comment on column public.marketing_meta_connection.page_id is 'Página de Facebook autorizada; configuración compartida del servidor.';
comment on column public.marketing_meta_connection.ad_account_id is 'Cuenta publicitaria autorizada de Meta Ads.';
