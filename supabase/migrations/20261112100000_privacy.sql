-- =====================================================================
-- 20261112100000_privacy.sql
-- U2 privacy gate: consent records, audit events, client export and client delete.
-- Clients and coaches cannot insert, update or delete consent_records or audit_events directly.
-- Only the RPC functions below write them. audit_events holds no health values: the action,
-- the actor, the subject id and the time only.
--
-- Child tables of public.clients and how they go on delete (checked by tests/rls/privacy.test.ts):
--   assignments            cascade (composite foreign key on client_id, account_id)
--   assignment_exercises   cascade (through assignments)
--   set_logs               cascade (through assignment_exercises)
--   check_ins              cascade (composite foreign key on client_id, account_id)
--   consent_records        cascade (added here)
-- audit_events has no foreign key to clients, so the audit trail survives the delete.
-- Known gap: deleting a client does not delete the client's login. That needs a server-side admin call.
-- =====================================================================

create table public.consent_records (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null references public.clients (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  version text not null check (char_length(version) between 1 and 40),
  accepted_at timestamptz not null default now()
);

create index consent_records_client on public.consent_records (client_id, accepted_at);

alter table public.consent_records enable row level security;

-- Coaches of the account and the client can read. No insert, update or delete policy exists,
-- so those statements are refused. accept_consent() is the only writer.
create policy consent_records_coach_select on public.consent_records for select to authenticated
  using (public.is_coach_of(account_id));
create policy consent_records_client_select on public.consent_records for select to authenticated
  using (user_id = auth.uid());

-- Same grant shape as slice 1: select for anon and authenticated, with RLS deciding the rows.
-- No write grant exists for either role, so writes are refused before RLS runs.
revoke all on public.consent_records from anon, authenticated;
grant select on public.consent_records to anon, authenticated;

create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  actor_user_id uuid references auth.users (id) on delete set null,
  action text not null check (action in ('consent_accept', 'client_export', 'client_delete')),
  subject_id uuid,
  created_at timestamptz not null default now()
);

create index audit_events_account_time on public.audit_events (account_id, created_at);

alter table public.audit_events enable row level security;

create policy audit_events_coach_select on public.audit_events for select to authenticated
  using (public.is_coach_of(account_id));

revoke all on public.audit_events from anon, authenticated;
grant select on public.audit_events to anon, authenticated;

-- The client records consent to the privacy text. The version names the text the client saw.
create or replace function public.accept_consent(p_version text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client_id uuid;
  v_account_id uuid;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  if p_version is null or char_length(btrim(p_version)) not between 1 and 40 then
    raise exception 'invalid_input';
  end if;
  select c.id, c.account_id into v_client_id, v_account_id
  from public.clients c
  where c.user_id = auth.uid() and c.status = 'active'
  limit 1;
  if v_client_id is null then
    raise exception 'not_allowed';
  end if;

  insert into public.consent_records (account_id, client_id, user_id, version)
  values (v_account_id, v_client_id, auth.uid(), btrim(p_version))
  returning id into v_id;

  insert into public.audit_events (account_id, actor_user_id, action, subject_id)
  values (v_account_id, auth.uid(), 'consent_accept', v_client_id);

  return v_id;
end;
$$;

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

  delete from public.clients where id = c.id;
end;
$$;

revoke execute on function public.accept_consent(text) from public, anon;
revoke execute on function public.export_client(uuid) from public, anon;
revoke execute on function public.delete_client(uuid, text) from public, anon;
grant execute on function public.accept_consent(text) to authenticated;
grant execute on function public.export_client(uuid) to authenticated;
grant execute on function public.delete_client(uuid, text) to authenticated;
