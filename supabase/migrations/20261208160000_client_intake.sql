-- =====================================================================
-- 20261208160000_client_intake.sql
-- The welcome questions. A client answers them once, after the first sign-in, before the rest of the app opens:
-- age, current weight, injuries, the meal plan they follow, their current workout, the supplements they use, and the
-- gym they usually go to.
--
-- 1. forms.system_key may be 'client_intake' (the welcome questions form, one per account).
-- 2. ensure_client_intake: the client's welcome form. It makes the form the first time it is needed, gives it to this
--    client once, and returns its id. The answers go through the forms engine (submit_form), so the coach reads them with
--    the other forms. Only the client calls it; a coach gets nothing.
-- Safe to run twice.
-- =====================================================================

begin;

alter table public.forms drop constraint if exists forms_system_key_check;
alter table public.forms add constraint forms_system_key_check
  check (system_key in ('weekly_check_in', 'daily_log', 'client_intake'));

create or replace function public.ensure_client_intake()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client record;
  v_form uuid;
  v_unit text;
  v_weight_min numeric;
  v_weight_max numeric;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;

  select c.id, c.account_id into v_client from public.clients c where c.id = public.my_client_id();
  if v_client.id is null then
    return null;
  end if;

  select f.id into v_form
  from public.forms f
  where f.account_id = v_client.account_id and f.system_key = 'client_intake';

  if v_form is null then
    select a.weight_unit into v_unit from public.accounts a where a.id = v_client.account_id;
    v_weight_min := case when v_unit = 'kg' then 20 else 45 end;
    v_weight_max := case when v_unit = 'kg' then 500 else 1100 end;

    insert into public.forms (account_id, type, title, description, status, system_key)
    values (
      v_client.account_id,
      'questionnaire',
      'Welcome questions',
      'Answer these once, so your coach can plan your training. Write "none" where a question does not apply.',
      'active',
      'client_intake'
    )
    returning id into v_form;

    insert into public.form_questions (account_id, form_id, position, type, label, required, unit, min_value, max_value)
    values
      (v_client.account_id, v_form, 0, 'number', 'How old are you?', true, 'years', 10, 100),
      (v_client.account_id, v_form, 1, 'number', 'What is your current weight?', true, v_unit, v_weight_min, v_weight_max),
      (v_client.account_id, v_form, 2, 'long_text', 'Do you have any injuries? Tell us where and what happened.', true, null, null, null),
      (v_client.account_id, v_form, 3, 'long_text', 'Which meal plan are you following right now?', true, null, null, null),
      (v_client.account_id, v_form, 4, 'long_text', 'What workout are you doing right now?', true, null, null, null),
      (v_client.account_id, v_form, 5, 'long_text', 'Which supplements are you using?', true, null, null, null),
      (v_client.account_id, v_form, 6, 'short_text', 'Which gym do you usually go to?', true, null, null, null);
  end if;

  if not exists (
    select 1 from public.form_assignments fa
    where fa.client_id = v_client.id and fa.form_id = v_form and fa.ended_at is null
  ) then
    insert into public.form_assignments (account_id, client_id, form_id, form_type, started_at)
    values (v_client.account_id, v_client.id, v_form, 'questionnaire', now());
  end if;

  return v_form;
end;
$$;

revoke execute on function public.ensure_client_intake() from public, anon;
grant execute on function public.ensure_client_intake() to authenticated;

commit;
