-- =====================================================================
-- 20261119120000_import_apply.sql
-- Build step 3: the import's writer and its rollback. A new file. 20261119100000_import_schema.sql and
-- 20261119110000_import_history.sql are not edited.
--
-- import_apply() writes one parsed batch in one transaction. The TypeScript importer (app/src/lib/import) checks every
-- row first and sends only the rows that passed. This function matches each row again, so it cannot make a duplicate:
-- first on import_source + external_id, then (clients) on email, then (library rows) on name. It refuses the whole
-- batch on any mismatch, so a half-written import is not possible.
--
-- Under 18: a client under 18 is refused, unless its external_id is in p_allow_under18 (the coach's per-batch list,
-- empty by default). An allowed one is logged with the words "under-18 override" and no name and no date of birth.
--
-- It is the only code that sets app.import_batch, and it sets it to a row's own import_batch_id just before it writes
-- to that row (the read-only guards in 20261119100000 and 20261119110000 check it).
--
-- import_rollback() deletes only the rows this batch logged as 'created'. Rows logged as 'updated' are left alone.
-- It refuses when a later batch that is still in place updated a row this batch created. It keeps a client that still
-- has data outside the import, and a library row that something else still uses.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- Helpers (closed to anon and PUBLIC; called only from the functions below)
-- ---------------------------------------------------------------------

create or replace function public.import_tally(p_counts jsonb, p_table text, p_action text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_set(
    jsonb_set(p_counts, array[p_table], coalesce(p_counts -> p_table, '{}'::jsonb), true),
    array[p_table, p_action],
    to_jsonb(coalesce((p_counts #>> array[p_table, p_action])::int, 0) + 1),
    true
  );
$$;

create or replace function public.import_log(
  p_account uuid,
  p_batch uuid,
  p_table text,
  p_record uuid,
  p_action text,
  p_external text,
  p_message text
)
returns void
language sql
set search_path = ''
as $$
  insert into public.import_batch_rows (account_id, batch_id, table_name, record_id, action, external_id, message)
  values (p_account, p_batch, p_table, p_record, p_action, nullif(p_external, ''), left(p_message, 200));
$$;

revoke execute on function public.import_tally(jsonb, text, text) from public, anon;
revoke execute on function public.import_log(uuid, uuid, text, uuid, text, text, text) from public, anon;

-- ---------------------------------------------------------------------
-- import_apply
-- ---------------------------------------------------------------------

create or replace function public.import_apply(
  p_account uuid,
  p_source text,
  p_file_name text,
  p_payload jsonb,
  p_coach_confirmed boolean,
  p_allow_under18 text[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_source text := btrim(coalesce(p_source, ''));
  v_batch uuid;
  v_counts jsonb := '{}'::jsonb;
  v_exercises_created text[] := '{}';
  v_item jsonb;
  w jsonb;
  d jsonb;
  e jsonb;
  m jsonb;
  f jsonb;
  v_client uuid;
  v_id uuid;
  v_status text;
  v_email text;
  v_n int;
  v_changed int;
  v_ext text;
  v_row text;
  v_prog uuid;
  v_prog_batch uuid;
  v_week uuid;
  v_day uuid;
  v_submission uuid;
  v_exercise uuid;
  v_under boolean;
  v_override boolean;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;
  -- Owner only: a team coach cannot import into the account.
  if not public.is_owner_of(p_account) then
    raise exception 'not_allowed';
  end if;
  if p_coach_confirmed is not true then
    raise exception 'consent_not_confirmed';
  end if;
  if char_length(v_source) not between 1 and 40 or p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'invalid_input';
  end if;

  insert into public.import_batches (account_id, created_by, source, file_name, status, coach_confirmed_at)
  values (p_account, v_uid, v_source, nullif(btrim(coalesce(p_file_name, '')), ''), 'dry_run', now())
  returning id into v_batch;

  -- Clients. Match on source + external id; if none, on email (only a client who has not joined yet).
  for v_item in select value from jsonb_array_elements(coalesce(p_payload -> 'clients', '[]'::jsonb)) loop
    v_ext := v_item ->> 'external_id';
    v_row := 'clients.csv row ' || (v_item ->> 'row');
    v_under := false;
    if v_item ->> 'birth_date' is not null then
      v_under := extract(year from age(current_date, (v_item ->> 'birth_date')::date))::int < 18;
    end if;
    v_override := v_ext = any (coalesce(p_allow_under18, '{}'::text[]));
    if v_under and not v_override then
      raise exception 'under_18_refused';
    end if;
    if v_under then
      v_row := v_row || ', under-18 override';
    end if;
    v_email := lower(nullif(btrim(coalesce(v_item ->> 'email', '')), ''));
    v_id := null;
    -- Matched only by source + external id. The planner reports an email conflict and leaves the row out. This check
    -- is the second line: an email that belongs to another client stops the whole batch, so nothing is written
    -- and no existing client is moved to the new source.
    if v_email is not null and exists (
      select 1 from public.clients c
      where c.account_id = p_account and lower(c.contact_email) = v_email
        and not (c.import_source is not distinct from v_source and c.external_id is not distinct from v_ext)
    ) then
      raise exception 'email_conflict';
    end if;
    select c.id, c.status into v_id, v_status
    from public.clients c
    where c.account_id = p_account and c.import_source = v_source and c.external_id = v_ext;

    if v_id is null then
      insert into public.clients (account_id, name, contact_email, phone, birth_date, sex, start_date, goal, package,
        unit_pref, timezone, needs_dob, status, import_source, external_id, import_batch_id)
      values (p_account, v_item ->> 'name', nullif(btrim(coalesce(v_item ->> 'email', '')), ''), v_item ->> 'phone',
        (v_item ->> 'birth_date')::date, v_item ->> 'sex', (v_item ->> 'start_date')::date, v_item ->> 'goal',
        v_item ->> 'package', coalesce(v_item ->> 'unit_pref', 'kg'), v_item ->> 'timezone',
        coalesce((v_item ->> 'needs_dob')::boolean, false), 'imported', v_source, v_ext, v_batch)
      returning id into v_id;
      v_counts := public.import_tally(v_counts, 'clients', 'created');
      perform public.import_log(p_account, v_batch, 'clients', v_id, 'created', v_ext, v_row);
    else
      update public.clients c
      set name = v_item ->> 'name',
          contact_email = nullif(btrim(coalesce(v_item ->> 'email', '')), ''),
          phone = v_item ->> 'phone',
          birth_date = (v_item ->> 'birth_date')::date,
          sex = v_item ->> 'sex',
          start_date = (v_item ->> 'start_date')::date,
          goal = v_item ->> 'goal',
          package = v_item ->> 'package',
          unit_pref = coalesce(v_item ->> 'unit_pref', 'kg'),
          timezone = v_item ->> 'timezone',
          needs_dob = coalesce((v_item ->> 'needs_dob')::boolean, false),
          import_source = v_source,
          external_id = v_ext,
          import_batch_id = v_batch
      where c.id = v_id
        and (c.name, c.contact_email, c.phone, c.birth_date, c.sex, c.start_date, c.goal, c.package, c.unit_pref,
             c.timezone, c.needs_dob, c.import_source, c.external_id)
            is distinct from
            (v_item ->> 'name', nullif(btrim(coalesce(v_item ->> 'email', '')), ''), v_item ->> 'phone',
             (v_item ->> 'birth_date')::date, v_item ->> 'sex', (v_item ->> 'start_date')::date, v_item ->> 'goal',
             v_item ->> 'package', coalesce(v_item ->> 'unit_pref', 'kg'), v_item ->> 'timezone',
             coalesce((v_item ->> 'needs_dob')::boolean, false), v_source, v_ext);
      get diagnostics v_changed = row_count;
      if v_changed > 0 then
        v_counts := public.import_tally(v_counts, 'clients', 'updated');
        perform public.import_log(p_account, v_batch, 'clients', v_id, 'updated', v_ext, v_row);
      else
        v_counts := public.import_tally(v_counts, 'clients', 'unchanged');
      end if;
    end if;
  end loop;

  -- Exercises: add the names that are not in the library yet. Matched by name, account rows and starter rows alike.
  for v_item in select value from jsonb_array_elements(coalesce(p_payload -> 'exercises', '[]'::jsonb)) loop
    if not exists (
      select 1 from public.exercises x
      where lower(x.name) = lower(v_item ->> 'name') and (x.account_id = p_account or x.account_id is null)
    ) then
      insert into public.exercises (account_id, name, muscle_group, equipment, cue, created_by)
      values (p_account, v_item ->> 'name', v_item ->> 'muscle_group', nullif(v_item ->> 'equipment', ''),
        nullif(v_item ->> 'cue', ''), v_uid)
      returning id into v_id;
      v_exercises_created := array_append(v_exercises_created, v_item ->> 'name');
      v_counts := public.import_tally(v_counts, 'exercises', 'created');
      perform public.import_log(p_account, v_batch, 'exercises', v_id, 'created', null, 'exercises.csv');
    end if;
  end loop;

  -- Supplement library: matched by name. Only the library row, never an assignment.
  for v_item in select value from jsonb_array_elements(coalesce(p_payload -> 'supplements', '[]'::jsonb)) loop
    v_ext := v_item ->> 'external_id';
    v_row := 'supplements.csv row ' || (v_item ->> 'row');
    v_id := null;
    select s.id into v_id from public.supplements s
    where s.account_id = p_account and lower(s.name) = lower(v_item ->> 'name');
    if v_id is null then
      insert into public.supplements (account_id, name, default_dose, notes, created_by)
      values (p_account, v_item ->> 'name', v_item ->> 'default_dose', v_item ->> 'notes', v_uid)
      returning id into v_id;
      v_counts := public.import_tally(v_counts, 'supplements', 'created');
      perform public.import_log(p_account, v_batch, 'supplements', v_id, 'created', v_ext, v_row);
    else
      update public.supplements s
      set default_dose = v_item ->> 'default_dose', notes = v_item ->> 'notes'
      where s.id = v_id and (s.default_dose, s.notes) is distinct from (v_item ->> 'default_dose', v_item ->> 'notes');
      get diagnostics v_changed = row_count;
      if v_changed > 0 then
        v_counts := public.import_tally(v_counts, 'supplements', 'updated');
        perform public.import_log(p_account, v_batch, 'supplements', v_id, 'updated', v_ext, v_row);
      else
        v_counts := public.import_tally(v_counts, 'supplements', 'unchanged');
      end if;
    end if;
  end loop;

  -- Body metrics: one value per client, metric and day.
  for v_item in select value from jsonb_array_elements(coalesce(p_payload -> 'body_metrics', '[]'::jsonb)) loop
    v_ext := v_item ->> 'external_id';
    v_row := 'body_metrics.csv row ' || (v_item ->> 'row');
    select c.id into v_client from public.clients c
      where c.account_id = p_account and c.import_source = v_source and c.external_id = v_item ->> 'client_external_id';
    if v_client is null then
      raise exception 'client_not_found';
    end if;
    v_id := null;
    select b.id into v_id from public.body_metrics b
      where b.client_id = v_client and b.metric = v_item ->> 'metric' and b.measured_on = (v_item ->> 'measured_on')::date;
    if v_id is null then
      insert into public.body_metrics (account_id, client_id, metric, measured_on, original_value, original_unit,
        canonical_value, import_source, external_id, import_batch_id)
      values (p_account, v_client, v_item ->> 'metric', (v_item ->> 'measured_on')::date, (v_item ->> 'original_value')::numeric,
        v_item ->> 'original_unit', (v_item ->> 'canonical_value')::numeric, v_source, v_ext, v_batch)
      returning id into v_id;
      v_counts := public.import_tally(v_counts, 'body_metrics', 'created');
      perform public.import_log(p_account, v_batch, 'body_metrics', v_id, 'created', v_ext, v_row);
    else
      update public.body_metrics b
      set original_value = (v_item ->> 'original_value')::numeric,
          original_unit = v_item ->> 'original_unit',
          canonical_value = (v_item ->> 'canonical_value')::numeric,
          import_source = v_source,
          external_id = v_ext,
          import_batch_id = v_batch
      where b.id = v_id
        and (b.original_value, b.original_unit, b.canonical_value, b.import_source, b.external_id)
            is distinct from ((v_item ->> 'original_value')::numeric, v_item ->> 'original_unit',
              (v_item ->> 'canonical_value')::numeric, v_source, v_ext);
      get diagnostics v_changed = row_count;
      if v_changed > 0 then
        v_counts := public.import_tally(v_counts, 'body_metrics', 'updated');
        perform public.import_log(p_account, v_batch, 'body_metrics', v_id, 'updated', v_ext, v_row);
      else
        v_counts := public.import_tally(v_counts, 'body_metrics', 'unchanged');
      end if;
    end if;
  end loop;

  -- Check-ins (kind check_in) and intakes (kind intake): the submission header.
  for v_item in select value from jsonb_array_elements(coalesce(p_payload -> 'check_ins', '[]'::jsonb)) loop
    v_ext := v_item ->> 'external_id';
    v_row := 'check_ins.csv row ' || (v_item ->> 'row');
    select c.id into v_client from public.clients c
      where c.account_id = p_account and c.import_source = v_source and c.external_id = v_item ->> 'client_external_id';
    if v_client is null then
      raise exception 'client_not_found';
    end if;
    v_id := null;
    select s.id into v_id from public.imported_submissions s
      where s.account_id = p_account and s.import_source = v_source and s.external_id = v_ext and s.kind = 'check_in';
    if v_id is null then
      insert into public.imported_submissions (account_id, client_id, kind, form_id, form_title, submitted_on, submitted_at,
        timeline_visible, import_source, external_id, import_batch_id)
      values (p_account, v_client, 'check_in', nullif(v_item ->> 'form_id', '')::uuid, v_item ->> 'form_title',
        (v_item ->> 'submitted_on')::date, nullif(v_item ->> 'submitted_at', '')::timestamptz, true, v_source, v_ext, v_batch)
      returning id into v_id;
      v_counts := public.import_tally(v_counts, 'imported_submissions', 'created');
      perform public.import_log(p_account, v_batch, 'imported_submissions', v_id, 'created', v_ext, v_row);
    else
      update public.imported_submissions s
      set form_id = nullif(v_item ->> 'form_id', '')::uuid,
          form_title = v_item ->> 'form_title',
          submitted_on = (v_item ->> 'submitted_on')::date,
          submitted_at = nullif(v_item ->> 'submitted_at', '')::timestamptz,
          import_batch_id = v_batch
      where s.id = v_id
        and (s.form_id, s.form_title, s.submitted_on, s.submitted_at)
            is distinct from (nullif(v_item ->> 'form_id', '')::uuid, v_item ->> 'form_title',
              (v_item ->> 'submitted_on')::date, nullif(v_item ->> 'submitted_at', '')::timestamptz);
      get diagnostics v_changed = row_count;
      if v_changed > 0 then
        v_counts := public.import_tally(v_counts, 'imported_submissions', 'updated');
        perform public.import_log(p_account, v_batch, 'imported_submissions', v_id, 'updated', v_ext, v_row);
      else
        v_counts := public.import_tally(v_counts, 'imported_submissions', 'unchanged');
      end if;
    end if;
  end loop;

  for v_item in select value from jsonb_array_elements(coalesce(p_payload -> 'intakes', '[]'::jsonb)) loop
    v_ext := v_item ->> 'external_id';
    v_row := 'intake_answers.csv submission ' || v_ext;
    select c.id into v_client from public.clients c
      where c.account_id = p_account and c.import_source = v_source and c.external_id = v_item ->> 'client_external_id';
    if v_client is null then
      raise exception 'client_not_found';
    end if;
    v_id := null;
    select s.id into v_id from public.imported_submissions s
      where s.account_id = p_account and s.import_source = v_source and s.external_id = v_ext and s.kind = 'intake';
    if v_id is null then
      insert into public.imported_submissions (account_id, client_id, kind, form_id, form_title, submitted_on,
        timeline_visible, import_source, external_id, import_batch_id)
      values (p_account, v_client, 'intake', null, v_item ->> 'form_title', (v_item ->> 'submitted_on')::date, true,
        v_source, v_ext, v_batch)
      returning id into v_id;
      v_counts := public.import_tally(v_counts, 'imported_submissions', 'created');
      perform public.import_log(p_account, v_batch, 'imported_submissions', v_id, 'created', v_ext, v_row);
    else
      update public.imported_submissions s
      set form_title = v_item ->> 'form_title', submitted_on = (v_item ->> 'submitted_on')::date, import_batch_id = v_batch
      where s.id = v_id and (s.form_title, s.submitted_on) is distinct from (v_item ->> 'form_title', (v_item ->> 'submitted_on')::date);
      get diagnostics v_changed = row_count;
      if v_changed > 0 then
        v_counts := public.import_tally(v_counts, 'imported_submissions', 'updated');
        perform public.import_log(p_account, v_batch, 'imported_submissions', v_id, 'updated', v_ext, v_row);
      else
        v_counts := public.import_tally(v_counts, 'imported_submissions', 'unchanged');
      end if;
    end if;
  end loop;

  -- Answers, for check-ins and for intakes. Matched on (submission, position): answers have no external id.
  for v_item in select value from jsonb_array_elements(coalesce(p_payload -> 'check_in_answers', '[]'::jsonb)) loop
    v_row := 'check_in_answers.csv row ' || (v_item ->> 'row');
    select s.id into v_submission from public.imported_submissions s
      where s.account_id = p_account and s.import_source = v_source and s.external_id = v_item ->> 'check_in_external_id'
        and s.kind = 'check_in';
    if v_submission is null then
      raise exception 'submission_not_found';
    end if;
    v_id := null;
    select a.id into v_id from public.imported_submission_answers a
      where a.submission_id = v_submission and a.position = (v_item ->> 'position')::int;
    if v_id is null then
      insert into public.imported_submission_answers (account_id, submission_id, position, question_text, answer_text, answer_number)
      values (p_account, v_submission, (v_item ->> 'position')::int, v_item ->> 'question_text', v_item ->> 'answer_text',
        (v_item ->> 'answer_number')::numeric)
      returning id into v_id;
      v_counts := public.import_tally(v_counts, 'imported_submission_answers', 'created');
      perform public.import_log(p_account, v_batch, 'imported_submission_answers', v_id, 'created', v_item ->> 'external_id', v_row);
    else
      update public.imported_submission_answers a
      set question_text = v_item ->> 'question_text', answer_text = v_item ->> 'answer_text',
          answer_number = (v_item ->> 'answer_number')::numeric
      where a.id = v_id
        and (a.question_text, a.answer_text, a.answer_number)
            is distinct from (v_item ->> 'question_text', v_item ->> 'answer_text', (v_item ->> 'answer_number')::numeric);
      get diagnostics v_changed = row_count;
      if v_changed > 0 then
        v_counts := public.import_tally(v_counts, 'imported_submission_answers', 'updated');
        perform public.import_log(p_account, v_batch, 'imported_submission_answers', v_id, 'updated', v_item ->> 'external_id', v_row);
      else
        v_counts := public.import_tally(v_counts, 'imported_submission_answers', 'unchanged');
      end if;
    end if;
  end loop;

  for v_item in select value from jsonb_array_elements(coalesce(p_payload -> 'intake_answers', '[]'::jsonb)) loop
    v_row := 'intake_answers.csv row ' || (v_item ->> 'row');
    select s.id into v_submission from public.imported_submissions s
      where s.account_id = p_account and s.import_source = v_source and s.external_id = v_item ->> 'submission_external_id'
        and s.kind = 'intake';
    if v_submission is null then
      raise exception 'submission_not_found';
    end if;
    v_id := null;
    select a.id into v_id from public.imported_submission_answers a
      where a.submission_id = v_submission and a.position = (v_item ->> 'position')::int;
    if v_id is null then
      insert into public.imported_submission_answers (account_id, submission_id, position, question_text, answer_text, answer_number)
      values (p_account, v_submission, (v_item ->> 'position')::int, v_item ->> 'question_text', v_item ->> 'answer_text',
        (v_item ->> 'answer_number')::numeric)
      returning id into v_id;
      v_counts := public.import_tally(v_counts, 'imported_submission_answers', 'created');
      perform public.import_log(p_account, v_batch, 'imported_submission_answers', v_id, 'created', v_item ->> 'external_id', v_row);
    else
      update public.imported_submission_answers a
      set question_text = v_item ->> 'question_text', answer_text = v_item ->> 'answer_text',
          answer_number = (v_item ->> 'answer_number')::numeric
      where a.id = v_id
        and (a.question_text, a.answer_text, a.answer_number)
            is distinct from (v_item ->> 'question_text', v_item ->> 'answer_text', (v_item ->> 'answer_number')::numeric);
      get diagnostics v_changed = row_count;
      if v_changed > 0 then
        v_counts := public.import_tally(v_counts, 'imported_submission_answers', 'updated');
        perform public.import_log(p_account, v_batch, 'imported_submission_answers', v_id, 'updated', v_item ->> 'external_id', v_row);
      else
        v_counts := public.import_tally(v_counts, 'imported_submission_answers', 'unchanged');
      end if;
    end if;
  end loop;

  -- Programs (read-only history), with their weeks, days and day exercises.
  for v_item in select value from jsonb_array_elements(coalesce(p_payload -> 'programs', '[]'::jsonb)) loop
    v_ext := v_item ->> 'external_id';
    v_row := 'programs.json program ' || v_ext;
    select c.id into v_client from public.clients c
      where c.account_id = p_account and c.import_source = v_source and c.external_id = v_item ->> 'client_external_id';
    if v_client is null then
      raise exception 'client_not_found';
    end if;
    v_prog := null;
    v_prog_batch := null;
    select p.id, p.import_batch_id into v_prog, v_prog_batch
    from public.programs p
    where p.account_id = p_account and p.import_source = v_source and p.external_id = v_ext;
    if v_prog is null then
      insert into public.programs (account_id, client_id, name, starts_on, ends_on, read_only, import_source, external_id, import_batch_id)
      values (p_account, v_client, v_item ->> 'name', (v_item ->> 'starts_on')::date, (v_item ->> 'ends_on')::date, true,
        v_source, v_ext, v_batch)
      returning id into v_prog;
      v_prog_batch := v_batch;
      v_counts := public.import_tally(v_counts, 'programs', 'created');
      perform public.import_log(p_account, v_batch, 'programs', v_prog, 'created', v_ext, v_row);
    else
      perform set_config('app.import_batch', coalesce(v_prog_batch, v_batch)::text, true);
      update public.programs p
      set name = v_item ->> 'name', starts_on = (v_item ->> 'starts_on')::date, ends_on = (v_item ->> 'ends_on')::date
      where p.id = v_prog and (p.name, p.starts_on, p.ends_on)
            is distinct from (v_item ->> 'name', (v_item ->> 'starts_on')::date, (v_item ->> 'ends_on')::date);
      get diagnostics v_changed = row_count;
      if v_changed > 0 then
        v_counts := public.import_tally(v_counts, 'programs', 'updated');
        perform public.import_log(p_account, v_batch, 'programs', v_prog, 'updated', v_ext, v_row);
      else
        v_counts := public.import_tally(v_counts, 'programs', 'unchanged');
      end if;
    end if;
    perform set_config('app.import_batch', coalesce(v_prog_batch, v_batch)::text, true);

    for w in select value from jsonb_array_elements(coalesce(v_item -> 'weeks', '[]'::jsonb)) loop
      v_week := null;
      select pw.id into v_week from public.program_weeks pw
      where pw.program_id = v_prog and pw.week_number = (w ->> 'week_number')::int;
      if v_week is null then
        insert into public.program_weeks (account_id, program_id, week_number)
        values (p_account, v_prog, (w ->> 'week_number')::int)
        returning id into v_week;
        v_counts := public.import_tally(v_counts, 'program_weeks', 'created');
        perform public.import_log(p_account, v_batch, 'program_weeks', v_week, 'created', v_ext, v_row);
      end if;

      for d in select value from jsonb_array_elements(coalesce(w -> 'days', '[]'::jsonb)) loop
        v_day := null;
        select pd.id into v_day from public.program_days pd
        where pd.week_id = v_week and pd.day_number = (d ->> 'day_number')::int;
        if v_day is null then
          insert into public.program_days (account_id, program_id, week_id, day_number, title, notes)
          values (p_account, v_prog, v_week, (d ->> 'day_number')::int, d ->> 'title', d ->> 'notes')
          returning id into v_day;
          v_counts := public.import_tally(v_counts, 'program_days', 'created');
          perform public.import_log(p_account, v_batch, 'program_days', v_day, 'created', v_ext, v_row);
        else
          update public.program_days pd
          set title = d ->> 'title', notes = d ->> 'notes'
          where pd.id = v_day and (pd.title, pd.notes) is distinct from (d ->> 'title', d ->> 'notes');
          get diagnostics v_changed = row_count;
          if v_changed > 0 then
            v_counts := public.import_tally(v_counts, 'program_days', 'updated');
            perform public.import_log(p_account, v_batch, 'program_days', v_day, 'updated', v_ext, v_row);
          else
            v_counts := public.import_tally(v_counts, 'program_days', 'unchanged');
          end if;
        end if;

        for e in select value from jsonb_array_elements(coalesce(d -> 'exercises', '[]'::jsonb)) loop
          select x.id into v_exercise from public.exercises x
          where lower(x.name) = lower(e ->> 'exercise_name') and (x.account_id = p_account or x.account_id is null)
          order by (x.account_id is null)
          limit 1;
          if v_exercise is null then
            raise exception 'exercise_not_found';
          end if;
          v_id := null;
          select pe.id into v_id from public.program_day_exercises pe
          where pe.day_id = v_day and pe.position = (e ->> 'position')::int;
          if v_id is null then
            insert into public.program_day_exercises (account_id, program_id, day_id, position, exercise_id, exercise_name,
              sets, reps, rest_seconds, notes)
            values (p_account, v_prog, v_day, (e ->> 'position')::int, v_exercise, e ->> 'exercise_name',
              (e ->> 'sets')::int, e ->> 'reps', nullif(e ->> 'rest_seconds', '')::int, e ->> 'notes')
            returning id into v_id;
            v_counts := public.import_tally(v_counts, 'program_day_exercises', 'created');
            perform public.import_log(p_account, v_batch, 'program_day_exercises', v_id, 'created', v_ext, v_row);
          else
            update public.program_day_exercises pe
            set exercise_id = v_exercise, exercise_name = e ->> 'exercise_name', sets = (e ->> 'sets')::int,
                reps = e ->> 'reps', rest_seconds = nullif(e ->> 'rest_seconds', '')::int, notes = e ->> 'notes'
            where pe.id = v_id
              and (pe.exercise_id, pe.exercise_name, pe.sets, pe.reps, pe.rest_seconds, pe.notes)
                  is distinct from (v_exercise, e ->> 'exercise_name', (e ->> 'sets')::int, e ->> 'reps',
                    nullif(e ->> 'rest_seconds', '')::int, e ->> 'notes');
            get diagnostics v_changed = row_count;
            if v_changed > 0 then
              v_counts := public.import_tally(v_counts, 'program_day_exercises', 'updated');
              perform public.import_log(p_account, v_batch, 'program_day_exercises', v_id, 'updated', v_ext, v_row);
            else
              v_counts := public.import_tally(v_counts, 'program_day_exercises', 'unchanged');
            end if;
          end if;
        end loop;
      end loop;
    end loop;
  end loop;

  -- Meal plans (read-only history): the header, then meals, then items. Items match a food by name (food_id may be null).
  for v_item in select value from jsonb_array_elements(coalesce(p_payload -> 'meal_plans', '[]'::jsonb)) loop
    v_ext := v_item ->> 'external_id';
    v_row := 'nutrition_plans.json plan ' || v_ext;
    select c.id into v_client from public.clients c
      where c.account_id = p_account and c.import_source = v_source and c.external_id = v_item ->> 'client_external_id';
    if v_client is null then
      raise exception 'client_not_found';
    end if;
    v_prog := null;
    v_prog_batch := null;
    select mp.id, mp.import_batch_id into v_prog, v_prog_batch
    from public.meal_plans mp
    where mp.account_id = p_account and mp.import_source = v_source and mp.external_id = v_ext;
    if v_prog is null then
      insert into public.meal_plans (account_id, client_id, name, starts_on, ends_on, read_only, import_source, external_id, import_batch_id)
      values (p_account, v_client, v_item ->> 'name', (v_item ->> 'starts_on')::date, null, true, v_source, v_ext, v_batch)
      returning id into v_prog;
      v_prog_batch := v_batch;
      v_counts := public.import_tally(v_counts, 'meal_plans', 'created');
      perform public.import_log(p_account, v_batch, 'meal_plans', v_prog, 'created', v_ext, v_row);
    else
      perform set_config('app.import_batch', coalesce(v_prog_batch, v_batch)::text, true);
      update public.meal_plans mp
      set name = v_item ->> 'name', starts_on = (v_item ->> 'starts_on')::date
      where mp.id = v_prog and (mp.name, mp.starts_on) is distinct from (v_item ->> 'name', (v_item ->> 'starts_on')::date);
      get diagnostics v_changed = row_count;
      if v_changed > 0 then
        v_counts := public.import_tally(v_counts, 'meal_plans', 'updated');
        perform public.import_log(p_account, v_batch, 'meal_plans', v_prog, 'updated', v_ext, v_row);
      else
        v_counts := public.import_tally(v_counts, 'meal_plans', 'unchanged');
      end if;
    end if;
    perform set_config('app.import_batch', coalesce(v_prog_batch, v_batch)::text, true);

    for m in select value from jsonb_array_elements(coalesce(v_item -> 'meals', '[]'::jsonb)) loop
      v_week := null;
      select mm.id into v_week from public.meal_plan_meals mm
      where mm.plan_id = v_prog and mm.position = (m ->> 'position')::int;
      if v_week is null then
        insert into public.meal_plan_meals (account_id, plan_id, position, name)
        values (p_account, v_prog, (m ->> 'position')::int, m ->> 'name')
        returning id into v_week;
        v_counts := public.import_tally(v_counts, 'meal_plan_meals', 'created');
        perform public.import_log(p_account, v_batch, 'meal_plan_meals', v_week, 'created', v_ext, v_row);
      else
        update public.meal_plan_meals mm set name = m ->> 'name'
        where mm.id = v_week and mm.name is distinct from (m ->> 'name');
        get diagnostics v_changed = row_count;
        if v_changed > 0 then
          v_counts := public.import_tally(v_counts, 'meal_plan_meals', 'updated');
          perform public.import_log(p_account, v_batch, 'meal_plan_meals', v_week, 'updated', v_ext, v_row);
        else
          v_counts := public.import_tally(v_counts, 'meal_plan_meals', 'unchanged');
        end if;
      end if;

      for f in select value from jsonb_array_elements(coalesce(m -> 'items', '[]'::jsonb)) loop
        v_id := null;
        select mi.id into v_id from public.meal_plan_items mi
        where mi.meal_id = v_week and mi.position = (f ->> 'position')::int;
        if v_id is null then
          insert into public.meal_plan_items (account_id, plan_id, meal_id, position, food_name, food_id, grams)
          values (p_account, v_prog, v_week, (f ->> 'position')::int, f ->> 'food_name', nullif(f ->> 'food_id', '')::uuid,
            (f ->> 'grams')::numeric)
          returning id into v_id;
          v_counts := public.import_tally(v_counts, 'meal_plan_items', 'created');
          perform public.import_log(p_account, v_batch, 'meal_plan_items', v_id, 'created', v_ext, v_row);
        else
          update public.meal_plan_items mi
          set food_name = f ->> 'food_name', food_id = nullif(f ->> 'food_id', '')::uuid, grams = (f ->> 'grams')::numeric
          where mi.id = v_id
            and (mi.food_name, mi.food_id, mi.grams)
                is distinct from (f ->> 'food_name', nullif(f ->> 'food_id', '')::uuid, (f ->> 'grams')::numeric);
          get diagnostics v_changed = row_count;
          if v_changed > 0 then
            v_counts := public.import_tally(v_counts, 'meal_plan_items', 'updated');
            perform public.import_log(p_account, v_batch, 'meal_plan_items', v_id, 'updated', v_ext, v_row);
          else
            v_counts := public.import_tally(v_counts, 'meal_plan_items', 'unchanged');
          end if;
        end if;
      end loop;
    end loop;
  end loop;

  -- Nutrition logs (read-only history), one row per logged item.
  for v_item in select value from jsonb_array_elements(coalesce(p_payload -> 'nutrition_logs', '[]'::jsonb)) loop
    v_ext := v_item ->> 'external_id';
    v_row := 'nutrition_logs.csv row ' || (v_item ->> 'row');
    select c.id into v_client from public.clients c
      where c.account_id = p_account and c.import_source = v_source and c.external_id = v_item ->> 'client_external_id';
    if v_client is null then
      raise exception 'client_not_found';
    end if;
    v_id := null;
    select nl.id, nl.import_batch_id into v_id, v_prog_batch from public.nutrition_logs nl
    where nl.account_id = p_account and nl.import_source = v_source and nl.external_id = v_ext;
    if v_id is null then
      insert into public.nutrition_logs (account_id, client_id, log_date, meal_name, food_name, food_id, grams, read_only,
        import_source, external_id, import_batch_id)
      values (p_account, v_client, (v_item ->> 'log_date')::date, v_item ->> 'meal_name', v_item ->> 'food_name',
        nullif(v_item ->> 'food_id', '')::uuid, (v_item ->> 'grams')::numeric, true, v_source, v_ext, v_batch)
      returning id into v_id;
      v_counts := public.import_tally(v_counts, 'nutrition_logs', 'created');
      perform public.import_log(p_account, v_batch, 'nutrition_logs', v_id, 'created', v_ext, v_row);
    else
      perform set_config('app.import_batch', coalesce(v_prog_batch, v_batch)::text, true);
      update public.nutrition_logs nl
      set log_date = (v_item ->> 'log_date')::date, meal_name = v_item ->> 'meal_name', food_name = v_item ->> 'food_name',
          food_id = nullif(v_item ->> 'food_id', '')::uuid, grams = (v_item ->> 'grams')::numeric, import_batch_id = v_batch
      where nl.id = v_id
        and (nl.log_date, nl.meal_name, nl.food_name, nl.food_id, nl.grams)
            is distinct from ((v_item ->> 'log_date')::date, v_item ->> 'meal_name', v_item ->> 'food_name',
              nullif(v_item ->> 'food_id', '')::uuid, (v_item ->> 'grams')::numeric);
      get diagnostics v_changed = row_count;
      if v_changed > 0 then
        v_counts := public.import_tally(v_counts, 'nutrition_logs', 'updated');
        perform public.import_log(p_account, v_batch, 'nutrition_logs', v_id, 'updated', v_ext, v_row);
      else
        v_counts := public.import_tally(v_counts, 'nutrition_logs', 'unchanged');
      end if;
    end if;
  end loop;

  -- Workout logs (read-only history), one row per logged set. The exercise matches by name.
  for v_item in select value from jsonb_array_elements(coalesce(p_payload -> 'workout_logs', '[]'::jsonb)) loop
    v_ext := v_item ->> 'external_id';
    v_row := 'workout_logs.csv row ' || (v_item ->> 'row');
    select c.id into v_client from public.clients c
      where c.account_id = p_account and c.import_source = v_source and c.external_id = v_item ->> 'client_external_id';
    if v_client is null then
      raise exception 'client_not_found';
    end if;
    select x.id into v_exercise from public.exercises x
    where lower(x.name) = lower(v_item ->> 'exercise_name') and (x.account_id = p_account or x.account_id is null)
    order by (x.account_id is null)
    limit 1;
    if v_exercise is null then
      raise exception 'exercise_not_found';
    end if;
    v_id := null;
    select wl.id, wl.import_batch_id into v_id, v_prog_batch from public.workout_logs wl
    where wl.account_id = p_account and wl.import_source = v_source and wl.external_id = v_ext;
    if v_id is null then
      insert into public.workout_logs (account_id, client_id, performed_on, exercise_name, exercise_id, set_number, reps_done,
        weight, weight_unit, read_only, import_source, external_id, import_batch_id)
      values (p_account, v_client, (v_item ->> 'performed_on')::date, v_item ->> 'exercise_name', v_exercise,
        (v_item ->> 'set_number')::int, nullif(v_item ->> 'reps_done', '')::int, nullif(v_item ->> 'weight', '')::numeric,
        v_item ->> 'weight_unit', true, v_source, v_ext, v_batch)
      returning id into v_id;
      v_counts := public.import_tally(v_counts, 'workout_logs', 'created');
      perform public.import_log(p_account, v_batch, 'workout_logs', v_id, 'created', v_ext, v_row);
    else
      perform set_config('app.import_batch', coalesce(v_prog_batch, v_batch)::text, true);
      update public.workout_logs wl
      set performed_on = (v_item ->> 'performed_on')::date, exercise_name = v_item ->> 'exercise_name', exercise_id = v_exercise,
          set_number = (v_item ->> 'set_number')::int, reps_done = nullif(v_item ->> 'reps_done', '')::int,
          weight = nullif(v_item ->> 'weight', '')::numeric, weight_unit = v_item ->> 'weight_unit', import_batch_id = v_batch
      where wl.id = v_id
        and (wl.performed_on, wl.exercise_name, wl.exercise_id, wl.set_number, wl.reps_done, wl.weight, wl.weight_unit)
            is distinct from ((v_item ->> 'performed_on')::date, v_item ->> 'exercise_name', v_exercise,
              (v_item ->> 'set_number')::int, nullif(v_item ->> 'reps_done', '')::int, nullif(v_item ->> 'weight', '')::numeric,
              v_item ->> 'weight_unit');
      get diagnostics v_changed = row_count;
      if v_changed > 0 then
        v_counts := public.import_tally(v_counts, 'workout_logs', 'updated');
        perform public.import_log(p_account, v_batch, 'workout_logs', v_id, 'updated', v_ext, v_row);
      else
        v_counts := public.import_tally(v_counts, 'workout_logs', 'unchanged');
      end if;
    end if;
  end loop;

  -- Nutrition targets: one per client and start date.
  for v_item in select value from jsonb_array_elements(coalesce(p_payload -> 'nutrition_targets', '[]'::jsonb)) loop
    v_ext := v_item ->> 'external_id';
    v_row := 'nutrition_plans.json plan ' || v_ext;
    select c.id into v_client from public.clients c
      where c.account_id = p_account and c.import_source = v_source and c.external_id = v_item ->> 'client_external_id';
    if v_client is null then
      raise exception 'client_not_found';
    end if;
    v_id := null;
    select t.id into v_id from public.nutrition_targets t
      where t.account_id = p_account and t.import_source = v_source and t.external_id = v_ext;
    if v_id is null then
      select t.id into v_id from public.nutrition_targets t
        where t.client_id = v_client and t.starts_on = (v_item ->> 'starts_on')::date;
    end if;
    if v_id is null then
      insert into public.nutrition_targets (account_id, client_id, starts_on, kcal, protein_g, carbs_g, fat_g,
        import_source, external_id, import_batch_id)
      values (p_account, v_client, (v_item ->> 'starts_on')::date, (v_item ->> 'kcal')::int, (v_item ->> 'protein_g')::numeric,
        (v_item ->> 'carbs_g')::numeric, (v_item ->> 'fat_g')::numeric, v_source, v_ext, v_batch)
      returning id into v_id;
      v_counts := public.import_tally(v_counts, 'nutrition_targets', 'created');
      perform public.import_log(p_account, v_batch, 'nutrition_targets', v_id, 'created', v_ext, v_row);
    else
      update public.nutrition_targets t
      set starts_on = (v_item ->> 'starts_on')::date, kcal = (v_item ->> 'kcal')::int,
          protein_g = (v_item ->> 'protein_g')::numeric, carbs_g = (v_item ->> 'carbs_g')::numeric,
          fat_g = (v_item ->> 'fat_g')::numeric, import_source = v_source, external_id = v_ext, import_batch_id = v_batch
      where t.id = v_id
        and (t.starts_on, t.kcal, t.protein_g, t.carbs_g, t.fat_g, t.import_source, t.external_id)
            is distinct from ((v_item ->> 'starts_on')::date, (v_item ->> 'kcal')::int, (v_item ->> 'protein_g')::numeric,
              (v_item ->> 'carbs_g')::numeric, (v_item ->> 'fat_g')::numeric, v_source, v_ext);
      get diagnostics v_changed = row_count;
      if v_changed > 0 then
        v_counts := public.import_tally(v_counts, 'nutrition_targets', 'updated');
        perform public.import_log(p_account, v_batch, 'nutrition_targets', v_id, 'updated', v_ext, v_row);
      else
        v_counts := public.import_tally(v_counts, 'nutrition_targets', 'unchanged');
      end if;
    end if;
  end loop;

  update public.import_batches
  set status = 'applied', applied_at = now(), counts = v_counts
  where id = v_batch;

  return jsonb_build_object('batch_id', v_batch, 'counts', v_counts, 'exercises_created', to_jsonb(v_exercises_created));
end;
$$;

-- ---------------------------------------------------------------------
-- import_rollback
-- ---------------------------------------------------------------------

create or replace function public.import_rollback(p_batch uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch public.import_batches%rowtype;
  v_later int;
  v_deleted jsonb := '{}'::jsonb;
  v_kept jsonb := '{}'::jsonb;
  r record;
  v_n int;
  v_has_other boolean;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select * into v_batch from public.import_batches b where b.id = p_batch;
  if v_batch.id is null or not public.is_owner_of(v_batch.account_id) then
    raise exception 'not_allowed';
  end if;
  if v_batch.status = 'rolled_back' then
    raise exception 'already_rolled_back';
  end if;

  -- A batch still in place that later updated a row this batch created blocks the rollback. Roll that one back first.
  select count(*)::int into v_later
  from public.import_batch_rows later
  join public.import_batches b on b.id = later.batch_id
  join public.import_batch_rows mine
    on mine.batch_id = p_batch and mine.action = 'created'
   and mine.record_id = later.record_id and mine.table_name = later.table_name
  where later.batch_id <> p_batch and later.action = 'updated' and b.status <> 'rolled_back';
  if v_later > 0 then
    raise exception 'later_import_changed_rows';
  end if;

  -- Children first. A row of a read-only table gets its own batch set before it is deleted (the guards).
  for r in select l.record_id from public.import_batch_rows l
           where l.batch_id = p_batch and l.action = 'created' and l.table_name = 'imported_submission_answers' loop
    delete from public.imported_submission_answers where id = r.record_id;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_deleted := public.import_tally(v_deleted, 'imported_submission_answers', 'deleted'); end if;
  end loop;

  for r in select l.record_id from public.import_batch_rows l
           where l.batch_id = p_batch and l.action = 'created' and l.table_name = 'imported_submissions' loop
    delete from public.imported_submissions where id = r.record_id;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_deleted := public.import_tally(v_deleted, 'imported_submissions', 'deleted'); end if;
  end loop;

  for r in select l.record_id from public.import_batch_rows l
           where l.batch_id = p_batch and l.action = 'created' and l.table_name = 'body_metrics' loop
    delete from public.body_metrics where id = r.record_id;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_deleted := public.import_tally(v_deleted, 'body_metrics', 'deleted'); end if;
  end loop;

  for r in select l.record_id from public.import_batch_rows l
           where l.batch_id = p_batch and l.action = 'created' and l.table_name = 'nutrition_targets' loop
    delete from public.nutrition_targets where id = r.record_id;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_deleted := public.import_tally(v_deleted, 'nutrition_targets', 'deleted'); end if;
  end loop;

  for r in select l.record_id from public.import_batch_rows l
           where l.batch_id = p_batch and l.action = 'created' and l.table_name = 'meal_plan_items' loop
    perform set_config('app.import_batch', coalesce(
      (select mp.import_batch_id from public.meal_plans mp join public.meal_plan_items mi on mi.plan_id = mp.id
       where mi.id = r.record_id), v_batch.id)::text, true);
    delete from public.meal_plan_items where id = r.record_id;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_deleted := public.import_tally(v_deleted, 'meal_plan_items', 'deleted'); end if;
  end loop;

  for r in select l.record_id from public.import_batch_rows l
           where l.batch_id = p_batch and l.action = 'created' and l.table_name = 'meal_plan_meals' loop
    perform set_config('app.import_batch', coalesce(
      (select mp.import_batch_id from public.meal_plans mp join public.meal_plan_meals mm on mm.plan_id = mp.id
       where mm.id = r.record_id), v_batch.id)::text, true);
    delete from public.meal_plan_meals where id = r.record_id;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_deleted := public.import_tally(v_deleted, 'meal_plan_meals', 'deleted'); end if;
  end loop;

  for r in select l.record_id from public.import_batch_rows l
           where l.batch_id = p_batch and l.action = 'created' and l.table_name = 'meal_plans' loop
    perform set_config('app.import_batch', coalesce(
      (select mp.import_batch_id from public.meal_plans mp where mp.id = r.record_id), v_batch.id)::text, true);
    delete from public.meal_plans where id = r.record_id;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_deleted := public.import_tally(v_deleted, 'meal_plans', 'deleted'); end if;
  end loop;

  for r in select l.record_id from public.import_batch_rows l
           where l.batch_id = p_batch and l.action = 'created' and l.table_name = 'nutrition_logs' loop
    perform set_config('app.import_batch', coalesce(
      (select nl.import_batch_id from public.nutrition_logs nl where nl.id = r.record_id), v_batch.id)::text, true);
    delete from public.nutrition_logs where id = r.record_id;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_deleted := public.import_tally(v_deleted, 'nutrition_logs', 'deleted'); end if;
  end loop;

  for r in select l.record_id from public.import_batch_rows l
           where l.batch_id = p_batch and l.action = 'created' and l.table_name = 'workout_logs' loop
    perform set_config('app.import_batch', coalesce(
      (select wl.import_batch_id from public.workout_logs wl where wl.id = r.record_id), v_batch.id)::text, true);
    delete from public.workout_logs where id = r.record_id;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_deleted := public.import_tally(v_deleted, 'workout_logs', 'deleted'); end if;
  end loop;

  for r in select l.record_id from public.import_batch_rows l
           where l.batch_id = p_batch and l.action = 'created' and l.table_name = 'program_day_exercises' loop
    perform set_config('app.import_batch', coalesce(
      (select p.import_batch_id from public.programs p join public.program_day_exercises pe on pe.program_id = p.id
       where pe.id = r.record_id), v_batch.id)::text, true);
    delete from public.program_day_exercises where id = r.record_id;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_deleted := public.import_tally(v_deleted, 'program_day_exercises', 'deleted'); end if;
  end loop;

  for r in select l.record_id from public.import_batch_rows l
           where l.batch_id = p_batch and l.action = 'created' and l.table_name = 'program_days' loop
    perform set_config('app.import_batch', coalesce(
      (select p.import_batch_id from public.programs p join public.program_days pd on pd.program_id = p.id
       where pd.id = r.record_id), v_batch.id)::text, true);
    delete from public.program_days where id = r.record_id;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_deleted := public.import_tally(v_deleted, 'program_days', 'deleted'); end if;
  end loop;

  for r in select l.record_id from public.import_batch_rows l
           where l.batch_id = p_batch and l.action = 'created' and l.table_name = 'program_weeks' loop
    perform set_config('app.import_batch', coalesce(
      (select p.import_batch_id from public.programs p join public.program_weeks pw on pw.program_id = p.id
       where pw.id = r.record_id), v_batch.id)::text, true);
    delete from public.program_weeks where id = r.record_id;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_deleted := public.import_tally(v_deleted, 'program_weeks', 'deleted'); end if;
  end loop;

  for r in select l.record_id from public.import_batch_rows l
           where l.batch_id = p_batch and l.action = 'created' and l.table_name = 'programs' loop
    perform set_config('app.import_batch', coalesce(
      (select p.import_batch_id from public.programs p where p.id = r.record_id), v_batch.id)::text, true);
    delete from public.programs where id = r.record_id;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_deleted := public.import_tally(v_deleted, 'programs', 'deleted'); end if;
  end loop;

  -- Clients. A client that still has any other data is kept, and the report says so.
  for r in select l.record_id from public.import_batch_rows l
           where l.batch_id = p_batch and l.action = 'created' and l.table_name = 'clients' loop
    select exists (
      select 1 from public.body_metrics x where x.client_id = r.record_id
      union all select 1 from public.imported_submissions x where x.client_id = r.record_id
      union all select 1 from public.nutrition_targets x where x.client_id = r.record_id
      union all select 1 from public.programs x where x.client_id = r.record_id
      union all select 1 from public.meal_plans x where x.client_id = r.record_id
      union all select 1 from public.nutrition_logs x where x.client_id = r.record_id
      union all select 1 from public.workout_logs x where x.client_id = r.record_id
      union all select 1 from public.assignments x where x.client_id = r.record_id
      union all select 1 from public.check_ins x where x.client_id = r.record_id
      union all select 1 from public.consent_records x where x.client_id = r.record_id
      union all select 1 from public.nutrition_plans x where x.client_id = r.record_id
      union all select 1 from public.meal_logs x where x.client_id = r.record_id
      union all select 1 from public.supplement_assignments x where x.client_id = r.record_id
      union all select 1 from public.habit_assignments x where x.client_id = r.record_id
      union all select 1 from public.form_assignments x where x.client_id = r.record_id
      union all select 1 from public.form_submissions x where x.client_id = r.record_id
      union all select 1 from public.conversations x where x.client_id = r.record_id
      union all select 1 from public.document_shares x where x.client_id = r.record_id
    ) into v_has_other;
    if v_has_other then
      v_kept := public.import_tally(v_kept, 'clients', 'kept_has_other_data');
    else
      delete from public.clients where id = r.record_id;
      get diagnostics v_n = row_count;
      if v_n > 0 then v_deleted := public.import_tally(v_deleted, 'clients', 'deleted'); end if;
    end if;
  end loop;

  -- Library rows. A supplement or an exercise that something else still uses is kept.
  for r in select l.record_id from public.import_batch_rows l
           where l.batch_id = p_batch and l.action = 'created' and l.table_name = 'supplements' loop
    if exists (select 1 from public.supplement_assignments x where x.supplement_id = r.record_id) then
      v_kept := public.import_tally(v_kept, 'supplements', 'kept_in_use');
    else
      delete from public.supplements where id = r.record_id;
      get diagnostics v_n = row_count;
      if v_n > 0 then v_deleted := public.import_tally(v_deleted, 'supplements', 'deleted'); end if;
    end if;
  end loop;

  for r in select l.record_id from public.import_batch_rows l
           where l.batch_id = p_batch and l.action = 'created' and l.table_name = 'exercises' loop
    if exists (select 1 from public.program_day_exercises x where x.exercise_id = r.record_id)
       or exists (select 1 from public.workout_exercises x where x.exercise_id = r.record_id)
       or exists (select 1 from public.assignment_exercises x where x.exercise_id = r.record_id)
       or exists (select 1 from public.workout_logs x where x.exercise_id = r.record_id) then
      v_kept := public.import_tally(v_kept, 'exercises', 'kept_in_use');
    else
      delete from public.exercises where id = r.record_id;
      get diagnostics v_n = row_count;
      if v_n > 0 then v_deleted := public.import_tally(v_deleted, 'exercises', 'deleted'); end if;
    end if;
  end loop;

  update public.import_batches
  set status = 'rolled_back', rolled_back_at = now()
  where id = p_batch;

  return jsonb_build_object('batch_id', p_batch, 'deleted', v_deleted, 'kept', v_kept);
end;
$$;

-- ---------------------------------------------------------------------
-- Grants. Coaches call these through the API. Nobody else does.
-- ---------------------------------------------------------------------

revoke execute on function public.import_apply(uuid, text, text, jsonb, boolean, text[]) from public, anon;
revoke execute on function public.import_rollback(uuid) from public, anon;
grant execute on function public.import_apply(uuid, text, text, jsonb, boolean, text[]) to authenticated;
grant execute on function public.import_rollback(uuid) to authenticated;

commit;
