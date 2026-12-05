-- Monthly Neyora telemetry export packages (admin / service_role only).

create table if not exists public.neyora_export_packages (
  id uuid primary key default gen_random_uuid(),
  period_label text not null,
  cutoff_from timestamptz not null,
  cutoff_to timestamptz not null,
  status text not null default 'building'
    check (status in ('building', 'ready', 'failed', 'deleted')),
  manifest jsonb not null default '{}'::jsonb,
  build_state jsonb not null default '{}'::jsonb,
  r2_prefix text not null,
  created_at timestamptz not null default now(),
  downloaded_at timestamptz,
  download_confirmed_at timestamptz,
  expires_at timestamptz not null,
  deleted_at timestamptz,
  error text
);

create unique index if not exists neyora_export_packages_period_label_idx
  on public.neyora_export_packages (period_label);

create index if not exists neyora_export_packages_status_created_idx
  on public.neyora_export_packages (status, created_at desc);

create index if not exists neyora_export_packages_expires_idx
  on public.neyora_export_packages (expires_at)
  where status in ('ready', 'failed');

alter table public.neyora_export_packages enable row level security;

grant select, insert, update on table public.neyora_export_packages to service_role;

revoke all on table public.neyora_export_packages from anon, authenticated;

comment on table public.neyora_export_packages is
  'Gzip NDJSON monthly telemetry bundles in R2; expires_at defaults to created_at + 30 days.';