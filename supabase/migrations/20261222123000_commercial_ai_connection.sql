create table if not exists public.commercial_ai_connection (
 id boolean primary key default true check (id),
 key_encrypted text not null,
 updated_at timestamptz not null default now()
);
alter table public.commercial_ai_connection enable row level security;
revoke all on public.commercial_ai_connection from public,anon,authenticated;
grant all on public.commercial_ai_connection to service_role;
comment on table public.commercial_ai_connection is 'Clave cifrada del proveedor de consejos comerciales; acceso exclusivo del servidor.';
