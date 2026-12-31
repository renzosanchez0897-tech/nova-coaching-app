-- =====================================================================
-- 20261121160000_intake_profile_mapping.sql
-- Blueprint Phase 1, decision approved by the coach: an intake answer can fill only the goal and the timezone. Name,
-- email and birth date stay with the coach (a birth-date change would affect the 18-and-over and minors rules).
--
-- form_questions.profile_field     narrowed from five values to goal and timezone.
-- map_intake_answer               after an answer is saved, a questionnaire answer whose question names a profile field
--                                 updates that field on the client. Check-in and daily-habit answers are never mapped.
--                                 An invalid timezone is left alone. Each mapping writes one audit row.
-- Safe to run twice.
-- =====================================================================

begin;

alter table public.form_questions drop constraint if exists form_questions_profile_field;
alter table public.form_questions add constraint form_questions_profile_field
  check (profile_field is null or profile_field in ('goal', 'timezone'));

create or replace function public.map_intake_answer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  m record;
  v_value text;
begin
  select q.profile_field, s.client_id, s.account_id, f.type into m
  from public.form_submissions s
  join public.forms f on f.id = s.form_id
  left join public.form_questions q on q.id = new.question_id
  where s.id = new.submission_id;

  if m.profile_field is null or m.type <> 'questionnaire' then
    return new;
  end if;
  v_value := nullif(btrim(coalesce(new.value_text, new.value_number::text, '')), '');
  if v_value is null then
    return new;
  end if;

  if m.profile_field = 'goal' then
    update public.clients set goal = left(v_value, 280) where id = m.client_id;
  elsif m.profile_field = 'timezone' then
    if not exists (select 1 from pg_catalog.pg_timezone_names where name = v_value) then
      return new;
    end if;
    update public.clients set timezone = left(v_value, 64) where id = m.client_id;
  end if;

  insert into public.audit_events (account_id, actor_user_id, action, subject_id, actor)
  values (m.account_id, auth.uid(), 'intake.profile_mapped', m.client_id, 'system:intake');
  return new;
end;
$$;

drop trigger if exists form_answers_map_intake on public.form_answers;
create trigger form_answers_map_intake after insert on public.form_answers
  for each row execute function public.map_intake_answer();

commit;
