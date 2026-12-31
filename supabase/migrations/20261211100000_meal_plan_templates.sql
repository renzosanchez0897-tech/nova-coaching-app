-- =====================================================================
-- 20261211100000_meal_plan_templates.sql
-- Meal plan templates and "My Foods".
--
-- Starter foods (owner_account_id null, source_id set) stay read-only for everyone, as before.
-- A coach can add foods of their own (owner_account_id = their account). Only that account's coaches read, change or
-- delete them. Clients do not see coach-owned foods yet; a plan that uses one will need its own copy when clients get it.
--
-- Meal plan templates are reusable plans a coach builds once. The whole plan (menus, foods, targets, notes) is one jsonb
-- document, validated by the app. Only the account's coaches can read or write them.
-- =====================================================================

-- ---------- Foods ----------

alter table public.foods drop constraint if exists foods_name_key;
alter table public.foods alter column source_id drop not null;

alter table public.foods
  add column if not exists owner_account_id uuid references public.accounts (id) on delete cascade,
  add column if not exists created_by uuid references auth.users (id) on delete set null,
  add column if not exists category text check (category is null or char_length(category) between 1 and 80),
  add column if not exists brand text check (brand is null or char_length(brand) <= 80),
  add column if not exists food_type text check (food_type is null or char_length(food_type) <= 80),
  add column if not exists flavor text check (flavor is null or char_length(flavor) <= 80),
  add column if not exists serving_amount numeric(10, 2) not null default 100 check (serving_amount > 0),
  add column if not exists serving_unit text not null default 'g' check (char_length(serving_unit) between 1 and 30),
  add column if not exists micros jsonb not null default '{}'::jsonb check (jsonb_typeof(micros) = 'object'),
  add column if not exists link text check (link is null or char_length(link) <= 500),
  add column if not exists notes text check (notes is null or char_length(notes) <= 2000);

-- A food is either a starter food (source_id, no owner) or a coach's own food (owner, no source_id).
alter table public.foods drop constraint if exists foods_owner_or_source;
alter table public.foods add constraint foods_owner_or_source check ((owner_account_id is null) = (source_id is not null));

-- Names are unique among the starter foods, and unique per coach account for that account's own foods.
create unique index if not exists foods_name_starter on public.foods (lower(name)) where owner_account_id is null;
create unique index if not exists foods_name_owned on public.foods (owner_account_id, lower(name)) where owner_account_id is not null;

-- Categories for the starter foods (USDA food groups, as the builder lists them).
update public.foods f set category = c.category
from (values
  ('seed-chicken-breast', 'Poultry Products'),
  ('seed-turkey-breast', 'Poultry Products'),
  ('seed-beef-90', 'Beef Products'),
  ('seed-salmon', 'Finfish and Shellfish Products'),
  ('seed-tuna-water', 'Finfish and Shellfish Products'),
  ('seed-cod', 'Finfish and Shellfish Products'),
  ('seed-shrimp', 'Finfish and Shellfish Products'),
  ('seed-egg', 'Dairy and Egg Products'),
  ('seed-egg-white', 'Dairy and Egg Products'),
  ('seed-tofu-firm', 'Legumes and Legume Products'),
  ('seed-greek-yogurt', 'Dairy and Egg Products'),
  ('seed-cottage-2', 'Dairy and Egg Products'),
  ('seed-milk-whole', 'Dairy and Egg Products'),
  ('seed-milk-skim', 'Dairy and Egg Products'),
  ('seed-cheddar', 'Dairy and Egg Products'),
  ('seed-rice-white', 'Cereal Grains and Pasta'),
  ('seed-rice-brown', 'Cereal Grains and Pasta'),
  ('seed-oats', 'Breakfast Cereals'),
  ('seed-pasta', 'Cereal Grains and Pasta'),
  ('seed-quinoa', 'Cereal Grains and Pasta'),
  ('seed-bread-ww', 'Baked Products'),
  ('seed-bread-white', 'Baked Products'),
  ('seed-tortilla-corn', 'Baked Products'),
  ('seed-potato-baked', 'Vegetables and Vegetable Products'),
  ('seed-sweet-potato', 'Vegetables and Vegetable Products'),
  ('seed-lentils', 'Legumes and Legume Products'),
  ('seed-black-beans', 'Legumes and Legume Products'),
  ('seed-chickpeas', 'Legumes and Legume Products'),
  ('seed-banana', 'Fruits and Fruit Juices'),
  ('seed-apple', 'Fruits and Fruit Juices'),
  ('seed-orange', 'Fruits and Fruit Juices'),
  ('seed-blueberries', 'Fruits and Fruit Juices'),
  ('seed-strawberries', 'Fruits and Fruit Juices'),
  ('seed-avocado', 'Fruits and Fruit Juices'),
  ('seed-broccoli', 'Vegetables and Vegetable Products'),
  ('seed-spinach', 'Vegetables and Vegetable Products'),
  ('seed-carrot', 'Vegetables and Vegetable Products'),
  ('seed-tomato', 'Vegetables and Vegetable Products'),
  ('seed-almonds', 'Nut and Seed Products'),
  ('seed-walnuts', 'Nut and Seed Products'),
  ('seed-peanut-butter', 'Legumes and Legume Products'),
  ('seed-chia', 'Nut and Seed Products'),
  ('seed-olive-oil', 'Fats and Oils'),
  ('seed-butter', 'Dairy and Egg Products'),
  ('seed-honey', 'Sweets'),
  ('seed-sugar', 'Sweets'),
  ('seed-dark-choc', 'Sweets')
) as c(source_id, category)
where f.source_id = c.source_id;

update public.foods set category = 'Other' where owner_account_id is null and category is null;

-- Policies: anyone signed in reads the starter foods; a coach reads, adds, changes and deletes their own foods.
drop policy if exists foods_read on public.foods;
create policy foods_read on public.foods for select to authenticated
  using (owner_account_id is null or public.is_coach_of(owner_account_id));

drop policy if exists foods_coach_insert on public.foods;
create policy foods_coach_insert on public.foods for insert to authenticated
  with check (owner_account_id is not null and source_id is null and created_by = auth.uid() and public.is_coach_of(owner_account_id));

drop policy if exists foods_coach_update on public.foods;
create policy foods_coach_update on public.foods for update to authenticated
  using (owner_account_id is not null and public.is_coach_of(owner_account_id))
  with check (owner_account_id is not null and source_id is null and public.is_coach_of(owner_account_id));

drop policy if exists foods_coach_delete on public.foods;
create policy foods_coach_delete on public.foods for delete to authenticated
  using (owner_account_id is not null and public.is_coach_of(owner_account_id));

drop policy if exists food_servings_read on public.food_servings;
create policy food_servings_read on public.food_servings for select to authenticated
  using (exists (
    select 1 from public.foods f
    where f.id = food_servings.food_id and (f.owner_account_id is null or public.is_coach_of(f.owner_account_id))
  ));

drop policy if exists food_servings_coach_write on public.food_servings;
create policy food_servings_coach_write on public.food_servings for all to authenticated
  using (exists (
    select 1 from public.foods f
    where f.id = food_servings.food_id and f.owner_account_id is not null and public.is_coach_of(f.owner_account_id)
  ))
  with check (exists (
    select 1 from public.foods f
    where f.id = food_servings.food_id and f.owner_account_id is not null and public.is_coach_of(f.owner_account_id)
  ));

grant insert, update, delete on public.foods to authenticated;
grant insert, update, delete on public.food_servings to authenticated;

-- ---------- Meal plan templates ----------

create table if not exists public.meal_plan_templates (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  plan_type text not null check (plan_type in ('food', 'macro')),
  document jsonb not null check (jsonb_typeof(document) = 'object' and octet_length(document::text) <= 300000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, account_id)
);

create index if not exists meal_plan_templates_account_idx on public.meal_plan_templates (account_id, updated_at desc);

alter table public.meal_plan_templates enable row level security;

drop policy if exists meal_plan_templates_coach_select on public.meal_plan_templates;
create policy meal_plan_templates_coach_select on public.meal_plan_templates for select to authenticated
  using (public.is_coach_of(account_id));

drop policy if exists meal_plan_templates_coach_insert on public.meal_plan_templates;
create policy meal_plan_templates_coach_insert on public.meal_plan_templates for insert to authenticated
  with check (public.is_coach_of(account_id) and created_by = auth.uid());

drop policy if exists meal_plan_templates_coach_update on public.meal_plan_templates;
create policy meal_plan_templates_coach_update on public.meal_plan_templates for update to authenticated
  using (public.is_coach_of(account_id))
  with check (public.is_coach_of(account_id));

drop policy if exists meal_plan_templates_coach_delete on public.meal_plan_templates;
create policy meal_plan_templates_coach_delete on public.meal_plan_templates for delete to authenticated
  using (public.is_coach_of(account_id));

drop trigger if exists meal_plan_templates_touch_updated_at on public.meal_plan_templates;
create trigger meal_plan_templates_touch_updated_at before update on public.meal_plan_templates
  for each row execute function public.touch_updated_at();

revoke all on public.meal_plan_templates from anon, authenticated;
grant select, insert, update, delete on public.meal_plan_templates to authenticated;
