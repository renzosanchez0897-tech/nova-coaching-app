-- =====================================================================
-- 20261213100000_food_ticks_plan_instructions.sql
-- Client app phase 3 (meal plan).
--
-- 1. meal_item_completions   the client ticks one food of a meal as eaten for a day. set_food_eaten is the only
--                            writer. A meal counts as complete (meal_completions) exactly when all its foods are ticked,
--                            so Home, the Daily Log and the diet card keep reading meal_completions unchanged.
-- 2. set_meal_complete       ticking a whole meal now ticks every food in it; taking it off clears them.
-- 3. nutrition_plans.template_id
--                            the meal plan template a client's plan was copied from. assign_nutrition_plan takes it.
--                            Current plans copied earlier are linked when exactly one template has the same foods.
-- 4. my_plan_template()      that template's name and the "Instructions for the client" the coach wrote on it, read
--                            live, so later edits to the instructions reach the client. Meals and macros stay a snapshot.
-- The same two-days-back, one-day-ahead window as meal ticks. Safe to run twice.
-- =====================================================================

begin;

-- 1. Single-food ticks.
create table if not exists public.meal_item_completions (
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  meal_item_id uuid not null references public.meal_items (id) on delete cascade,
  log_date date not null,
  completed_at timestamptz not null default now(),
  primary key (client_id, meal_item_id, log_date),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create index if not exists meal_item_completions_account_date_idx on public.meal_item_completions (account_id, log_date);

alter table public.meal_item_completions enable row level security;

drop policy if exists meal_item_completions_client_select on public.meal_item_completions;
create policy meal_item_completions_client_select on public.meal_item_completions for select to authenticated
  using (client_id = public.my_client_id());

drop policy if exists meal_item_completions_coach_select on public.meal_item_completions;
create policy meal_item_completions_coach_select on public.meal_item_completions for select to authenticated
  using (public.is_coach_of(account_id));

revoke all on public.meal_item_completions from anon, authenticated;
grant select on public.meal_item_completions to authenticated;

-- Ticks or unticks one food. Returns whether its meal is now complete.
create or replace function public.set_food_eaten(p_item_id uuid, p_log_date date, p_done boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client record;
  v_meal uuid;
  v_total int;
  v_ticked int;
begin
  select c.id, c.account_id into v_client from public.clients c where c.id = public.my_client_id();
  if v_client.id is null then
    raise exception 'not_found';
  end if;
  if p_log_date is null or p_log_date > current_date + 1 or p_log_date < current_date - 2 then
    raise exception 'outside_window';
  end if;
  -- The food must be in a meal of this client's current plan.
  select i.meal_id into v_meal
  from public.meal_items i
  join public.nutrition_meals m on m.id = i.meal_id
  join public.nutrition_plans p on p.id = m.plan_id
  where i.id = p_item_id and p.client_id = v_client.id and p.ended_at is null;
  if v_meal is null then
    raise exception 'not_found';
  end if;

  if coalesce(p_done, false) then
    insert into public.meal_item_completions (account_id, client_id, meal_item_id, log_date)
    values (v_client.account_id, v_client.id, p_item_id, p_log_date)
    on conflict (client_id, meal_item_id, log_date) do nothing;
  else
    -- A meal marked complete before foods could be ticked one by one has no food rows: keep its other foods ticked.
    if exists (
      select 1 from public.meal_completions
      where client_id = v_client.id and meal_id = v_meal and log_date = p_log_date
    ) then
      insert into public.meal_item_completions (account_id, client_id, meal_item_id, log_date)
      select v_client.account_id, v_client.id, i.id, p_log_date from public.meal_items i where i.meal_id = v_meal
      on conflict (client_id, meal_item_id, log_date) do nothing;
    end if;
    delete from public.meal_item_completions
    where client_id = v_client.id and meal_item_id = p_item_id and log_date = p_log_date;
  end if;

  select count(*) into v_total from public.meal_items where meal_id = v_meal;
  select count(*) into v_ticked
  from public.meal_item_completions c
  join public.meal_items i on i.id = c.meal_item_id
  where i.meal_id = v_meal and c.client_id = v_client.id and c.log_date = p_log_date;

  if v_total > 0 and v_ticked >= v_total then
    insert into public.meal_completions (account_id, client_id, meal_id, log_date)
    values (v_client.account_id, v_client.id, v_meal, p_log_date)
    on conflict (client_id, meal_id, log_date) do nothing;
    return true;
  end if;
  delete from public.meal_completions where client_id = v_client.id and meal_id = v_meal and log_date = p_log_date;
  return false;
end;
$$;

revoke execute on function public.set_food_eaten(uuid, date, boolean) from public, anon;
grant execute on function public.set_food_eaten(uuid, date, boolean) to authenticated;

-- 2. Ticking a whole meal ticks every food in it; taking the mark off clears them.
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
    insert into public.meal_item_completions (account_id, client_id, meal_item_id, log_date)
    select v_client.account_id, v_client.id, i.id, p_log_date from public.meal_items i where i.meal_id = p_meal_id
    on conflict (client_id, meal_item_id, log_date) do nothing;
  else
    delete from public.meal_completions
    where client_id = v_client.id and meal_id = p_meal_id and log_date = p_log_date;
    delete from public.meal_item_completions c
    using public.meal_items i
    where i.id = c.meal_item_id and i.meal_id = p_meal_id and c.client_id = v_client.id and c.log_date = p_log_date;
  end if;
end;
$$;

revoke execute on function public.set_meal_complete(uuid, date, boolean) from public, anon;
grant execute on function public.set_meal_complete(uuid, date, boolean) to authenticated;

-- 3. The template a client's plan was copied from. Deleting the template only drops the link.
alter table public.nutrition_plans
  add column if not exists template_id uuid references public.meal_plan_templates (id) on delete set null;

-- assign_nutrition_plan takes the template it copies, as an optional last argument. The old six-argument function
-- is replaced, so a call with or without the template finds exactly one function.
drop function if exists public.assign_nutrition_plan(uuid, int, numeric, numeric, numeric, jsonb);

create or replace function public.assign_nutrition_plan(
  p_client_id uuid,
  p_kcal_target int,
  p_protein_g numeric,
  p_carbs_g numeric,
  p_fat_g numeric,
  p_meals jsonb,
  p_template_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.clients%rowtype;
  v_plan uuid;
  v_meal uuid;
  m jsonb;
  it jsonb;
  mpos int := 0;
  ipos int;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select * into c from public.clients where id = p_client_id;
  if c.id is null or not public.is_coach_of(c.account_id) then
    raise exception 'not_allowed';
  end if;
  if p_meals is null or jsonb_typeof(p_meals) <> 'array' or jsonb_array_length(p_meals) = 0 or jsonb_array_length(p_meals) > 8 then
    raise exception 'invalid_input';
  end if;
  -- The template must be one of the same account's templates.
  if p_template_id is not null and not exists (
    select 1 from public.meal_plan_templates t where t.id = p_template_id and t.account_id = c.account_id
  ) then
    raise exception 'not_found';
  end if;

  update public.nutrition_plans set ended_at = now() where client_id = c.id and ended_at is null;
  insert into public.nutrition_plans (account_id, client_id, kcal_target, protein_target_g, carbs_target_g, fat_target_g, created_by, template_id)
  values (c.account_id, c.id, p_kcal_target, p_protein_g, p_carbs_g, p_fat_g, auth.uid(), p_template_id)
  returning id into v_plan;

  for m in select value from jsonb_array_elements(p_meals) loop
    insert into public.nutrition_meals (account_id, plan_id, position, name)
    values (c.account_id, v_plan, mpos, btrim(m ->> 'name'))
    returning id into v_meal;
    ipos := 0;
    for it in select value from jsonb_array_elements(coalesce(m -> 'items', '[]'::jsonb)) loop
      insert into public.meal_items (account_id, meal_id, position, food_id, grams, quantity)
      values (c.account_id, v_meal, ipos, (it ->> 'food_id')::uuid, (it ->> 'grams')::numeric, (it ->> 'quantity')::numeric);
      ipos := ipos + 1;
    end loop;
    mpos := mpos + 1;
  end loop;

  return v_plan;
end;
$$;

revoke execute on function public.assign_nutrition_plan(uuid, int, numeric, numeric, numeric, jsonb, uuid) from public, anon;
grant execute on function public.assign_nutrition_plan(uuid, int, numeric, numeric, numeric, jsonb, uuid) to authenticated;

-- Plans copied before the link existed: link the one template of the same account whose main-menu foods are exactly
-- the plan's foods. A plan that matches no template, or more than one, stays unlinked.
-- backfill:start
with plan_foods as (
  select p.id as plan_id, p.account_id, array_agg(i.food_id::text order by i.food_id::text) as foods
  from public.nutrition_plans p
  join public.nutrition_meals m on m.plan_id = p.id
  join public.meal_items i on i.meal_id = m.id
  where p.ended_at is null and p.template_id is null
  group by p.id, p.account_id
),
template_foods as (
  select t.id as template_id, t.account_id, array_agg(f ->> 'foodId' order by f ->> 'foodId') as foods
  from public.meal_plan_templates t
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(t.document -> 'mainMenu') = 'array' then t.document -> 'mainMenu' else '[]'::jsonb end
  ) as meal
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(meal -> 'foods') = 'array' then meal -> 'foods' else '[]'::jsonb end
  ) as f
  where t.plan_type = 'food'
    and f ->> 'foodId' is not null
    and jsonb_typeof(f -> 'amount') = 'number'
    and (f ->> 'amount')::numeric > 0
  group by t.id, t.account_id
),
matches as (
  select pf.plan_id, min(tf.template_id::text)::uuid as template_id, count(*) as n
  from plan_foods pf
  join template_foods tf on tf.account_id = pf.account_id and tf.foods = pf.foods
  group by pf.plan_id
)
update public.nutrition_plans p
set template_id = m.template_id
from matches m
where m.plan_id = p.id and m.n = 1;
-- backfill:end

-- 4. The name and the coach's instructions of the template the client's current plan came from, read live. No row when
-- the plan was not copied from a template or the template is gone; instructions are null when the coach wrote none.
create or replace function public.my_plan_template()
returns table (name text, instructions text)
language sql
stable
security definer
set search_path = ''
as $$
  select t.name, nullif(btrim(t.document ->> 'instructions'), '')
  from public.nutrition_plans p
  join public.meal_plan_templates t on t.id = p.template_id and t.account_id = p.account_id
  where p.client_id = public.my_client_id() and p.ended_at is null
  order by p.assigned_at desc
  limit 1;
$$;

revoke execute on function public.my_plan_template() from public, anon;
grant execute on function public.my_plan_template() to authenticated;

commit;
