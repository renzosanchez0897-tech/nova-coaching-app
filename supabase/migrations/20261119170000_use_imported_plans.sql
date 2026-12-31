-- =====================================================================
-- 20261119170000_use_imported_plans.sql
-- "Use as current plan" for an imported program and an imported meal plan. A new file. The older migrations are not
-- edited, and no table changes: the copies use the existing tables and the existing save_workout() and assign_workout().
--
-- use_imported_program(p_program, p_start, p_commit): one workout per program day, named "<program name>, day N" (N counts
--   the days in week and day order from 1), and one assignment per day on p_start + (N - 1) days. The day title and day
--   notes go into the workout notes. Exercises match a library exercise by name (case-insensitive, trimmed): the account's
--   row first, then the starter row. Exercise notes are not copied: the app's workout rows have no notes column.
-- use_imported_meal_plan(p_plan, p_start, p_commit): the nutrition target in force on p_start (the latest starts_on on or
--   before it). The client's active nutrition plan ends on p_start, and a new plan starts on p_start with that target, its
--   meals and its items. Foods match the food library by name (case-insensitive, trimmed). The day type and the notes are
--   not copied: the app's plan rows have no columns for them.
--
-- Both functions check the owner first (is_owner_of), as the import does. Every check runs before any write. When a check
-- fails, the answer lists what blocks the copy and nothing is written. p_commit false is a preview: it writes nothing.
-- Nothing is sent to the client, and no join code is created.
-- =====================================================================

begin;

-- The workout's name: the program's name, then ", day N". At most 80 characters. The program's name is cut to fit,
-- so the day number is never cut.
create or replace function public.imported_workout_name(p_program_name text, p_day int)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(btrim(p_program_name), greatest(1, 80 - char_length(', day ' || p_day::text))) || ', day ' || p_day::text;
$$;

revoke execute on function public.imported_workout_name(text, int) from public, anon;

create or replace function public.use_imported_program(p_program uuid, p_start date, p_commit boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prog public.programs%rowtype;
  v_day record;
  v_ex record;
  v_exercise uuid;
  v_days int := 0;
  v_idx int := 0;
  v_exercises int := 0;
  v_not_copied int := 0;
  v_existing int := 0;
  v_unmatched jsonb := '[]'::jsonb;
  v_problems jsonb := '[]'::jsonb;
  v_rows jsonb;
  v_day_rows int;
  v_workout uuid;
  v_assignment uuid;
  v_items jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select * into v_prog from public.programs p where p.id = p_program;
  if v_prog.id is null or not public.is_owner_of(v_prog.account_id) then
    raise exception 'not_allowed';
  end if;
  if p_start is null or p_commit is null then
    raise exception 'invalid_input';
  end if;

  -- 1. Check every day and every exercise. Nothing is written here.
  for v_day in
    select d.id, d.title, d.notes, d.day_number, w.week_number
    from public.program_days d
    join public.program_weeks w on w.id = d.week_id
    where d.program_id = v_prog.id
    order by w.week_number, d.day_number
  loop
    v_days := v_days + 1;
    select count(*)::int into v_day_rows from public.program_day_exercises e where e.day_id = v_day.id;
    if v_day_rows = 0 then
      v_problems := v_problems || jsonb_build_array(jsonb_build_object('day', v_days, 'reason', 'This day has no exercises.'));
    end if;
    for v_ex in
      select e.exercise_name, e.sets, e.reps, e.rest_seconds, e.notes
      from public.program_day_exercises e
      where e.day_id = v_day.id
      order by e.position
    loop
      v_exercises := v_exercises + 1;
      if v_ex.notes is not null then
        v_not_copied := v_not_copied + 1;
      end if;
      select x.id into v_exercise from public.exercises x
      where lower(btrim(x.name)) = lower(btrim(v_ex.exercise_name))
        and (x.account_id = v_prog.account_id or x.account_id is null)
      order by (x.account_id is null)
      limit 1;
      if v_exercise is null then
        v_unmatched := v_unmatched || jsonb_build_array(v_ex.exercise_name);
      end if;
      if v_ex.sets is null or v_ex.sets not between 1 and 10 then
        v_problems := v_problems || jsonb_build_array(jsonb_build_object('day', v_days, 'exercise', v_ex.exercise_name,
          'reason', 'The app allows 1 to 10 sets.'));
      end if;
      if v_ex.reps is null or char_length(btrim(v_ex.reps)) not between 1 and 20 then
        v_problems := v_problems || jsonb_build_array(jsonb_build_object('day', v_days, 'exercise', v_ex.exercise_name,
          'reason', 'Reps are needed, up to 20 characters.'));
      end if;
      if v_ex.rest_seconds is not null and v_ex.rest_seconds not between 0 and 600 then
        v_problems := v_problems || jsonb_build_array(jsonb_build_object('day', v_days, 'exercise', v_ex.exercise_name,
          'reason', 'Rest must be 0 to 600 seconds.'));
      end if;
    end loop;
  end loop;

  if v_days = 0 then
    return jsonb_build_object('ok', false, 'committed', false, 'reason', 'no_days',
      'message', 'This program has no days to copy.');
  end if;

  select count(*)::int into v_existing from public.workouts w
  where w.account_id = v_prog.account_id and w.name = public.imported_workout_name(v_prog.name, 1);

  if jsonb_array_length(v_unmatched) > 0 or jsonb_array_length(v_problems) > 0 then
    return jsonb_build_object(
      'ok', false, 'committed', false, 'reason', 'not_copyable',
      'message', 'Some exercises cannot be copied. Nothing was written.',
      'unmatched_exercises', (select coalesce(jsonb_agg(distinct n), '[]'::jsonb) from jsonb_array_elements_text(v_unmatched) n),
      'problems', v_problems
    );
  end if;

  if not p_commit then
    return jsonb_build_object(
      'ok', true, 'committed', false,
      'workouts', v_days, 'assignments', v_days, 'exercises', v_exercises,
      'first_date', p_start, 'last_date', p_start + (v_days - 1),
      'existing_copies', v_existing, 'notes_not_copied', v_not_copied
    );
  end if;

  -- 2. Write: one workout per day, then one assignment per day on its date.
  for v_day in
    select d.id, d.title, d.notes, d.day_number, w.week_number
    from public.program_days d
    join public.program_weeks w on w.id = d.week_id
    where d.program_id = v_prog.id
    order by w.week_number, d.day_number
  loop
    v_idx := v_idx + 1;
    v_rows := '[]'::jsonb;
    for v_ex in
      select e.exercise_name, e.sets, e.reps, e.rest_seconds
      from public.program_day_exercises e
      where e.day_id = v_day.id
      order by e.position
    loop
      select x.id into v_exercise from public.exercises x
      where lower(btrim(x.name)) = lower(btrim(v_ex.exercise_name))
        and (x.account_id = v_prog.account_id or x.account_id is null)
      order by (x.account_id is null)
      limit 1;
      v_rows := v_rows || jsonb_build_array(jsonb_build_object(
        'exercise_id', v_exercise,
        'sets', v_ex.sets,
        'reps', btrim(v_ex.reps),
        'rest_seconds', coalesce(v_ex.rest_seconds, 90)
      ));
    end loop;

    v_workout := public.save_workout(
      v_prog.account_id,
      null,
      public.imported_workout_name(v_prog.name, v_idx),
      left(nullif(btrim(concat_ws(' · ', v_day.title, v_day.notes)), ''), 1000),
      v_rows
    );
    v_assignment := public.assign_workout(v_prog.client_id, v_workout, p_start + (v_idx - 1));
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'day', v_idx,
      'name', public.imported_workout_name(v_prog.name, v_idx),
      'workout_id', v_workout,
      'assignment_id', v_assignment,
      'assigned_on', p_start + (v_idx - 1)
    ));
  end loop;

  return jsonb_build_object(
    'ok', true, 'committed', true,
    'workouts', v_idx, 'assignments', v_idx,
    'items', v_items, 'notes_not_copied', v_not_copied
  );
end;
$$;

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
  v_food uuid;
  v_meal_id uuid;
  v_new uuid;
  v_ended uuid;
  v_meals int := 0;
  v_items int := 0;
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
      select f.id into v_food from public.foods f
      where lower(btrim(f.name)) = lower(btrim(v_item.food_name))
      order by (f.name = btrim(v_item.food_name)) desc
      limit 1;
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
      'meals', v_meals, 'items', v_items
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
      select f.id into v_food from public.foods f
      where lower(btrim(f.name)) = lower(btrim(v_item.food_name))
      order by (f.name = btrim(v_item.food_name)) desc
      limit 1;
      insert into public.meal_items (account_id, meal_id, position, food_id, grams)
      values (v_plan.account_id, v_meal_id, v_item.position, v_food, v_item.grams);
    end loop;
  end loop;

  return jsonb_build_object(
    'ok', true, 'committed', true,
    'plan_id', v_new, 'ended_plan_id', v_ended,
    'meals', v_meals, 'items', v_items,
    'target', jsonb_build_object('kcal', v_kcal, 'protein_g', v_protein, 'carbs_g', v_carbs, 'fat_g', v_fat,
      'starts_on', v_target_start)
  );
end;
$$;

revoke execute on function public.use_imported_program(uuid, date, boolean) from public, anon;
revoke execute on function public.use_imported_meal_plan(uuid, date, boolean) from public, anon;
grant execute on function public.use_imported_program(uuid, date, boolean) to authenticated;
grant execute on function public.use_imported_meal_plan(uuid, date, boolean) to authenticated;

commit;
