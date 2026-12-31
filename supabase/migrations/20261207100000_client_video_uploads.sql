-- =====================================================================
-- 20261207100000_client_video_uploads.sql
-- Videos in a form. A client uploads a short video on a video question of their weekly check-in (or daily log) form,
-- next to the photos. The bytes go to the client-media bucket, under the client's own path, like a photo does. The bucket
-- now takes files up to 100 MB, and the video types as well as the photo types. A photo is still held to 15 MB by the app.
--
-- 1. Bucket: the size limit and the allowed types cover videos too.
-- 2. The weekly check-in builder may publish a video question.
-- 3. submit_form takes video answers, the same list as photos, with at most five videos a question.
-- 4. The coach's edit of an answer keeps the video answers (it dropped the answers of unknown types before).
-- =====================================================================

-- 1. Bucket limits. The guard keeps this working where the bucket table has no such columns.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit') then
    execute $sql$
      update storage.buckets set file_size_limit = 104857600 where id = 'client-media'
    $sql$;
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    execute $sql$
      update storage.buckets
         set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm']
       where id = 'client-media'
    $sql$;
  end if;
end;
$$;

-- 2. The weekly check-in builder publishes video questions too.
create or replace function public.publish_check_in_form(p_title text, p_questions jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account uuid;
  v_old public.forms%rowtype;
  v_new uuid;
  v_question jsonb;
  v_position int := 0;
  v_client record;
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
  if p_title is null or btrim(p_title) = '' or char_length(btrim(p_title)) > 80 then
    raise exception 'invalid_input';
  end if;
  if p_questions is null or jsonb_typeof(p_questions) <> 'array'
     or jsonb_array_length(p_questions) < 1 or jsonb_array_length(p_questions) > 6 then
    raise exception 'invalid_input';
  end if;

  perform public.ensure_default_forms(v_account);
  select * into v_old from public.forms where account_id = v_account and system_key = 'weekly_check_in';
  if v_old.id is null then
    raise exception 'not_found';
  end if;

  update public.forms set status = 'archived', system_key = null where id = v_old.id;
  insert into public.forms (account_id, type, title, description, system_key, version, created_by)
  values (v_account, 'check_in', btrim(p_title), v_old.description, 'weekly_check_in', v_old.version + 1, auth.uid())
  returning id into v_new;

  for v_question in select * from jsonb_array_elements(p_questions) loop
    if (v_question ->> 'type') is null or (v_question ->> 'type') not in (
      'number', 'number_pair', 'number_note', 'text', 'yes_no', 'scale', 'star_rating', 'opinion',
      'single_choice', 'multiple_choice', 'date', 'photo', 'video'
    ) then
      raise exception 'invalid_input';
    end if;
    insert into public.form_questions (account_id, form_id, position, type, label, required, options, unit, min_value, max_value, config)
    values (
      v_account,
      v_new,
      v_position,
      v_question ->> 'type',
      btrim(v_question ->> 'label'),
      coalesce((v_question ->> 'required')::boolean, false),
      coalesce(v_question -> 'options', '[]'::jsonb),
      nullif(v_question ->> 'unit', ''),
      (v_question ->> 'min')::numeric,
      (v_question ->> 'max')::numeric,
      coalesce(v_question -> 'config', '{}'::jsonb)
    );
    v_position := v_position + 1;
  end loop;

  for v_client in
    select fa.client_id from public.form_assignments fa
     where fa.form_id = v_old.id and fa.ended_at is null
  loop
    update public.form_assignments set ended_at = now()
     where form_id = v_old.id and client_id = v_client.client_id and ended_at is null;
    insert into public.form_assignments (account_id, client_id, form_id, form_type)
    values (v_account, v_client.client_id, v_new, 'check_in');
  end loop;

  return v_new;
end;
$$;

-- 3. submit_form, with video answers. Everything from the photo version is kept. A video answer is checked like a photo
--    answer, but a question takes at most five videos (photos up to twenty).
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

  select s.id into v_existing from public.form_submissions s
   where s.client_id = v_client_id and s.form_id = f.id and s.for_date = p_for_date;
  if v_existing is not null then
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
        if jsonb_typeof(v) <> 'array' or exists (
          select 1 from jsonb_array_elements(v) e
          where jsonb_typeof(e) <> 'string'
             or not exists (select 1 from jsonb_array_elements_text(q.options) o where o = e #>> '{}')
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

-- 4. The coach's edit keeps the video answers, as it keeps the photo answers.
create or replace function public.coach_replace_check_in_answers(p_submission_id uuid, p_answers jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.form_submissions%rowtype;
  v_type text;
  q record;
  v jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select * into s from public.form_submissions where id = p_submission_id;
  if s.id is null or not public.is_coach_of(s.account_id) then
    raise exception 'not_allowed';
  end if;
  select f.type into v_type from public.forms f where f.id = s.form_id;
  if v_type is distinct from 'check_in' then
    raise exception 'not_a_check_in';
  end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception 'invalid_answer';
  end if;
  if exists (
    select 1 from jsonb_object_keys(p_answers) k
    where not exists (select 1 from public.form_questions fq where fq.form_id = s.form_id and fq.id::text = k)
  ) then
    raise exception 'invalid_answer';
  end if;

  delete from public.form_answers where submission_id = s.id;
  for q in select * from public.form_questions where form_id = s.form_id order by position loop
    v := p_answers -> q.id::text;
    if v is null or jsonb_typeof(v) = 'null' or (jsonb_typeof(v) = 'string' and btrim(v #>> '{}') = '') then
      if q.required then
        raise exception 'answer_required';
      end if;
      continue;
    end if;
    insert into public.form_answers (account_id, submission_id, question_id, question_label, value_number, value_text, value_json)
    values (
      s.account_id,
      s.id,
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
  update public.form_submissions set updated_at = now() where id = s.id;
end;
$$;

revoke execute on function public.submit_form(uuid, jsonb, date) from public, anon;
grant execute on function public.submit_form(uuid, jsonb, date) to authenticated;
revoke execute on function public.publish_check_in_form(text, jsonb) from public, anon;
grant execute on function public.publish_check_in_form(text, jsonb) to authenticated;
