-- =====================================================================
-- 20261201100000_forms_daily_log_check_in.sql
-- Phase 10, step 2. The Daily log and the Weekly check-in become forms of the forms engine. The coach assigns either
-- kind to any client, and each kind shows on its own client page (Daily log, Check-in).
--
-- 1. Question types: the forms engine accepts the new field types. submit_form learns them in a later step, so the
--    builder keeps offering only the types it can save until then.
-- 2. Each account gets a default Weekly check-in form and a default Daily log form (forms.system_key).
-- 3. Submissions remember where a row came from (legacy_source, legacy_id) and carry the check-in review, so the rows of
--    check_ins and daily_logs are copied without loss. Both old tables are kept. A later migration drops them, after the
--    app reads the new rows and the owner approves it.
-- Writes: the functions below only. No direct write grant for the client or the coach.
-- =====================================================================

-- 1. Question types and settings.
alter table public.form_questions add column if not exists config jsonb not null default '{}'::jsonb;
alter table public.form_questions drop constraint if exists form_questions_config_object;
alter table public.form_questions add constraint form_questions_config_object check (jsonb_typeof(config) = 'object');

alter table public.form_questions drop constraint if exists form_questions_type_check;
alter table public.form_questions add constraint form_questions_type_check check (type in (
  'number', 'rating', 'short_text', 'long_text', 'single_choice', 'multiple_choice', 'date',
  'text', 'scale', 'star_rating', 'opinion', 'number_pair', 'number_note', 'yes_no', 'photo', 'video'
));

-- 2. Forms: the default kinds, and the review of a submission.
alter table public.forms add column if not exists system_key text
  check (system_key in ('weekly_check_in', 'daily_log'));
create unique index if not exists forms_one_system_key on public.forms (account_id, system_key)
  where system_key is not null;

alter table public.form_submissions add column if not exists legacy_source text
  check (legacy_source in ('check_ins', 'daily_logs'));
alter table public.form_submissions add column if not exists legacy_id uuid;
alter table public.form_submissions add column if not exists updated_at timestamptz not null default now();
alter table public.form_submissions add column if not exists reviewed_at timestamptz;
alter table public.form_submissions add column if not exists reviewed_by uuid references auth.users (id) on delete set null;
alter table public.form_submissions drop constraint if exists form_submissions_review_pair;
alter table public.form_submissions add constraint form_submissions_review_pair
  check ((reviewed_at is null) = (reviewed_by is null));
create unique index if not exists form_submissions_legacy on public.form_submissions (legacy_source, legacy_id)
  where legacy_id is not null;

-- 3. The default forms of one account. Idempotent: an account that has them gets nothing new.
create or replace function public.ensure_default_forms(p_account_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_weight_unit text;
  v_weight_min numeric;
  v_weight_max numeric;
  v_form_id uuid;
begin
  select a.weight_unit into v_weight_unit from public.accounts a where a.id = p_account_id;
  if v_weight_unit is null then
    raise exception 'not_found';
  end if;
  v_weight_min := case when v_weight_unit = 'kg' then 20 else 45 end;
  v_weight_max := case when v_weight_unit = 'kg' then 500 else 1100 end;

  if not exists (select 1 from public.forms f where f.account_id = p_account_id and f.system_key = 'weekly_check_in') then
    insert into public.forms (account_id, type, title, description, system_key)
    values (p_account_id, 'check_in', 'Weekly check-in', 'Your weight, energy and notes for the week.', 'weekly_check_in')
    returning id into v_form_id;
    insert into public.form_questions (account_id, form_id, position, type, label, required, unit, min_value, max_value)
    values
      (p_account_id, v_form_id, 0, 'number', 'Weight', true, v_weight_unit, v_weight_min, v_weight_max),
      (p_account_id, v_form_id, 1, 'rating', 'Energy', true, null, 1, 5),
      (p_account_id, v_form_id, 2, 'long_text', 'Notes', false, null, null, null);
  end if;

  if not exists (select 1 from public.forms f where f.account_id = p_account_id and f.system_key = 'daily_log') then
    insert into public.forms (account_id, type, title, description, system_key)
    values (p_account_id, 'daily_habits', 'Daily log', 'Your weight, sleep, energy, mood and notes for the day.', 'daily_log')
    returning id into v_form_id;
    insert into public.form_questions (account_id, form_id, position, type, label, required, unit, min_value, max_value)
    values
      (p_account_id, v_form_id, 0, 'number', 'Weight', false, 'kg', 20, 500),
      (p_account_id, v_form_id, 1, 'number', 'Sleep', false, 'hours', 0, 24),
      (p_account_id, v_form_id, 2, 'rating', 'Energy', false, null, 1, 10),
      (p_account_id, v_form_id, 3, 'rating', 'Mood', false, null, 1, 10),
      (p_account_id, v_form_id, 4, 'long_text', 'Notes', false, null, null, null);
  end if;
end;
$$;

-- 4. Copy the old rows. Running it again copies nothing twice (the legacy id is unique).
create or replace function public.copy_legacy_rows_to_forms()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- check_ins -> the default weekly check-in form.
  insert into public.form_submissions
    (account_id, client_id, form_id, for_date, submitted_at, updated_at, reviewed_at, reviewed_by, legacy_source, legacy_id)
  select c.account_id, c.client_id, f.id, c.week_start, c.submitted_at, c.updated_at, c.reviewed_at, c.reviewed_by,
         'check_ins', c.id
    from public.check_ins c
    join public.forms f on f.account_id = c.account_id and f.system_key = 'weekly_check_in'
  on conflict do nothing;

  insert into public.form_answers (account_id, submission_id, question_id, question_label, value_number, value_json)
  select s.account_id, s.id, q.id, q.label, c.weight, jsonb_build_object('unit', c.weight_unit)
    from public.form_submissions s
    join public.check_ins c on c.id = s.legacy_id and s.legacy_source = 'check_ins'
    join public.form_questions q on q.form_id = s.form_id and q.position = 0
  on conflict (submission_id, question_id) do nothing;

  insert into public.form_answers (account_id, submission_id, question_id, question_label, value_number)
  select s.account_id, s.id, q.id, q.label, c.energy
    from public.form_submissions s
    join public.check_ins c on c.id = s.legacy_id and s.legacy_source = 'check_ins'
    join public.form_questions q on q.form_id = s.form_id and q.position = 1
  on conflict (submission_id, question_id) do nothing;

  insert into public.form_answers (account_id, submission_id, question_id, question_label, value_text)
  select s.account_id, s.id, q.id, q.label, c.notes
    from public.form_submissions s
    join public.check_ins c on c.id = s.legacy_id and s.legacy_source = 'check_ins'
    join public.form_questions q on q.form_id = s.form_id and q.position = 2
   where c.notes is not null
  on conflict (submission_id, question_id) do nothing;

  -- daily_logs -> the default daily log form. Each answer is copied only when the old row has one.
  insert into public.form_submissions
    (account_id, client_id, form_id, for_date, submitted_at, updated_at, legacy_source, legacy_id)
  select d.account_id, d.client_id, f.id, d.log_date, d.updated_at, d.updated_at, 'daily_logs', d.id
    from public.daily_logs d
    join public.forms f on f.account_id = d.account_id and f.system_key = 'daily_log'
  on conflict do nothing;

  insert into public.form_answers (account_id, submission_id, question_id, question_label, value_number, value_json)
  select s.account_id, s.id, q.id, q.label, d.weight_kg, jsonb_build_object('unit', 'kg')
    from public.form_submissions s
    join public.daily_logs d on d.id = s.legacy_id and s.legacy_source = 'daily_logs'
    join public.form_questions q on q.form_id = s.form_id and q.position = 0
   where d.weight_kg is not null
  on conflict (submission_id, question_id) do nothing;

  insert into public.form_answers (account_id, submission_id, question_id, question_label, value_number)
  select s.account_id, s.id, q.id, q.label, d.sleep_hours
    from public.form_submissions s
    join public.daily_logs d on d.id = s.legacy_id and s.legacy_source = 'daily_logs'
    join public.form_questions q on q.form_id = s.form_id and q.position = 1
   where d.sleep_hours is not null
  on conflict (submission_id, question_id) do nothing;

  insert into public.form_answers (account_id, submission_id, question_id, question_label, value_number)
  select s.account_id, s.id, q.id, q.label, d.energy
    from public.form_submissions s
    join public.daily_logs d on d.id = s.legacy_id and s.legacy_source = 'daily_logs'
    join public.form_questions q on q.form_id = s.form_id and q.position = 2
   where d.energy is not null
  on conflict (submission_id, question_id) do nothing;

  insert into public.form_answers (account_id, submission_id, question_id, question_label, value_number)
  select s.account_id, s.id, q.id, q.label, d.mood
    from public.form_submissions s
    join public.daily_logs d on d.id = s.legacy_id and s.legacy_source = 'daily_logs'
    join public.form_questions q on q.form_id = s.form_id and q.position = 3
   where d.mood is not null
  on conflict (submission_id, question_id) do nothing;

  insert into public.form_answers (account_id, submission_id, question_id, question_label, value_text)
  select s.account_id, s.id, q.id, q.label, d.notes
    from public.form_submissions s
    join public.daily_logs d on d.id = s.legacy_id and s.legacy_source = 'daily_logs'
    join public.form_questions q on q.form_id = s.form_id and q.position = 4
   where d.notes is not null
  on conflict (submission_id, question_id) do nothing;
end;
$$;

-- Only the migration and the tests run these. The app gets them in a later step, with a coach check.
revoke execute on function public.ensure_default_forms(uuid) from public, anon, authenticated;
revoke execute on function public.copy_legacy_rows_to_forms() from public, anon, authenticated;

-- Every existing account gets its defaults, then the old rows are copied in.
do $$
declare
  a record;
begin
  for a in select id from public.accounts loop
    perform public.ensure_default_forms(a.id);
  end loop;
end;
$$;

select public.copy_legacy_rows_to_forms();
