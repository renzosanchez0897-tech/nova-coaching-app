-- =====================================================================
-- 20261123100000_add_client_phase.sql
-- Adds an optional starting program phase to add_client. Left out or blank, the client starts with no phase, as before.
-- The phase must belong to the same account. A starting phase also writes one phase_history row (from no phase to the
-- phase), so the history starts on the day the client is added. Existing clients are not changed.
-- Safe to run twice.
-- =====================================================================

begin;

-- add_client gains a sixth argument, so the five-argument version is dropped first.
drop function if exists public.add_client(uuid, text, text, text, date);

create or replace function public.add_client(p_account_id uuid, p_name text, p_contact_email text, p_join_code text, p_birth_date date, p_program_phase_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client_id uuid;
  v_adult_from date;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  if not public.is_coach_of(p_account_id) then
    raise exception 'not_allowed';
  end if;
  if upper(btrim(p_join_code)) !~ '^[A-HJ-NP-Z2-9]{8}$' then
    raise exception 'invalid_input';
  end if;
  -- A birth date is required, and it cannot be in the future.
  if p_birth_date is null or p_birth_date > current_date then
    raise exception 'invalid_birth_date';
  end if;
  -- First day the client is 18: the same month and day 18 years on. For 29 February, 1 March.
  v_adult_from := case
    when extract(month from p_birth_date) = 2 and extract(day from p_birth_date) = 29
      then make_date(extract(year from p_birth_date)::int + 18, 3, 1)
    else make_date(extract(year from p_birth_date)::int + 18,
                   extract(month from p_birth_date)::int,
                   extract(day from p_birth_date)::int)
  end;
  if current_date < v_adult_from then
    raise exception 'client_under_18';
  end if;
  -- A starting phase must be one of this account's phases.
  if p_program_phase_id is not null and not exists (
    select 1 from public.phases p where p.id = p_program_phase_id and p.account_id = p_account_id
  ) then
    raise exception 'invalid_input';
  end if;

  insert into public.clients (account_id, name, contact_email, status, join_code_hash, join_code_expires_at, created_by, birth_date, program_phase_id)
  values (
    p_account_id,
    btrim(p_name),
    nullif(btrim(coalesce(p_contact_email, '')), ''),
    'invited',
    extensions.crypt(upper(btrim(p_join_code)), extensions.gen_salt('bf', 10)),
    now() + interval '14 days',
    auth.uid(),
    p_birth_date,
    p_program_phase_id
  )
  returning id into v_client_id;

  if p_program_phase_id is not null then
    insert into public.phase_history (account_id, client_id, from_phase_id, to_phase_id, note, changed_by)
    values (p_account_id, v_client_id, null, p_program_phase_id, null, auth.uid());
  end if;

  return v_client_id;
end;
$$;

-- Same lock-down as before: signed-in users only.
revoke execute on function public.add_client(uuid, text, text, text, date, uuid) from public, anon;
grant execute on function public.add_client(uuid, text, text, text, date, uuid) to authenticated;

commit;
