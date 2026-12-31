-- =====================================================================
-- 20261116100000_hardening.sql
-- Local hardening pass after messaging. S12 (search_path) and S13 (anon execute on helpers).
--
-- S13. PUBLIC has EXECUTE on every new function by default, and anon inherits it. The helpers are revoked from
-- PUBLIC and anon. authenticated keeps EXECUTE, because RLS policies call them for signed-in users. service_role
-- keeps EXECUTE where the role exists.
-- This schema has no `private` schema. The helpers are in public.
-- Anon needs none of them: every RLS policy is `to authenticated`, and every client RPC runs after sign-in.
-- =====================================================================

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.is_coach_of(uuid)',
    'public.is_owner_of(uuid)',
    'public.my_client_id()',
    'public.my_client_account_id()',
    'public.can_access_conversation(uuid)',
    'public.account_id_from_path(text)',
    'public.hash_secret(text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end;
$$;

-- Trigger functions run without an execute check, but they are granted to authenticated anyway, so the
-- lock-down cannot change how they fire. Anon loses them.
revoke execute on function public.touch_updated_at() from public, anon;
revoke execute on function public.exercises_guard_starter_name() from public, anon;
revoke execute on function public.guard_member_move() from public, anon;
grant execute on function public.touch_updated_at() to authenticated;
grant execute on function public.exercises_guard_starter_name() to authenticated;
grant execute on function public.guard_member_move() to authenticated;

-- S12. Each SECURITY DEFINER function created by the forms, documents, messaging and privacy migrations
-- gets an explicit empty search_path. The bodies use schema-qualified names (public., storage., pg_catalog
-- functions only), so the empty path changes nothing they resolve.
alter function public.assign_form(uuid, uuid[]) set search_path = '';
alter function public.submit_form(uuid, jsonb, date) set search_path = '';
alter function public.share_document(uuid, uuid[]) set search_path = '';
alter function public.unshare_document(uuid, uuid) set search_path = '';
alter function public.can_access_conversation(uuid) set search_path = '';
alter function public.ensure_conversation(uuid) set search_path = '';
alter function public.send_message(uuid, text) set search_path = '';
alter function public.edit_message(uuid, text) set search_path = '';
alter function public.delete_message(uuid) set search_path = '';
alter function public.mark_conversation_read(uuid) set search_path = '';
alter function public.accept_consent(text) set search_path = '';
alter function public.export_client(uuid) set search_path = '';
alter function public.delete_client(uuid, text) set search_path = '';
