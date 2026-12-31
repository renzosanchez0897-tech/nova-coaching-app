-- =====================================================================
-- 20261121150000_client_profile_update.sql
-- Blueprint Phase 1. clients has no coach update policy (the join code and the delete go through functions too), so the
-- coach's edits to a client's name and contact email go through this function. It runs as the definer and checks the
-- caller is a coach of the client's account. The check constraints on the columns still apply.
-- Safe to run twice.
-- =====================================================================

begin;

create or replace function public.update_client_profile(p_client_id uuid, p_name text, p_contact_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account uuid;
begin
  select cl.account_id into v_account from public.clients cl where cl.id = p_client_id;
  if v_account is null or not public.is_coach_of(v_account) then
    raise exception 'not_found';
  end if;
  update public.clients
  set name = btrim(p_name),
      contact_email = nullif(btrim(p_contact_email), '')
  where id = p_client_id;
end;
$$;

revoke execute on function public.update_client_profile(uuid, text, text) from public, anon;
grant execute on function public.update_client_profile(uuid, text, text) to authenticated;

commit;
