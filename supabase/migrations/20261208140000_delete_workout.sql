-- =====================================================================
-- 20261208140000_delete_workout.sql
-- A single workout can be deleted from the Workouts tab. Its rows (workout_exercises) go with it. Workouts already given
-- to clients are copies in assignments, so they stay. Only the coach of the account can delete, through this function
-- (the workout tables have no delete policy for the app).
-- Safe to run twice.
-- =====================================================================

begin;

create or replace function public.delete_workout(p_account_id uuid, p_workout_id uuid)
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

  delete from public.workouts
  where id = p_workout_id and account_id = p_account_id;
  if not found then
    raise exception 'not_found';
  end if;
end;
$$;

revoke execute on function public.delete_workout(uuid, uuid) from public, anon;
grant execute on function public.delete_workout(uuid, uuid) to authenticated;

commit;
