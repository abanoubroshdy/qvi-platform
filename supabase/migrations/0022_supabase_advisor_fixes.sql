-- 0022: Fixes for Supabase security and performance advisor warnings (Dec 2026).
-- Safe to run more than once. Run in the Supabase SQL editor like the earlier migrations.

begin;

-- 1) SECURITY DEFINER functions that anyone could call through /rest/v1/rpc.

-- Trigger function for new sign-ups (fires from the auth.users trigger).
-- Nobody needs to call it directly; triggers keep working without EXECUTE.
revoke execute on function public.handle_new_user_profile() from public, anon, authenticated;

-- Supabase's event trigger that turns on RLS for new tables. Same reasoning.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

-- Signed-in users revoke their own device from the account page
-- (app/api/account/license-devices uses the user's session), so only
-- visitors who aren't signed in lose access.
revoke execute on function public.revoke_own_license_device(uuid) from public, anon;
grant execute on function public.revoke_own_license_device(uuid) to authenticated;

-- 2) Trigger functions with a mutable search_path. They only call now(),
-- which lives in pg_catalog, so an empty search_path is enough.
alter function public.set_profiles_updated_at() set search_path = '';
alter function public.set_licenses_updated_at() set search_path = '';

-- 3) RLS policies: evaluate auth.uid() once per query instead of once per row.
alter policy "profiles_select_own" on public.profiles
  using ((select auth.uid()) = id);

alter policy "profiles_insert_own" on public.profiles
  with check ((select auth.uid()) = id);

alter policy "profiles_update_own" on public.profiles
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

alter policy "licenses_select_own" on public.licenses
  using ((select auth.uid()) = user_id);

alter policy "license_devices_select_own" on public.license_devices
  using (
    exists (
      select 1
      from public.licenses l
      where l.id = license_devices.license_id
        and l.user_id = (select auth.uid())
    )
  );

alter policy "license_events_select_own" on public.license_events
  using ((select auth.uid()) = user_id);

alter policy "qv1_downloads_select_own" on public.qv1_downloads
  using ((select auth.uid()) = user_id);

alter policy "qv1_downloads_insert_own" on public.qv1_downloads
  with check ((select auth.uid()) = user_id);

commit;
