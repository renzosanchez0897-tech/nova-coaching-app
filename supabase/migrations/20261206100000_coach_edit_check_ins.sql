-- =====================================================================
-- 20261206100000_coach_edit_check_ins.sql
-- The coach can edit the answers of a weekly check-in, and delete it. Both go through these functions only, and both
-- check that the caller is a coach of the check-in's account and that it is a weekly check-in (not a daily log).
--
-- Deleting a check-in made from the old fixed form also deletes its old row, so the old table cannot bring it back.
-- The photos of a deleted check-in are taken out of storage by the app, after this function succeeds.
-- =====================================================================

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
      case when q.type in ('multiple_choice', 'yes_no', 'number_pair', 'number_note', 'photo') then v end
    );
  end loop;
  update public.form_submissions set updated_at = now() where id = s.id;
end;
$$;

create or replace function public.coach_delete_check_in(p_submission_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.form_submissions%rowtype;
  v_type text;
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
  if s.legacy_source = 'check_ins' and s.legacy_id is not null then
    delete from public.check_ins where id = s.legacy_id;
  end if;
  -- The answers go with the submission (on delete cascade).
  delete from public.form_submissions where id = s.id;
end;
$$;

revoke execute on function public.coach_replace_check_in_answers(uuid, jsonb) from public, anon;
grant execute on function public.coach_replace_check_in_answers(uuid, jsonb) to authenticated;
revoke execute on function public.coach_delete_check_in(uuid) from public, anon;
grant execute on function public.coach_delete_check_in(uuid) to authenticated;
