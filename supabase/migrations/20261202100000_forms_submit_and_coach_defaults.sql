-- =====================================================================
-- 20261202100000_forms_submit_and_coach_defaults.sql
-- Phase 10, step 3. submit_form takes the new field types, and a daily log can be changed on its day and the two days
-- before it. A coach can make the default forms (Weekly check-in and Daily log) for her account when she opens Forms.
--
-- The answer shapes the app sends:
--   number, rating, scale, star_rating, opinion   a number
--   number_pair                                   {"first": n, "second": n}
--   number_note                                   {"number": n, "note": "text"} (note optional)
--   text                                          a string (one line unless the question is multi-line)
--   yes_no                                        true or false
--   single_choice, short_text, long_text, date    a string (as before)
--   multiple_choice                               a list of options (as before)
-- =====================================================================

-- A scale needs both bounds, as a rating does.
alter table public.form_questions drop constraint if exists form_questions_scale_bounds;
alter table public.form_questions add constraint form_questions_scale_bounds
  check (type <> 'scale' or (min_value is not null and max_value is not null));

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
  v_number numeric;
  v_stars int;
  v_existing uuid;
  v_sid uuid;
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
  -- Answers for questions this form does not have are refused.
  if exists (
    select 1 from jsonb_object_keys(p_answers) k
    where not exists (select 1 from public.form_questions fq where fq.form_id = f.id and fq.id::text = k)
  ) then
    raise exception 'invalid_answer';
  end if;

  select s.id into v_existing from public.form_submissions s
   where s.client_id = v_client_id and s.form_id = f.id and s.for_date = p_for_date;
  if v_existing is not null then
    -- A daily log can be changed on its day and the two days before. Any other form keeps its first answers.
    if f.type <> 'daily_habits' or p_for_date < current_date - 2 then
      raise exception 'already_submitted';
    end if;
    delete from public.form_answers where submission_id = v_existing;
    update public.form_submissions set submitted_at = now(), updated_at = now() where id = v_existing;
    v_sid := v_existing;
  else
    insert into public.form_submissions (account_id, client_id, form_id, for_date)
    values (f.account_id, v_client_id, f.id, p_for_date)
    returning id into v_sid;
  end if;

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
        if jsonb_typeof(v) <> 'array' or exists (
          select 1 from jsonb_array_elements(v) e
          where jsonb_typeof(e) <> 'string'
             or not exists (select 1 from jsonb_array_elements_text(q.options) o where o = e #>> '{}')
        ) then
          raise exception 'invalid_answer';
        end if;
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
      case when q.type in ('multiple_choice', 'yes_no', 'number_pair', 'number_note') then v end
    );
  end loop;

  return v_sid;
end;
$$;

-- The coach's own account gets its default forms. Only a coach of the account can call it.
create or replace function public.ensure_my_default_forms()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account uuid;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select m.account_id into v_account
    from public.memberships m
   where m.user_id = auth.uid() and m.status = 'active'
   limit 1;
  if v_account is null then
    raise exception 'not_allowed';
  end if;
  perform public.ensure_default_forms(v_account);
end;
$$;

revoke execute on function public.submit_form(uuid, jsonb, date) from public, anon;
grant execute on function public.submit_form(uuid, jsonb, date) to authenticated;
revoke execute on function public.ensure_my_default_forms() from public, anon;
grant execute on function public.ensure_my_default_forms() to authenticated;
