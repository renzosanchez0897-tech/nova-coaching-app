-- =====================================================================
-- 20261125120000_food_diary.sql
-- The food diary (client build phase C6, first slice): foods grouped by meal, and a water count per day.
--
-- meal_log_items.meal   breakfast, lunch, dinner, snack, or other. Existing items become 'other'.
-- add_meal_item         adds one food to one meal of a day. Replaces nothing else.
-- remove_meal_item      removes one of the client's own items.
-- water_logs            cups of water per day, 0 to 30. One row per client per day.
-- set_water_cups        sets a day's cups. Same two-days-back, one-day-ahead window as the daily log.
-- Safe to run twice.
-- =====================================================================

begin;

alter table public.meal_log_items add column if not exists meal text not null default 'other';
alter table public.meal_log_items drop constraint if exists meal_log_items_meal_check;
alter table public.meal_log_items add constraint meal_log_items_meal_check
  check (meal in ('breakfast', 'lunch', 'dinner', 'snack', 'other'));

create table if not exists public.water_logs (
  account_id uuid not null,
  client_id uuid not null,
  log_date date not null,
  cups smallint not null check (cups between 0 and 30),
  updated_at timestamptz not null default now(),
  primary key (client_id, log_date),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

alter table public.water_logs enable row level security;

drop policy if exists water_logs_client_select on public.water_logs;
create policy water_logs_client_select on public.water_logs for select to authenticated
  using (client_id = public.my_client_id());

drop policy if exists water_logs_coach_select on public.water_logs;
create policy water_logs_coach_select on public.water_logs for select to authenticated
  using (public.is_coach_of(account_id));

revoke all on public.water_logs from anon, authenticated;
grant select on public.water_logs to authenticated;

create or replace function public.add_meal_item(p_log_date date, p_meal text, p_food_id uuid, p_grams numeric)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client record;
  v_log uuid;
  v_id uuid;
begin
  select c.id, c.account_id into v_client from public.clients c where c.id = public.my_client_id();
  if v_client.id is null then
    raise exception 'not_found';
  end if;
  if p_log_date is null or p_log_date > current_date + 1 or p_log_date < current_date - 2 then
    raise exception 'outside_window';
  end if;
  if p_meal not in ('breakfast', 'lunch', 'dinner', 'snack', 'other') then
    raise exception 'invalid_input';
  end if;
  if p_grams is null or p_grams <= 0 or p_grams > 5000 then
    raise exception 'invalid_input';
  end if;
  if not exists (select 1 from public.foods f where f.id = p_food_id) then
    raise exception 'invalid_input';
  end if;

  insert into public.meal_logs (account_id, client_id, log_date)
  values (v_client.account_id, v_client.id, p_log_date)
  on conflict (client_id, log_date) do update set log_date = excluded.log_date
  returning id into v_log;

  insert into public.meal_log_items (account_id, log_id, food_id, grams, meal)
  values (v_client.account_id, v_log, p_food_id, p_grams, p_meal)
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.add_meal_item(date, text, uuid, numeric) from public, anon;
grant execute on function public.add_meal_item(date, text, uuid, numeric) to authenticated;

create or replace function public.remove_meal_item(p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client uuid := public.my_client_id();
begin
  if v_client is null then
    raise exception 'not_found';
  end if;
  delete from public.meal_log_items i
   using public.meal_logs l
   where i.id = p_item_id and i.log_id = l.id and l.client_id = v_client;
  if not found then
    raise exception 'not_found';
  end if;
end;
$$;

revoke execute on function public.remove_meal_item(uuid) from public, anon;
grant execute on function public.remove_meal_item(uuid) to authenticated;

create or replace function public.set_water_cups(p_date date, p_cups int)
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
  if p_cups is null or p_cups < 0 or p_cups > 30 then
    raise exception 'invalid_input';
  end if;
  insert into public.water_logs (account_id, client_id, log_date, cups, updated_at)
  values (v_client.account_id, v_client.id, p_date, p_cups, now())
  on conflict (client_id, log_date) do update set cups = excluded.cups, updated_at = now();
end;
$$;

revoke execute on function public.set_water_cups(date, int) from public, anon;
grant execute on function public.set_water_cups(date, int) to authenticated;

commit;
