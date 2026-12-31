-- =====================================================================
-- 20261121110000_client_tags_grant.sql
-- Blueprint Phase 1. clients is read one column at a time (20261119160000_hide_import_ids.sql revokes the table-wide select),
-- so the tags column that 20261121100000_client_workspace.sql adds needs its own select grant before the coach's list can read it.
-- Like the other columns the coach sets, a client can read their own tags through the same grant. No write grant is added.
-- Safe to run twice.
-- =====================================================================

begin;

grant select (tags) on public.clients to authenticated;

commit;

-- The API server keeps its own copy of the schema; tell it about the new grant.
notify pgrst, 'reload schema';
