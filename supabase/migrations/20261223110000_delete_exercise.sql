-- =====================================================================
-- 20261223110000_delete_exercise.sql
-- A coach can delete an exercise from their own library, from the Exercises tab. Starter exercises cannot be deleted.
-- An exercise that is still in a workout, a program template, an assigned program or a client's log is kept: the coach
-- removes it from those first. Otherwise the database would clear the link and the history would lose the exercise's name.
-- Only through this function (the exercises table has no delete policy for the app).
-- Safe to run twice.
-- =====================================================================

begin;

create or replace function public.delete_exercise(p_account_id uuid, p_exercise_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  if not public.is_coach_of(p_account_id) then
    raise exception 'not_allowed';
  end if;
  if not exists (
    select 1 from public.exercises where id = p_exercise_id and account_id = p_account_id
  ) then
    raise exception 'not_found';
  end if;
  if exists (select 1 from public.workout_exercises where exercise_id = p_exercise_id)
    or exists (
      select 1 from public.template_exercises
      where exercise_id = p_exercise_id or alternative_exercise_id = p_exercise_id
    )
    or exists (
      select 1 from public.assignment_exercises
      where exercise_id = p_exercise_id or alternative_exercise_id = p_exercise_id
    )
    or exists (select 1 from public.program_day_exercises where exercise_id = p_exercise_id)
    or exists (select 1 from public.workout_logs where exercise_id = p_exercise_id)
  then
    raise exception 'exercise_in_use';
  end if;

  delete from public.exercises
  where id = p_exercise_id and account_id = p_account_id;
end;
$$;

revoke execute on function public.delete_exercise(uuid, uuid) from public, anon;
grant execute on function public.delete_exercise(uuid, uuid) to authenticated;

commit;
