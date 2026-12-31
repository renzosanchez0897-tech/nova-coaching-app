-- =====================================================================
-- 20261118110000_supplements_habits.sql
-- U9 part 1: supplements and habits. The coach keeps a library for the account, assigns items to a client with a
-- dose or timing and dates, and the linked client ticks them off each day. Logs need consent, as meals do.
--
-- Writers:
--   supplements, habits                     a coach of the account, by RLS-checked insert, update and delete
--   supplement_assignments,
--   habit_assignments                       a coach of the account, by RLS-checked insert, update and delete.
--                                           The linked client reads its own rows and writes none.
--   supplement_logs, habit_logs             log_supplement() and log_habit() only, by the linked client, after consent.
--                                           Nobody writes these tables directly.
-- Reads for the client's today page: my_supplement_items() and my_habit_items(). The library tables are coach-only,
-- so the item names come through these two functions.
-- Streaks are not stored. The app computes them from the logs.
-- Safe to run twice: every create checks first, and each policy is dropped before it is created.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------

create table if not exists public.supplements (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  default_dose text check (default_dose is null or char_length(default_dose) <= 80),
  notes text check (notes is null or char_length(notes) <= 500),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, account_id)
);

create unique index if not exists supplements_account_name on public.supplements (account_id, lower(name));

create table if not exists public.habits (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (description is null or char_length(description) <= 300),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, account_id)
);

create unique index if not exists habits_account_name on public.habits (account_id, lower(name));

-- A supplement given to one client. The dose is copied in as typed, so a later library edit does not change it.
-- ends_on null means the assignment is open. Deleting a client removes its assignments and logs (cascade).
-- A library row that an assignment still uses cannot be deleted (restrict).
create table if not exists public.supplement_assignments (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  supplement_id uuid not null,
  dose text not null check (char_length(btrim(dose)) between 1 and 80),
  timing text check (timing is null or char_length(timing) <= 80),
  starts_on date not null,
  ends_on date,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, account_id, client_id),
  check (ends_on is null or ends_on >= starts_on),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade,
  foreign key (supplement_id, account_id) references public.supplements (id, account_id) on delete restrict
);

create index if not exists supplement_assignments_client on public.supplement_assignments (client_id, starts_on);

create table if not exists public.habit_assignments (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  habit_id uuid not null,
  starts_on date not null,
  ends_on date,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, account_id, client_id),
  check (ends_on is null or ends_on >= starts_on),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade,
  foreign key (habit_id, account_id) references public.habits (id, account_id) on delete restrict
);

create index if not exists habit_assignments_client on public.habit_assignments (client_id, starts_on);

-- One log per assignment per day. taken = false is a logged untick, so it is kept as a row.
create table if not exists public.supplement_logs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  assignment_id uuid not null,
  log_date date not null,
  taken boolean not null,
  created_at timestamptz not null default now(),
  unique (assignment_id, log_date),
  foreign key (assignment_id, account_id, client_id)
    references public.supplement_assignments (id, account_id, client_id) on delete cascade
);

create index if not exists supplement_logs_client_date on public.supplement_logs (client_id, log_date);

create table if not exists public.habit_logs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  assignment_id uuid not null,
  log_date date not null,
  done boolean not null,
  created_at timestamptz not null default now(),
  unique (assignment_id, log_date),
  foreign key (assignment_id, account_id, client_id)
    references public.habit_assignments (id, account_id, client_id) on delete cascade
);

create index if not exists habit_logs_client_date on public.habit_logs (client_id, log_date);

-- ---------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------

alter table public.supplements enable row level security;
alter table public.habits enable row level security;
alter table public.supplement_assignments enable row level security;
alter table public.habit_assignments enable row level security;
alter table public.supplement_logs enable row level security;
alter table public.habit_logs enable row level security;

-- Library: coaches of the account only. Clients see nothing here.
drop policy if exists supplements_coach_select on public.supplements;
create policy supplements_coach_select on public.supplements for select to authenticated
  using (public.is_coach_of(account_id));
drop policy if exists supplements_coach_insert on public.supplements;
create policy supplements_coach_insert on public.supplements for insert to authenticated
  with check (public.is_coach_of(account_id) and created_by = auth.uid());
drop policy if exists supplements_coach_update on public.supplements;
create policy supplements_coach_update on public.supplements for update to authenticated
  using (public.is_coach_of(account_id))
  with check (public.is_coach_of(account_id));
drop policy if exists supplements_coach_delete on public.supplements;
create policy supplements_coach_delete on public.supplements for delete to authenticated
  using (public.is_coach_of(account_id));

drop policy if exists habits_coach_select on public.habits;
create policy habits_coach_select on public.habits for select to authenticated
  using (public.is_coach_of(account_id));
drop policy if exists habits_coach_insert on public.habits;
create policy habits_coach_insert on public.habits for insert to authenticated
  with check (public.is_coach_of(account_id) and created_by = auth.uid());
drop policy if exists habits_coach_update on public.habits;
create policy habits_coach_update on public.habits for update to authenticated
  using (public.is_coach_of(account_id))
  with check (public.is_coach_of(account_id));
drop policy if exists habits_coach_delete on public.habits;
create policy habits_coach_delete on public.habits for delete to authenticated
  using (public.is_coach_of(account_id));

-- Assignments: coaches of the account, and the client they belong to read. Only coaches write.
drop policy if exists supplement_assignments_select on public.supplement_assignments;
create policy supplement_assignments_select on public.supplement_assignments for select to authenticated
  using (public.is_coach_of(account_id) or client_id = public.my_client_id());
drop policy if exists supplement_assignments_coach_insert on public.supplement_assignments;
create policy supplement_assignments_coach_insert on public.supplement_assignments for insert to authenticated
  with check (public.is_coach_of(account_id) and created_by = auth.uid());
drop policy if exists supplement_assignments_coach_update on public.supplement_assignments;
create policy supplement_assignments_coach_update on public.supplement_assignments for update to authenticated
  using (public.is_coach_of(account_id))
  with check (public.is_coach_of(account_id));
drop policy if exists supplement_assignments_coach_delete on public.supplement_assignments;
create policy supplement_assignments_coach_delete on public.supplement_assignments for delete to authenticated
  using (public.is_coach_of(account_id));

drop policy if exists habit_assignments_select on public.habit_assignments;
create policy habit_assignments_select on public.habit_assignments for select to authenticated
  using (public.is_coach_of(account_id) or client_id = public.my_client_id());
drop policy if exists habit_assignments_coach_insert on public.habit_assignments;
create policy habit_assignments_coach_insert on public.habit_assignments for insert to authenticated
  with check (public.is_coach_of(account_id) and created_by = auth.uid());
drop policy if exists habit_assignments_coach_update on public.habit_assignments;
create policy habit_assignments_coach_update on public.habit_assignments for update to authenticated
  using (public.is_coach_of(account_id))
  with check (public.is_coach_of(account_id));
drop policy if exists habit_assignments_coach_delete on public.habit_assignments;
create policy habit_assignments_coach_delete on public.habit_assignments for delete to authenticated
  using (public.is_coach_of(account_id));

-- Logs: read only. There is no insert, update or delete policy, and no write grant. log_supplement() and log_habit() write.
drop policy if exists supplement_logs_select on public.supplement_logs;
create policy supplement_logs_select on public.supplement_logs for select to authenticated
  using (public.is_coach_of(account_id) or client_id = public.my_client_id());

drop policy if exists habit_logs_select on public.habit_logs;
create policy habit_logs_select on public.habit_logs for select to authenticated
  using (public.is_coach_of(account_id) or client_id = public.my_client_id());

-- Grants. Supabase gives new tables default grants, so these are set explicitly. RLS decides the rows.
-- No grant to anon: every policy is for authenticated.
revoke all on public.supplements, public.habits, public.supplement_assignments, public.habit_assignments,
  public.supplement_logs, public.habit_logs from anon, authenticated;
grant select, insert, update, delete on public.supplements, public.habits,
  public.supplement_assignments, public.habit_assignments to authenticated;
grant select on public.supplement_logs, public.habit_logs to authenticated;

-- The helpers stay closed to anon and PUBLIC, as the hardening migration sets them.
revoke execute on function public.is_coach_of(uuid) from public, anon;
revoke execute on function public.my_client_id() from public, anon;
grant execute on function public.is_coach_of(uuid) to authenticated;
grant execute on function public.my_client_id() to authenticated;

-- ---------------------------------------------------------------------
-- Writers for the logs
-- ---------------------------------------------------------------------

-- The linked client ticks a supplement for a day. Refused without consent (the privacy migration's consent_records),
-- for another client's assignment, for a future day, and for a day outside the assignment's dates. A second call
-- for the same day replaces the value and keeps one row.
create or replace function public.log_supplement(p_assignment_id uuid, p_log_date date, p_taken boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client uuid;
  a public.supplement_assignments%rowtype;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  v_client := public.my_client_id();
  if v_client is null then
    raise exception 'not_allowed';
  end if;
  if not exists (select 1 from public.consent_records r where r.client_id = v_client) then
    raise exception 'consent_required' using errcode = '42501';
  end if;
  select * into a from public.supplement_assignments sa where sa.id = p_assignment_id;
  if a.id is null or a.client_id <> v_client then
    raise exception 'not_allowed';
  end if;
  if p_log_date is null or p_taken is null then
    raise exception 'invalid_input';
  end if;
  if p_log_date > current_date then
    raise exception 'future_date';
  end if;
  if p_log_date < a.starts_on or (a.ends_on is not null and p_log_date > a.ends_on) then
    raise exception 'outside_assignment';
  end if;

  insert into public.supplement_logs (account_id, client_id, assignment_id, log_date, taken)
  values (a.account_id, v_client, a.id, p_log_date, p_taken)
  on conflict (assignment_id, log_date) do update set taken = excluded.taken
  returning id into v_id;

  return v_id;
end;
$$;

-- The same rules as log_supplement, for a habit.
create or replace function public.log_habit(p_assignment_id uuid, p_log_date date, p_done boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client uuid;
  a public.habit_assignments%rowtype;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  v_client := public.my_client_id();
  if v_client is null then
    raise exception 'not_allowed';
  end if;
  if not exists (select 1 from public.consent_records r where r.client_id = v_client) then
    raise exception 'consent_required' using errcode = '42501';
  end if;
  select * into a from public.habit_assignments ha where ha.id = p_assignment_id;
  if a.id is null or a.client_id <> v_client then
    raise exception 'not_allowed';
  end if;
  if p_log_date is null or p_done is null then
    raise exception 'invalid_input';
  end if;
  if p_log_date > current_date then
    raise exception 'future_date';
  end if;
  if p_log_date < a.starts_on or (a.ends_on is not null and p_log_date > a.ends_on) then
    raise exception 'outside_assignment';
  end if;

  insert into public.habit_logs (account_id, client_id, assignment_id, log_date, done)
  values (a.account_id, v_client, a.id, p_log_date, p_done)
  on conflict (assignment_id, log_date) do update set done = excluded.done
  returning id into v_id;

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Readers for the client's today page
-- ---------------------------------------------------------------------

-- The linked client's supplements that are active on p_on, with whether each was ticked that day.
-- Returns no rows for anyone who is not a linked client.
create or replace function public.my_supplement_items(p_on date)
returns table (assignment_id uuid, item_name text, dose text, timing text, taken boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select sa.id, s.name, sa.dose, sa.timing, coalesce(l.taken, false)
  from public.supplement_assignments sa
  join public.supplements s on s.id = sa.supplement_id
  left join public.supplement_logs l on l.assignment_id = sa.id and l.log_date = p_on
  where sa.client_id = public.my_client_id()
    and sa.starts_on <= p_on
    and (sa.ends_on is null or sa.ends_on >= p_on)
  order by s.name, sa.created_at;
$$;

-- The same for habits. The app reads the history from habit_logs (its own rows, under RLS) to work out the streak.
create or replace function public.my_habit_items(p_on date)
returns table (assignment_id uuid, item_name text, description text, starts_on date, done boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select ha.id, h.name, h.description, ha.starts_on, coalesce(l.done, false)
  from public.habit_assignments ha
  join public.habits h on h.id = ha.habit_id
  left join public.habit_logs l on l.assignment_id = ha.id and l.log_date = p_on
  where ha.client_id = public.my_client_id()
    and ha.starts_on <= p_on
    and (ha.ends_on is null or ha.ends_on >= p_on)
  order by h.name, ha.created_at;
$$;

revoke execute on function public.log_supplement(uuid, date, boolean) from public, anon;
revoke execute on function public.log_habit(uuid, date, boolean) from public, anon;
revoke execute on function public.my_supplement_items(date) from public, anon;
revoke execute on function public.my_habit_items(date) from public, anon;
grant execute on function public.log_supplement(uuid, date, boolean) to authenticated;
grant execute on function public.log_habit(uuid, date, boolean) to authenticated;
grant execute on function public.my_supplement_items(date) to authenticated;
grant execute on function public.my_habit_items(date) to authenticated;

commit;
