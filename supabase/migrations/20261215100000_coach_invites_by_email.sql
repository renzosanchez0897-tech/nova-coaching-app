-- =====================================================================
-- 20261215100000_coach_invites_by_email.sql
-- Add coach by email.
--
-- 1. coach_invites.email, coach_invites.invited_name
--                            each invite is for one email. Old invites without an email are cancelled.
-- 2. create_coach_invite(account, token, email, name)
--                            the owner adds a coach. At most 10 invites a day per account. A new invite for the
--                            same email cancels the older one (Resend). The app emails the link; it is never shown.
-- 3. coach_invite_preview(token)
--                            what the invite page needs before anyone signs in: whether the invite still works, and
--                            for a working one the email, the name, the account and who sent it.
-- 4. accept_coach_invite     joins only when the signed-in email is the invite's email ('wrong_email' otherwise).
-- 5. revoke_coach_invite / remove_coach
--                            unchanged rules; each now writes an audit row.
-- 6. create_account          closed: coaching accounts are no longer created from the app's sign-up. Coaches join an
--                            account only through an invite. Reopen with one grant to authenticated.
-- 7. audit_events            the audit list gains coach_invite_sent, coach_invite_cancelled, coach_joined and
--                            coach_removed.
-- Safe to run twice.
-- =====================================================================

begin;

-- 1. One email per invite.
alter table public.coach_invites add column if not exists email text;
alter table public.coach_invites add column if not exists invited_name text;

alter table public.coach_invites drop constraint if exists coach_invites_email_check;
alter table public.coach_invites add constraint coach_invites_email_check check (
  email is null
  or (email = lower(btrim(email)) and char_length(email) between 3 and 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
);
alter table public.coach_invites drop constraint if exists coach_invites_invited_name_check;
alter table public.coach_invites add constraint coach_invites_invited_name_check check (
  invited_name is null or char_length(btrim(invited_name)) between 1 and 80
);

-- A link made before this change is not tied to anyone, so it stops working.
update public.coach_invites
   set revoked_at = now()
 where email is null and used_at is null and revoked_at is null;

create index if not exists coach_invites_account_email on public.coach_invites (account_id, email);

-- 7 first: the functions below write these actions.
alter table public.audit_events drop constraint if exists audit_events_action_check;
alter table public.audit_events add constraint audit_events_action_check check (action in (
  -- Existing
  'consent_accept', 'client_export', 'client_delete',
  -- Client workspace writes, one per registry tool
  'upsert_goal', 'add_client_note', 'update_client_note', 'update_instructions', 'set_client_tags',
  'update_client_profile', 'set_client_phase', 'update_phase', 'set_intake_profile_field',
  'set_client_step_goal', 'set_client_check_ins', 'set_client_daily_log_trackers',
  -- The team: written by the database
  'coach_invite_sent', 'coach_invite_cancelled', 'coach_joined', 'coach_removed',
  -- Written by the database, not by a tool
  'intake.profile_mapped', 'seed_program_phases'
));

-- 2. The owner adds a coach. Returns the invite id.
drop function if exists public.create_coach_invite(uuid, text);

create or replace function public.create_coach_invite(p_account_id uuid, p_token text, p_email text, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;
  if not public.is_owner_of(p_account_id) then
    raise exception 'not_allowed';
  end if;
  if p_token is null or char_length(p_token) not between 22 and 128 then
    raise exception 'invalid_input';
  end if;
  if char_length(v_email) not between 3 and 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'invalid_email';
  end if;
  if char_length(v_name) not between 1 and 80 then
    raise exception 'invalid_name';
  end if;
  -- Someone already coaching in this account. Other accounts are not looked at, so nothing leaks between accounts.
  if exists (
    select 1
      from public.memberships m
      join auth.users u on u.id = m.user_id
     where m.account_id = p_account_id and m.status = 'active' and lower(u.email) = v_email
  ) then
    raise exception 'already_member';
  end if;
  if (select count(*) from public.coach_invites i where i.account_id = p_account_id and i.created_at > now() - interval '1 day') >= 10 then
    raise exception 'rate_limited';
  end if;

  -- Resend: the older open invite for this email stops working.
  update public.coach_invites
     set revoked_at = now()
   where account_id = p_account_id and email = v_email and used_at is null and revoked_at is null;

  insert into public.coach_invites (account_id, token_hash, created_by, expires_at, email, invited_name)
  values (p_account_id, public.hash_secret(p_token), v_uid, now() + interval '7 days', v_email, v_name)
  returning id into v_id;

  insert into public.audit_events (account_id, actor_user_id, action, subject_id, actor)
  values (p_account_id, v_uid, 'coach_invite_sent', v_id, 'user');

  return v_id;
end;
$$;

-- 3. The invite page, before sign-in. Only a working invite shows its email and name.
create or replace function public.coach_invite_preview(p_token text)
returns table (status text, email text, invited_name text, account_name text, invited_by text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_invite record;
begin
  if p_token is null or char_length(p_token) not between 22 and 128 then
    return query select 'invalid'::text, null::text, null::text, null::text, null::text;
    return;
  end if;

  select i.email, i.invited_name, i.used_at, i.revoked_at, i.expires_at, a.name as account_name, p.display_name as inviter
    into v_invite
    from public.coach_invites i
    join public.accounts a on a.id = i.account_id
    left join public.profiles p on p.user_id = i.created_by
   where i.token_hash = public.hash_secret(p_token);

  if not found or v_invite.email is null then
    return query select 'invalid'::text, null::text, null::text, null::text, null::text;
  elsif v_invite.used_at is not null then
    return query select 'used'::text, null::text, null::text, v_invite.account_name::text, null::text;
  elsif v_invite.revoked_at is not null then
    return query select 'cancelled'::text, null::text, null::text, v_invite.account_name::text, null::text;
  elsif v_invite.expires_at <= now() then
    return query select 'expired'::text, null::text, null::text, v_invite.account_name::text, null::text;
  else
    return query select 'valid'::text, v_invite.email::text, v_invite.invited_name::text, v_invite.account_name::text, v_invite.inviter::text;
  end if;
end;
$$;

-- 4. Joining: the signed-in email must be the invite's email. Returns 'ok', 'invalid', 'already_linked' or 'wrong_email'.
create or replace function public.accept_coach_invite(p_token text, p_display_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_invite record;
  v_email text;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;

  if exists (select 1 from public.memberships m where m.user_id = v_uid and m.status = 'active')
     or exists (select 1 from public.clients c where c.user_id = v_uid) then
    return 'already_linked';
  end if;

  select i.id, i.account_id, i.email, i.invited_name
    into v_invite
    from public.coach_invites i
   where i.token_hash = public.hash_secret(p_token)
     and i.used_at is null
     and i.revoked_at is null
     and i.expires_at > now()
   for update;

  if not found or v_invite.email is null then
    return 'invalid';
  end if;

  select lower(u.email) into v_email from auth.users u where u.id = v_uid;
  if v_email is distinct from v_invite.email then
    return 'wrong_email';
  end if;

  insert into public.memberships (account_id, user_id, role, status)
  values (v_invite.account_id, v_uid, 'coach', 'active')
  on conflict (account_id, user_id) do update set role = 'coach', status = 'active';

  update public.coach_invites
     set used_at = now(), used_by = v_uid
   where id = v_invite.id;

  insert into public.profiles (user_id, display_name)
  values (v_uid, left(coalesce(nullif(btrim(p_display_name), ''), v_invite.invited_name, 'Coach'), 80))
  on conflict (user_id) do nothing;

  insert into public.audit_events (account_id, actor_user_id, action, subject_id, actor)
  values (v_invite.account_id, v_uid, 'coach_joined', v_uid, 'user');

  return 'ok';
end;
$$;

-- 5. Cancel an invite and remove a coach: the same rules as before, with an audit row.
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

  if found then
    insert into public.audit_events (account_id, actor_user_id, action, subject_id, actor)
    values (v_account_id, auth.uid(), 'coach_invite_cancelled', p_invite_id, 'user');
  end if;
end;
$$;

create or replace function public.remove_coach(p_membership_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account_id uuid;
  v_role text;
  v_user uuid;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;

  select m.account_id, m.role, m.user_id into v_account_id, v_role, v_user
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

  insert into public.audit_events (account_id, actor_user_id, action, subject_id, actor)
  values (v_account_id, auth.uid(), 'coach_removed', v_user, 'user');
end;
$$;

-- 6. No more coaching accounts from the sign-up page.
revoke execute on function public.create_account(text, text, text) from public, anon, authenticated;

revoke execute on function public.create_coach_invite(uuid, text, text, text) from public, anon;
grant execute on function public.create_coach_invite(uuid, text, text, text) to authenticated;
revoke execute on function public.coach_invite_preview(text) from public;
grant execute on function public.coach_invite_preview(text) to anon, authenticated;
revoke execute on function public.accept_coach_invite(text, text) from public, anon;
grant execute on function public.accept_coach_invite(text, text) to authenticated;
revoke execute on function public.revoke_coach_invite(uuid) from public, anon;
grant execute on function public.revoke_coach_invite(uuid) to authenticated;
revoke execute on function public.remove_coach(uuid) from public, anon;
grant execute on function public.remove_coach(uuid) to authenticated;

commit;
