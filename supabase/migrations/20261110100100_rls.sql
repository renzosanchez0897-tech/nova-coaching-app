-- Row-level security: helper functions, policies and grants.
-- Helpers are security definer so policies can check membership without recursing into RLS.
-- Owners are coaches too: is_coach_of() is true for owner and coach memberships.

-- Helpers used by policies and by the RPC functions.

create or replace function public.is_coach_of(p_account_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.account_id = p_account_id
      and m.user_id = auth.uid()
      and m.status = 'active'
  );
$$;

create or replace function public.is_owner_of(p_account_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.account_id = p_account_id
      and m.user_id = auth.uid()
      and m.role = 'owner'
      and m.status = 'active'
  );
$$;

create or replace function public.my_client_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id from public.clients c
  where c.user_id = auth.uid() and c.status = 'active'
  limit 1;
$$;

create or replace function public.my_client_account_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.account_id from public.clients c
  where c.user_id = auth.uid() and c.status = 'active'
  limit 1;
$$;

-- Enable RLS on every table. A table with RLS on and no policy allows nothing.
alter table public.accounts enable row level security;
alter table public.profiles enable row level security;
alter table public.memberships enable row level security;
alter table public.coach_invites enable row level security;
alter table public.clients enable row level security;
alter table public.join_attempts enable row level security;
alter table public.exercises enable row level security;
alter table public.workouts enable row level security;
alter table public.workout_exercises enable row level security;
alter table public.assignments enable row level security;
alter table public.assignment_exercises enable row level security;
alter table public.set_logs enable row level security;
alter table public.check_ins enable row level security;

-- accounts: members read; only the owner renames or changes the weight unit.
create policy accounts_member_select on public.accounts
  for select to authenticated
  using (public.is_coach_of(id) or id = public.my_client_account_id());

create policy accounts_owner_update on public.accounts
  for update to authenticated
  using (public.is_owner_of(id))
  with check (public.is_owner_of(id));

-- profiles: own profile, plus profiles of people who share a coach's account.
create policy profiles_select on public.profiles
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.memberships m
      where m.user_id = profiles.user_id
        and public.is_coach_of(m.account_id)
    )
  );

-- memberships: own rows, and every membership in an account the viewer coaches.
create policy memberships_select on public.memberships
  for select to authenticated
  using (user_id = auth.uid() or public.is_coach_of(account_id));

-- coach_invites: only the owner sees them.
create policy coach_invites_owner_select on public.coach_invites
  for select to authenticated
  using (public.is_owner_of(account_id));

-- clients: coaches of the account, and the linked client user.
create policy clients_select on public.clients
  for select to authenticated
  using (public.is_coach_of(account_id) or user_id = auth.uid());

-- exercises: starter rows for every signed-in user; account rows for that account's coaches.
create policy exercises_starter_select on public.exercises
  for select to authenticated
  using (account_id is null);

create policy exercises_account_select on public.exercises
  for select to authenticated
  using (public.is_coach_of(account_id));

create policy exercises_account_insert on public.exercises
  for insert to authenticated
  with check (account_id is not null and public.is_coach_of(account_id) and created_by = auth.uid());

create policy exercises_account_update on public.exercises
  for update to authenticated
  using (account_id is not null and public.is_coach_of(account_id))
  with check (account_id is not null and public.is_coach_of(account_id));

-- workouts and their rows: coaches of the account only. Writes go through save_workout().
create policy workouts_coach_select on public.workouts
  for select to authenticated
  using (public.is_coach_of(account_id));

create policy workout_exercises_coach_select on public.workout_exercises
  for select to authenticated
  using (public.is_coach_of(account_id));

-- assignments and their copied rows: coaches of the account, and the client they belong to.
-- Writes go through assign_workout(). Coaches may delete an assignment (its set logs go with it).
create policy assignments_select on public.assignments
  for select to authenticated
  using (public.is_coach_of(account_id) or client_id = public.my_client_id());

create policy assignments_coach_delete on public.assignments
  for delete to authenticated
  using (public.is_coach_of(account_id));

create policy assignment_exercises_select on public.assignment_exercises
  for select to authenticated
  using (public.is_coach_of(account_id) or client_id = public.my_client_id());

-- set_logs: coaches read the account's logs. A client writes only their own logs, and only for a set
-- number the assignment has.
create policy set_logs_select on public.set_logs
  for select to authenticated
  using (public.is_coach_of(account_id) or client_id = public.my_client_id());

create policy set_logs_client_insert on public.set_logs
  for insert to authenticated
  with check (
    client_id = public.my_client_id()
    and exists (
      select 1 from public.assignment_exercises ae
      where ae.id = set_logs.assignment_exercise_id
        and ae.client_id = set_logs.client_id
        and ae.account_id = set_logs.account_id
        and ae.sets >= set_logs.set_number
    )
  );

create policy set_logs_client_update on public.set_logs
  for update to authenticated
  using (client_id = public.my_client_id())
  with check (
    client_id = public.my_client_id()
    and exists (
      select 1 from public.assignment_exercises ae
      where ae.id = set_logs.assignment_exercise_id
        and ae.client_id = set_logs.client_id
        and ae.account_id = set_logs.account_id
        and ae.sets >= set_logs.set_number
    )
  );

-- check_ins: coaches read the account's check-ins. A client writes only their own, in their own account.
create policy check_ins_select on public.check_ins
  for select to authenticated
  using (public.is_coach_of(account_id) or client_id = public.my_client_id());

create policy check_ins_client_insert on public.check_ins
  for insert to authenticated
  with check (client_id = public.my_client_id() and account_id = public.my_client_account_id());

create policy check_ins_client_update on public.check_ins
  for update to authenticated
  using (client_id = public.my_client_id())
  with check (client_id = public.my_client_id() and account_id = public.my_client_account_id());

-- join_attempts: no policies. Only the join_with_code() function writes it, and nobody reads it through the API.

-- Grants mirror Supabase's defaults. RLS, not grants, decides what each role can see.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to anon, authenticated;
