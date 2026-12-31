-- Coaching platform: core tables.
-- Every table has RLS enabled in 20261110100100_rls.sql.
-- account_id is copied onto child tables so policies stay simple.
-- Composite foreign keys (..., account_id) stop a row from pointing at another account's parent.

-- pgcrypto gives the salted bcrypt hash for join codes. Supabase keeps it in the extensions schema.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  weight_unit text not null default 'kg' check (weight_unit in ('kg', 'lb')),
  created_at timestamptz not null default now()
);

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  created_at timestamptz not null default now()
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'coach')),
  status text not null default 'active' check (status in ('active', 'removed')),
  created_at timestamptz not null default now(),
  unique (account_id, user_id)
);

-- One owner per account.
create unique index memberships_one_owner on public.memberships (account_id) where role = 'owner';
-- One active account per user (a user is either a coach or a client, and works for one account).
create unique index memberships_one_active_per_user on public.memberships (user_id) where status = 'active';

create table public.coach_invites (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  token_hash text not null unique,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references auth.users (id),
  revoked_at timestamptz
);

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  contact_email text check (contact_email is null or char_length(contact_email) between 3 and 200),
  status text not null default 'invited' check (status in ('invited', 'active')),
  user_id uuid references auth.users (id),
  -- Salted bcrypt hash of the join code (extensions.crypt). Salts differ, so the hash cannot be indexed.
  join_code_hash text,
  join_code_expires_at timestamptz,
  join_code_used_at timestamptz,
  joined_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check ((status = 'active') = (user_id is not null)),
  unique (id, account_id)
);

create unique index clients_one_link_per_user on public.clients (user_id) where user_id is not null;
create index clients_account_id on public.clients (account_id);

-- One row per failed (or successful) join try, for the rate limit.
create table public.join_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  attempted_at timestamptz not null default now(),
  succeeded boolean not null default false
);

create index join_attempts_user_time on public.join_attempts (user_id, attempted_at);

-- Starter rows have account_id null. Coach-added rows have the account's id.
create table public.exercises (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references public.accounts (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  muscle_group text not null check (
    muscle_group in ('Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Glutes', 'Core', 'Full body', 'Cardio')
  ),
  equipment text check (equipment is null or char_length(equipment) <= 80),
  cue text check (cue is null or char_length(cue) <= 140),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index exercises_starter_name on public.exercises (lower(name)) where account_id is null;
create unique index exercises_account_name on public.exercises (account_id, lower(name)) where account_id is not null;

create table public.workouts (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  notes text check (notes is null or char_length(notes) <= 1000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, account_id)
);

create table public.workout_exercises (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  workout_id uuid not null,
  exercise_id uuid not null references public.exercises (id),
  position int not null check (position >= 0),
  sets int not null check (sets between 1 and 10),
  reps text not null check (char_length(reps) between 1 and 20),
  rest_seconds int not null default 90 check (rest_seconds between 0 and 600),
  unique (workout_id, position),
  foreign key (workout_id, account_id) references public.workouts (id, account_id) on delete cascade
);

create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  client_id uuid not null,
  workout_name text not null check (char_length(workout_name) between 1 and 80),
  workout_notes text check (workout_notes is null or char_length(workout_notes) <= 1000),
  assigned_on date not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, account_id, client_id),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create index assignments_client_date on public.assignments (client_id, assigned_on);

-- A copy of the workout's rows at assignment time. Later workout edits do not change it.
create table public.assignment_exercises (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  client_id uuid not null,
  assignment_id uuid not null,
  position int not null check (position >= 0),
  exercise_id uuid references public.exercises (id) on delete set null,
  exercise_name text not null check (char_length(exercise_name) between 1 and 80),
  muscle_group text not null,
  equipment text,
  cue text,
  sets int not null check (sets between 1 and 10),
  reps text not null check (char_length(reps) between 1 and 20),
  rest_seconds int not null check (rest_seconds between 0 and 600),
  unique (id, account_id, client_id),
  unique (assignment_id, position),
  foreign key (assignment_id, account_id, client_id)
    references public.assignments (id, account_id, client_id) on delete cascade
);

create index assignment_exercises_client on public.assignment_exercises (client_id);

create table public.set_logs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  client_id uuid not null,
  assignment_exercise_id uuid not null,
  set_number int not null check (set_number between 1 and 10),
  reps_done int check (reps_done is null or reps_done between 0 and 100),
  weight numeric(6, 1) check (weight is null or weight between 0 and 2000),
  done boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (assignment_exercise_id, set_number),
  check (not done or reps_done is not null),
  foreign key (assignment_exercise_id, account_id, client_id)
    references public.assignment_exercises (id, account_id, client_id) on delete cascade
);

-- One weekly check-in per client per week. week_start is a Monday.
create table public.check_ins (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  client_id uuid not null,
  week_start date not null check (extract(isodow from week_start) = 1),
  weight numeric(6, 1) not null,
  weight_unit text not null check (weight_unit in ('kg', 'lb')),
  energy int not null check (energy between 1 and 5),
  notes text check (notes is null or char_length(notes) <= 1000),
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_id, week_start),
  check (
    (weight_unit = 'kg' and weight between 20 and 500)
    or (weight_unit = 'lb' and weight between 45 and 1100)
  ),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

-- Keeps updated_at current on rows the app edits in place.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger workouts_touch_updated_at before update on public.workouts
  for each row execute function public.touch_updated_at();

create trigger set_logs_touch_updated_at before update on public.set_logs
  for each row execute function public.touch_updated_at();

create trigger check_ins_touch_updated_at before update on public.check_ins
  for each row execute function public.touch_updated_at();

-- A coach-added exercise may not reuse a starter name. This uses the same error code as the unique index.
create or replace function public.exercises_guard_starter_name()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.account_id is not null and exists (
    select 1 from public.exercises e
    where e.account_id is null and lower(e.name) = lower(new.name)
  ) then
    raise exception 'An exercise with this name already exists' using errcode = 'unique_violation';
  end if;
  return new;
end;
$$;

create trigger exercises_guard_starter_name before insert or update of name, account_id on public.exercises
  for each row execute function public.exercises_guard_starter_name();
