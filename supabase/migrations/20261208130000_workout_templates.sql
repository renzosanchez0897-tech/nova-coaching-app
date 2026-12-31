-- =====================================================================
-- 20261208130000_workout_templates.sql
-- Workout templates: a program with several days (Day 1, Day 2...), each day a workout or a rest day, each with its own
-- exercises, optional groups (superset, circuit...) and the settings a client needs to do it. The coach assigns a template
-- on a weekday for a number of weeks. Assigning COPIES the template into the client's workouts, so a later edit to the
-- template does not change what was already given.
--
-- 1. exercises: a type (strength, cardio, timed, mobility), a description, a video and a thumbnail. The library is still
--    the exercises table: account_id null is the starter library every coach sees, and an account's own rows are its own.
-- 2. workout_templates, template_days, exercise_groups, template_exercises: the templates. The coach of the account reads
--    and writes them. save_workout_template writes a whole template in one call.
-- 3. assignments and assignment_exercises: the copy keeps the settings of each exercise (track, warm-up sets, tempo,
--    intensity, rest as the coach wrote it, instructions, the alternative, the group and whether to ask for RPE).
-- 4. set_logs.rpe: the client's rating of a set, 1 to 10, when the coach asks for it.
-- 5. assign_workout_template: copies a template onto a client's calendar.
-- Safe to run twice.
-- =====================================================================

begin;

-- 1. Exercise library.
alter table public.exercises add column if not exists type text not null default 'strength'
  check (type in ('strength', 'cardio', 'timed', 'mobility'));
alter table public.exercises add column if not exists description text
  check (description is null or char_length(description) <= 1000);
alter table public.exercises add column if not exists video_url text
  check (video_url is null or (char_length(video_url) <= 500 and video_url ~* '^https://'));
alter table public.exercises add column if not exists thumbnail_url text
  check (thumbnail_url is null or (char_length(thumbnail_url) <= 500 and thumbnail_url ~* '^https://'));
update public.exercises set type = 'cardio' where muscle_group = 'Cardio' and type = 'strength';

-- 2. Templates.
create table if not exists public.workout_templates (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  notes text check (notes is null or char_length(notes) <= 1000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, account_id)
);

create table if not exists public.template_days (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  template_id uuid not null,
  position int not null check (position >= 0),
  name text not null check (char_length(name) between 1 and 80),
  kind text not null default 'workout' check (kind in ('workout', 'rest')),
  notes text check (notes is null or char_length(notes) <= 1000),
  unique (template_id, position),
  unique (id, account_id),
  foreign key (template_id, account_id) references public.workout_templates (id, account_id) on delete cascade
);

create table if not exists public.exercise_groups (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  day_id uuid not null,
  label text not null check (char_length(label) between 1 and 40),
  rounds int not null default 1 check (rounds between 1 and 20),
  position int not null default 0 check (position >= 0),
  foreign key (day_id, account_id) references public.template_days (id, account_id) on delete cascade
);

create table if not exists public.template_exercises (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  day_id uuid not null,
  exercise_id uuid not null references public.exercises (id),
  position int not null check (position >= 0),
  group_id uuid references public.exercise_groups (id) on delete set null,
  track text not null default 'strength' check (track in ('strength', 'cardio', 'timed')),
  warmup_sets int not null default 0 check (warmup_sets between 0 and 10),
  working_sets int not null default 3 check (working_sets between 1 and 10),
  reps text check (reps is null or char_length(reps) <= 20),
  distance_or_time text check (distance_or_time is null or char_length(distance_or_time) <= 40),
  intensity text check (intensity is null or char_length(intensity) <= 40),
  tempo text check (tempo is null or char_length(tempo) <= 20),
  rest text check (rest is null or char_length(rest) <= 20),
  ask_rpe boolean not null default false,
  instructions text check (instructions is null or char_length(instructions) <= 500),
  alternative_exercise_id uuid references public.exercises (id) on delete set null,
  unique (day_id, position),
  foreign key (day_id, account_id) references public.template_days (id, account_id) on delete cascade
);

create index if not exists template_days_template on public.template_days (template_id);
create index if not exists exercise_groups_day on public.exercise_groups (day_id);
create index if not exists template_exercises_day on public.template_exercises (day_id);

alter table public.workout_templates enable row level security;
alter table public.template_days enable row level security;
alter table public.exercise_groups enable row level security;
alter table public.template_exercises enable row level security;

drop policy if exists workout_templates_coach_all on public.workout_templates;
create policy workout_templates_coach_all on public.workout_templates for all to authenticated
  using (public.is_coach_of(account_id)) with check (public.is_coach_of(account_id));
drop policy if exists template_days_coach_all on public.template_days;
create policy template_days_coach_all on public.template_days for all to authenticated
  using (public.is_coach_of(account_id)) with check (public.is_coach_of(account_id));
drop policy if exists exercise_groups_coach_all on public.exercise_groups;
create policy exercise_groups_coach_all on public.exercise_groups for all to authenticated
  using (public.is_coach_of(account_id)) with check (public.is_coach_of(account_id));
drop policy if exists template_exercises_coach_all on public.template_exercises;
create policy template_exercises_coach_all on public.template_exercises for all to authenticated
  using (public.is_coach_of(account_id)) with check (public.is_coach_of(account_id));

drop trigger if exists workout_templates_touch_updated_at on public.workout_templates;
create trigger workout_templates_touch_updated_at before update on public.workout_templates
  for each row execute function public.touch_updated_at();

revoke all on public.workout_templates, public.template_days, public.exercise_groups, public.template_exercises from anon, authenticated;
grant select, insert, update, delete on public.workout_templates, public.template_days, public.exercise_groups, public.template_exercises to authenticated;

-- 3. The copy in the client's workouts.
alter table public.assignments add column if not exists program_name text
  check (program_name is null or char_length(program_name) <= 80);
alter table public.assignments add column if not exists program_notes text
  check (program_notes is null or char_length(program_notes) <= 1000);

alter table public.assignment_exercises add column if not exists track text not null default 'strength'
  check (track in ('strength', 'cardio', 'timed'));
alter table public.assignment_exercises add column if not exists warmup_sets int not null default 0
  check (warmup_sets between 0 and 10);
alter table public.assignment_exercises add column if not exists distance_or_time text
  check (distance_or_time is null or char_length(distance_or_time) <= 40);
alter table public.assignment_exercises add column if not exists intensity text
  check (intensity is null or char_length(intensity) <= 40);
alter table public.assignment_exercises add column if not exists tempo text
  check (tempo is null or char_length(tempo) <= 20);
alter table public.assignment_exercises add column if not exists rest_text text
  check (rest_text is null or char_length(rest_text) <= 20);
alter table public.assignment_exercises add column if not exists ask_rpe boolean not null default false;
alter table public.assignment_exercises add column if not exists instructions text
  check (instructions is null or char_length(instructions) <= 500);
alter table public.assignment_exercises add column if not exists alternative_exercise_id uuid references public.exercises (id) on delete set null;
alter table public.assignment_exercises add column if not exists alternative_exercise_name text
  check (alternative_exercise_name is null or char_length(alternative_exercise_name) <= 80);
alter table public.assignment_exercises add column if not exists group_label text
  check (group_label is null or char_length(group_label) <= 40);
alter table public.assignment_exercises add column if not exists group_rounds int
  check (group_rounds is null or group_rounds between 1 and 20);

-- 4. The client's rating of a set.
alter table public.set_logs add column if not exists rpe int check (rpe is null or rpe between 1 and 10);

-- 5. Save a whole template in one call. p_days is a list of days; each day has a name, a kind, notes, its groups (with a
--    key the exercises use to join them) and its exercises. An exercise must be in the starter library or in this
--    account's own library, and so must its alternative.
create or replace function public.save_workout_template(
  p_account_id uuid,
  p_template_id uuid,
  p_name text,
  p_notes text,
  p_days jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_template uuid;
  v_index int;
  v_day jsonb;
  v_day_id uuid;
  v_group jsonb;
  v_group_id uuid;
  v_map jsonb;
  v_ex jsonb;
  v_pos int;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  if not public.is_coach_of(p_account_id) then
    raise exception 'not_allowed';
  end if;
  if jsonb_typeof(p_days) is distinct from 'array' or jsonb_array_length(p_days) = 0 then
    raise exception 'invalid_input';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_days) as d(day)
    cross join lateral jsonb_array_elements(coalesce(d.day -> 'exercises', '[]'::jsonb)) as e(ex)
    left join public.exercises x on x.id = nullif(e.ex ->> 'exercise_id', '')::uuid
    where x.id is null or (x.account_id is not null and x.account_id <> p_account_id)
  ) then
    raise exception 'exercise_not_allowed';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_days) as d(day)
    cross join lateral jsonb_array_elements(coalesce(d.day -> 'exercises', '[]'::jsonb)) as e(ex)
    left join public.exercises x on x.id = nullif(e.ex ->> 'alternative_exercise_id', '')::uuid
    where nullif(e.ex ->> 'alternative_exercise_id', '') is not null
      and (x.id is null or (x.account_id is not null and x.account_id <> p_account_id))
  ) then
    raise exception 'exercise_not_allowed';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_days) as d(day)
    where coalesce(d.day ->> 'kind', 'workout') = 'workout'
      and jsonb_array_length(coalesce(d.day -> 'exercises', '[]'::jsonb)) = 0
  ) then
    raise exception 'invalid_input';
  end if;

  if p_template_id is null then
    insert into public.workout_templates (account_id, name, notes, created_by)
    values (p_account_id, btrim(p_name), nullif(btrim(coalesce(p_notes, '')), ''), auth.uid())
    returning id into v_template;
  else
    update public.workout_templates
    set name = btrim(p_name),
        notes = nullif(btrim(coalesce(p_notes, '')), '')
    where id = p_template_id and account_id = p_account_id
    returning id into v_template;
    if v_template is null then
      raise exception 'not_found';
    end if;
    delete from public.template_days where template_id = v_template;
  end if;

  for v_index in 0 .. jsonb_array_length(p_days) - 1 loop
    v_day := p_days -> v_index;
    insert into public.template_days (account_id, template_id, position, name, kind, notes)
    values (
      p_account_id,
      v_template,
      v_index,
      btrim(coalesce(v_day ->> 'name', '')),
      coalesce(v_day ->> 'kind', 'workout'),
      nullif(btrim(coalesce(v_day ->> 'notes', '')), '')
    )
    returning id into v_day_id;

    v_map := '{}'::jsonb;
    for v_group in select value from jsonb_array_elements(coalesce(v_day -> 'groups', '[]'::jsonb)) as g(value) loop
      insert into public.exercise_groups (account_id, day_id, label, rounds, position)
      values (
        p_account_id,
        v_day_id,
        btrim(coalesce(v_group ->> 'label', '')),
        coalesce((v_group ->> 'rounds')::int, 1),
        coalesce((v_group ->> 'position')::int, 0)
      )
      returning id into v_group_id;
      v_map := v_map || jsonb_build_object(coalesce(v_group ->> 'key', ''), v_group_id::text);
    end loop;

    for v_ex, v_pos in
      select t.value, (t.ord - 1)::int
      from jsonb_array_elements(coalesce(v_day -> 'exercises', '[]'::jsonb)) with ordinality as t(value, ord)
    loop
      insert into public.template_exercises (
        account_id, day_id, exercise_id, position, group_id, track, warmup_sets, working_sets, reps,
        distance_or_time, intensity, tempo, rest, ask_rpe, instructions, alternative_exercise_id
      )
      values (
        p_account_id,
        v_day_id,
        (v_ex ->> 'exercise_id')::uuid,
        v_pos,
        nullif(v_map ->> coalesce(v_ex ->> 'group_key', ''), '')::uuid,
        coalesce(v_ex ->> 'track', 'strength'),
        coalesce((v_ex ->> 'warmup_sets')::int, 0),
        coalesce((v_ex ->> 'working_sets')::int, 3),
        nullif(btrim(coalesce(v_ex ->> 'reps', '')), ''),
        nullif(btrim(coalesce(v_ex ->> 'distance_or_time', '')), ''),
        nullif(btrim(coalesce(v_ex ->> 'intensity', '')), ''),
        nullif(btrim(coalesce(v_ex ->> 'tempo', '')), ''),
        nullif(btrim(coalesce(v_ex ->> 'rest', '')), ''),
        coalesce((v_ex ->> 'ask_rpe')::boolean, false),
        nullif(btrim(coalesce(v_ex ->> 'instructions', '')), ''),
        nullif(v_ex ->> 'alternative_exercise_id', '')::uuid
      );
    end loop;
  end loop;

  return v_template;
end;
$$;

-- Put a template on a client's calendar. Each workout day lands on its weekday, on or after the start date, for the
-- number of weeks asked. p_weekdays maps a day's position to a weekday, Monday 0 to Sunday 6. A day with no weekday is
-- not scheduled. Each workout becomes an assignment with a copy of its exercises.
create or replace function public.assign_workout_template(
  p_client_id uuid,
  p_template_id uuid,
  p_start date,
  p_weeks int,
  p_weekdays jsonb
)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account uuid;
  v_program_name text;
  v_program_notes text;
  v_day record;
  v_dow int;
  v_offset int;
  v_week int;
  v_date date;
  v_assignment uuid;
  v_count int := 0;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select c.account_id into v_account from public.clients c where c.id = p_client_id;
  if v_account is null or not public.is_coach_of(v_account) then
    raise exception 'not_found';
  end if;
  select t.name, t.notes into v_program_name, v_program_notes
  from public.workout_templates t
  where t.id = p_template_id and t.account_id = v_account;
  if not found then
    raise exception 'not_found';
  end if;
  if p_start is null or p_weeks is null or p_weeks < 1 or p_weeks > 12 or jsonb_typeof(coalesce(p_weekdays, 'null'::jsonb)) is distinct from 'object' then
    raise exception 'invalid_input';
  end if;

  for v_day in
    select d.id, d.position, d.name, d.notes
    from public.template_days d
    where d.template_id = p_template_id and d.kind = 'workout'
    order by d.position
  loop
    if (p_weekdays ->> v_day.position::text) is null then
      continue;
    end if;
    v_dow := (p_weekdays ->> v_day.position::text)::int;
    if v_dow < 0 or v_dow > 6 then
      raise exception 'invalid_input';
    end if;
    -- The first date on that weekday on or after the start, counting Monday as the first day of the week.
    v_offset := (v_dow - (extract(isodow from p_start)::int - 1) + 7) % 7;

    for v_week in 0 .. p_weeks - 1 loop
      v_date := p_start + v_offset + 7 * v_week;

      insert into public.assignments (account_id, client_id, workout_name, workout_notes, assigned_on, created_by, program_name, program_notes)
      values (v_account, p_client_id, v_day.name, v_day.notes, v_date, auth.uid(), v_program_name, v_program_notes)
      returning id into v_assignment;

      insert into public.assignment_exercises (
        account_id, client_id, assignment_id, position, exercise_id,
        exercise_name, muscle_group, equipment, cue, sets, reps, rest_seconds,
        track, warmup_sets, distance_or_time, intensity, tempo, rest_text, ask_rpe, instructions,
        alternative_exercise_id, alternative_exercise_name, group_label, group_rounds
      )
      select
        v_account,
        p_client_id,
        v_assignment,
        te.position,
        x.id,
        x.name,
        x.muscle_group,
        x.equipment,
        x.cue,
        te.working_sets,
        coalesce(te.reps, te.distance_or_time, '-'),
        least(600, greatest(0,
          case
            when te.rest ~* 'min' then coalesce(nullif(regexp_replace(te.rest, '[^0-9]', '', 'g'), '')::int, 1) * 60
            else coalesce(nullif(regexp_replace(te.rest, '[^0-9]', '', 'g'), '')::int, 90)
          end)),
        te.track,
        te.warmup_sets,
        te.distance_or_time,
        te.intensity,
        te.tempo,
        te.rest,
        te.ask_rpe,
        te.instructions,
        te.alternative_exercise_id,
        alt.name,
        g.label,
        g.rounds
      from public.template_exercises te
      join public.exercises x on x.id = te.exercise_id
      left join public.exercises alt on alt.id = te.alternative_exercise_id
      left join public.exercise_groups g on g.id = te.group_id
      where te.day_id = v_day.id
      order by te.position;

      v_count := v_count + 1;
    end loop;
  end loop;

  return v_count;
end;
$$;

revoke execute on function public.save_workout_template(uuid, uuid, text, text, jsonb) from public, anon;
grant execute on function public.save_workout_template(uuid, uuid, text, text, jsonb) to authenticated;
revoke execute on function public.assign_workout_template(uuid, uuid, date, int, jsonb) from public, anon;
grant execute on function public.assign_workout_template(uuid, uuid, date, int, jsonb) to authenticated;

commit;
