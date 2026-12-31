-- RPC functions the app calls. Each one is security definer and checks auth.uid() itself.
-- Expected outcomes (wrong code, used invite) return a status string. Only programming and permission
-- errors raise. A raise rolls back the whole call, so a failed join attempt must not raise.

-- SHA-256 hex digest, used for invite tokens only. Tokens carry 192 bits of randomness, so a fast hash is enough.
-- Join codes use salted bcrypt (extensions.crypt) instead.
create or replace function public.hash_secret(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(p_value, 'UTF8')), 'hex');
$$;

-- Account creation: account, owner membership and profile, in one call.
create or replace function public.create_account(p_account_name text, p_weight_unit text, p_display_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_account_id uuid;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;
  if exists (select 1 from public.memberships m where m.user_id = v_uid and m.status = 'active')
     or exists (select 1 from public.clients c where c.user_id = v_uid) then
    raise exception 'already_linked';
  end if;

  insert into public.accounts (name, weight_unit)
  values (btrim(p_account_name), p_weight_unit)
  returning id into v_account_id;

  insert into public.memberships (account_id, user_id, role, status)
  values (v_account_id, v_uid, 'owner', 'active');

  insert into public.profiles (user_id, display_name)
  values (v_uid, coalesce(nullif(btrim(p_display_name), ''), 'Coach'))
  on conflict (user_id) do nothing;

  return v_account_id;
end;
$$;

-- Coach adds a client and gives the first join code. The app generates the code and passes it in.
create or replace function public.add_client(p_account_id uuid, p_name text, p_contact_email text, p_join_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client_id uuid;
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

  insert into public.clients (account_id, name, contact_email, status, join_code_hash, join_code_expires_at, created_by)
  values (
    p_account_id,
    btrim(p_name),
    nullif(btrim(coalesce(p_contact_email, '')), ''),
    'invited',
    extensions.crypt(upper(btrim(p_join_code)), extensions.gen_salt('bf', 10)),
    now() + interval '14 days',
    auth.uid()
  )
  returning id into v_client_id;

  return v_client_id;
end;
$$;

-- Coach replaces an invited client's join code. The old code stops working at once.
create or replace function public.issue_join_code(p_client_id uuid, p_join_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account_id uuid;
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;

  select c.account_id, c.status into v_account_id, v_status
  from public.clients c
  where c.id = p_client_id;

  if not found or not public.is_coach_of(v_account_id) then
    raise exception 'not_found';
  end if;
  if v_status = 'active' then
    raise exception 'client_already_joined';
  end if;
  if upper(btrim(p_join_code)) !~ '^[A-HJ-NP-Z2-9]{8}$' then
    raise exception 'invalid_input';
  end if;

  update public.clients
  set join_code_hash = extensions.crypt(upper(btrim(p_join_code)), extensions.gen_salt('bf', 10)),
      join_code_expires_at = now() + interval '14 days',
      join_code_used_at = null
  where id = p_client_id;
end;
$$;

-- Client joins with a code. Returns 'ok', 'invalid', 'rate_limited' or 'already_linked'.
-- A wrong code returns 'invalid' (not an error) so the failed attempt row is kept.
-- Join codes are salted bcrypt hashes, so they cannot be looked up by value. The open codes are checked one by one.
-- Only open codes (invited, unused, unexpired) are checked, and their rows are locked so one code cannot be used twice.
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
      select c.id, c.join_code_hash
      from public.clients c
      where c.status = 'invited'
        and c.join_code_used_at is null
        and c.join_code_expires_at > now()
        and c.join_code_hash is not null
      for update
    loop
      if extensions.crypt(v_code, v_candidate.join_code_hash) = v_candidate.join_code_hash then
        v_client_id := v_candidate.id;
        exit;
      end if;
    end loop;
  end if;

  if v_client_id is null then
    insert into public.join_attempts (user_id, succeeded) values (v_uid, false);
    return 'invalid';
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

-- Owner creates a coach invite. The app makes the token and passes it in. Only its hash is stored.
create or replace function public.create_coach_invite(p_account_id uuid, p_token text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expires_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  if not public.is_owner_of(p_account_id) then
    raise exception 'not_allowed';
  end if;
  if p_token is null or char_length(p_token) < 22 then
    raise exception 'invalid_input';
  end if;

  insert into public.coach_invites (account_id, token_hash, created_by, expires_at)
  values (p_account_id, public.hash_secret(p_token), auth.uid(), now() + interval '7 days')
  returning expires_at into v_expires_at;

  return v_expires_at;
end;
$$;

create or replace function public.revoke_coach_invite(p_invite_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;

  select i.account_id into v_account_id
  from public.coach_invites i
  where i.id = p_invite_id;

  if not found or not public.is_owner_of(v_account_id) then
    raise exception 'not_found';
  end if;

  update public.coach_invites
  set revoked_at = now()
  where id = p_invite_id
    and used_at is null
    and revoked_at is null;
end;
$$;

-- Person opens an invite link and joins as coach. Returns 'ok', 'invalid' or 'already_linked'.
create or replace function public.accept_coach_invite(p_token text, p_display_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_invite_id uuid;
  v_account_id uuid;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;

  if exists (select 1 from public.memberships m where m.user_id = v_uid and m.status = 'active')
     or exists (select 1 from public.clients c where c.user_id = v_uid) then
    return 'already_linked';
  end if;

  select i.id, i.account_id into v_invite_id, v_account_id
  from public.coach_invites i
  where i.token_hash = public.hash_secret(p_token)
    and i.used_at is null
    and i.revoked_at is null
    and i.expires_at > now()
  for update;

  if not found then
    return 'invalid';
  end if;

  insert into public.memberships (account_id, user_id, role, status)
  values (v_account_id, v_uid, 'coach', 'active')
  on conflict (account_id, user_id) do update set role = 'coach', status = 'active';

  update public.coach_invites
  set used_at = now(), used_by = v_uid
  where id = v_invite_id;

  insert into public.profiles (user_id, display_name)
  values (v_uid, coalesce(nullif(btrim(p_display_name), ''), 'Coach'))
  on conflict (user_id) do nothing;

  return 'ok';
end;
$$;

-- Owner removes a coach at once. The owner membership cannot be removed.
create or replace function public.remove_coach(p_membership_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account_id uuid;
  v_role text;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;

  select m.account_id, m.role into v_account_id, v_role
  from public.memberships m
  where m.id = p_membership_id
    and m.status = 'active';

  if not found then
    raise exception 'not_found';
  end if;
  if not public.is_owner_of(v_account_id) then
    raise exception 'not_allowed';
  end if;
  if v_role = 'owner' then
    raise exception 'owner_cannot_be_removed';
  end if;

  update public.memberships set status = 'removed' where id = p_membership_id;
end;
$$;

-- Coach saves a workout and its rows in one step. p_rows is a JSON array of
-- {"exercise_id", "sets", "reps", "rest_seconds"}. Pass p_workout_id null to create one.
create or replace function public.save_workout(
  p_account_id uuid,
  p_workout_id uuid,
  p_name text,
  p_notes text,
  p_rows jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workout_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  if not public.is_coach_of(p_account_id) then
    raise exception 'not_allowed';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'invalid_input';
  end if;

  -- Every exercise must be a starter row or one of this account's own rows.
  if exists (
    select 1
    from jsonb_array_elements(p_rows) as t(e)
    left join public.exercises x on x.id = (e ->> 'exercise_id')::uuid
    where x.id is null or (x.account_id is not null and x.account_id <> p_account_id)
  ) then
    raise exception 'exercise_not_allowed';
  end if;

  if p_workout_id is null then
    insert into public.workouts (account_id, name, notes, created_by)
    values (p_account_id, btrim(p_name), nullif(btrim(coalesce(p_notes, '')), ''), auth.uid())
    returning id into v_workout_id;
  else
    update public.workouts
    set name = btrim(p_name),
        notes = nullif(btrim(coalesce(p_notes, '')), '')
    where id = p_workout_id and account_id = p_account_id
    returning id into v_workout_id;

    if v_workout_id is null then
      raise exception 'not_found';
    end if;

    delete from public.workout_exercises where workout_id = v_workout_id;
  end if;

  insert into public.workout_exercises (account_id, workout_id, exercise_id, position, sets, reps, rest_seconds)
  select
    p_account_id,
    v_workout_id,
    (t.e ->> 'exercise_id')::uuid,
    (t.ord - 1)::int,
    (t.e ->> 'sets')::int,
    btrim(t.e ->> 'reps'),
    (t.e ->> 'rest_seconds')::int
  from jsonb_array_elements(p_rows) with ordinality as t(e, ord);

  return v_workout_id;
end;
$$;

-- Coach assigns a workout to a client on a date. Copies the workout's rows into the assignment.
create or replace function public.assign_workout(p_client_id uuid, p_workout_id uuid, p_assigned_on date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account_id uuid;
  v_workout_name text;
  v_workout_notes text;
  v_assignment_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;

  select c.account_id into v_account_id
  from public.clients c
  where c.id = p_client_id;

  if not found or not public.is_coach_of(v_account_id) then
    raise exception 'not_found';
  end if;

  select w.name, w.notes into v_workout_name, v_workout_notes
  from public.workouts w
  where w.id = p_workout_id and w.account_id = v_account_id;

  if not found then
    raise exception 'not_found';
  end if;

  insert into public.assignments (account_id, client_id, workout_name, workout_notes, assigned_on, created_by)
  values (v_account_id, p_client_id, v_workout_name, v_workout_notes, p_assigned_on, auth.uid())
  returning id into v_assignment_id;

  insert into public.assignment_exercises (
    account_id, client_id, assignment_id, position, exercise_id,
    exercise_name, muscle_group, equipment, cue, sets, reps, rest_seconds
  )
  select
    v_account_id,
    p_client_id,
    v_assignment_id,
    we.position,
    x.id,
    x.name,
    x.muscle_group,
    x.equipment,
    x.cue,
    we.sets,
    we.reps,
    we.rest_seconds
  from public.workout_exercises we
  join public.exercises x on x.id = we.exercise_id
  where we.workout_id = p_workout_id
  order by we.position;

  return v_assignment_id;
end;
$$;

-- Lock every function down: only signed-in users (authenticated) may call them.
revoke execute on function public.create_account(text, text, text) from public, anon;
revoke execute on function public.add_client(uuid, text, text, text) from public, anon;
revoke execute on function public.issue_join_code(uuid, text) from public, anon;
revoke execute on function public.join_with_code(text, text) from public, anon;
revoke execute on function public.create_coach_invite(uuid, text) from public, anon;
revoke execute on function public.revoke_coach_invite(uuid) from public, anon;
revoke execute on function public.accept_coach_invite(text, text) from public, anon;
revoke execute on function public.remove_coach(uuid) from public, anon;
revoke execute on function public.save_workout(uuid, uuid, text, text, jsonb) from public, anon;
revoke execute on function public.assign_workout(uuid, uuid, date) from public, anon;

grant execute on function public.create_account(text, text, text) to authenticated;
grant execute on function public.add_client(uuid, text, text, text) to authenticated;
grant execute on function public.issue_join_code(uuid, text) to authenticated;
grant execute on function public.join_with_code(text, text) to authenticated;
grant execute on function public.create_coach_invite(uuid, text) to authenticated;
grant execute on function public.revoke_coach_invite(uuid) to authenticated;
grant execute on function public.accept_coach_invite(text, text) to authenticated;
grant execute on function public.remove_coach(uuid) to authenticated;
grant execute on function public.save_workout(uuid, uuid, text, text, jsonb) to authenticated;
grant execute on function public.assign_workout(uuid, uuid, date) to authenticated;
