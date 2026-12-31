-- =====================================================================
-- 20261118120000_privacy_supplements_habits.sql
-- Replaces export_client and delete_client from 20261112100000_privacy.sql so they cover the supplement and habit
-- tables from 20261118110000_supplements_habits.sql. Nothing else changes. The old migration is not edited.
--
-- Added child tables of public.clients (on delete cascade, and removed explicitly by delete_client):
--   supplement_assignments   with their supplement_logs
--   habit_assignments        with their habit_logs
-- The library rows (supplements, habits) belong to the account. delete_client keeps them.
-- export_client adds the item name, dose or timing, the dates and each logged day. No account ids and no notes
-- from the coach's library.
-- Safe to run twice: create or replace, and the grants are idempotent.
-- =====================================================================

begin;

-- A coach of the client's account, or the linked client, gets the client's data as JSON.
-- A missing client and a client the caller may not see give the same answer.
create or replace function public.export_client(p_client_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.clients%rowtype;
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select * into c from public.clients where id = p_client_id;
  if c.id is null or not (public.is_coach_of(c.account_id) or c.user_id = auth.uid()) then
    raise exception 'not_allowed';
  end if;

  insert into public.audit_events (account_id, actor_user_id, action, subject_id)
  values (c.account_id, auth.uid(), 'client_export', c.id);

  select jsonb_build_object(
    'exported_at', now(),
    'client', jsonb_build_object(
      'name', c.name,
      'contact_email', c.contact_email,
      'status', c.status,
      'birth_date', c.birth_date,
      'joined_at', c.joined_at,
      'created_at', c.created_at
    ),
    'assignments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'workout_name', a.workout_name,
        'workout_notes', a.workout_notes,
        'assigned_on', a.assigned_on,
        'exercises', coalesce((
          select jsonb_agg(jsonb_build_object(
            'position', ae.position,
            'exercise_name', ae.exercise_name,
            'muscle_group', ae.muscle_group,
            'equipment', ae.equipment,
            'cue', ae.cue,
            'sets', ae.sets,
            'reps', ae.reps,
            'rest_seconds', ae.rest_seconds,
            'logged_sets', coalesce((
              select jsonb_agg(jsonb_build_object(
                'set_number', s.set_number,
                'reps_done', s.reps_done,
                'weight', s.weight,
                'done', s.done,
                'updated_at', s.updated_at
              ) order by s.set_number)
              from public.set_logs s
              where s.assignment_exercise_id = ae.id
            ), '[]'::jsonb)
          ) order by ae.position)
          from public.assignment_exercises ae
          where ae.assignment_id = a.id
        ), '[]'::jsonb)
      ) order by a.assigned_on, a.created_at)
      from public.assignments a
      where a.client_id = c.id
    ), '[]'::jsonb),
    'check_ins', coalesce((
      select jsonb_agg(jsonb_build_object(
        'week_start', ci.week_start,
        'weight', ci.weight,
        'weight_unit', ci.weight_unit,
        'energy', ci.energy,
        'notes', ci.notes,
        'submitted_at', ci.submitted_at
      ) order by ci.week_start)
      from public.check_ins ci
      where ci.client_id = c.id
    ), '[]'::jsonb),
    'supplement_assignments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', s.name,
        'dose', sa.dose,
        'timing', sa.timing,
        'starts_on', sa.starts_on,
        'ends_on', sa.ends_on,
        'logs', coalesce((
          select jsonb_agg(jsonb_build_object('log_date', l.log_date, 'taken', l.taken) order by l.log_date)
          from public.supplement_logs l
          where l.assignment_id = sa.id
        ), '[]'::jsonb)
      ) order by sa.starts_on, sa.created_at)
      from public.supplement_assignments sa
      join public.supplements s on s.id = sa.supplement_id
      where sa.client_id = c.id
    ), '[]'::jsonb),
    'habit_assignments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', h.name,
        'starts_on', ha.starts_on,
        'ends_on', ha.ends_on,
        'logs', coalesce((
          select jsonb_agg(jsonb_build_object('log_date', l.log_date, 'done', l.done) order by l.log_date)
          from public.habit_logs l
          where l.assignment_id = ha.id
        ), '[]'::jsonb)
      ) order by ha.starts_on, ha.created_at)
      from public.habit_assignments ha
      join public.habits h on h.id = ha.habit_id
      where ha.client_id = c.id
    ), '[]'::jsonb),
    'consent_records', coalesce((
      select jsonb_agg(jsonb_build_object('version', r.version, 'accepted_at', r.accepted_at) order by r.accepted_at)
      from public.consent_records r
      where r.client_id = c.id
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

-- A coach of the client's account deletes the client. p_confirm_name must equal the client's name exactly.
-- The audit row is written first. It holds the action, actor and client id only, so it survives the delete.
-- The client's logs and assignments are removed here, and the cascades from clients would remove them too.
-- The library rows (supplements, habits) stay: they belong to the account.
create or replace function public.delete_client(p_client_id uuid, p_confirm_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.clients%rowtype;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select * into c from public.clients where id = p_client_id;
  if c.id is null or not public.is_coach_of(c.account_id) then
    raise exception 'not_allowed';
  end if;
  if p_confirm_name is distinct from c.name then
    raise exception 'confirm_name_mismatch';
  end if;

  insert into public.audit_events (account_id, actor_user_id, action, subject_id)
  values (c.account_id, auth.uid(), 'client_delete', c.id);

  delete from public.supplement_logs where client_id = c.id;
  delete from public.habit_logs where client_id = c.id;
  delete from public.supplement_assignments where client_id = c.id;
  delete from public.habit_assignments where client_id = c.id;

  delete from public.clients where id = c.id;
end;
$$;

revoke execute on function public.export_client(uuid) from public, anon;
revoke execute on function public.delete_client(uuid, text) from public, anon;
grant execute on function public.export_client(uuid) to authenticated;
grant execute on function public.delete_client(uuid, text) to authenticated;

commit;
