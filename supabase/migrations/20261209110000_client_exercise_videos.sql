-- =====================================================================
-- 20261209110000_client_exercise_videos.sql
-- A client can read the exercises in their own workouts. The starter exercises were already readable by every signed-in
-- user; an exercise the coach added to the account's own library was not, so its video did not reach the client.
-- Only the exercise's name, video and thumbnail are opened up, through the workout the client is assigned.
-- Safe to run twice.
-- =====================================================================

begin;

drop policy if exists exercises_client_assigned_select on public.exercises;
create policy exercises_client_assigned_select on public.exercises for select to authenticated
  using (
    exists (
      select 1 from public.assignment_exercises ae
      where ae.exercise_id = exercises.id and ae.client_id = public.my_client_id()
    )
  );

commit;
