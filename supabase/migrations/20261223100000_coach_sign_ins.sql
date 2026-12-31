-- =====================================================================
-- 20261223100000_coach_sign_ins.sql
-- What the separate watchman (coaching-platform/watchman, a private tool on the owner's Mac) needs the app to note. Nothing in
-- the app shows or reads it.
--
-- coach_sign_ins            one row per coach sign-in: a device mark, the device's name, a rough place and the time. Clients'
--                           sign-ins are not noted. Supabase's own list cannot tell devices apart, because it sees the app's
--                           server and not the person's phone or computer.
-- join_attempts.client_id   which client's code was tried with the wrong email.
-- Safe to run twice.
-- =====================================================================

begin;

create table if not exists public.coach_sign_ins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  session_id uuid not null unique,
  device_mark text not null check (device_mark ~ '^[0-9a-f]{64}$'),
  device text not null check (char_length(device) between 1 and 80),
  place text check (place is null or char_length(place) <= 80),
  new_device boolean not null,
  created_at timestamptz not null default now()
);

create index if not exists coach_sign_ins_user_time on public.coach_sign_ins (user_id, created_at);

-- No policies and no grants: only the function below writes it, and nobody reads it through the app.
alter table public.coach_sign_ins enable row level security;
revoke all on public.coach_sign_ins from public, anon, authenticated;

alter table public.join_attempts add column if not exists client_id uuid references public.clients (id) on delete cascade;
create index if not exists join_attempts_client on public.join_attempts (client_id) where client_id is not null;

-- Client joins with a code. The same as before, and a try with the wrong email now also notes whose code it was.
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
      insert into public.join_attempts (user_id, succeeded, client_id) values (v_uid, false, v_client_id);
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

-- The app calls this right after a sign-in. Returns true when the sign-in was a coach's, so it was noted.
create or replace function public.record_coach_sign_in(p_device_mark text, p_device text, p_place text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_session uuid := (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id')::uuid;
begin
  if v_uid is null or v_session is null
     or not exists (select 1 from public.memberships m where m.user_id = v_uid and m.status = 'active') then
    return false;
  end if;
  if p_device_mark is null or p_device_mark !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_input';
  end if;

  insert into public.coach_sign_ins (user_id, session_id, device_mark, device, place, new_device)
  values (
    v_uid,
    v_session,
    p_device_mark,
    coalesce(nullif(left(btrim(p_device), 80), ''), 'Unknown device'),
    nullif(left(btrim(p_place), 80), ''),
    not exists (select 1 from public.coach_sign_ins s where s.user_id = v_uid and s.device_mark = p_device_mark)
  )
  on conflict (session_id) do nothing;

  -- Kept for a year.
  delete from public.coach_sign_ins s where s.user_id = v_uid and s.created_at < now() - interval '1 year';
  return true;
end;
$$;

revoke execute on function public.record_coach_sign_in(text, text, text) from public, anon;
grant execute on function public.record_coach_sign_in(text, text, text) to authenticated;

commit;
