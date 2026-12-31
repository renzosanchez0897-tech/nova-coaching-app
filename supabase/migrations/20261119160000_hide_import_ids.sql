-- =====================================================================
-- 20261119160000_hide_import_ids.sql
-- Hides the import's own identifiers from the coach session and the client session. A new file. The older migrations
-- are not edited.
--
-- A. clients.import_source, clients.external_id and clients.import_batch_id are no longer readable by authenticated.
--    The table-level select grant is replaced by one grant per column, without these three. Every other column of
--    clients keeps its read grant, and RLS (clients_select) is unchanged. Insert, update and delete grants are unchanged.
--    Anon is not changed.
-- B. import_match_index(p_account): the owner's read of the matching index the import needs. Owner only, the same check
--    as import_apply and import_rollback (is_owner_of). It returns four lists as one jsonb object:
--      clients         id, import_source, external_id, contact_email, status
--      supplements     id, name, import_source, external_id
--      habit_answers   client_id, log_date, question_text, import_source, external_id
--      coach_notes     client_id, body, import_source, external_id
--    These are the tables the importer matches by external id. body_metrics and imported_submissions are not read by the
--    importer, so they are not in the list.
--
-- Safe to run twice: create or replace, revoke and grant are repeatable, and the column grants are rebuilt each time.
-- =====================================================================

begin;

create or replace function public.import_match_index(p_account uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  -- Owner only, as for the import itself.
  if not public.is_owner_of(p_account) then
    raise exception 'not_allowed';
  end if;
  return jsonb_build_object(
    'clients', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'import_source', c.import_source, 'external_id', c.external_id,
        'contact_email', c.contact_email, 'status', c.status
      ) order by c.id)
      from public.clients c
      where c.account_id = p_account
    ), '[]'::jsonb),
    'supplements', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'import_source', s.import_source, 'external_id', s.external_id
      ) order by s.id)
      from public.supplements s
      where s.account_id = p_account
    ), '[]'::jsonb),
    'habit_answers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'client_id', h.client_id, 'log_date', h.log_date, 'question_text', h.question_text,
        'import_source', h.import_source, 'external_id', h.external_id
      ) order by h.id)
      from public.imported_habit_answers h
      where h.account_id = p_account
    ), '[]'::jsonb),
    'coach_notes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'client_id', n.client_id, 'body', n.body, 'import_source', n.import_source, 'external_id', n.external_id
      ) order by n.id)
      from public.client_coach_notes n
      where n.account_id = p_account
    ), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.import_match_index(uuid) from public, anon;
grant execute on function public.import_match_index(uuid) to authenticated;

-- A. Column-level read of clients for authenticated: every column except the three import identifiers.
revoke select on public.clients from authenticated;

do $$
declare
  c record;
begin
  for c in
    select column_name
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'clients'
      and column_name not in ('import_source', 'external_id', 'import_batch_id')
  loop
    execute format('grant select (%I) on public.clients to authenticated', c.column_name);
  end loop;
end;
$$;

commit;
