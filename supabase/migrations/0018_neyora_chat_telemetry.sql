-- Neyora agent-chat telemetry (chat_turn.v1): license-dependent consent and self-serve erasure.
-- Run after 0017_release_metadata.sql. Reference only: review before applying to production.

-- Chat consent on profiles. Trial: mandatory condition of the free trial (accepted in the app or at signup).
-- Full license: opt-in, default off.
alter table public.profiles
  add column if not exists chat_data_consent boolean not null default false,
  add column if not exists chat_consent_updated_at timestamptz,
  add column if not exists chat_license_mode text check (chat_license_mode is null or chat_license_mode in ('trial', 'full')),
  add column if not exists chat_terms_version text,
  add column if not exists trial_terms_version text,
  add column if not exists trial_terms_accepted_at timestamptz;

grant update (
  chat_data_consent,
  chat_consent_updated_at,
  chat_license_mode,
  chat_terms_version,
  trial_terms_version,
  trial_terms_accepted_at
) on table public.profiles to service_role;

-- Allow erasure states on submissions.
alter table public.neyora_training_submissions
  drop constraint if exists neyora_training_submissions_status_check;
alter table public.neyora_training_submissions
  add constraint neyora_training_submissions_status_check
  check (status in ('pending', 'completed', 'rejected', 'erasure_requested', 'erased'));

create table if not exists public.neyora_telemetry_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  license_id uuid,
  install_id text,
  account_id_hash text,
  scope text not null default 'all' check (scope in ('all')),
  status text not null default 'pending' check (status in ('pending', 'completed', 'failed')),
  objects_deleted integer not null default 0,
  created_at timestamptz not null default now(),
  due_by timestamptz not null,
  completed_at timestamptz,
  error text
);

create index if not exists neyora_telemetry_deletion_requests_status_idx
  on public.neyora_telemetry_deletion_requests (status, due_by);
create index if not exists neyora_telemetry_deletion_requests_user_idx
  on public.neyora_telemetry_deletion_requests (user_id, created_at desc);

alter table public.neyora_telemetry_deletion_requests enable row level security;
grant select, insert, update on table public.neyora_telemetry_deletion_requests to service_role;

-- Account hashes to exclude from every training export (input to export_chat_corpus.py --exclude-accounts).
create or replace view public.neyora_training_exclusions as
select distinct account_id_hash, install_id, user_id
from public.neyora_telemetry_deletion_requests;

grant select on public.neyora_training_exclusions to service_role;

alter view public.neyora_training_exclusions set (security_invoker = true);
revoke all on public.neyora_training_exclusions from anon, authenticated;

revoke all on public.neyora_telemetry_deletion_requests from anon, authenticated;
