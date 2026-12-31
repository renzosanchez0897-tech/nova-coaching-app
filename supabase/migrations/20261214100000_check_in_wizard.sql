-- =====================================================================
-- 20261214100000_check_in_wizard.sql
-- Client app phase 4 (Check-In tab).
--
-- 1. clients.checkins_enabled, clients.checkins_start_on, clients.daily_log_trackers
--                            the coach's "No check-ins" switch, the optional Check-Ins Start date, and which Daily Log
--                            trackers the client sees. Coaches change them only through the two functions below.
-- 2. add_check_in_wizard_questions / add_daily_log_tracker_questions
--                            the questions of the 3-step check-in, and the Daily Log's HRV, workout and meal plan
--                            questions. Every one carries config.key, which the app reads instead of the label.
--                            Weight is stored in kg and body measurements in cm; the app converts for display.
-- 3. ensure_default_forms    new accounts get the 3-step check-in and the Daily Log with every tracker.
-- 4. The old weekly check-in is replaced, as the coach asked: every version of each account's weekly check-in, with
--    its submissions and answers, is deleted, and the new check-in is assigned to the account's active clients. A
--    coach's own check-in forms (active, not the weekly check-in) are kept. Uploaded files are not touched here.
-- 5. ensure_my_check_in_forms()
--                            a client with no check-in form (unless check-ins are off) or no Daily Log form gets the
--                            account's default one when they open the Check-In tab.
-- 6. submit_form             a check-in can be changed until the coach reviews it, and a client sends one per week.
-- 7. set_client_check_ins / set_client_daily_log_trackers
--                            the coach's schedule (on or off, day, every 1 to 4 weeks, start date) and trackers.
-- 8. audit_events            the audit list gains these two coach tools and set_client_step_goal, which was missing:
--                            its saves went through, but the audit row was refused and the coach saw an error.
-- =====================================================================

begin;

-- 1. The coach's settings for one client.
alter table public.clients add column if not exists checkins_enabled boolean not null default true;
alter table public.clients add column if not exists checkins_start_on date;
alter table public.clients add column if not exists daily_log_trackers text[] not null
  default array['weight', 'sleep', 'hrv', 'energy', 'mood', 'workout', 'meal_plan', 'meals', 'supplements']::text[];
alter table public.clients drop constraint if exists clients_daily_log_trackers_known;
alter table public.clients add constraint clients_daily_log_trackers_known check (
  daily_log_trackers <@ array['weight', 'sleep', 'hrv', 'energy', 'mood', 'workout', 'meal_plan', 'meals', 'supplements']::text[]
);
grant select (checkins_enabled, checkins_start_on, daily_log_trackers) on public.clients to authenticated;

-- 2. The questions. Only this migration and the functions below call these two.
create or replace function public.add_check_in_wizard_questions(p_account_id uuid, p_form_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.form_questions (account_id, form_id, position, type, label, required, options, unit, min_value, max_value, config)
  values
    (p_account_id, p_form_id, 0, 'number', 'Weight', false, '[]', 'kg', 20, 500, '{"key": "weight"}'),
    (p_account_id, p_form_id, 1, 'scale', 'Energy level', true, '[]', null, 1, 10, '{"key": "energy"}'),
    (p_account_id, p_form_id, 2, 'scale', 'Sleep quality', true, '[]', null, 1, 10, '{"key": "sleep_quality"}'),
    (p_account_id, p_form_id, 3, 'scale', 'Stress level', true, '[]', null, 1, 10, '{"key": "stress"}'),
    (p_account_id, p_form_id, 4, 'scale', 'Digestion quality', true, '[]', null, 1, 10, '{"key": "digestion"}'),
    (p_account_id, p_form_id, 5, 'scale', 'Training recovery', true, '[]', null, 1, 10, '{"key": "recovery"}'),
    (p_account_id, p_form_id, 6, 'number', 'Sleep hours', true, '[]', 'hours', 0, 12, '{"key": "sleep_hours"}'),
    (p_account_id, p_form_id, 7, 'multiple_choice', 'Symptoms', false,
      '["Headaches", "Bloating", "Constipation", "Cravings", "Low appetite", "Fatigue", "Muscle soreness", "Joint pain", "Low mood", "Irritability"]',
      null, null, null, '{"key": "symptoms"}'),
    (p_account_id, p_form_id, 8, 'short_text', 'Workout completed', false, '[]', null, null, null, '{"key": "workout"}'),
    (p_account_id, p_form_id, 9, 'single_choice', 'Meal plan followed', false,
      '["Fully", "Mostly", "Partly", "Not following a plan"]', null, null, null, '{"key": "meal_plan"}'),
    (p_account_id, p_form_id, 10, 'photo', 'Progress photos', false, '["Front", "Side", "Back", "Misc"]', null, null, null,
      '{"key": "photos", "count": 0, "captions": "off"}'),
    (p_account_id, p_form_id, 11, 'number', 'Waist', false, '[]', 'cm', 20, 300, '{"key": "waist"}'),
    (p_account_id, p_form_id, 12, 'number', 'Hips', false, '[]', 'cm', 20, 300, '{"key": "hips"}'),
    (p_account_id, p_form_id, 13, 'number', 'Chest', false, '[]', 'cm', 20, 300, '{"key": "chest"}'),
    (p_account_id, p_form_id, 14, 'number', 'Arms', false, '[]', 'cm', 10, 150, '{"key": "arms"}'),
    (p_account_id, p_form_id, 15, 'number', 'Legs', false, '[]', 'cm', 10, 150, '{"key": "legs"}'),
    (p_account_id, p_form_id, 16, 'text', 'Notes for your coach', false, '[]', null, null, null, '{"key": "notes", "multiline": true}');
$$;

-- The Daily Log: the first five questions get their keys, and HRV, workout and meal plan are added once.
create or replace function public.add_daily_log_tracker_questions(p_account_id uuid, p_form_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_next int;
begin
  update public.form_questions q
     set config = q.config || jsonb_build_object('key', k.key)
    from (values ('Weight', 'number', 'weight'), ('Sleep', 'number', 'sleep'), ('Energy', 'rating', 'energy'),
                 ('Mood', 'rating', 'mood'), ('Notes', 'long_text', 'notes')) as k(label, type, key)
   where q.form_id = p_form_id and q.label = k.label and q.type = k.type and not (q.config ? 'key');

  if exists (select 1 from public.form_questions q where q.form_id = p_form_id and q.config ->> 'key' = 'hrv') then
    return;
  end if;
  select coalesce(max(q.position), -1) + 1 into v_next from public.form_questions q where q.form_id = p_form_id;
  insert into public.form_questions (account_id, form_id, position, type, label, required, options, unit, min_value, max_value, config)
  values
    (p_account_id, p_form_id, v_next, 'number', 'HRV', false, '[]', 'ms', 1, 300, '{"key": "hrv"}'),
    (p_account_id, p_form_id, v_next + 1, 'short_text', 'Workout completed', false, '[]', null, null, null, '{"key": "workout"}'),
    (p_account_id, p_form_id, v_next + 2, 'single_choice', 'Meal plan followed', false,
      '["Fully", "Mostly", "Partly", "Not following a plan"]', null, null, null, '{"key": "meal_plan"}');
end;
$$;

-- 3. The default forms of one account. Idempotent: an account that has them gets nothing new, except that its Daily Log
--    gains the tracker questions once.
create or replace function public.ensure_default_forms(p_account_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_form_id uuid;
begin
  if not exists (select 1 from public.accounts a where a.id = p_account_id) then
    raise exception 'not_found';
  end if;

  if not exists (select 1 from public.forms f where f.account_id = p_account_id and f.system_key = 'weekly_check_in') then
    insert into public.forms (account_id, type, title, description, system_key)
    values (p_account_id, 'check_in', 'Weekly check-in', 'Your week, your body and notes for your coach.', 'weekly_check_in')
    returning id into v_form_id;
    perform public.add_check_in_wizard_questions(p_account_id, v_form_id);
  end if;

  select f.id into v_form_id from public.forms f where f.account_id = p_account_id and f.system_key = 'daily_log';
  if v_form_id is null then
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
  perform public.add_daily_log_tracker_questions(p_account_id, v_form_id);
end;
$$;

revoke execute on function public.add_check_in_wizard_questions(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.add_daily_log_tracker_questions(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.ensure_default_forms(uuid) from public, anon, authenticated;

-- 4. Replace the old weekly check-in in every account.
-- replace:start
do $$
declare
  a record;
  v_old uuid[];
  v_new uuid;
begin
  for a in select id from public.accounts loop
    -- An account that already has the new check-in is left as it is, so running this twice deletes nothing new.
    if exists (
      select 1 from public.forms f join public.form_questions q on q.form_id = f.id
       where f.account_id = a.id and f.system_key = 'weekly_check_in' and q.config ->> 'key' = 'sleep_quality'
    ) then
      continue;
    end if;
    select coalesce(array_agg(f.id), '{}') into v_old
      from public.forms f
     where f.account_id = a.id and f.type = 'check_in'
       and (f.system_key = 'weekly_check_in' or (f.system_key is null and f.status = 'archived'));
    delete from public.form_submissions s where s.form_id = any (v_old);
    delete from public.forms f where f.id = any (v_old);

    perform public.ensure_default_forms(a.id);
    select f.id into v_new from public.forms f where f.account_id = a.id and f.system_key = 'weekly_check_in';
    insert into public.form_assignments (account_id, client_id, form_id, form_type)
    select a.id, c.id, v_new, 'check_in'
      from public.clients c
     where c.account_id = a.id and c.status = 'active' and c.checkins_enabled
       and not exists (
         select 1 from public.form_assignments fa
          where fa.client_id = c.id and fa.form_type = 'check_in' and fa.ended_at is null
       );
  end loop;
end;
$$;
-- replace:end

-- 5. The client's own default forms, when they open the Check-In tab.
create or replace function public.ensure_my_check_in_forms()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client record;
  v_form uuid;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select c.id, c.account_id, c.checkins_enabled into v_client from public.clients c where c.id = public.my_client_id();
  if v_client.id is null then
    raise exception 'not_allowed';
  end if;
  perform public.ensure_default_forms(v_client.account_id);

  if v_client.checkins_enabled and not exists (
    select 1 from public.form_assignments fa
     where fa.client_id = v_client.id and fa.form_type = 'check_in' and fa.ended_at is null
  ) then
    select f.id into v_form from public.forms f where f.account_id = v_client.account_id and f.system_key = 'weekly_check_in';
    insert into public.form_assignments (account_id, client_id, form_id, form_type)
    values (v_client.account_id, v_client.id, v_form, 'check_in');
  end if;

  if not exists (
    select 1 from public.form_assignments fa
     where fa.client_id = v_client.id and fa.form_type = 'daily_habits' and fa.ended_at is null
  ) then
    select f.id into v_form from public.forms f where f.account_id = v_client.account_id and f.system_key = 'daily_log';
    insert into public.form_assignments (account_id, client_id, form_id, form_type)
    values (v_client.account_id, v_client.id, v_form, 'daily_habits');
  end if;
end;
$$;

revoke execute on function public.ensure_my_check_in_forms() from public, anon;
grant execute on function public.ensure_my_check_in_forms() to authenticated;

-- 6. submit_form. Everything from the video version is kept, except the rule for a day that was already sent: a Daily
--    Log can still be replaced for two days, a check-in can be changed until the coach has reviewed it, and a client
--    sends one check-in per week (Monday to Sunday) on each check-in form.
create or replace function public.submit_form(p_form_id uuid, p_answers jsonb, p_for_date date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.forms%rowtype;
  v_client_id uuid;
  q record;
  v jsonb;
  e jsonb;
  v_number numeric;
  v_stars int;
  v_existing uuid;
  v_sid uuid;
  v_prefix text;
  v_path text;
  v_count int;
  v_reviewed timestamptz;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  v_client_id := public.my_client_id();
  if v_client_id is null then
    raise exception 'not_allowed';
  end if;
  select * into f from public.forms where id = p_form_id;
  if f.id is null or not exists (
    select 1 from public.form_assignments fa
    where fa.form_id = f.id and fa.client_id = v_client_id and fa.ended_at is null
  ) then
    raise exception 'not_allowed';
  end if;
  if f.status <> 'active' then
    raise exception 'form_archived';
  end if;
  if p_for_date is null or p_for_date > current_date then
    raise exception 'invalid_input';
  end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception 'invalid_answer';
  end if;
  if exists (
    select 1 from jsonb_object_keys(p_answers) k
    where not exists (select 1 from public.form_questions fq where fq.form_id = f.id and fq.id::text = k)
  ) then
    raise exception 'invalid_answer';
  end if;

  select s.id, s.reviewed_at into v_existing, v_reviewed from public.form_submissions s
   where s.client_id = v_client_id and s.form_id = f.id and s.for_date = p_for_date;
  if f.type = 'check_in' and exists (
    select 1 from public.form_submissions s
     where s.client_id = v_client_id and s.form_id = f.id and s.for_date <> p_for_date
       and date_trunc('week', s.for_date) = date_trunc('week', p_for_date)
  ) then
    raise exception 'already_submitted';
  end if;
  if v_existing is not null then
    if f.type = 'daily_habits' then
      if p_for_date < current_date - 2 then
        raise exception 'already_submitted';
      end if;
    elsif f.type = 'check_in' then
      if v_reviewed is not null then
        raise exception 'already_reviewed';
      end if;
    else
      raise exception 'already_submitted';
    end if;
    delete from public.form_answers where submission_id = v_existing;
    update public.form_submissions
       set submitted_at = case when f.type = 'daily_habits' then now() else submitted_at end, updated_at = now()
     where id = v_existing;
    v_sid := v_existing;
  else
    insert into public.form_submissions (account_id, client_id, form_id, for_date)
    values (f.account_id, v_client_id, f.id, p_for_date)
    returning id into v_sid;
  end if;

  v_prefix := f.account_id::text || '/' || v_client_id::text || '/';

  for q in select * from public.form_questions where form_id = f.id order by position loop
    v := p_answers -> q.id::text;
    if v is null or jsonb_typeof(v) = 'null'
       or (jsonb_typeof(v) = 'string' and btrim(v #>> '{}') = '')
       or (jsonb_typeof(v) = 'array' and jsonb_array_length(v) = 0) then
      if q.required then
        raise exception 'answer_required';
      end if;
      continue;
    end if;

    case q.type
      when 'number', 'rating' then
        if jsonb_typeof(v) <> 'number' then
          raise exception 'invalid_answer';
        end if;
        v_number := (v #>> '{}')::numeric;
        if q.type = 'rating' and v_number <> trunc(v_number) then
          raise exception 'invalid_answer';
        end if;
        if (q.min_value is not null and v_number < q.min_value) or (q.max_value is not null and v_number > q.max_value) then
          raise exception 'out_of_range';
        end if;
      when 'scale' then
        if jsonb_typeof(v) <> 'number' then
          raise exception 'invalid_answer';
        end if;
        v_number := (v #>> '{}')::numeric;
        if v_number <> trunc(v_number) then
          raise exception 'invalid_answer';
        end if;
        if v_number < q.min_value or v_number > q.max_value then
          raise exception 'out_of_range';
        end if;
      when 'star_rating' then
        if jsonb_typeof(v) <> 'number' then
          raise exception 'invalid_answer';
        end if;
        v_number := (v #>> '{}')::numeric;
        v_stars := coalesce((q.config ->> 'stars')::int, 5);
        if v_number <> trunc(v_number) then
          raise exception 'invalid_answer';
        end if;
        if v_number < 1 or v_number > v_stars then
          raise exception 'out_of_range';
        end if;
      when 'opinion' then
        if jsonb_typeof(v) <> 'number' then
          raise exception 'invalid_answer';
        end if;
        v_number := (v #>> '{}')::numeric;
        if v_number <> trunc(v_number) then
          raise exception 'invalid_answer';
        end if;
        if v_number < 1 or v_number > 5 then
          raise exception 'out_of_range';
        end if;
      when 'yes_no' then
        if jsonb_typeof(v) <> 'boolean' then
          raise exception 'invalid_answer';
        end if;
      when 'number_pair' then
        if jsonb_typeof(v) <> 'object'
           or jsonb_typeof(v -> 'first') is distinct from 'number'
           or jsonb_typeof(v -> 'second') is distinct from 'number' then
          raise exception 'invalid_answer';
        end if;
      when 'number_note' then
        if jsonb_typeof(v) <> 'object' or jsonb_typeof(v -> 'number') is distinct from 'number' then
          raise exception 'invalid_answer';
        end if;
        v_number := (v ->> 'number')::numeric;
        if (q.min_value is not null and v_number < q.min_value) or (q.max_value is not null and v_number > q.max_value) then
          raise exception 'out_of_range';
        end if;
        if v ? 'note' and (jsonb_typeof(v -> 'note') <> 'string' or char_length(v ->> 'note') > 500) then
          raise exception 'invalid_answer';
        end if;
      when 'text' then
        if jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > 2000 then
          raise exception 'invalid_answer';
        end if;
        if coalesce((q.config ->> 'multiline')::boolean, false) = false and (v #>> '{}') ~ '[\r\n]' then
          raise exception 'invalid_answer';
        end if;
      when 'short_text' then
        if jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > 200 then
          raise exception 'invalid_answer';
        end if;
      when 'long_text' then
        if jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > 2000 then
          raise exception 'invalid_answer';
        end if;
      when 'date' then
        if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' then
          raise exception 'invalid_answer';
        end if;
        begin
          perform (v #>> '{}')::date;
        exception when others then
          raise exception 'invalid_answer';
        end;
      when 'single_choice' then
        if jsonb_typeof(v) <> 'string' or not exists (
          select 1 from jsonb_array_elements_text(q.options) o where o = v #>> '{}'
        ) then
          raise exception 'invalid_answer';
        end if;
      when 'multiple_choice' then
        -- The element alias is "item": "e" is also a variable of this function, which made the query ambiguous.
        if jsonb_typeof(v) <> 'array' or exists (
          select 1 from jsonb_array_elements(v) as item(value)
          where jsonb_typeof(item.value) <> 'string'
             or not exists (select 1 from jsonb_array_elements_text(q.options) o where o = item.value #>> '{}')
        ) then
          raise exception 'invalid_answer';
        end if;
      when 'photo', 'video' then
        -- A list of uploads. Each one is an object with the path of a file the client uploaded, a slot (when the question
        -- has slots) and a caption (when the question asks for one). The object must be in the bucket already.
        if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > (case when q.type = 'video' then 5 else 20 end) then
          raise exception 'invalid_answer';
        end if;
        v_count := jsonb_array_length(v);
        if v_count < coalesce((q.config ->> 'count')::int, 0) then
          raise exception 'invalid_answer';
        end if;
        for e in select value from jsonb_array_elements(v) loop
          if jsonb_typeof(e) <> 'object' or jsonb_typeof(e -> 'path') <> 'string' then
            raise exception 'invalid_answer';
          end if;
          v_path := e ->> 'path';
          if left(v_path, char_length(v_prefix)) <> v_prefix or v_path like '%..%' then
            raise exception 'invalid_answer';
          end if;
          if not exists (
            select 1 from storage.objects o where o.bucket_id = 'client-media' and o.name = v_path
          ) then
            raise exception 'photo_missing';
          end if;
          if jsonb_array_length(q.options) > 0 and not coalesce(q.options ? (e ->> 'slot'), false) then
            raise exception 'invalid_answer';
          end if;
          if coalesce(q.config ->> 'captions', 'off') = 'required' and btrim(coalesce(e ->> 'caption', '')) = '' then
            raise exception 'invalid_answer';
          end if;
          if e ? 'caption' and jsonb_typeof(e -> 'caption') not in ('string', 'null') then
            raise exception 'invalid_answer';
          end if;
        end loop;
      else
        raise exception 'invalid_answer';
    end case;

    insert into public.form_answers (account_id, submission_id, question_id, question_label, value_number, value_text, value_json)
    values (
      f.account_id,
      v_sid,
      q.id,
      q.label,
      case
        when q.type in ('number', 'rating', 'scale', 'star_rating', 'opinion') then (v #>> '{}')::numeric
        when q.type = 'number_note' then (v ->> 'number')::numeric
        when q.type = 'number_pair' then (v ->> 'first')::numeric
      end,
      case
        when q.type in ('short_text', 'long_text', 'date', 'single_choice', 'text') then v #>> '{}'
        when q.type = 'number_note' then v ->> 'note'
      end,
      case when q.type in ('multiple_choice', 'yes_no', 'number_pair', 'number_note', 'photo', 'video') then v end
    );
  end loop;

  return v_sid;
end;
$$;

revoke execute on function public.submit_form(uuid, jsonb, date) from public, anon;
grant execute on function public.submit_form(uuid, jsonb, date) to authenticated;

-- 7. The coach's settings. Only a coach of the client's account can change them.
create or replace function public.set_client_check_ins(
  p_client_id uuid,
  p_enabled boolean,
  p_day text,
  p_every_weeks int,
  p_start_on date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account uuid;
begin
  select c.account_id into v_account from public.clients c where c.id = p_client_id;
  if v_account is null or not public.is_coach_of(v_account) then
    raise exception 'not_found';
  end if;
  if p_enabled is null then
    raise exception 'invalid_input';
  end if;
  if p_enabled and (
    p_day is null or p_day not in ('mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun')
    or p_every_weeks is null or p_every_weeks not between 1 and 4
  ) then
    raise exception 'invalid_input';
  end if;
  if p_start_on is not null and (p_start_on < current_date - 366 or p_start_on > current_date + 366) then
    raise exception 'invalid_input';
  end if;

  -- Turning check-ins off keeps the day and the cadence, so turning them on again brings them back.
  update public.clients
     set checkins_enabled = p_enabled,
         checkin_day = case when p_enabled then p_day else checkin_day end,
         checkin_every_weeks = case when p_enabled then p_every_weeks else checkin_every_weeks end,
         checkins_start_on = p_start_on
   where id = p_client_id;
end;
$$;

create or replace function public.set_client_daily_log_trackers(p_client_id uuid, p_trackers text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account uuid;
  v_known text[] := array['weight', 'sleep', 'hrv', 'energy', 'mood', 'workout', 'meal_plan', 'meals', 'supplements'];
begin
  select c.account_id into v_account from public.clients c where c.id = p_client_id;
  if v_account is null or not public.is_coach_of(v_account) then
    raise exception 'not_found';
  end if;
  if p_trackers is null or not (p_trackers <@ v_known) then
    raise exception 'invalid_input';
  end if;
  update public.clients
     set daily_log_trackers = array(
       select k.key from unnest(v_known) with ordinality as k(key, n) where k.key = any (p_trackers) order by k.n
     )
   where id = p_client_id;
end;
$$;

revoke execute on function public.set_client_check_ins(uuid, boolean, text, int, date) from public, anon;
grant execute on function public.set_client_check_ins(uuid, boolean, text, int, date) to authenticated;
revoke execute on function public.set_client_daily_log_trackers(uuid, text[]) from public, anon;
grant execute on function public.set_client_daily_log_trackers(uuid, text[]) to authenticated;

-- 8. Every registry write tool records one audit row under its own name.
alter table public.audit_events drop constraint if exists audit_events_action_check;
alter table public.audit_events add constraint audit_events_action_check check (action in (
  -- Existing
  'consent_accept', 'client_export', 'client_delete',
  -- Client workspace writes, one per registry tool
  'upsert_goal', 'add_client_note', 'update_client_note', 'update_instructions', 'set_client_tags',
  'update_client_profile', 'set_client_phase', 'update_phase', 'set_intake_profile_field',
  'set_client_step_goal', 'set_client_check_ins', 'set_client_daily_log_trackers',
  -- Written by the database, not by a tool
  'intake.profile_mapped', 'seed_program_phases'
));

commit;
