-- =====================================================================
-- 20261123110000_client_app_c1.sql
-- Client build phase C1: settings, units, the privacy center and notifications.
--
-- client_preferences        units, the to-do count, league opt-out, the daily log reminder. One row per client.
-- client_profiles           phone and gender. The name and birth date stay on clients (see save_client_profile).
-- purpose_consent_events    one row each time a client grants or withdraws a purpose (ai, health_sync, recording,
--                           marketing, sharing). Append only: the latest row for a purpose is its current state.
--                           The wellness text stays in consent_records (accept_consent), as before.
-- privacy_requests          access, correction, export, deletion and withdrawal requests. The coach's side reads them.
-- notifications            the client's bell. A new plan assignment writes one (a trigger, until the domain events
--                           are written by the app).
--
-- Every write a client makes goes through a function that checks the signed-in client. Under 18 (or no birth date),
-- the functions refuse to record a grant for the purposes that need guardian consent.
-- Safe to run twice.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- Helpers.
-- ---------------------------------------------------------------------
-- my_client_id() (from the RLS migration) is the client record of the signed-in user.

-- True when the birth date is present and the person is 18 or over today (the database's current_date).
-- Same rule as add_client: the first day of 18 is the same month and day 18 years on; 29 February counts from 1 March.
create or replace function public.client_is_adult(p_birth_date date)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_birth_date is not null
     and p_birth_date <= current_date
     and current_date >= case
       when extract(month from p_birth_date) = 2 and extract(day from p_birth_date) = 29
         then make_date(extract(year from p_birth_date)::int + 18, 3, 1)
       else make_date(extract(year from p_birth_date)::int + 18,
                      extract(month from p_birth_date)::int,
                      extract(day from p_birth_date)::int)
     end;
$$;

-- ---------------------------------------------------------------------
-- Preferences: units, to-do count, league opt-out, reminder.
-- ---------------------------------------------------------------------
create table if not exists public.client_preferences (
  client_id uuid primary key,
  account_id uuid not null,
  weight_unit text not null default 'kg' check (weight_unit in ('kg', 'lb')),
  body_unit text not null default 'cm' check (body_unit in ('cm', 'in')),
  temperature_unit text not null default 'c' check (temperature_unit in ('c', 'f')),
  distance_unit text not null default 'km' check (distance_unit in ('km', 'mi')),
  workout_weight_unit text not null default 'kg' check (workout_weight_unit in ('kg', 'lb')),
  show_todo_count boolean not null default true,
  league_opt_out boolean not null default false,
  -- 'follow_coach' (the coach's setting), 'none', or a time on a 15-minute slot (HH:MM).
  daily_log_reminder text not null default 'follow_coach' check (
    daily_log_reminder in ('follow_coach', 'none') or daily_log_reminder ~ '^([01][0-9]|2[0-3]):(00|15|30|45)$'
  ),
  updated_at timestamptz not null default now(),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

alter table public.client_preferences enable row level security;

drop policy if exists client_preferences_read on public.client_preferences;
create policy client_preferences_read on public.client_preferences for select to authenticated
  using (client_id = public.my_client_id() or public.is_coach_of(account_id));

-- Writes only through save_client_preferences.
revoke all on public.client_preferences from anon, authenticated;
grant select on public.client_preferences to authenticated;

-- ---------------------------------------------------------------------
-- Profile: phone and gender.
-- ---------------------------------------------------------------------
create table if not exists public.client_profiles (
  client_id uuid primary key,
  account_id uuid not null,
  phone text check (phone is null or char_length(phone) between 3 and 30),
  gender text check (gender is null or char_length(gender) between 1 and 40),
  updated_at timestamptz not null default now(),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

alter table public.client_profiles enable row level security;

drop policy if exists client_profiles_read on public.client_profiles;
create policy client_profiles_read on public.client_profiles for select to authenticated
  using (client_id = public.my_client_id() or public.is_coach_of(account_id));

revoke all on public.client_profiles from anon, authenticated;
grant select on public.client_profiles to authenticated;

-- ---------------------------------------------------------------------
-- Purpose consents: append only.
-- ---------------------------------------------------------------------
create table if not exists public.purpose_consent_events (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  client_id uuid not null,
  purpose text not null check (purpose in ('ai', 'health_sync', 'recording', 'marketing', 'sharing')),
  action text not null check (action in ('granted', 'withdrawn')),
  version text not null check (char_length(version) between 1 and 40),
  detail text check (detail is null or char_length(detail) <= 300),
  recorded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create index if not exists purpose_consent_events_client on public.purpose_consent_events (client_id, purpose, created_at);

alter table public.purpose_consent_events enable row level security;

drop policy if exists purpose_consent_events_read on public.purpose_consent_events;
create policy purpose_consent_events_read on public.purpose_consent_events for select to authenticated
  using (client_id = public.my_client_id() or public.is_coach_of(account_id));

revoke all on public.purpose_consent_events from anon, authenticated;
grant select on public.purpose_consent_events to authenticated;

-- ---------------------------------------------------------------------
-- Privacy requests.
-- ---------------------------------------------------------------------
create table if not exists public.privacy_requests (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  client_id uuid not null,
  kind text not null check (kind in ('access', 'correction', 'export', 'deletion', 'withdrawal')),
  details text check (details is null or char_length(details) <= 1000),
  status text not null default 'open' check (status in ('open', 'done', 'declined')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create index if not exists privacy_requests_client on public.privacy_requests (client_id, created_at);

alter table public.privacy_requests enable row level security;

drop policy if exists privacy_requests_read on public.privacy_requests;
create policy privacy_requests_read on public.privacy_requests for select to authenticated
  using (client_id = public.my_client_id() or public.is_coach_of(account_id));

revoke all on public.privacy_requests from anon, authenticated;
grant select on public.privacy_requests to authenticated;

-- ---------------------------------------------------------------------
-- Notifications.
-- ---------------------------------------------------------------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  client_id uuid not null,
  kind text not null check (kind in ('plan_assigned', 'check_in_reviewed', 'coach_message', 'session_booked', 'goal_achieved', 'notice')),
  title text not null check (char_length(title) between 1 and 120),
  body text check (body is null or char_length(body) <= 500),
  link text check (link is null or link like '/app/%'),
  read_at timestamptz,
  dismissed_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create index if not exists notifications_client on public.notifications (client_id, created_at);

alter table public.notifications enable row level security;

drop policy if exists notifications_client_read on public.notifications;
create policy notifications_client_read on public.notifications for select to authenticated
  using (client_id = public.my_client_id());

revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;

-- A new plan assignment tells the client. Runs as the owner of the table, so the client needs no insert grant.
create or replace function public.notify_plan_assigned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (account_id, client_id, kind, title, body, link)
  values (new.account_id, new.client_id, 'plan_assigned', 'New workout from your coach', new.workout_name, '/app/today');
  return new;
end;
$$;

drop trigger if exists assignments_notify_client on public.assignments;
create trigger assignments_notify_client after insert on public.assignments
  for each row execute function public.notify_plan_assigned();

-- ---------------------------------------------------------------------
-- Functions the client calls.
-- ---------------------------------------------------------------------

-- Units, the to-do count, the league opt-out and the reminder. A row is created on the first save.
create or replace function public.save_client_preferences(
  p_weight_unit text,
  p_body_unit text,
  p_temperature_unit text,
  p_distance_unit text,
  p_workout_weight_unit text,
  p_show_todo_count boolean,
  p_league_opt_out boolean,
  p_daily_log_reminder text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client record;
begin
  select c.id, c.account_id into v_client from public.clients c where c.id = public.my_client_id();
  if v_client.id is null then
    raise exception 'not_found';
  end if;

  insert into public.client_preferences (
    client_id, account_id, weight_unit, body_unit, temperature_unit, distance_unit, workout_weight_unit,
    show_todo_count, league_opt_out, daily_log_reminder, updated_at
  ) values (
    v_client.id, v_client.account_id, p_weight_unit, p_body_unit, p_temperature_unit, p_distance_unit, p_workout_weight_unit,
    p_show_todo_count, p_league_opt_out, p_daily_log_reminder, now()
  )
  on conflict (client_id) do update set
    weight_unit = excluded.weight_unit,
    body_unit = excluded.body_unit,
    temperature_unit = excluded.temperature_unit,
    distance_unit = excluded.distance_unit,
    workout_weight_unit = excluded.workout_weight_unit,
    show_todo_count = excluded.show_todo_count,
    league_opt_out = excluded.league_opt_out,
    daily_log_reminder = excluded.daily_log_reminder,
    updated_at = now();
end;
$$;

revoke execute on function public.save_client_preferences(text, text, text, text, text, boolean, boolean, text) from public, anon;
grant execute on function public.save_client_preferences(text, text, text, text, text, boolean, boolean, text) to authenticated;

-- Name, phone, gender and birth date. A birth date that is changed must give an adult; the name is always saved.
create or replace function public.save_client_profile(p_name text, p_phone text, p_gender text, p_birth_date date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client record;
begin
  select c.id, c.account_id, c.birth_date into v_client from public.clients c where c.id = public.my_client_id();
  if v_client.id is null then
    raise exception 'not_found';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 80 then
    raise exception 'invalid_input';
  end if;
  if p_birth_date is distinct from v_client.birth_date then
    if p_birth_date is null or p_birth_date > current_date then
      raise exception 'invalid_birth_date';
    end if;
    if not public.client_is_adult(p_birth_date) then
      raise exception 'guardian_consent_required';
    end if;
  end if;

  update public.clients
     set name = btrim(p_name),
         birth_date = p_birth_date
   where id = v_client.id;

  insert into public.client_profiles (client_id, account_id, phone, gender, updated_at)
  values (v_client.id, v_client.account_id, nullif(btrim(coalesce(p_phone, '')), ''), nullif(btrim(coalesce(p_gender, '')), ''), now())
  on conflict (client_id) do update set
    phone = excluded.phone,
    gender = excluded.gender,
    updated_at = now();
end;
$$;

revoke execute on function public.save_client_profile(text, text, text, date) from public, anon;
grant execute on function public.save_client_profile(text, text, text, date) to authenticated;

-- Grants and withdrawals for the five purposes. A grant needs an adult with a birth date on record.
create or replace function public.record_purpose_consent(p_purpose text, p_action text, p_version text, p_detail text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client record;
begin
  select c.id, c.account_id, c.birth_date into v_client from public.clients c where c.id = public.my_client_id();
  if v_client.id is null then
    raise exception 'not_found';
  end if;
  if p_purpose not in ('ai', 'health_sync', 'recording', 'marketing', 'sharing') or p_action not in ('granted', 'withdrawn') then
    raise exception 'invalid_input';
  end if;
  if char_length(coalesce(p_version, '')) not between 1 and 40 then
    raise exception 'invalid_input';
  end if;
  if p_action = 'granted' then
    if v_client.birth_date is null then
      raise exception 'birth_date_required';
    end if;
    if not public.client_is_adult(v_client.birth_date) then
      raise exception 'guardian_consent_required';
    end if;
  end if;

  insert into public.purpose_consent_events (account_id, client_id, purpose, action, version, detail, recorded_by)
  values (v_client.account_id, v_client.id, p_purpose, p_action, p_version, nullif(btrim(coalesce(p_detail, '')), ''), auth.uid());
end;
$$;

revoke execute on function public.record_purpose_consent(text, text, text, text) from public, anon;
grant execute on function public.record_purpose_consent(text, text, text, text) to authenticated;

-- A privacy request: access, correction, export, deletion or withdrawal. Nothing is erased here; the coach acts on it.
create or replace function public.create_privacy_request(p_kind text, p_details text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client record;
  v_id uuid;
begin
  select c.id, c.account_id into v_client from public.clients c where c.id = public.my_client_id();
  if v_client.id is null then
    raise exception 'not_found';
  end if;
  if p_kind not in ('access', 'correction', 'export', 'deletion', 'withdrawal') then
    raise exception 'invalid_input';
  end if;
  insert into public.privacy_requests (account_id, client_id, kind, details)
  values (v_client.account_id, v_client.id, p_kind, nullif(btrim(coalesce(p_details, '')), ''))
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.create_privacy_request(text, text) from public, anon;
grant execute on function public.create_privacy_request(text, text) to authenticated;

-- Marks the client's unread notifications as read (the panel was opened).
create or replace function public.mark_notifications_read()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.notifications set read_at = now()
   where client_id = public.my_client_id() and read_at is null and dismissed_at is null;
$$;

revoke execute on function public.mark_notifications_read() from public, anon;
grant execute on function public.mark_notifications_read() to authenticated;

-- Dismisses one notification, or all of them when p_id is null.
create or replace function public.dismiss_notifications(p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.notifications set dismissed_at = now()
   where client_id = public.my_client_id()
     and dismissed_at is null
     and (p_id is null or id = p_id);
$$;

revoke execute on function public.dismiss_notifications(uuid) from public, anon;
grant execute on function public.dismiss_notifications(uuid) to authenticated;

commit;
