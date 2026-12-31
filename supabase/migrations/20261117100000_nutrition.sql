-- =====================================================================
-- 20261117100000_nutrition.sql
-- U9 nutrition. Foods are global and read-only: nobody edits them in the app.
-- Plans, meals and logs are per client. Only RPC functions write them.
--
-- Foods: the 47 starter foods and 20 household servings from the bundle's 0004 seed (USDA SR Legacy values per 100 g,
-- rounded). No USDA import here: its terms are not checked yet.
--
-- Writers:
--   foods, food_servings        none in the app (read-only)
--   nutrition_plans, meals,
--   meal_items                  assign_nutrition_plan() by a coach of the account
--   meal_logs, meal_log_items   log_meal() by the linked client, after consent and with an active plan
-- Consent: log_meal() refuses unless the client has a consent_records row (privacy migration). The database checks it,
-- not only the app.
-- Day totals: meal_log_day_totals is a view with security_invoker, so the caller's RLS decides the rows.
-- =====================================================================

create table public.foods (
  id uuid primary key default gen_random_uuid(),
  source_id text not null unique,
  name text not null unique check (char_length(name) between 1 and 200),
  kcal numeric(7, 1) not null check (kcal >= 0),
  protein_g numeric(6, 1) not null check (protein_g >= 0),
  carbs_g numeric(6, 1) not null check (carbs_g >= 0),
  fat_g numeric(6, 1) not null check (fat_g >= 0),
  fiber_g numeric(6, 1) not null check (fiber_g >= 0),
  is_liquid boolean not null default false
);

create table public.food_servings (
  id uuid primary key default gen_random_uuid(),
  food_id uuid not null references public.foods (id) on delete cascade,
  label text not null check (char_length(label) between 1 and 60),
  grams numeric(8, 2) not null check (grams > 0),
  is_default boolean not null default false
);

create unique index food_servings_one_default on public.food_servings (food_id) where is_default;

-- Starter foods, per 100 g. Values from the bundle's 0004 seed.
insert into public.foods (name, source_id, kcal, protein_g, carbs_g, fat_g, fiber_g, is_liquid) values
  ('Chicken breast, skinless, roasted', 'seed-chicken-breast', 165, 31.0, 0.0, 3.6, 0.0, false),
  ('Turkey breast, roasted', 'seed-turkey-breast', 135, 30.1, 0.0, 0.7, 0.0, false),
  ('Beef, ground 90% lean, pan-browned', 'seed-beef-90', 217, 26.1, 0.0, 11.7, 0.0, false),
  ('Salmon, Atlantic, farmed, cooked', 'seed-salmon', 206, 22.1, 0.0, 12.4, 0.0, false),
  ('Tuna, light, canned in water, drained', 'seed-tuna-water', 116, 25.5, 0.0, 0.8, 0.0, false),
  ('Cod, Atlantic, cooked', 'seed-cod', 105, 22.8, 0.0, 0.9, 0.0, false),
  ('Shrimp, cooked', 'seed-shrimp', 99, 24.0, 0.2, 0.3, 0.0, false),
  ('Egg, whole, raw', 'seed-egg', 143, 12.6, 0.7, 9.5, 0.0, false),
  ('Egg white, raw', 'seed-egg-white', 52, 10.9, 0.7, 0.2, 0.0, false),
  ('Tofu, firm', 'seed-tofu-firm', 144, 17.3, 2.8, 8.7, 2.3, false),
  ('Greek yogurt, plain, nonfat', 'seed-greek-yogurt', 59, 10.2, 3.6, 0.4, 0.0, false),
  ('Cottage cheese, 2% milkfat', 'seed-cottage-2', 81, 10.5, 4.8, 2.3, 0.0, false),
  ('Milk, whole, 3.25%', 'seed-milk-whole', 61, 3.2, 4.8, 3.3, 0.0, true),
  ('Milk, skim', 'seed-milk-skim', 34, 3.4, 5.0, 0.1, 0.0, true),
  ('Cheddar cheese', 'seed-cheddar', 403, 24.9, 1.3, 33.1, 0.0, false),
  ('Rice, white, long-grain, cooked', 'seed-rice-white', 130, 2.7, 28.2, 0.3, 0.4, false),
  ('Rice, brown, long-grain, cooked', 'seed-rice-brown', 123, 2.7, 25.6, 1.0, 1.6, false),
  ('Oats, rolled, dry', 'seed-oats', 389, 16.9, 66.3, 6.9, 10.6, false),
  ('Pasta, cooked', 'seed-pasta', 158, 5.8, 30.9, 0.9, 1.8, false),
  ('Quinoa, cooked', 'seed-quinoa', 120, 4.4, 21.3, 1.9, 2.8, false),
  ('Bread, whole-wheat', 'seed-bread-ww', 252, 12.5, 42.7, 3.5, 6.0, false),
  ('Bread, white', 'seed-bread-white', 266, 7.6, 50.6, 3.3, 2.4, false),
  ('Tortilla, corn', 'seed-tortilla-corn', 218, 5.7, 44.6, 2.9, 6.3, false),
  ('Potato, baked, flesh and skin', 'seed-potato-baked', 93, 2.5, 21.2, 0.1, 2.2, false),
  ('Sweet potato, baked in skin', 'seed-sweet-potato', 90, 2.0, 20.7, 0.2, 3.3, false),
  ('Lentils, boiled', 'seed-lentils', 116, 9.0, 20.1, 0.4, 7.9, false),
  ('Black beans, boiled', 'seed-black-beans', 132, 8.9, 23.7, 0.5, 8.7, false),
  ('Chickpeas, boiled', 'seed-chickpeas', 164, 8.9, 27.4, 2.6, 7.6, false),
  ('Banana, raw', 'seed-banana', 89, 1.1, 22.8, 0.3, 2.6, false),
  ('Apple, raw, with skin', 'seed-apple', 52, 0.3, 13.8, 0.2, 2.4, false),
  ('Orange, raw', 'seed-orange', 47, 0.9, 11.8, 0.1, 2.4, false),
  ('Blueberries, raw', 'seed-blueberries', 57, 0.7, 14.5, 0.3, 2.4, false),
  ('Strawberries, raw', 'seed-strawberries', 32, 0.7, 7.7, 0.3, 2.0, false),
  ('Avocado, raw', 'seed-avocado', 160, 2.0, 8.5, 14.7, 6.7, false),
  ('Broccoli, raw', 'seed-broccoli', 34, 2.8, 6.6, 0.4, 2.6, false),
  ('Spinach, raw', 'seed-spinach', 23, 2.9, 3.6, 0.4, 2.2, false),
  ('Carrot, raw', 'seed-carrot', 41, 0.9, 9.6, 0.2, 2.8, false),
  ('Tomato, raw', 'seed-tomato', 18, 0.9, 3.9, 0.2, 1.2, false),
  ('Almonds', 'seed-almonds', 579, 21.2, 21.6, 49.9, 12.5, false),
  ('Walnuts', 'seed-walnuts', 654, 15.2, 13.7, 65.2, 6.7, false),
  ('Peanut butter, smooth', 'seed-peanut-butter', 588, 25.1, 20.0, 50.4, 6.0, false),
  ('Chia seeds', 'seed-chia', 486, 16.5, 42.1, 30.7, 34.4, false),
  ('Olive oil', 'seed-olive-oil', 884, 0.0, 0.0, 100.0, 0.0, true),
  ('Butter, salted', 'seed-butter', 717, 0.9, 0.1, 81.1, 0.0, false),
  ('Honey', 'seed-honey', 304, 0.3, 82.4, 0.0, 0.2, false),
  ('Sugar, granulated', 'seed-sugar', 387, 0.0, 100.0, 0.0, 0.0, false),
  ('Dark chocolate, 70-85% cacao', 'seed-dark-choc', 598, 7.8, 45.9, 42.6, 10.9, false);

-- Household servings from the bundle's 0004 seed. Each one attaches to a starter food by source_id.
insert into public.food_servings (food_id, label, grams, is_default)
select f.id, s.label, s.grams, s.is_default
from (values
  ('seed-egg', '1 large', 50, true),
  ('seed-egg-white', '1 large white', 33, true),
  ('seed-banana', '1 medium', 118, true),
  ('seed-apple', '1 medium', 182, true),
  ('seed-orange', '1 medium', 131, true),
  ('seed-oats', '1/2 cup dry', 40, true),
  ('seed-rice-white', '1 cup cooked', 158, true),
  ('seed-rice-brown', '1 cup cooked', 195, true),
  ('seed-milk-whole', '1 cup', 244, true),
  ('seed-milk-skim', '1 cup', 245, true),
  ('seed-peanut-butter', '2 tbsp', 32, true),
  ('seed-olive-oil', '1 tbsp', 13.5, true),
  ('seed-butter', '1 tbsp', 14.2, true),
  ('seed-almonds', '1 oz (23 nuts)', 28.35, true),
  ('seed-bread-ww', '1 slice', 32, true),
  ('seed-bread-white', '1 slice', 25, true),
  ('seed-greek-yogurt', '1 container', 170, true),
  ('seed-avocado', '1/2 fruit', 68, true),
  ('seed-chicken-breast', '1 breast half', 140, true),
  ('seed-tortilla-corn', '1 tortilla', 26, true)
) as s(source_id, label, grams, is_default)
join public.foods f on f.source_id = s.source_id;

create table public.nutrition_plans (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  kcal_target int not null check (kcal_target between 500 and 10000),
  protein_target_g numeric(6, 1) not null check (protein_target_g between 0 and 1000),
  carbs_target_g numeric(6, 1) not null check (carbs_target_g between 0 and 1500),
  fat_target_g numeric(6, 1) not null check (fat_target_g between 0 and 600),
  created_by uuid references auth.users (id) on delete set null,
  assigned_at timestamptz not null default now(),
  ended_at timestamptz,
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

-- One active plan per client.
create unique index nutrition_plans_one_active on public.nutrition_plans (client_id) where ended_at is null;

create table public.nutrition_meals (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  plan_id uuid not null references public.nutrition_plans (id) on delete cascade,
  position int not null check (position >= 0),
  name text not null check (char_length(name) between 1 and 80),
  unique (plan_id, position)
);

create table public.meal_items (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  meal_id uuid not null references public.nutrition_meals (id) on delete cascade,
  position int not null check (position >= 0),
  food_id uuid not null references public.foods (id),
  grams numeric(7, 1) not null check (grams > 0 and grams <= 5000),
  unique (meal_id, position)
);

-- One log per client per day. The client's day is replaced on each log_meal() call.
create table public.meal_logs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  log_date date not null,
  created_at timestamptz not null default now(),
  unique (client_id, log_date),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create table public.meal_log_items (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  log_id uuid not null references public.meal_logs (id) on delete cascade,
  food_id uuid not null references public.foods (id),
  grams numeric(7, 1) not null check (grams > 0 and grams <= 5000)
);

alter table public.foods enable row level security;
alter table public.food_servings enable row level security;
alter table public.nutrition_plans enable row level security;
alter table public.nutrition_meals enable row level security;
alter table public.meal_items enable row level security;
alter table public.meal_logs enable row level security;
alter table public.meal_log_items enable row level security;

-- Foods are read-only for signed-in users. There is no write policy and no write grant.
create policy foods_read on public.foods for select to authenticated using (true);
create policy food_servings_read on public.food_servings for select to authenticated using (true);

create policy nutrition_plans_coach_select on public.nutrition_plans for select to authenticated
  using (public.is_coach_of(account_id));
create policy nutrition_plans_client_select on public.nutrition_plans for select to authenticated
  using (client_id = public.my_client_id());

create policy nutrition_meals_coach_select on public.nutrition_meals for select to authenticated
  using (public.is_coach_of(account_id));
create policy nutrition_meals_client_select on public.nutrition_meals for select to authenticated
  using (exists (
    select 1 from public.nutrition_plans p
    where p.id = nutrition_meals.plan_id and p.client_id = public.my_client_id()
  ));

create policy meal_items_coach_select on public.meal_items for select to authenticated
  using (public.is_coach_of(account_id));
create policy meal_items_client_select on public.meal_items for select to authenticated
  using (exists (
    select 1
    from public.nutrition_meals m
    join public.nutrition_plans p on p.id = m.plan_id
    where m.id = meal_items.meal_id and p.client_id = public.my_client_id()
  ));

create policy meal_logs_coach_select on public.meal_logs for select to authenticated
  using (public.is_coach_of(account_id));
create policy meal_logs_client_select on public.meal_logs for select to authenticated
  using (client_id = public.my_client_id());

create policy meal_log_items_coach_select on public.meal_log_items for select to authenticated
  using (public.is_coach_of(account_id));
create policy meal_log_items_client_select on public.meal_log_items for select to authenticated
  using (exists (
    select 1 from public.meal_logs l
    where l.id = meal_log_items.log_id and l.client_id = public.my_client_id()
  ));

-- Same grant shape as slice 1: select for anon and authenticated, with RLS deciding the rows.
-- No write grant on any table: every write goes through an RPC below.
revoke all on public.foods, public.food_servings, public.nutrition_plans, public.nutrition_meals,
  public.meal_items, public.meal_logs, public.meal_log_items from anon, authenticated;
grant select on public.foods, public.food_servings, public.nutrition_plans, public.nutrition_meals,
  public.meal_items, public.meal_logs, public.meal_log_items to anon, authenticated;

-- Per-day totals for each log. security_invoker: the caller's RLS decides which logs are visible.
create or replace view public.meal_log_day_totals with (security_invoker = true) as
select
  l.id as log_id,
  l.account_id,
  l.client_id,
  l.log_date,
  coalesce(round(sum(i.grams * f.kcal / 100), 1), 0) as kcal,
  coalesce(round(sum(i.grams * f.protein_g / 100), 1), 0) as protein_g,
  coalesce(round(sum(i.grams * f.carbs_g / 100), 1), 0) as carbs_g,
  coalesce(round(sum(i.grams * f.fat_g / 100), 1), 0) as fat_g
from public.meal_logs l
left join public.meal_log_items i on i.log_id = l.id
left join public.foods f on f.id = i.food_id
group by l.id, l.account_id, l.client_id, l.log_date;

revoke all on public.meal_log_day_totals from anon, authenticated;
grant select on public.meal_log_day_totals to anon, authenticated;

-- A coach replaces the client's active plan. Meals is a list of {name, items: [{food_id, grams}]}.
create or replace function public.assign_nutrition_plan(
  p_client_id uuid,
  p_kcal_target int,
  p_protein_g numeric,
  p_carbs_g numeric,
  p_fat_g numeric,
  p_meals jsonb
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

  update public.nutrition_plans set ended_at = now() where client_id = c.id and ended_at is null;
  insert into public.nutrition_plans (account_id, client_id, kcal_target, protein_target_g, carbs_target_g, fat_target_g, created_by)
  values (c.account_id, c.id, p_kcal_target, p_protein_g, p_carbs_g, p_fat_g, auth.uid())
  returning id into v_plan;

  for m in select value from jsonb_array_elements(p_meals) loop
    insert into public.nutrition_meals (account_id, plan_id, position, name)
    values (c.account_id, v_plan, mpos, btrim(m ->> 'name'))
    returning id into v_meal;
    ipos := 0;
    for it in select value from jsonb_array_elements(coalesce(m -> 'items', '[]'::jsonb)) loop
      insert into public.meal_items (account_id, meal_id, position, food_id, grams)
      values (c.account_id, v_meal, ipos, (it ->> 'food_id')::uuid, (it ->> 'grams')::numeric);
      ipos := ipos + 1;
    end loop;
    mpos := mpos + 1;
  end loop;

  return v_plan;
end;
$$;

-- The linked client logs a day. Refused without consent and without an active plan. The day's entries are replaced.
create or replace function public.log_meal(p_log_date date, p_items jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client uuid;
  v_account uuid;
  v_log uuid;
  it jsonb;
  v_grams numeric;
  v_food uuid;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  v_client := public.my_client_id();
  if v_client is null then
    raise exception 'not_allowed';
  end if;
  select c.account_id into v_account from public.clients c where c.id = v_client;

  -- Consent, from the privacy migration. Checked here, in the database.
  if not exists (select 1 from public.consent_records r where r.client_id = v_client) then
    raise exception 'consent_required' using errcode = '42501';
  end if;
  -- The client's own assignment: an active nutrition plan.
  if not exists (select 1 from public.nutrition_plans p where p.client_id = v_client and p.ended_at is null) then
    raise exception 'no_active_plan' using errcode = '42501';
  end if;
  if p_log_date is null or p_log_date > current_date then
    raise exception 'invalid_input';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 50 then
    raise exception 'invalid_input';
  end if;

  insert into public.meal_logs (account_id, client_id, log_date)
  values (v_account, v_client, p_log_date)
  on conflict (client_id, log_date) do nothing;
  select l.id into v_log from public.meal_logs l where l.client_id = v_client and l.log_date = p_log_date;

  delete from public.meal_log_items where log_id = v_log;
  for it in select value from jsonb_array_elements(p_items) loop
    v_grams := (it ->> 'grams')::numeric;
    if v_grams is null or v_grams <= 0 or v_grams > 5000 then
      raise exception 'invalid_grams';
    end if;
    v_food := (it ->> 'food_id')::uuid;
    if not exists (select 1 from public.foods f where f.id = v_food) then
      raise exception 'invalid_food';
    end if;
    insert into public.meal_log_items (account_id, log_id, food_id, grams)
    values (v_account, v_log, v_food, v_grams);
  end loop;

  return v_log;
end;
$$;

revoke execute on function public.assign_nutrition_plan(uuid, int, numeric, numeric, numeric, jsonb) from public, anon;
revoke execute on function public.log_meal(date, jsonb) from public, anon;
grant execute on function public.assign_nutrition_plan(uuid, int, numeric, numeric, numeric, jsonb) to authenticated;
grant execute on function public.log_meal(date, jsonb) to authenticated;
