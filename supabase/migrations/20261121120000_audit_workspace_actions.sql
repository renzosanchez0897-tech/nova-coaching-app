-- =====================================================================
-- 20261121120000_audit_workspace_actions.sql
-- Blueprint Phase 1, decision approved by the coach: widen the list of audit actions so the client workspace writes can
-- be recorded (Part A rule 11). The registry records a write under the tool's name, so the new actions are the write
-- tools' names, plus the intake mapping and the seeding of program phases.
--
-- Every value already allowed stays allowed, so every existing audit row still passes.
-- Safe to run twice.
-- =====================================================================

begin;

alter table public.audit_events drop constraint if exists audit_events_action_check;
alter table public.audit_events add constraint audit_events_action_check check (action in (
  -- Existing
  'consent_accept', 'client_export', 'client_delete',
  -- Phase 1: client workspace writes, one per registry tool
  'upsert_goal', 'add_client_note', 'update_client_note', 'update_instructions', 'set_client_tags',
  'update_client_profile', 'set_client_phase', 'update_phase', 'set_intake_profile_field',
  -- Phase 1: written by the database, not by a tool
  'intake.profile_mapped', 'seed_program_phases'
));

commit;
