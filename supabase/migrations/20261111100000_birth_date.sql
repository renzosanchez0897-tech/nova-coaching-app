-- =====================================================================
-- 20261111100000_birth_date.sql
-- Decision 4: clients must be 18 or over. Adds clients.birth_date and makes add_client require it.
-- The column is nullable, so existing rows (for example Honey) stay valid. Only new clients are checked.
-- A client is adult from the day they reach 18. A 29 February birthday counts from 1 March.
-- The check uses the database's current_date.
-- =====================================================================

alter table public.clients add column if not exists birth_date date;

-- add_client gains a fifth argument, so the four-argument version is dropped first.
drop function if exists public.add_client(uuid, text, text, text);

create or replace function public.add_client(p_account_id uuid, p_name text, p_contact_email text, p_join_code text, p_birth_date date)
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

  insert into public.clients (account_id, name, contact_email, status, join_code_hash, join_code_expires_at, created_by, birth_date)
  values (
    p_account_id,
    btrim(p_name),
    nullif(btrim(coalesce(p_contact_email, '')), ''),
    'invited',
    extensions.crypt(upper(btrim(p_join_code)), extensions.gen_salt('bf', 10)),
    now() + interval '14 days',
    auth.uid(),
    p_birth_date
  )
  returning id into v_client_id;

  return v_client_id;
end;
$$;

-- Same lock-down as the original function: signed-in users only.
revoke execute on function public.add_client(uuid, text, text, text, date) from public, anon;
grant execute on function public.add_client(uuid, text, text, text, date) to authenticated;
