-- =====================================================================
-- 20261130100000_meal_completions.sql
-- The client marks a meal of the coach's diet plan as complete for a day. The day's calories on the Diet page are the
-- calories of the meals marked complete.
--
-- meal_completions        one row per client, meal and day. Only the client's own current plan can be marked.
-- set_meal_complete       the only writer. Marks a meal complete or takes the mark off. Same two-days-back, one-day-
--                         ahead window as the daily log and the food diary.
-- The client reads their own rows, and the coach of the account reads them. Nothing else can write them.
-- Safe to run twice.
-- =====================================================================

begin;

create table if not exists public.meal_completions (
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  meal_id uuid not null references public.nutrition_meals (id) on delete cascade,
  log_date date not null,
  completed_at timestamptz not null default now(),
  primary key (client_id, meal_id, log_date),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create index if not exists meal_completions_account_date_idx on public.meal_completions (account_id, log_date);

alter table public.meal_completions enable row level security;

drop policy if exists meal_completions_client_select on public.meal_completions;
create policy meal_completions_client_select on public.meal_completions for select to authenticated
  using (client_id = public.my_client_id());

drop policy if exists meal_completions_coach_select on public.meal_completions;
create policy meal_completions_coach_select on public.meal_completions for select to authenticated
  using (public.is_coach_of(account_id));

create or replace function public.set_meal_complete(p_meal_id uuid, p_log_date date, p_done boolean)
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
  if p_log_date is null or p_log_date > current_date + 1 or p_log_date < current_date - 2 then
    raise exception 'outside_window';
  end if;
  -- The meal must belong to this client's current plan. A meal of an ended plan, or of someone else's, is not found.
  if not exists (
    select 1
    from public.nutrition_meals m
    join public.nutrition_plans p on p.id = m.plan_id
    where m.id = p_meal_id and p.client_id = v_client.id and p.ended_at is null
  ) then
    raise exception 'not_found';
  end if;

  if coalesce(p_done, false) then
    insert into public.meal_completions (account_id, client_id, meal_id, log_date)
    values (v_client.account_id, v_client.id, p_meal_id, p_log_date)
    on conflict (client_id, meal_id, log_date) do nothing;
  else
    delete from public.meal_completions
    where client_id = v_client.id and meal_id = p_meal_id and log_date = p_log_date;
  end if;
end;
$$;

revoke execute on function public.set_meal_complete(uuid, date, boolean) from public, anon;
grant execute on function public.set_meal_complete(uuid, date, boolean) to authenticated;

revoke all on public.meal_completions from anon, authenticated;
grant select on public.meal_completions to authenticated;

commit;
