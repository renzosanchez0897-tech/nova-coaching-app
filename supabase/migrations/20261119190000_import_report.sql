-- =====================================================================
-- 20261119190000_import_report.sql
-- Build step 9: the migration report. A new file; the apply, history and media migrations are not edited.
--
-- import_batches.report   the report the run saves once it has applied: the counts from the apply, the rows skipped
--                         (with their file and row), the photos that failed, and the matching counts. Written by
--                         import_save_report, which only the account owner can call, and only for an applied batch.
-- import_batch_counts     created and updated rows of one batch, per client and per table, read from import_batch_rows.
--                         Owner only, and it returns nothing for anyone else. Unchanged rows are not logged one by one,
--                         so they are not in this count; the apply's own totals (in the report) include them.
-- Safe to run twice.
-- =====================================================================

begin;

alter table public.import_batches add column if not exists report jsonb;

create or replace function public.import_save_report(p_batch uuid, p_report jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  if not exists (
    select 1 from public.import_batches b
    where b.id = p_batch and b.status = 'applied' and public.is_owner_of(b.account_id)
  ) then
    raise exception 'not_allowed';
  end if;
  if p_report is null or jsonb_typeof(p_report) <> 'object' or octet_length(p_report::text) > 4000000 then
    raise exception 'invalid_input';
  end if;
  update public.import_batches set report = p_report where id = p_batch;
end;
$$;

-- The client each logged row belongs to. Rows of the account's library (exercises, supplements) have no client.
create or replace function public.import_batch_counts(p_batch uuid)
returns table (client_external_id text, client_name text, data_table text, logged_action text, row_count bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with logged as (
    select r.table_name, r.action, r.record_id
    from public.import_batch_rows r
    join public.import_batches b on b.id = r.batch_id
    where r.batch_id = p_batch and public.is_owner_of(b.account_id)
  ),
  linked as (
    select l.table_name, l.action,
      case l.table_name
        when 'clients' then l.record_id
        when 'body_metrics' then (select x.client_id from public.body_metrics x where x.id = l.record_id)
        when 'check_in_media' then (select x.client_id from public.check_in_media x where x.id = l.record_id)
        when 'imported_submissions' then (select x.client_id from public.imported_submissions x where x.id = l.record_id)
        when 'imported_submission_answers' then (
          select s.client_id from public.imported_submission_answers x
          join public.imported_submissions s on s.id = x.submission_id
          where x.id = l.record_id)
        when 'nutrition_targets' then (select x.client_id from public.nutrition_targets x where x.id = l.record_id)
        when 'programs' then (select x.client_id from public.programs x where x.id = l.record_id)
        when 'program_weeks' then (
          select p.client_id from public.program_weeks x
          join public.programs p on p.id = x.program_id
          where x.id = l.record_id)
        when 'program_days' then (
          select p.client_id from public.program_days x
          join public.programs p on p.id = x.program_id
          where x.id = l.record_id)
        when 'program_day_exercises' then (
          select p.client_id from public.program_day_exercises x
          join public.programs p on p.id = x.program_id
          where x.id = l.record_id)
        when 'meal_plans' then (select x.client_id from public.meal_plans x where x.id = l.record_id)
        when 'meal_plan_meals' then (
          select p.client_id from public.meal_plan_meals x
          join public.meal_plans p on p.id = x.plan_id
          where x.id = l.record_id)
        when 'meal_plan_items' then (
          select p.client_id from public.meal_plan_items x
          join public.meal_plans p on p.id = x.plan_id
          where x.id = l.record_id)
        when 'nutrition_logs' then (select x.client_id from public.nutrition_logs x where x.id = l.record_id)
        when 'workout_logs' then (select x.client_id from public.workout_logs x where x.id = l.record_id)
        when 'supplement_assignments' then (select x.client_id from public.supplement_assignments x where x.id = l.record_id)
        when 'imported_habit_answers' then (select x.client_id from public.imported_habit_answers x where x.id = l.record_id)
        when 'client_coach_notes' then (select x.client_id from public.client_coach_notes x where x.id = l.record_id)
        else null
      end as client_id
    from logged l
  )
  select c.external_id, c.name, linked.table_name, linked.action, count(*)::bigint
  from linked
  left join public.clients c on c.id = linked.client_id
  group by c.external_id, c.name, linked.table_name, linked.action
  order by c.external_id nulls last, linked.table_name, linked.action;
$$;

revoke execute on function public.import_save_report(uuid, jsonb) from public, anon;
grant execute on function public.import_save_report(uuid, jsonb) to authenticated;

revoke execute on function public.import_batch_counts(uuid) from public, anon;
grant execute on function public.import_batch_counts(uuid) to authenticated;

commit;
