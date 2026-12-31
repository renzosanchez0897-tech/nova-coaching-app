-- =====================================================================
-- 20261204100000_review_form_check_ins.sql
-- Phase 10, step 7. The coach marks a check-in made on a weekly check-in form as reviewed. The review is kept as the
-- first one, with the coach and the time, the same as the older check-ins.
--
-- Writes: mark_form_submission_reviewed only (security definer, a coach of the submission's account).
-- =====================================================================

create or replace function public.mark_form_submission_reviewed(p_submission_id uuid)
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
  -- The first review is kept. Reviewing again changes nothing.
  if s.reviewed_at is null then
    update public.form_submissions
       set reviewed_at = now(), reviewed_by = auth.uid()
     where id = s.id;
  end if;
end;
$$;

revoke execute on function public.mark_form_submission_reviewed(uuid) from public, anon;
grant execute on function public.mark_form_submission_reviewed(uuid) to authenticated;
