-- =====================================================================
-- 20261119180000_food_aliases.sql
-- Food aliases: an account's own names for library foods. A meal item keeps the name it was imported with, and the
-- imported history rows stay read-only: their food_id is not changed. A name with no exact library match is looked up
-- here, by the alias. A new file. The older migrations are not edited. No rows are inserted here: aliases are data.
--
-- A. food_aliases: (account, alias) -> food. The alias is the imported name, trimmed, inner spaces made one, lower case.
--    The owner of the account can insert and delete. The account's coaches can read. Clients, other accounts and anon
--    get nothing.
-- B. Food resolution, in this order: an exact library name (case-insensitive, trimmed); then the account's alias for
--    that name; then no match. Used by "Use as current plan" (use_imported_meal_plan, replaced here) and by the importer.
--
-- Safe to run twice.
-- =====================================================================

begin;

create table if not exists public.food_aliases (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  alias text not null check (
    char_length(alias) between 1 and 120
    and alias = lower(btrim(regexp_replace(alias, '\s+', ' ', 'g')))
  ),
  food_id uuid not null references public.foods (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (account_id, alias)
);

alter table public.food_aliases enable row level security;

drop policy if exists food_aliases_coach_select on public.food_aliases;
create policy food_aliases_coach_select on public.food_aliases for select to authenticated
  using (public.is_coach_of(account_id));

drop policy if exists food_aliases_owner_insert on public.food_aliases;
create policy food_aliases_owner_insert on public.food_aliases for insert to authenticated
  with check (public.is_owner_of(account_id) and created_by = auth.uid());

drop policy if exists food_aliases_owner_delete on public.food_aliases;
create policy food_aliases_owner_delete on public.food_aliases for delete to authenticated
  using (public.is_owner_of(account_id));

-- No update policy: an alias is replaced by deleting it and inserting another. No client policy exists.
revoke all on public.food_aliases from anon, authenticated;
grant select, insert, delete on public.food_aliases to authenticated;

-- The match key: trimmed, inner spaces made one, lower case. The same rule as the importer's (matching.ts).
create or replace function public.match_key(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(regexp_replace(btrim(p_text), '\s+', ' ', 'g'));
$$;

-- The library food whose name has the same match key, if any. Foods are shared, so there is no account filter.
create or replace function public.food_exact_match(p_name text)
returns uuid
language sql
stable
set search_path = ''
as $$
  select f.id
  from public.foods f
  where public.match_key(f.name) = public.match_key(p_name)
  order by (f.name = btrim(p_name)) desc
  limit 1;
$$;

-- The food the account aliased to this name, if any.
create or replace function public.food_alias_match(p_account uuid, p_name text)
returns uuid
language sql
stable
set search_path = ''
as $$
  select a.food_id
  from public.food_aliases a
  where a.account_id = p_account and a.alias = public.match_key(p_name)
  limit 1;
$$;

revoke execute on function public.match_key(text) from public, anon, authenticated;
revoke execute on function public.food_exact_match(text) from public, anon, authenticated;
revoke execute on function public.food_alias_match(uuid, text) from public, anon, authenticated;

-- use_imported_meal_plan, with food resolution by exact name, then by the account's alias. Everything else is the
-- function of 20261119170000, unchanged. The preview also says how many items matched by alias.
create or replace function public.use_imported_meal_plan(p_plan uuid, p_start date, p_commit boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan public.meal_plans%rowtype;
  v_kcal int;
  v_protein numeric;
  v_carbs numeric;
  v_fat numeric;
  v_target_start date;
  v_current public.nutrition_plans%rowtype;
  v_has_current boolean := false;
  v_meal record;
  v_item record;
  v_exact uuid;
  v_food uuid;
  v_meal_id uuid;
  v_new uuid;
  v_ended uuid;
  v_meals int := 0;
  v_items int := 0;
  v_by_alias int := 0;
  v_unmatched jsonb := '[]'::jsonb;
  v_counted jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select * into v_plan from public.meal_plans mp where mp.id = p_plan;
  if v_plan.id is null or not public.is_owner_of(v_plan.account_id) then
    raise exception 'not_allowed';
  end if;
  if p_start is null or p_commit is null then
    raise exception 'invalid_input';
  end if;

  -- The target in force on the start date.
  select t.kcal, t.protein_g, t.carbs_g, t.fat_g, t.starts_on
  into v_kcal, v_protein, v_carbs, v_fat, v_target_start
  from public.nutrition_targets t
  where t.client_id = v_plan.client_id and t.starts_on <= p_start
  order by t.starts_on desc
  limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'committed', false, 'reason', 'no_target',
      'message', 'There is no nutrition target on or before this start date. Add a target for this client first.');
  end if;
  if v_kcal not between 500 and 10000 or v_protein not between 0 and 1000 or v_carbs not between 0 and 1500
     or v_fat not between 0 and 600 then
    return jsonb_build_object('ok', false, 'committed', false, 'reason', 'target_out_of_range',
      'message', 'The target is outside the range the app allows (500 to 10000 kcal). Nothing was written.');
  end if;

  -- The client's current active plan, if any. It must not have started after the new start date.
  select * into v_current from public.nutrition_plans np
  where np.client_id = v_plan.client_id and np.ended_at is null;
  v_has_current := found;
  if v_has_current and v_current.assigned_at::date > p_start then
    return jsonb_build_object('ok', false, 'committed', false, 'reason', 'start_before_current_plan',
      'message', 'The current plan started after this start date. Choose a later date.');
  end if;

  -- Check every meal item. Nothing is written here.
  for v_meal in
    select m.id, m.name, m.position from public.meal_plan_meals m
    where m.plan_id = v_plan.id
    order by m.position
  loop
    v_meals := v_meals + 1;
    for v_item in
      select i.food_name, i.grams, i.count_unit, i.count, i.position from public.meal_plan_items i
      where i.meal_id = v_meal.id
      order by i.position
    loop
      v_items := v_items + 1;
      if v_item.grams is null then
        v_counted := v_counted || jsonb_build_array(v_item.food_name);
      end if;
      v_exact := public.food_exact_match(v_item.food_name);
      v_food := coalesce(v_exact, public.food_alias_match(v_plan.account_id, v_item.food_name));
      if v_exact is null and v_food is not null then
        v_by_alias := v_by_alias + 1;
      end if;
      if v_food is null then
        v_unmatched := v_unmatched || jsonb_build_array(v_item.food_name);
      end if;
    end loop;
  end loop;

  if jsonb_array_length(v_unmatched) > 0 or jsonb_array_length(v_counted) > 0 then
    return jsonb_build_object(
      'ok', false, 'committed', false, 'reason', 'not_copyable',
      'message', 'Some foods cannot be copied. Nothing was written.',
      'unmatched_foods', (select coalesce(jsonb_agg(distinct n), '[]'::jsonb) from jsonb_array_elements_text(v_unmatched) n),
      'count_items', (select coalesce(jsonb_agg(distinct n), '[]'::jsonb) from jsonb_array_elements_text(v_counted) n)
    );
  end if;

  if not p_commit then
    return jsonb_build_object(
      'ok', true, 'committed', false,
      'start', p_start,
      'target', jsonb_build_object('kcal', v_kcal, 'protein_g', v_protein, 'carbs_g', v_carbs, 'fat_g', v_fat,
        'starts_on', v_target_start),
      'current_plan', case when v_has_current then jsonb_build_object('kcal_target', v_current.kcal_target,
        'assigned_on', v_current.assigned_at::date) else null end,
      'meals', v_meals, 'items', v_items, 'foods_by_alias', v_by_alias
    );
  end if;

  -- Write. The client's active plan ends on the start date; the new plan starts on it.
  update public.nutrition_plans np set ended_at = p_start::timestamptz
  where np.client_id = v_plan.client_id and np.ended_at is null
  returning np.id into v_ended;

  insert into public.nutrition_plans (account_id, client_id, kcal_target, protein_target_g, carbs_target_g, fat_target_g,
    created_by, assigned_at)
  values (v_plan.account_id, v_plan.client_id, v_kcal, v_protein, v_carbs, v_fat, auth.uid(), p_start::timestamptz)
  returning id into v_new;

  for v_meal in
    select m.id, m.name, m.position from public.meal_plan_meals m
    where m.plan_id = v_plan.id
    order by m.position
  loop
    insert into public.nutrition_meals (account_id, plan_id, position, name)
    values (v_plan.account_id, v_new, v_meal.position, btrim(v_meal.name))
    returning id into v_meal_id;
    for v_item in
      select i.food_name, i.grams, i.position from public.meal_plan_items i
      where i.meal_id = v_meal.id
      order by i.position
    loop
      v_food := coalesce(public.food_exact_match(v_item.food_name), public.food_alias_match(v_plan.account_id, v_item.food_name));
      insert into public.meal_items (account_id, meal_id, position, food_id, grams)
      values (v_plan.account_id, v_meal_id, v_item.position, v_food, v_item.grams);
    end loop;
  end loop;

  return jsonb_build_object(
    'ok', true, 'committed', true,
    'plan_id', v_new, 'ended_plan_id', v_ended,
    'meals', v_meals, 'items', v_items, 'foods_by_alias', v_by_alias,
    'target', jsonb_build_object('kcal', v_kcal, 'protein_g', v_protein, 'carbs_g', v_carbs, 'fat_g', v_fat,
      'starts_on', v_target_start)
  );
end;
$$;

revoke execute on function public.use_imported_meal_plan(uuid, date, boolean) from public, anon;
grant execute on function public.use_imported_meal_plan(uuid, date, boolean) to authenticated;

commit;
