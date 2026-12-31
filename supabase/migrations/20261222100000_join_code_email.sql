-- =====================================================================
-- 20261222100000_join_code_email.sql
-- A join code only works with the email the coach saved for that client.
--
-- Before this, any valid code worked with any email. A person who was given another client's code opened that client's
-- profile. Now join_with_code compares the signed-in email with the client's contact email and answers 'wrong_email'
-- when they differ. Capital letters and spaces around the email do not matter. A client with no saved email can still
-- join with the code alone, as before. People who have already joined are not affected.
-- Safe to run twice.
-- =====================================================================

-- Client joins with a code. Returns 'ok', 'invalid', 'wrong_email', 'rate_limited' or 'already_linked'.
-- A wrong code or email returns a word (not an error) so the failed attempt row is kept.
create or replace function public.join_with_code(p_join_code text, p_display_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(btrim(p_join_code));
  v_candidate record;
  v_client_id uuid;
  v_client_email text;
  v_email text;
  v_failures int;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;

  if exists (select 1 from public.memberships m where m.user_id = v_uid and m.status = 'active')
     or exists (select 1 from public.clients c where c.user_id = v_uid) then
    return 'already_linked';
  end if;

  select count(*) into v_failures
  from public.join_attempts a
  where a.user_id = v_uid
    and not a.succeeded
    and a.attempted_at > now() - interval '1 hour';

  if v_failures >= 10 then
    return 'rate_limited';
  end if;

  -- A malformed code cannot match, so it is refused without the bcrypt checks. It still counts as a failed attempt.
  if v_code ~ '^[A-HJ-NP-Z2-9]{8}$' then
    for v_candidate in
      select c.id, c.join_code_hash, c.contact_email
      from public.clients c
      where c.status = 'invited'
        and c.join_code_used_at is null
        and c.join_code_expires_at > now()
        and c.join_code_hash is not null
      for update
    loop
      if extensions.crypt(v_code, v_candidate.join_code_hash) = v_candidate.join_code_hash then
        v_client_id := v_candidate.id;
        v_client_email := nullif(lower(btrim(coalesce(v_candidate.contact_email, ''))), '');
        exit;
      end if;
    end loop;
  end if;

  if v_client_id is null then
    insert into public.join_attempts (user_id, succeeded) values (v_uid, false);
    return 'invalid';
  end if;

  -- The code belongs to one client. When the coach saved an email for that client, only that email can use it. The code
  -- stays unused, so the right person can still join with it. It counts as a failed attempt.
  if v_client_email is not null then
    select lower(btrim(u.email)) into v_email from auth.users u where u.id = v_uid;
    if v_email is distinct from v_client_email then
      insert into public.join_attempts (user_id, succeeded) values (v_uid, false);
      return 'wrong_email';
    end if;
  end if;

  update public.clients
  set user_id = v_uid,
      status = 'active',
      joined_at = now(),
      join_code_used_at = now()
  where id = v_client_id;

  insert into public.profiles (user_id, display_name)
  values (v_uid, coalesce(nullif(btrim(p_display_name), ''), 'Client'))
  on conflict (user_id) do nothing;

  insert into public.join_attempts (user_id, succeeded) values (v_uid, true);
  return 'ok';
end;
$$;

revoke execute on function public.join_with_code(text, text) from public, anon;
grant execute on function public.join_with_code(text, text) to authenticated;
