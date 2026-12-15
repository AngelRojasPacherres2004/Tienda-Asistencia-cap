create table if not exists public.marketing_meta_connection (
 id boolean primary key default true check(id),
 token_encrypted text not null,
 updated_at timestamptz not null default now(),
 updated_by bigint not null
);
alter table public.marketing_meta_connection enable row level security;
revoke all on public.marketing_meta_connection from anon, authenticated;
grant all on public.marketing_meta_connection to service_role;
