-- =====================================================================
-- 20261211120000_meal_item_quantity.sql
-- A food in a client's plan can be a count ("Qty") instead of grams. A coach's own food may have no gram weight,
-- for example 1 serving of whole egg; copying a meal plan template keeps it as 1 Qty instead of refusing it.
-- Each item holds grams or a quantity, never both. A quantity counts the food's own serving, so its nutrition is
-- the food's values (per serving) times quantity / serving_amount.
-- =====================================================================

alter table public.meal_items alter column grams drop not null;

alter table public.meal_items
  add column quantity numeric(7, 2) check (quantity > 0 and quantity <= 1000);

alter table public.meal_items
  add constraint meal_items_grams_or_quantity check ((grams is null) <> (quantity is null));

-- A coach replaces the client's active plan. Meals is a list of {name, items: [{food_id, grams} or {food_id, quantity}]}.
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
      insert into public.meal_items (account_id, meal_id, position, food_id, grams, quantity)
      values (c.account_id, v_meal, ipos, (it ->> 'food_id')::uuid, (it ->> 'grams')::numeric, (it ->> 'quantity')::numeric);
      ipos := ipos + 1;
    end loop;
    mpos := mpos + 1;
  end loop;

  return v_plan;
end;
$$;
