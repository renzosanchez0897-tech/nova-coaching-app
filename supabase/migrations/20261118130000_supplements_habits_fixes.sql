-- =====================================================================
-- 20261118130000_supplements_habits_fixes.sql
-- Fixes to 20261118110000_supplements_habits.sql. Nothing in an old migration is edited.
--
-- 1. Future days. log_supplement and log_habit refuse a day more than one day after the server's current date. The
--    server's date is UTC, so a client ahead of UTC can log their own today. A day more than one day ahead is refused
--    as future_date. The outside-assignment check is unchanged.
-- 2. Overlapping assignments. A before insert or update trigger refuses an assignment that overlaps another assignment
--    for the same client and the same item (supplement_assignments by supplement_id, habit_assignments by habit_id).
--    Dates are inclusive, and a null ends_on is open-ended. Back-to-back dates do not overlap. A refused write raises
--    assignment_overlaps. The check runs as the caller (security invoker), so it sees only the rows the caller may read.
--    A coach of the client's account sees all of that client's rows. Anyone else sees none, so the check cannot be used
--    to learn about another account's assignments, and RLS still refuses their write. An advisory lock per client
--    serialises concurrent writes.
-- 3. Ending an assignment needs no new function. The coach updates ends_on through the existing RLS update policy,
--    and the check constraint keeps ends_on on or after starts_on.
--
-- log_meal is not changed here. It has the same UTC issue (its check uses current_date).
-- Safe to run twice: create or replace, drop trigger if exists, and idempotent grants.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Future days: today and tomorrow are allowed, two days ahead is refused.
-- ---------------------------------------------------------------------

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
  if p_log_date > current_date + 1 then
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
  if p_log_date > current_date + 1 then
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
-- 2. No overlapping assignments for the same client and item.
-- Inclusive ranges: [a, b] and [c, d] overlap when a <= d and c <= b. A null end is open-ended.
-- ---------------------------------------------------------------------

create or replace function public.supplement_assignments_check_overlap()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('supplement_assignments:' || new.client_id::text));
  if exists (
    select 1
    from public.supplement_assignments o
    where o.client_id = new.client_id
      and o.supplement_id = new.supplement_id
      and o.id <> new.id
      and (o.ends_on is null or new.starts_on <= o.ends_on)
      and (new.ends_on is null or o.starts_on <= new.ends_on)
  ) then
    raise exception 'assignment_overlaps';
  end if;
  return new;
end;
$$;

create or replace function public.habit_assignments_check_overlap()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('habit_assignments:' || new.client_id::text));
  if exists (
    select 1
    from public.habit_assignments o
    where o.client_id = new.client_id
      and o.habit_id = new.habit_id
      and o.id <> new.id
      and (o.ends_on is null or new.starts_on <= o.ends_on)
      and (new.ends_on is null or o.starts_on <= new.ends_on)
  ) then
    raise exception 'assignment_overlaps';
  end if;
  return new;
end;
$$;

drop trigger if exists supplement_assignments_no_overlap on public.supplement_assignments;
create trigger supplement_assignments_no_overlap
  before insert or update on public.supplement_assignments
  for each row execute function public.supplement_assignments_check_overlap();

drop trigger if exists habit_assignments_no_overlap on public.habit_assignments;
create trigger habit_assignments_no_overlap
  before insert or update on public.habit_assignments
  for each row execute function public.habit_assignments_check_overlap();

-- Trigger functions run without an execute check. They are closed to anon and PUBLIC, as the hardening migration does.
revoke execute on function public.supplement_assignments_check_overlap() from public, anon;
revoke execute on function public.habit_assignments_check_overlap() from public, anon;
grant execute on function public.supplement_assignments_check_overlap() to authenticated;
grant execute on function public.habit_assignments_check_overlap() to authenticated;

revoke execute on function public.log_supplement(uuid, date, boolean) from public, anon;
revoke execute on function public.log_habit(uuid, date, boolean) from public, anon;
grant execute on function public.log_supplement(uuid, date, boolean) to authenticated;
grant execute on function public.log_habit(uuid, date, boolean) to authenticated;

commit;
