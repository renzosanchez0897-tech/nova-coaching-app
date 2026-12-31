-- =====================================================================
-- 20261119110000_import_history.sql
-- Read-only history for the import: meal plans, nutrition logs and workout logs. Same pattern as programs in
-- 20261119100000_import_schema.sql. A new file; the step 1 migration is not edited.
--
-- meal_plans (header), meal_plan_meals and meal_plan_items (children): read-only, with import fields.
-- nutrition_logs and workout_logs: one row per logged item, read-only, with import fields.
-- A read-only row may not be updated or deleted, unless the transaction set app.import_batch to the row's own
-- import_batch_id (the same variable and the same rule as the programs guard). A delete that comes from a parent
-- delete (depth above 1) is not refused, so a client delete still removes its history.
-- Coach-only RLS, the same as the other imported tables. Clients and anon get nothing from these tables.
--
-- The import_batch_rows table list is widened here, so the importer can log what it creates or updates for these
-- tables, and for the supplement library and the exercises it adds. Logging is what lets a rollback undo them.
-- Safe to run twice.
-- =====================================================================

begin;

create table if not exists public.meal_plans (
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
  unique (id, account_id, client_id),
  check (ends_on is null or ends_on >= starts_on),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create table if not exists public.meal_plan_meals (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  plan_id uuid not null,
  position int not null check (position >= 0),
  name text not null check (char_length(name) between 1 and 80),
  unique (plan_id, position),
  unique (id, plan_id),
  foreign key (plan_id, account_id) references public.meal_plans (id, account_id) on delete cascade
);

create table if not exists public.meal_plan_items (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  plan_id uuid not null,
  meal_id uuid not null,
  position int not null check (position >= 0),
  -- The food as written in the import. food_id is set when the name matches a food in the library.
  food_name text not null check (char_length(food_name) between 1 and 500),
  food_id uuid references public.foods (id) on delete set null,
  grams numeric(7, 1) not null check (grams > 0 and grams <= 5000),
  unique (meal_id, position),
  foreign key (meal_id, plan_id) references public.meal_plan_meals (id, plan_id) on delete cascade,
  foreign key (plan_id, account_id) references public.meal_plans (id, account_id) on delete cascade
);

create table if not exists public.nutrition_logs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  log_date date not null,
  meal_name text check (meal_name is null or char_length(meal_name) <= 80),
  food_name text not null check (char_length(food_name) between 1 and 500),
  food_id uuid references public.foods (id) on delete set null,
  grams numeric(7, 1) not null check (grams > 0 and grams <= 5000),
  read_only boolean not null default true,
  import_source text check (import_source is null or char_length(import_source) <= 40),
  external_id text check (external_id is null or char_length(external_id) <= 200),
  import_batch_id uuid references public.import_batches (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create table if not exists public.workout_logs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  performed_on date not null,
  exercise_name text not null check (char_length(exercise_name) between 1 and 80),
  exercise_id uuid references public.exercises (id) on delete set null,
  set_number int not null check (set_number between 1 and 20),
  reps_done int check (reps_done is null or reps_done between 0 and 100),
  weight numeric(6, 1) check (weight is null or weight between 0 and 2000),
  weight_unit text check (weight_unit is null or weight_unit in ('kg', 'lb')),
  read_only boolean not null default true,
  import_source text check (import_source is null or char_length(import_source) <= 40),
  external_id text check (external_id is null or char_length(external_id) <= 200),
  import_batch_id uuid references public.import_batches (id) on delete set null,
  created_at timestamptz not null default now(),
  check (weight is null or weight_unit is not null),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

-- ---------------------------------------------------------------------
-- The read-only guards. Same rule as guard_read_only_history: refuse update and delete unless app.import_batch equals
-- the row's own import_batch_id. The child guard reads the batch from the parent plan.
-- ---------------------------------------------------------------------

create or replace function public.guard_read_only_row()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_setting text;
begin
  if pg_trigger_depth() > 1 then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if old.read_only is not true then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  v_setting := current_setting('app.import_batch', true);
  if old.import_batch_id is not null and v_setting is not null and v_setting = old.import_batch_id::text then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  raise exception 'read_only_history';
end;
$$;

create or replace function public.guard_read_only_plan_child()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_read_only boolean;
  v_batch uuid;
  v_setting text;
begin
  if pg_trigger_depth() > 1 then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  select p.read_only, p.import_batch_id into v_read_only, v_batch
  from public.meal_plans p
  where p.id = old.plan_id;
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

drop trigger if exists meal_plans_read_only_guard on public.meal_plans;
create trigger meal_plans_read_only_guard before update or delete on public.meal_plans
  for each row execute function public.guard_read_only_row();

drop trigger if exists nutrition_logs_read_only_guard on public.nutrition_logs;
create trigger nutrition_logs_read_only_guard before update or delete on public.nutrition_logs
  for each row execute function public.guard_read_only_row();

drop trigger if exists workout_logs_read_only_guard on public.workout_logs;
create trigger workout_logs_read_only_guard before update or delete on public.workout_logs
  for each row execute function public.guard_read_only_row();

drop trigger if exists meal_plan_meals_read_only_guard on public.meal_plan_meals;
create trigger meal_plan_meals_read_only_guard before update or delete on public.meal_plan_meals
  for each row execute function public.guard_read_only_plan_child();

drop trigger if exists meal_plan_items_read_only_guard on public.meal_plan_items;
create trigger meal_plan_items_read_only_guard before update or delete on public.meal_plan_items
  for each row execute function public.guard_read_only_plan_child();

revoke execute on function public.guard_read_only_row() from public, anon;
revoke execute on function public.guard_read_only_plan_child() from public, anon;
grant execute on function public.guard_read_only_row() to authenticated;
grant execute on function public.guard_read_only_plan_child() to authenticated;

-- ---------------------------------------------------------------------
-- RLS and grants: coaches of the account only, as for the other imported tables.
-- ---------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['meal_plans', 'meal_plan_meals', 'meal_plan_items', 'nutrition_logs', 'workout_logs'] loop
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

    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- The loggable tables, widened. Drop and add: the check is inline in 20261119100000, so its name is known.
-- ---------------------------------------------------------------------

alter table public.import_batch_rows drop constraint if exists import_batch_rows_table_name_check;
alter table public.import_batch_rows add constraint import_batch_rows_table_name_check check (table_name in (
  'clients', 'body_metrics', 'imported_submissions', 'imported_submission_answers', 'check_in_media',
  'nutrition_targets', 'programs', 'program_weeks', 'program_days', 'program_day_exercises',
  'meal_plans', 'meal_plan_meals', 'meal_plan_items', 'nutrition_logs', 'workout_logs',
  'supplements', 'exercises'
));

commit;
