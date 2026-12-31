-- =====================================================================
-- 20261216100000_nutrition_menus.sql
-- A client's plan keeps every menu of the meal plan template it was copied from.
--
-- Before this, copying a template kept only its main menu: a template with "Training days" and "Rest days" gave the
-- client Training days only.
--
-- 1. nutrition_plans.menu_name     the name of the plan's main menu, e.g. "Training days". Plans copied before this are
--                                  named after their template, or "Main menu" when no template is linked.
-- 2. nutrition_menus               the alternate menus of a plan: name and targets, position 1 and up. The main menu keeps
--                                  its targets on nutrition_plans, as before.
-- 3. nutrition_meals.menu_position 0 for the main menu's meals (every meal that exists today), n for alternate menu n.
--                                  Meals and items are the same kind of row for every menu, so ticks, meal completions and
--                                  the "food is in the current plan" checks work on alternate menus too.
-- 4. assign_nutrition_plan         takes the menu name and the alternate menus, and writes every menu.
--
-- Existing plans are one menu already: no meal moves. They only get a menu name.
-- =====================================================================

begin;

-- ---------- The main menu's name ----------

alter table public.nutrition_plans
  add column if not exists menu_name text check (menu_name is null or char_length(menu_name) between 1 and 80);

update public.nutrition_plans p
set menu_name = coalesce(
  (select t.name from public.meal_plan_templates t where t.id = p.template_id and t.account_id = p.account_id),
  'Main menu'
)
where p.menu_name is null;

-- ---------- Alternate menus ----------

create table if not exists public.nutrition_menus (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  plan_id uuid not null references public.nutrition_plans (id) on delete cascade,
  position int not null check (position >= 1),
  name text not null check (char_length(name) between 1 and 80),
  kcal_target int not null check (kcal_target between 500 and 10000),
  protein_target_g numeric(6, 1) not null check (protein_target_g between 0 and 1000),
  carbs_target_g numeric(6, 1) not null check (carbs_target_g between 0 and 1500),
  fat_target_g numeric(6, 1) not null check (fat_target_g between 0 and 600),
  unique (plan_id, position)
);

alter table public.nutrition_menus enable row level security;

drop policy if exists nutrition_menus_coach_select on public.nutrition_menus;
create policy nutrition_menus_coach_select on public.nutrition_menus for select to authenticated
  using (public.is_coach_of(account_id));

drop policy if exists nutrition_menus_client_select on public.nutrition_menus;
create policy nutrition_menus_client_select on public.nutrition_menus for select to authenticated
  using (exists (
    select 1 from public.nutrition_plans p
    where p.id = nutrition_menus.plan_id and p.client_id = public.my_client_id()
  ));

-- Same grant shape as the other nutrition tables: select only, with RLS deciding the rows. Writes go through
-- assign_nutrition_plan.
revoke all on public.nutrition_menus from anon, authenticated;
grant select on public.nutrition_menus to anon, authenticated;

-- ---------- Menu position on meals ----------

alter table public.nutrition_meals
  add column if not exists menu_position int not null default 0 check (menu_position >= 0);

-- A menu has its own meal positions, so the unique key includes the menu. The old key was (plan_id, position).
alter table public.nutrition_meals drop constraint if exists nutrition_meals_plan_id_position_key;
alter table public.nutrition_meals drop constraint if exists nutrition_meals_plan_menu_position_key;
alter table public.nutrition_meals add constraint nutrition_meals_plan_menu_position_key unique (plan_id, menu_position, position);

-- ---------- assign_nutrition_plan takes the menu name and the alternate menus ----------
-- The previous seven-argument version is replaced, so a call finds exactly one function.
-- p_alternate_menus: [{ "name", "kcal_target", "protein_g", "carbs_g", "fat_g", "meals": [{ "name", "items": [...] }] }]

drop function if exists public.assign_nutrition_plan(uuid, int, numeric, numeric, numeric, jsonb, uuid);

create or replace function public.assign_nutrition_plan(
  p_client_id uuid,
  p_kcal_target int,
  p_protein_g numeric,
  p_carbs_g numeric,
  p_fat_g numeric,
  p_meals jsonb,
  p_template_id uuid default null,
  p_menu_name text default null,
  p_alternate_menus jsonb default '[]'::jsonb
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
  mn record;
  m jsonb;
  it jsonb;
  mpos int;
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
  -- Alternate menus: at most 7, each an object with 1 to 8 meals.
  if p_alternate_menus is null or jsonb_typeof(p_alternate_menus) <> 'array' or jsonb_array_length(p_alternate_menus) > 7 then
    raise exception 'invalid_input';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_alternate_menus) as a(value)
    where jsonb_typeof(a.value) <> 'object'
       or (case when jsonb_typeof(a.value -> 'meals') = 'array' then jsonb_array_length(a.value -> 'meals') else 0 end) not between 1 and 8
  ) then
    raise exception 'invalid_input';
  end if;
  -- The template must be one of the same account's templates.
  if p_template_id is not null and not exists (
    select 1 from public.meal_plan_templates t where t.id = p_template_id and t.account_id = c.account_id
  ) then
    raise exception 'not_found';
  end if;

  update public.nutrition_plans set ended_at = now() where client_id = c.id and ended_at is null;
  insert into public.nutrition_plans (account_id, client_id, kcal_target, protein_target_g, carbs_target_g, fat_target_g, created_by, template_id, menu_name)
  values (
    c.account_id, c.id, p_kcal_target, p_protein_g, p_carbs_g, p_fat_g, auth.uid(), p_template_id,
    coalesce(nullif(btrim(p_menu_name), ''), 'Main menu')
  )
  returning id into v_plan;

  insert into public.nutrition_menus (account_id, plan_id, position, name, kcal_target, protein_target_g, carbs_target_g, fat_target_g)
  select
    c.account_id, v_plan, a.ord::int, btrim(a.value ->> 'name'), (a.value ->> 'kcal_target')::int,
    (a.value ->> 'protein_g')::numeric, (a.value ->> 'carbs_g')::numeric, (a.value ->> 'fat_g')::numeric
  from jsonb_array_elements(p_alternate_menus) with ordinality as a(value, ord);

  -- Every menu, in order: the main menu (menu_position 0), then the alternate menus (1, 2, ...).
  for mn in
    select 0 as menu_position, p_meals as menu_meals
    union all
    select a.ord::int, a.value -> 'meals'
    from jsonb_array_elements(p_alternate_menus) with ordinality as a(value, ord)
  loop
    mpos := 0;
    for m in select value from jsonb_array_elements(mn.menu_meals) loop
      insert into public.nutrition_meals (account_id, plan_id, menu_position, position, name)
      values (c.account_id, v_plan, mn.menu_position, mpos, btrim(m ->> 'name'))
      returning id into v_meal;
      ipos := 0;
      for it in select value from jsonb_array_elements(coalesce(m -> 'items', '[]'::jsonb)) loop
        insert into public.meal_items (account_id, meal_id, position, food_id, grams, quantity)
        values (c.account_id, v_meal, ipos, (it ->> 'food_id')::uuid, (it ->> 'grams')::numeric, (it ->> 'quantity')::numeric);
        ipos := ipos + 1;
      end loop;
      mpos := mpos + 1;
    end loop;
  end loop;

  return v_plan;
end;
$$;

revoke execute on function public.assign_nutrition_plan(uuid, int, numeric, numeric, numeric, jsonb, uuid, text, jsonb) from public, anon;
grant execute on function public.assign_nutrition_plan(uuid, int, numeric, numeric, numeric, jsonb, uuid, text, jsonb) to authenticated;

commit;
