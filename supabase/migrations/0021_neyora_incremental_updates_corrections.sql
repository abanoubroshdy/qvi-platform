-- Neyora incremental updater release metadata + correction learning (after 0020).
-- Apply in Supabase SQL editor; not run automatically in CI.

alter table public.license_releases
  add column if not exists min_from_version text,
  add column if not exists manifest_key text,
  add column if not exists update_storage_path text,
  add column if not exists update_sha256 text,
  add column if not exists update_file_size bigint,
  add column if not exists manifest_blob_sha256s jsonb not null default '[]'::jsonb;

alter table public.license_releases
  drop constraint if exists license_releases_update_file_size_nonneg;

alter table public.license_releases
  add constraint license_releases_update_file_size_nonneg
  check (update_file_size is null or update_file_size >= 0);

alter table public.profiles
  add column if not exists correction_midi_consent boolean not null default false,
  add column if not exists correction_midi_consent_updated_at timestamptz,
  add column if not exists full_session_audio_consent boolean not null default false,
  add column if not exists full_session_audio_consent_updated_at timestamptz;

grant update (
  correction_midi_consent,
  correction_midi_consent_updated_at,
  full_session_audio_consent,
  full_session_audio_consent_updated_at
) on table public.profiles to service_role;

create table if not exists public.neyora_consent_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  consent_field text not null,
  consent_value jsonb not null,
  consent_version text,
  license_id uuid,
  install_id text,
  recorded_at timestamptz not null default now()
);

create index if not exists neyora_consent_history_user_recorded_idx
  on public.neyora_consent_history (user_id, recorded_at desc);

alter table public.neyora_consent_history enable row level security;
grant select, insert on table public.neyora_consent_history to service_role;
revoke all on table public.neyora_consent_history from anon, authenticated;

create table if not exists public.neyora_corrections (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references auth.users (id) on delete cascade,
  install_id text,
  created_at timestamptz not null default now(),
  field text not null check (field in ('maqam', 'root', 'region_maqam', 'degree')),
  agent_value text,
  user_value text not null,
  bar_start integer,
  bar_end integer,
  request_text text,
  context jsonb not null default '{}'::jsonb,
  consent_basis text not null check (consent_basis in ('trial_condition', 'paid_opt_in')),
  license_mode text not null check (license_mode in ('trial', 'full')),
  app_version text,
  model_version text,
  turn_id text,
  midi_r2_key text
);

create index if not exists neyora_corrections_account_created_idx
  on public.neyora_corrections (account_id, created_at desc);

create index if not exists neyora_corrections_field_created_idx
  on public.neyora_corrections (field, created_at desc);

create index if not exists neyora_corrections_created_purge_idx
  on public.neyora_corrections (created_at);

alter table public.neyora_corrections enable row level security;
grant select, insert, delete on table public.neyora_corrections to service_role;
revoke all on table public.neyora_corrections from anon, authenticated;

comment on table public.neyora_corrections is
  'User correction signals (correction.v1); MIDI JSON in R2 lm/corrections/.';