-- Desktop Neyora client error / crash reports (service_role ingestion only).

create table if not exists public.neyora_client_errors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  email text,
  app_version text,
  os text,
  error_code text not null,
  message text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists neyora_client_errors_created_idx
  on public.neyora_client_errors (created_at desc);

create index if not exists neyora_client_errors_error_code_idx
  on public.neyora_client_errors (error_code, created_at desc);

create index if not exists neyora_client_errors_user_idx
  on public.neyora_client_errors (user_id, created_at desc)
  where user_id is not null;

alter table public.neyora_client_errors enable row level security;

grant select, insert on table public.neyora_client_errors to service_role;

revoke all on table public.neyora_client_errors from anon, authenticated;