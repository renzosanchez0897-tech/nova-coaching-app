-- =====================================================================
-- 20261119100000_import_schema.sql
-- Build step 1 of the import (schema only). Adds the tables and columns an import writes to.
-- The importer itself is not here. Nothing in an old migration is edited.
--
-- A. clients: contact and profile fields, the import source, and needs_dob. The status may now be 'imported'
--    (a client from an import who has not joined; user_id stays null).
-- B. body_metrics: one value per client, metric and local day. original_* keep what the file said. canonical_*
--    is in kg, %, or cm, and must sit in a sanity range.
-- C. imported_submissions (a check-in or an intake), their answers, and check_in_media (photos only for now).
-- D. nutrition_targets: a calorie and macro target from a date.
-- E. programs, program_weeks, program_days, program_day_exercises: read-only history. A trigger refuses update and
--    delete on a read-only program and its children, unless the transaction sets app.import_batch to that program's
--    import_batch_id (a re-run uses this). Deletes that come from a parent delete (a client delete) are not refused.
-- F. import_batches and import_batch_rows: the import's audit. Coach-only.
-- G. RLS on every new table: a coach of the account reads and writes its own rows. Nothing for clients or anon.
--
-- Safe to run twice: create if not exists, add column if not exists, drop before add, and each policy is dropped
-- before it is created.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- F. Import batches (created first: clients refers to them)
-- ---------------------------------------------------------------------

create table if not exists public.import_batches (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  source text not null check (char_length(source) between 1 and 40),
  file_name text check (file_name is null or char_length(file_name) <= 200),
  status text not null default 'dry_run' check (status in ('dry_run', 'applied', 'rolled_back', 'failed')),
  counts jsonb not null default '{}'::jsonb,
  -- Decision 4: the coach confirms, at import, that the clients have consented to their data being imported.
  coach_confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  applied_at timestamptz,
  rolled_back_at timestamptz,
  unique (id, account_id)
);

create table if not exists public.import_batch_rows (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  batch_id uuid not null,
  table_name text not null check (table_name in (
    'clients', 'body_metrics', 'imported_submissions', 'imported_submission_answers', 'check_in_media',
    'nutrition_targets', 'programs', 'program_weeks', 'program_days', 'program_day_exercises'
  )),
  record_id uuid not null,
  -- Rollback deletes only the rows with action 'created' for its batch. Rows with action 'updated' are left alone.
  action text not null check (action in ('created', 'updated')),
  external_id text check (external_id is null or char_length(external_id) <= 200),
  message text check (message is null or char_length(message) <= 200),
  created_at timestamptz not null default now(),
  foreign key (batch_id, account_id) references public.import_batches (id, account_id) on delete cascade
);

create index if not exists import_batch_rows_batch on public.import_batch_rows (batch_id);

-- ---------------------------------------------------------------------
-- A. Clients
-- ---------------------------------------------------------------------

alter table public.clients add column if not exists phone text
  check (phone is null or char_length(phone) <= 40);
alter table public.clients add column if not exists sex text
  check (sex is null or sex in ('female', 'male', 'other', 'prefer_not_to_say'));
alter table public.clients add column if not exists start_date date;
alter table public.clients add column if not exists goal text
  check (goal is null or char_length(goal) <= 280);
alter table public.clients add column if not exists package text
  check (package is null or char_length(package) <= 80);
alter table public.clients add column if not exists unit_pref text not null default 'kg'
  check (unit_pref in ('kg', 'lb'));
alter table public.clients add column if not exists timezone text
  check (timezone is null or char_length(timezone) <= 64);
alter table public.clients add column if not exists needs_dob boolean not null default false;
alter table public.clients add column if not exists import_source text
  check (import_source is null or char_length(import_source) <= 40);
alter table public.clients add column if not exists external_id text
  check (external_id is null or char_length(external_id) <= 200);
alter table public.clients add column if not exists import_batch_id uuid
  references public.import_batches (id) on delete set null;

-- A source and its id go together, so the unique index below works.
alter table public.clients drop constraint if exists clients_import_pair;
alter table public.clients add constraint clients_import_pair check ((import_source is null) = (external_id is null));

-- Re-running an import finds the same client by its source id.
create unique index if not exists clients_import_external_id
  on public.clients (account_id, import_source, external_id) where external_id is not null;

-- The status now also allows 'imported'. An imported client has no user yet, so user_id stays null (clients_check).
alter table public.clients drop constraint if exists clients_status_check;
alter table public.clients add constraint clients_status_check check (status in ('invited', 'active', 'imported'));

-- ---------------------------------------------------------------------
-- B. Body metrics
-- ---------------------------------------------------------------------

create table if not exists public.body_metrics (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  metric text not null check (metric in ('weight', 'body_fat', 'waist', 'hips', 'chest', 'arm', 'thigh')),
  measured_on date not null,
  original_value numeric(8, 2) not null check (original_value > 0),
  original_unit text not null,
  canonical_value numeric(8, 2) not null,
  import_source text check (import_source is null or char_length(import_source) <= 40),
  external_id text check (external_id is null or char_length(external_id) <= 200),
  import_batch_id uuid references public.import_batches (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (client_id, metric, measured_on),
  constraint body_metrics_unit_fits check (
    (metric = 'weight' and original_unit in ('kg', 'lb'))
    or (metric = 'body_fat' and original_unit = '%')
    or (metric in ('waist', 'hips', 'chest', 'arm', 'thigh') and original_unit in ('cm', 'in'))
  ),
  constraint body_metrics_canonical_range check (
    case
      when metric = 'weight' then canonical_value between 20 and 500
      when metric = 'body_fat' then canonical_value between 1 and 70
      else canonical_value between 10 and 300
    end
  ),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

-- ---------------------------------------------------------------------
-- C. Imported check-ins and intakes, their answers, and photos
-- ---------------------------------------------------------------------

create table if not exists public.imported_submissions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  kind text not null check (kind in ('check_in', 'intake')),
  -- The form it came from, if the coach has one in this account. The title is kept as it was at import.
  form_id uuid,
  form_title text not null check (char_length(form_title) between 1 and 80),
  submitted_on date not null,
  submitted_at timestamptz,
  timeline_visible boolean not null default true,
  import_source text check (import_source is null or char_length(import_source) <= 40),
  external_id text check (external_id is null or char_length(external_id) <= 200),
  import_batch_id uuid references public.import_batches (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, account_id),
  unique (id, account_id, client_id),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade,
  foreign key (form_id, account_id) references public.forms (id, account_id) on delete set null (form_id)
);

create table if not exists public.imported_submission_answers (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  submission_id uuid not null,
  position int not null check (position >= 0),
  question_text text not null check (char_length(question_text) between 1 and 500),
  answer_text text check (answer_text is null or char_length(answer_text) <= 5000),
  answer_number numeric,
  answer_json jsonb,
  unique (submission_id, position),
  foreign key (submission_id, account_id) references public.imported_submissions (id, account_id) on delete cascade
);

create table if not exists public.check_in_media (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  submission_id uuid not null,
  kind text not null check (kind = 'photo'),
  -- Storage path: <account id>/<client id>/<file>. The prefix ties the file to this client and account.
  storage_path text not null check (char_length(storage_path) between 1 and 300),
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes int not null check (size_bytes between 1 and 15728640),
  import_source text check (import_source is null or char_length(import_source) <= 40),
  external_id text check (external_id is null or char_length(external_id) <= 200),
  import_batch_id uuid references public.import_batches (id) on delete set null,
  created_at timestamptz not null default now(),
  check (storage_path like (account_id::text || '/' || client_id::text || '/%')),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade,
  foreign key (submission_id, account_id, client_id)
    references public.imported_submissions (id, account_id, client_id) on delete cascade
);

-- ---------------------------------------------------------------------
-- D. Nutrition targets from a date
-- ---------------------------------------------------------------------

create table if not exists public.nutrition_targets (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  starts_on date not null,
  kcal int not null check (kcal between 0 and 10000),
  protein_g numeric(7, 1) not null check (protein_g >= 0),
  carbs_g numeric(7, 1) not null check (carbs_g >= 0),
  fat_g numeric(7, 1) not null check (fat_g >= 0),
  import_source text check (import_source is null or char_length(import_source) <= 40),
  external_id text check (external_id is null or char_length(external_id) <= 200),
  import_batch_id uuid references public.import_batches (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (client_id, starts_on),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

-- ---------------------------------------------------------------------
-- E. Read-only history: programs, weeks, days and day exercises
-- ---------------------------------------------------------------------

create table if not exists public.programs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  name text not null check (char_length(name) between 1 and 120),
  starts_on date not null,
  ends_on date,
  read_only boolean not null default true,
  import_source text check (import_source is null or char_length(import_source) <= 40),
  external_id text check (external_id is null or char_length(external_id) <= 200),
  import_batch_id uuid references public.import_batches (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, account_id),
  check (ends_on is null or ends_on >= starts_on),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create table if not exists public.program_weeks (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  program_id uuid not null,
  week_number int not null check (week_number >= 1),
  unique (program_id, week_number),
  unique (id, program_id),
  foreign key (program_id, account_id) references public.programs (id, account_id) on delete cascade
);

create table if not exists public.program_days (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  program_id uuid not null,
  week_id uuid not null,
  day_number int not null check (day_number >= 1),
  title text check (title is null or char_length(title) <= 120),
  notes text check (notes is null or char_length(notes) <= 1000),
  unique (week_id, day_number),
  unique (id, program_id),
  foreign key (program_id, account_id) references public.programs (id, account_id) on delete cascade,
  foreign key (week_id, program_id) references public.program_weeks (id, program_id) on delete cascade
);

create table if not exists public.program_day_exercises (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  program_id uuid not null,
  day_id uuid not null,
  position int not null check (position >= 0),
  exercise_id uuid references public.exercises (id) on delete set null,
  -- The name as it was in the import. It stays when the library row is changed or removed.
  exercise_name text not null check (char_length(exercise_name) between 1 and 80),
  sets int not null check (sets between 1 and 20),
  reps text check (reps is null or char_length(reps) <= 20),
  rest_seconds int check (rest_seconds is null or rest_seconds between 0 and 900),
  notes text check (notes is null or char_length(notes) <= 500),
  unique (day_id, position),
  foreign key (program_id, account_id) references public.programs (id, account_id) on delete cascade,
  foreign key (day_id, program_id) references public.program_days (id, program_id) on delete cascade
);

-- The guard. A row of a read-only program may not be updated or deleted, unless this transaction set app.import_batch
-- to that program's import_batch_id. A delete that comes from a parent delete (depth above 1) is not refused: a client
-- delete must still remove its history. Inserts are not guarded here.
create or replace function public.guard_read_only_history()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_program uuid;
  v_read_only boolean;
  v_batch uuid;
  v_setting text;
begin
  if pg_trigger_depth() > 1 then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_table_name = 'programs' then
    v_program := old.id;
  else
    v_program := old.program_id;
  end if;
  select p.read_only, p.import_batch_id into v_read_only, v_batch
  from public.programs p
  where p.id = v_program;
  if v_read_only is not true then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  v_setting := current_setting('app.import_batch', true);
  if v_batch is not null and v_setting is not null and v_setting = v_batch::text then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  raise exception 'read_only_history';
end;
$$;

drop trigger if exists programs_read_only_guard on public.programs;
create trigger programs_read_only_guard
  before update or delete on public.programs
  for each row execute function public.guard_read_only_history();

drop trigger if exists program_weeks_read_only_guard on public.program_weeks;
create trigger program_weeks_read_only_guard
  before update or delete on public.program_weeks
  for each row execute function public.guard_read_only_history();

drop trigger if exists program_days_read_only_guard on public.program_days;
create trigger program_days_read_only_guard
  before update or delete on public.program_days
  for each row execute function public.guard_read_only_history();

drop trigger if exists program_day_exercises_read_only_guard on public.program_day_exercises;
create trigger program_day_exercises_read_only_guard
  before update or delete on public.program_day_exercises
  for each row execute function public.guard_read_only_history();

-- The trigger function is closed to anon and PUBLIC, as the hardening migration does for trigger functions.
revoke execute on function public.guard_read_only_history() from public, anon;
grant execute on function public.guard_read_only_history() to authenticated;

-- ---------------------------------------------------------------------
-- G. RLS, grants: coaches of the account only. Clients and anon get nothing from these tables.
-- ---------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'import_batches', 'import_batch_rows', 'body_metrics', 'imported_submissions', 'imported_submission_answers',
    'check_in_media', 'nutrition_targets', 'programs', 'program_weeks', 'program_days', 'program_day_exercises'
  ] loop
    execute format('alter table public.%I enable row level security', t);

    execute format('drop policy if exists %I on public.%I', t || '_coach_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_coach_of(account_id))',
      t || '_coach_select', t);

    execute format('drop policy if exists %I on public.%I', t || '_coach_insert', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.is_coach_of(account_id))',
      t || '_coach_insert', t);

    execute format('drop policy if exists %I on public.%I', t || '_coach_update', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.is_coach_of(account_id)) with check (public.is_coach_of(account_id))',
      t || '_coach_update', t);

    execute format('drop policy if exists %I on public.%I', t || '_coach_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.is_coach_of(account_id))',
      t || '_coach_delete', t);

    -- Supabase gives new tables default grants, so these are set explicitly. RLS decides the rows.
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end;
$$;

commit;
