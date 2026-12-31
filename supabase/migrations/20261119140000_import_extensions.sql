-- =====================================================================
-- 20261119140000_import_extensions.sql
-- The import's format and schema extensions, so the new pages can read the imported data. A new file. The older
-- import migrations are not edited. This file replaces import_apply() and import_rollback() (created in
-- 20261119120000_import_apply.sql): the copies here are the same functions, extended for the new fields and tables.
--
-- A. meal_plans: day_type (training or rest) and notes. meal_plan_meals: notes.
-- B. meal_plan_items: an item is grams, or a count in pieces or servings. grams is now optional. A row needs one of the two.
-- C. programs: description.
-- D. supplements and supplement_assignments: the import fields (import_source, external_id). A library row keeps the
--    external id of the file it came from, so an assignment can name it. The pair check and unique index are the same as
--    clients. supplement_assignments also gets import_batch_id.
-- E. imported_habit_answers: one answer per client, day and question. Read-only history, guarded as the other history
--    tables are. Coach-only writes.
-- F. Access. A linked client reads its own rows in the imported tables listed in G, and writes none of them. Anon gets
--    nothing. The coach of the account keeps the access it has.
-- G. Client read policies: body_metrics, imported_submissions, imported_submission_answers, programs, program_weeks,
--    program_days, program_day_exercises, meal_plans, meal_plan_meals, meal_plan_items, nutrition_targets, workout_logs,
--    imported_habit_answers. supplement_assignments already has one (20261118110000).
--
-- Safe to run twice: create if not exists, add column if not exists, drop before add, and each policy is dropped
-- before it is created.
-- =====================================================================

begin;

-- A. Meal plans: day type and notes. Meal notes.
alter table public.meal_plans add column if not exists day_type text
  check (day_type is null or day_type in ('training', 'rest'));
alter table public.meal_plans add column if not exists notes text
  check (notes is null or char_length(notes) <= 1000);
alter table public.meal_plan_meals add column if not exists notes text
  check (notes is null or char_length(notes) <= 500);

-- B. Meal plan items: grams, or a count in pieces or servings. The grams check allows an empty value; a row needs
--    grams, or count_unit and count together.
alter table public.meal_plan_items add column if not exists count_unit text
  check (count_unit is null or count_unit in ('piece', 'serving'));
alter table public.meal_plan_items add column if not exists count numeric(7, 2)
  check (count is null or count > 0);
alter table public.meal_plan_items alter column grams drop not null;
alter table public.meal_plan_items drop constraint if exists meal_plan_items_grams_check;
alter table public.meal_plan_items add constraint meal_plan_items_grams_check
  check (grams is null or (grams > 0 and grams <= 5000));
alter table public.meal_plan_items drop constraint if exists meal_plan_items_count_pair;
alter table public.meal_plan_items add constraint meal_plan_items_count_pair
  check ((count_unit is null) = (count is null));
alter table public.meal_plan_items drop constraint if exists meal_plan_items_amount;
alter table public.meal_plan_items add constraint meal_plan_items_amount
  check (grams is not null or (count_unit is not null and count is not null));

-- C. Programs: description.
alter table public.programs add column if not exists description text
  check (description is null or char_length(description) <= 1000);

-- D. Supplements (library) and supplement assignments: import fields, the same pair check and unique index as clients.
alter table public.supplements add column if not exists import_source text
  check (import_source is null or char_length(import_source) <= 40);
alter table public.supplements add column if not exists external_id text
  check (external_id is null or char_length(external_id) <= 200);
alter table public.supplements drop constraint if exists supplements_import_pair;
alter table public.supplements add constraint supplements_import_pair check ((import_source is null) = (external_id is null));
create unique index if not exists supplements_import_external_id
  on public.supplements (account_id, import_source, external_id) where external_id is not null;

alter table public.supplement_assignments add column if not exists import_source text
  check (import_source is null or char_length(import_source) <= 40);
alter table public.supplement_assignments add column if not exists external_id text
  check (external_id is null or char_length(external_id) <= 200);
alter table public.supplement_assignments add column if not exists import_batch_id uuid
  references public.import_batches (id) on delete set null;
alter table public.supplement_assignments drop constraint if exists supplement_assignments_import_pair;
alter table public.supplement_assignments add constraint supplement_assignments_import_pair
  check ((import_source is null) = (external_id is null));
create unique index if not exists supplement_assignments_import_external_id
  on public.supplement_assignments (account_id, import_source, external_id) where external_id is not null;

-- E. Imported habit answers. Read-only history, like nutrition logs: an update or delete is refused unless the
--    transaction sets app.import_batch to the row's own batch (guard_read_only_row, from 20261119110000).
create table if not exists public.imported_habit_answers (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  log_date date not null,
  question_text text not null check (char_length(question_text) between 1 and 500),
  answer_text text check (answer_text is null or char_length(answer_text) <= 2000),
  answer_number numeric(10, 2),
  read_only boolean not null default true,
  import_source text check (import_source is null or char_length(import_source) <= 40),
  external_id text check (external_id is null or char_length(external_id) <= 200),
  import_batch_id uuid references public.import_batches (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (client_id, log_date, question_text),
  constraint imported_habit_answers_import_pair check ((import_source is null) = (external_id is null)),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create unique index if not exists imported_habit_answers_import_external_id
  on public.imported_habit_answers (account_id, import_source, external_id) where external_id is not null;

drop trigger if exists imported_habit_answers_read_only_guard on public.imported_habit_answers;
create trigger imported_habit_answers_read_only_guard before update or delete on public.imported_habit_answers
  for each row execute function public.guard_read_only_row();

-- The import's log may now name the two new tables.
alter table public.import_batch_rows drop constraint if exists import_batch_rows_table_name_check;
alter table public.import_batch_rows add constraint import_batch_rows_table_name_check check (table_name in (
  'clients', 'body_metrics', 'imported_submissions', 'imported_submission_answers', 'check_in_media',
  'nutrition_targets', 'programs', 'program_weeks', 'program_days', 'program_day_exercises',
  'meal_plans', 'meal_plan_meals', 'meal_plan_items', 'nutrition_logs', 'workout_logs',
  'supplements', 'exercises', 'supplement_assignments', 'imported_habit_answers'
));

-- F and coach RLS on the new table: coaches of the account only, as for the other imported tables.
alter table public.imported_habit_answers enable row level security;

drop policy if exists imported_habit_answers_coach_select on public.imported_habit_answers;
create policy imported_habit_answers_coach_select on public.imported_habit_answers for select to authenticated
  using (public.is_coach_of(account_id));
drop policy if exists imported_habit_answers_coach_insert on public.imported_habit_answers;
create policy imported_habit_answers_coach_insert on public.imported_habit_answers for insert to authenticated
  with check (public.is_coach_of(account_id));
drop policy if exists imported_habit_answers_coach_update on public.imported_habit_answers;
create policy imported_habit_answers_coach_update on public.imported_habit_answers for update to authenticated
  using (public.is_coach_of(account_id)) with check (public.is_coach_of(account_id));
drop policy if exists imported_habit_answers_coach_delete on public.imported_habit_answers;
create policy imported_habit_answers_coach_delete on public.imported_habit_answers for delete to authenticated
  using (public.is_coach_of(account_id));

revoke all on public.imported_habit_answers from anon, authenticated;
grant select, insert, update, delete on public.imported_habit_answers to authenticated;

-- G. Client read: the rows that carry a client_id.
do $$
declare
  t text;
begin
  foreach t in array array[
    'body_metrics', 'imported_submissions', 'programs', 'meal_plans', 'nutrition_targets', 'workout_logs',
    'imported_habit_answers'
  ] loop
    execute format('drop policy if exists %I on public.%I', t || '_client_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (client_id = public.my_client_id())',
      t || '_client_select', t);
  end loop;
end;
$$;

-- G. Client read: the child rows. Each one reads through its parent, which the client may read for its own rows.
drop policy if exists imported_submission_answers_client_select on public.imported_submission_answers;
create policy imported_submission_answers_client_select on public.imported_submission_answers for select to authenticated
  using (exists (
    select 1 from public.imported_submissions s
    where s.id = imported_submission_answers.submission_id and s.client_id = public.my_client_id()
  ));

drop policy if exists program_weeks_client_select on public.program_weeks;
create policy program_weeks_client_select on public.program_weeks for select to authenticated
  using (exists (
    select 1 from public.programs p
    where p.id = program_weeks.program_id and p.client_id = public.my_client_id()
  ));

drop policy if exists program_days_client_select on public.program_days;
create policy program_days_client_select on public.program_days for select to authenticated
  using (exists (
    select 1 from public.programs p
    where p.id = program_days.program_id and p.client_id = public.my_client_id()
  ));

drop policy if exists program_day_exercises_client_select on public.program_day_exercises;
create policy program_day_exercises_client_select on public.program_day_exercises for select to authenticated
  using (exists (
    select 1 from public.programs p
    where p.id = program_day_exercises.program_id and p.client_id = public.my_client_id()
  ));

drop policy if exists meal_plan_meals_client_select on public.meal_plan_meals;
create policy meal_plan_meals_client_select on public.meal_plan_meals for select to authenticated
  using (exists (
    select 1 from public.meal_plans p
    where p.id = meal_plan_meals.plan_id and p.client_id = public.my_client_id()
  ));

drop policy if exists meal_plan_items_client_select on public.meal_plan_items;
create policy meal_plan_items_client_select on public.meal_plan_items for select to authenticated
  using (exists (
    select 1 from public.meal_plans p
    where p.id = meal_plan_items.plan_id and p.client_id = public.my_client_id()
  ));

-- The functions. Same signatures and grants as before; their bodies are the extended versions below.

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
  v_supp uuid;
  v_dup uuid;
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

  -- Supplement library: matched by source + external id first, then by name (a row made by hand, or one an earlier
  -- import made). The library row only, never an assignment. A name-matched row keeps the external id it already has.
  for v_item in select value from jsonb_array_elements(coalesce(p_payload -> 'supplements', '[]'::jsonb)) loop
    v_ext := v_item ->> 'external_id';
    v_row := 'supplements.csv row ' || (v_item ->> 'row');
    v_id := null;
    select s.id into v_id from public.supplements s
    where s.account_id = p_account and s.import_source = v_source and s.external_id = v_ext;
    if v_id is null then
      select s.id into v_id from public.supplements s
      where s.account_id = p_account and lower(s.name) = lower(v_item ->> 'name');
    end if;
    if v_id is null then
      insert into public.supplements (account_id, name, default_dose, notes, created_by, import_source, external_id)
      values (p_account, v_item ->> 'name', v_item ->> 'default_dose', v_item ->> 'notes', v_uid, v_source, v_ext)
      returning id into v_id;
      v_counts := public.import_tally(v_counts, 'supplements', 'created');
      perform public.import_log(p_account, v_batch, 'supplements', v_id, 'created', v_ext, v_row);
    else
      update public.supplements s
      set default_dose = v_item ->> 'default_dose', notes = v_item ->> 'notes',
          import_source = coalesce(s.import_source, v_source), external_id = coalesce(s.external_id, v_ext)
      where s.id = v_id
        and (s.default_dose, s.notes, s.import_source, s.external_id)
            is distinct from (v_item ->> 'default_dose', v_item ->> 'notes',
              coalesce(s.import_source, v_source), coalesce(s.external_id, v_ext));
      get diagnostics v_changed = row_count;
      if v_changed > 0 then
        v_counts := public.import_tally(v_counts, 'supplements', 'updated');
        perform public.import_log(p_account, v_batch, 'supplements', v_id, 'updated', v_ext, v_row);
      else
        v_counts := public.import_tally(v_counts, 'supplements', 'unchanged');
      end if;
    end if;
  end loop;

  -- Supplement assignments: which library item a client takes, and from when. Matched by source + external id. The
  -- supplement is the library row with this batch's external id, else the row with the given name. A missing one is refused.
  for v_item in select value from jsonb_array_elements(coalesce(p_payload -> 'supplement_assignments', '[]'::jsonb)) loop
    v_ext := v_item ->> 'external_id';
    v_row := 'supplement_assignments.csv row ' || (v_item ->> 'row');
    select c.id into v_client from public.clients c
      where c.account_id = p_account and c.import_source = v_source and c.external_id = v_item ->> 'client_external_id';
    if v_client is null then
      raise exception 'client_not_found';
    end if;
    v_supp := null;
    if nullif(v_item ->> 'supplement_external_id', '') is not null then
      select s.id into v_supp from public.supplements s
      where s.account_id = p_account and s.import_source = v_source and s.external_id = v_item ->> 'supplement_external_id';
    end if;
    -- The file's own library row with this external id names the supplement, as the planner resolves it. A library row
    -- another import matched by name has another source, so the lookup is by that name.
    if v_supp is null and nullif(v_item ->> 'supplement_external_id', '') is not null then
      select s.id into v_supp from public.supplements s
      where s.account_id = p_account and lower(s.name) = lower((
        select sup ->> 'name' from jsonb_array_elements(coalesce(p_payload -> 'supplements', '[]'::jsonb)) sup
        where sup ->> 'external_id' = v_item ->> 'supplement_external_id' limit 1
      ));
    end if;
    if v_supp is null and nullif(v_item ->> 'supplement_name', '') is not null then
      select s.id into v_supp from public.supplements s
      where s.account_id = p_account and lower(s.name) = lower(v_item ->> 'supplement_name');
    end if;
    if v_supp is null then
      raise exception 'supplement_not_found';
    end if;
    v_id := null;
    select sa.id into v_id from public.supplement_assignments sa
    where sa.account_id = p_account and sa.import_source = v_source and sa.external_id = v_ext;
    if v_id is null then
      insert into public.supplement_assignments (account_id, client_id, supplement_id, dose, timing, starts_on, ends_on,
        created_by, import_source, external_id, import_batch_id)
      values (p_account, v_client, v_supp, v_item ->> 'dose', v_item ->> 'timing', (v_item ->> 'starts_on')::date,
        nullif(v_item ->> 'ends_on', '')::date, v_uid, v_source, v_ext, v_batch)
      returning id into v_id;
      v_counts := public.import_tally(v_counts, 'supplement_assignments', 'created');
      perform public.import_log(p_account, v_batch, 'supplement_assignments', v_id, 'created', v_ext, v_row);
    else
      update public.supplement_assignments sa
      set supplement_id = v_supp, dose = v_item ->> 'dose', timing = v_item ->> 'timing',
          starts_on = (v_item ->> 'starts_on')::date, ends_on = nullif(v_item ->> 'ends_on', '')::date,
          import_batch_id = v_batch
      where sa.id = v_id
        and (sa.supplement_id, sa.dose, sa.timing, sa.starts_on, sa.ends_on)
            is distinct from (v_supp, v_item ->> 'dose', v_item ->> 'timing', (v_item ->> 'starts_on')::date,
              nullif(v_item ->> 'ends_on', '')::date);
      get diagnostics v_changed = row_count;
      if v_changed > 0 then
        v_counts := public.import_tally(v_counts, 'supplement_assignments', 'updated');
        perform public.import_log(p_account, v_batch, 'supplement_assignments', v_id, 'updated', v_ext, v_row);
      else
        v_counts := public.import_tally(v_counts, 'supplement_assignments', 'unchanged');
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

  -- Habit answers (imported history): one answer per client, day and question. Matched by source + external id. A
  -- different row with the same client, day and question is refused, never overwritten.
  for v_item in select value from jsonb_array_elements(coalesce(p_payload -> 'habit_answers', '[]'::jsonb)) loop
    v_ext := v_item ->> 'external_id';
    v_row := 'habit_answers.csv row ' || (v_item ->> 'row');
    select c.id into v_client from public.clients c
      where c.account_id = p_account and c.import_source = v_source and c.external_id = v_item ->> 'client_external_id';
    if v_client is null then
      raise exception 'client_not_found';
    end if;
    v_id := null;
    v_prog_batch := null;
    select h.id, h.import_batch_id into v_id, v_prog_batch from public.imported_habit_answers h
    where h.account_id = p_account and h.import_source = v_source and h.external_id = v_ext;
    select h.id into v_dup from public.imported_habit_answers h
    where h.client_id = v_client and h.log_date = (v_item ->> 'log_date')::date
      and h.question_text = v_item ->> 'question_text' and h.id is distinct from v_id;
    if v_dup is not null then
      raise exception 'duplicate_habit_answer';
    end if;
    if v_id is null then
      insert into public.imported_habit_answers (account_id, client_id, log_date, question_text, answer_text, answer_number,
        read_only, import_source, external_id, import_batch_id)
      values (p_account, v_client, (v_item ->> 'log_date')::date, v_item ->> 'question_text', v_item ->> 'answer_text',
        nullif(v_item ->> 'answer_number', '')::numeric, true, v_source, v_ext, v_batch)
      returning id into v_id;
      v_counts := public.import_tally(v_counts, 'imported_habit_answers', 'created');
      perform public.import_log(p_account, v_batch, 'imported_habit_answers', v_id, 'created', v_ext, v_row);
    else
      perform set_config('app.import_batch', coalesce(v_prog_batch, v_batch)::text, true);
      update public.imported_habit_answers h
      set log_date = (v_item ->> 'log_date')::date, question_text = v_item ->> 'question_text',
          answer_text = v_item ->> 'answer_text', answer_number = nullif(v_item ->> 'answer_number', '')::numeric,
          import_batch_id = v_batch
      where h.id = v_id
        and (h.log_date, h.question_text, h.answer_text, h.answer_number)
            is distinct from ((v_item ->> 'log_date')::date, v_item ->> 'question_text', v_item ->> 'answer_text',
              nullif(v_item ->> 'answer_number', '')::numeric);
      get diagnostics v_changed = row_count;
      if v_changed > 0 then
        v_counts := public.import_tally(v_counts, 'imported_habit_answers', 'updated');
        perform public.import_log(p_account, v_batch, 'imported_habit_answers', v_id, 'updated', v_ext, v_row);
      else
        v_counts := public.import_tally(v_counts, 'imported_habit_answers', 'unchanged');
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
      insert into public.programs (account_id, client_id, name, starts_on, ends_on, description, read_only, import_source, external_id, import_batch_id)
      values (p_account, v_client, v_item ->> 'name', (v_item ->> 'starts_on')::date, (v_item ->> 'ends_on')::date,
        v_item ->> 'description', true, v_source, v_ext, v_batch)
      returning id into v_prog;
      v_prog_batch := v_batch;
      v_counts := public.import_tally(v_counts, 'programs', 'created');
      perform public.import_log(p_account, v_batch, 'programs', v_prog, 'created', v_ext, v_row);
    else
      perform set_config('app.import_batch', coalesce(v_prog_batch, v_batch)::text, true);
      update public.programs p
      set name = v_item ->> 'name', starts_on = (v_item ->> 'starts_on')::date, ends_on = (v_item ->> 'ends_on')::date,
          description = v_item ->> 'description'
      where p.id = v_prog and (p.name, p.starts_on, p.ends_on, p.description)
            is distinct from (v_item ->> 'name', (v_item ->> 'starts_on')::date, (v_item ->> 'ends_on')::date,
              v_item ->> 'description');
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
      insert into public.meal_plans (account_id, client_id, name, starts_on, ends_on, day_type, notes, read_only, import_source, external_id, import_batch_id)
      values (p_account, v_client, v_item ->> 'name', (v_item ->> 'starts_on')::date, null, v_item ->> 'day_type',
        v_item ->> 'notes', true, v_source, v_ext, v_batch)
      returning id into v_prog;
      v_prog_batch := v_batch;
      v_counts := public.import_tally(v_counts, 'meal_plans', 'created');
      perform public.import_log(p_account, v_batch, 'meal_plans', v_prog, 'created', v_ext, v_row);
    else
      perform set_config('app.import_batch', coalesce(v_prog_batch, v_batch)::text, true);
      update public.meal_plans mp
      set name = v_item ->> 'name', starts_on = (v_item ->> 'starts_on')::date, day_type = v_item ->> 'day_type',
          notes = v_item ->> 'notes'
      where mp.id = v_prog and (mp.name, mp.starts_on, mp.day_type, mp.notes)
            is distinct from (v_item ->> 'name', (v_item ->> 'starts_on')::date, v_item ->> 'day_type', v_item ->> 'notes');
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
        insert into public.meal_plan_meals (account_id, plan_id, position, name, notes)
        values (p_account, v_prog, (m ->> 'position')::int, m ->> 'name', m ->> 'notes')
        returning id into v_week;
        v_counts := public.import_tally(v_counts, 'meal_plan_meals', 'created');
        perform public.import_log(p_account, v_batch, 'meal_plan_meals', v_week, 'created', v_ext, v_row);
      else
        update public.meal_plan_meals mm set name = m ->> 'name', notes = m ->> 'notes'
        where mm.id = v_week and (mm.name, mm.notes) is distinct from (m ->> 'name', m ->> 'notes');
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
          insert into public.meal_plan_items (account_id, plan_id, meal_id, position, food_name, food_id, grams, count_unit, count)
          values (p_account, v_prog, v_week, (f ->> 'position')::int, f ->> 'food_name', nullif(f ->> 'food_id', '')::uuid,
            nullif(f ->> 'grams', '')::numeric, f ->> 'count_unit', nullif(f ->> 'count', '')::numeric)
          returning id into v_id;
          v_counts := public.import_tally(v_counts, 'meal_plan_items', 'created');
          perform public.import_log(p_account, v_batch, 'meal_plan_items', v_id, 'created', v_ext, v_row);
        else
          update public.meal_plan_items mi
          set food_name = f ->> 'food_name', food_id = nullif(f ->> 'food_id', '')::uuid,
              grams = nullif(f ->> 'grams', '')::numeric, count_unit = f ->> 'count_unit', count = nullif(f ->> 'count', '')::numeric
          where mi.id = v_id
            and (mi.food_name, mi.food_id, mi.grams, mi.count_unit, mi.count)
                is distinct from (f ->> 'food_name', nullif(f ->> 'food_id', '')::uuid, nullif(f ->> 'grams', '')::numeric,
                  f ->> 'count_unit', nullif(f ->> 'count', '')::numeric);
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
  -- Supplement assignments and habit answers first: the library rows they name are deleted later.
  for r in select l.record_id from public.import_batch_rows l
           where l.batch_id = p_batch and l.action = 'created' and l.table_name = 'supplement_assignments' loop
    delete from public.supplement_assignments where id = r.record_id;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_deleted := public.import_tally(v_deleted, 'supplement_assignments', 'deleted'); end if;
  end loop;

  for r in select l.record_id from public.import_batch_rows l
           where l.batch_id = p_batch and l.action = 'created' and l.table_name = 'imported_habit_answers' loop
    perform set_config('app.import_batch', coalesce(
      (select h.import_batch_id from public.imported_habit_answers h where h.id = r.record_id), v_batch.id)::text, true);
    delete from public.imported_habit_answers where id = r.record_id;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_deleted := public.import_tally(v_deleted, 'imported_habit_answers', 'deleted'); end if;
  end loop;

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
      union all select 1 from public.imported_habit_answers x where x.client_id = r.record_id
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

revoke execute on function public.import_apply(uuid, text, text, jsonb, boolean, text[]) from public, anon;
revoke execute on function public.import_rollback(uuid) from public, anon;
grant execute on function public.import_apply(uuid, text, text, jsonb, boolean, text[]) to authenticated;
grant execute on function public.import_rollback(uuid) to authenticated;

commit;
