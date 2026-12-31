-- =====================================================================
-- 20261208120000_daily_steps.sql
-- Steps. One total per client per day, kept in daily_logs (one row per client per day), and a step goal per client
-- that the coach sets.
--
-- 1. daily_logs.steps: the day's total, a whole number from 0 to 100,000. Blank until the client saves it.
-- 2. clients.daily_step_goal: the goal, 10,000 by default. The client can read it; only the coach changes it.
-- 3. save_daily_steps: the client saves the day's total. It replaces the total for that day and leaves the rest of the
--    day as it is. The window is the same as the daily log's (two days back to one day ahead of the server's date, so a
--    client's time zone never shuts them out). The Today page offers only today and yesterday.
-- 4. set_client_step_goal: the coach of the client's account sets the goal.
-- Safe to run twice.
-- =====================================================================

begin;

alter table public.daily_logs add column if not exists steps int
  check (steps is null or steps between 0 and 100000);

alter table public.clients add column if not exists daily_step_goal int not null default 10000
  check (daily_step_goal between 1000 and 100000);
grant select (daily_step_goal) on public.clients to authenticated;

-- The client's total for one day. save_daily_log does not name steps, so saving the day's log keeps the steps.
create or replace function public.save_daily_steps(p_date date, p_steps int)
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
  if p_date is null or p_date > current_date + 1 or p_date < current_date - 2 then
    raise exception 'outside_window';
  end if;
  if p_steps is null or p_steps < 0 or p_steps > 100000 then
    raise exception 'invalid_input';
  end if;

  insert into public.daily_logs (account_id, client_id, log_date, steps, updated_at)
  values (v_client.account_id, v_client.id, p_date, p_steps, now())
  on conflict (client_id, log_date) do update set
    steps = excluded.steps,
    updated_at = now();
end;
$$;

revoke execute on function public.save_daily_steps(date, int) from public, anon;
grant execute on function public.save_daily_steps(date, int) to authenticated;

-- The coach's change to one client's step goal. Only a coach of the client's account can make it.
create or replace function public.set_client_step_goal(p_client_id uuid, p_goal int)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account uuid;
begin
  select cl.account_id into v_account from public.clients cl where cl.id = p_client_id;
  if v_account is null or not public.is_coach_of(v_account) then
    raise exception 'not_found';
  end if;
  update public.clients set daily_step_goal = p_goal where id = p_client_id;
end;
$$;

revoke execute on function public.set_client_step_goal(uuid, int) from public, anon;
grant execute on function public.set_client_step_goal(uuid, int) to authenticated;

commit;
