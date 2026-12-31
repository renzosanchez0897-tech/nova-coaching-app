-- =====================================================================
-- 20261208100000_client_progress.sql
-- The client's progress screen. A client can read a weekly check-in only while the form is assigned to them, so the
-- answers of earlier versions of the check-in would not show. This function returns the client's own weekly check-in
-- answers, from every version, and nothing of anyone else's.
-- =====================================================================

create or replace function public.my_weekly_progress()
returns table (
  submission_id uuid,
  for_date date,
  question_label text,
  value_number numeric,
  value_json jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.for_date, a.question_label, a.value_number, a.value_json
    from public.form_submissions s
    join public.forms f on f.id = s.form_id and f.type = 'check_in'
    join public.form_answers a on a.submission_id = s.id
   where s.client_id = public.my_client_id()
   order by s.for_date, s.submitted_at;
$$;

revoke execute on function public.my_weekly_progress() from public, anon;
grant execute on function public.my_weekly_progress() to authenticated;
