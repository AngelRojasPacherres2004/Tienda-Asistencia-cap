create table if not exists public.marketing_tiktok_connection (
 id boolean primary key default true check (id),
 account_id text not null,
 connection_encrypted text not null,
 updated_at timestamptz not null default now(),
 refresh_lock_id uuid,
 refresh_locked_until timestamptz
);
alter table public.marketing_tiktok_connection enable row level security;
revoke all on public.marketing_tiktok_connection from public, anon, authenticated;
grant all on public.marketing_tiktok_connection to service_role;
comment on table public.marketing_tiktok_connection is 'Conexión TikTok compartida de Marketing; credenciales cifradas, acceso exclusivo del servidor.';
