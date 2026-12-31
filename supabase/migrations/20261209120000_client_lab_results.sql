-- =====================================================================
-- 20261209120000_client_lab_results.sql
-- The client sees the lab results the coach has confirmed, on the client's Labs tab. Pending results stay with the coach.
--
-- PRIVACY GATE: lab_results (20261126110000_lab_results.sql) was coach-only until the privacy review for lab data is done
-- (docs/upgrade-plan.md, section 4). This file opens the confirmed results to the client, so apply it only once that
-- review has been done or the owner has decided to go ahead.
-- Safe to run twice.
-- =====================================================================

begin;

drop policy if exists lab_results_client_select on public.lab_results;
create policy lab_results_client_select on public.lab_results for select to authenticated
  using (
    client_id = public.my_client_id()
    and account_id = public.my_client_account_id()
    and status = 'confirmed'
  );

commit;
