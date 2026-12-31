-- =====================================================================
-- 20261211110000_client_plan_foods.sql
-- A client can read a coach's own food, and its servings, when that food is in one of the client's nutrition plans.
-- Only foods owned by the same coach account as the plan qualify, so a client never sees another coach's food or a
-- food that is not in their plan. Starter foods were already readable by everyone signed in; nothing changes for them.
-- =====================================================================

drop policy if exists foods_client_plan_read on public.foods;
create policy foods_client_plan_read on public.foods for select to authenticated
  using (exists (
    select 1
    from public.meal_items mi
    join public.nutrition_meals m on m.id = mi.meal_id
    join public.nutrition_plans p on p.id = m.plan_id
    where mi.food_id = foods.id
      and p.client_id = public.my_client_id()
      and foods.owner_account_id = p.account_id
  ));

drop policy if exists food_servings_client_plan_read on public.food_servings;
create policy food_servings_client_plan_read on public.food_servings for select to authenticated
  using (exists (
    select 1
    from public.meal_items mi
    join public.nutrition_meals m on m.id = mi.meal_id
    join public.nutrition_plans p on p.id = m.plan_id
    join public.foods f on f.id = mi.food_id
    where mi.food_id = food_servings.food_id
      and p.client_id = public.my_client_id()
      and f.owner_account_id = p.account_id
  ));
