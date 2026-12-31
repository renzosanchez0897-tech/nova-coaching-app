-- =====================================================================
-- 20261119130000_import_media.sql
-- Build step 4: photos in private storage, and the import zip's upload bucket. A new file. The step 1, history and
-- apply migrations are not edited.
--
-- Buckets (both private):
--   client-media    check-in photos. 15 MB per file. Only image/jpeg, image/png and image/webp.
--                   Objects live at <account id>/<client id>/<file>.
--   import-uploads  the import zip, uploaded by the coach's browser before the import runs. 200 MB. Only application/zip.
--                   Objects live at <account id>/<file>.
-- The size and type limits are set where this Supabase version has the columns (the documents migration's pattern).
--
-- Storage policies: only a coach of the owning account can select, insert or delete an object in its folder. For
-- client-media the client id in the path must also be a client of that account. Clients get no policy at all.
-- Objects are never updated: there is no update policy. Inside a subquery, the object's name is written
-- storage.objects.name: a bare name would read clients.name instead.
--
-- Functions:
--   import_media_record   writes one check_in_media row and its import_batch_rows log, in one call. Called only after
--                         the server has verified the object in storage (its size and type, from storage's own metadata).
--   import_media_paths    the storage paths that one batch created, so a rollback can remove the objects too.
-- Safe to run twice.
-- =====================================================================

begin;

-- The client id from a storage path, or null when the second folder is not a uuid.
create or replace function public.media_client_id_from_path(p_name text)
returns uuid
language sql
stable
set search_path = ''
as $$
  select case
    when (storage.foldername(p_name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then ((storage.foldername(p_name))[2])::uuid
  end;
$$;

revoke execute on function public.media_client_id_from_path(text) from public, anon;
grant execute on function public.media_client_id_from_path(text) to authenticated;

-- ---------------------------------------------------------------------
-- Buckets
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public) values ('client-media', 'client-media', false)
  on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('import-uploads', 'import-uploads', false)
  on conflict (id) do nothing;

do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit') then
    execute $sql$
      update storage.buckets set file_size_limit = 15728640 where id = 'client-media'
    $sql$;
    execute $sql$
      update storage.buckets set file_size_limit = 209715200 where id = 'import-uploads'
    $sql$;
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    execute $sql$
      update storage.buckets set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
      where id = 'client-media'
    $sql$;
    execute $sql$
      update storage.buckets set allowed_mime_types = array['application/zip']
      where id = 'import-uploads'
    $sql$;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Storage policies: coaches of the owning account only
-- ---------------------------------------------------------------------

drop policy if exists client_media_coach_select on storage.objects;
create policy client_media_coach_select on storage.objects for select to authenticated
  using (
    bucket_id = 'client-media'
    and public.is_coach_of(public.account_id_from_path(name))
    and exists (select 1 from public.clients c
                where c.id = public.media_client_id_from_path(storage.objects.name)
                  and c.account_id = public.account_id_from_path(storage.objects.name))
  );

drop policy if exists client_media_coach_insert on storage.objects;
create policy client_media_coach_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'client-media'
    and public.is_coach_of(public.account_id_from_path(name))
    and exists (select 1 from public.clients c
                where c.id = public.media_client_id_from_path(storage.objects.name)
                  and c.account_id = public.account_id_from_path(storage.objects.name))
  );

drop policy if exists client_media_coach_delete on storage.objects;
create policy client_media_coach_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'client-media'
    and public.is_coach_of(public.account_id_from_path(name))
    and exists (select 1 from public.clients c
                where c.id = public.media_client_id_from_path(storage.objects.name)
                  and c.account_id = public.account_id_from_path(storage.objects.name))
  );

drop policy if exists import_uploads_coach_select on storage.objects;
create policy import_uploads_owner_select on storage.objects for select to authenticated
  using (bucket_id = 'import-uploads' and public.is_owner_of(public.account_id_from_path(name)));

drop policy if exists import_uploads_owner_insert on storage.objects;
create policy import_uploads_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'import-uploads' and public.is_owner_of(public.account_id_from_path(name)));

drop policy if exists import_uploads_owner_delete on storage.objects;
create policy import_uploads_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'import-uploads' and public.is_owner_of(public.account_id_from_path(name)));

-- ---------------------------------------------------------------------
-- import_media_record: one photo row, and its log, written together after the object is verified.
-- ---------------------------------------------------------------------

create or replace function public.import_media_record(
  p_account uuid,
  p_batch uuid,
  p_source text,
  p_check_in_external_id text,
  p_media_external_id text,
  p_storage_path text,
  p_mime_type text,
  p_size_bytes int,
  p_row int
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_submission public.imported_submissions%rowtype;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  -- Owner only, as for the import itself.
  if not public.is_owner_of(p_account) then
    raise exception 'not_allowed';
  end if;
  if not exists (select 1 from public.import_batches b
                 where b.id = p_batch and b.account_id = p_account and b.status = 'applied') then
    raise exception 'not_found';
  end if;
  select s.* into v_submission
  from public.imported_submissions s
  where s.account_id = p_account and s.import_source = p_source and s.external_id = p_check_in_external_id
    and s.kind = 'check_in';
  if v_submission.id is null then
    raise exception 'submission_not_found';
  end if;
  -- The object must sit in this account's folder and this client's folder.
  if p_storage_path is null
     or p_storage_path not like (p_account::text || '/' || v_submission.client_id::text || '/%')
     or p_storage_path like '%..%' then
    raise exception 'invalid_input';
  end if;
  if p_mime_type not in ('image/jpeg', 'image/png', 'image/webp') or p_size_bytes not between 1 and 15728640 then
    raise exception 'invalid_input';
  end if;

  insert into public.check_in_media (account_id, client_id, submission_id, kind, storage_path, mime_type, size_bytes,
    import_source, external_id, import_batch_id)
  values (p_account, v_submission.client_id, v_submission.id, 'photo', p_storage_path, p_mime_type, p_size_bytes,
    p_source, p_media_external_id, p_batch)
  returning id into v_id;

  insert into public.import_batch_rows (account_id, batch_id, table_name, record_id, action, external_id, message)
  values (p_account, p_batch, 'check_in_media', v_id, 'created', nullif(p_media_external_id, ''),
    left('check_in_media.csv row ' || p_row::text, 200));

  return v_id;
end;
$$;

-- The storage paths of the photos one batch created. The server removes these objects after a rollback.
create or replace function public.import_media_paths(p_batch uuid)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account uuid;
  v_paths text[];
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select b.account_id into v_account from public.import_batches b where b.id = p_batch;
  if v_account is null or not public.is_owner_of(v_account) then
    raise exception 'not_allowed';
  end if;
  select coalesce(array_agg(cm.storage_path order by cm.storage_path), '{}'::text[]) into v_paths
  from public.check_in_media cm
  join public.import_batch_rows l
    on l.record_id = cm.id and l.table_name = 'check_in_media' and l.batch_id = p_batch and l.action = 'created';
  return v_paths;
end;
$$;

revoke execute on function public.import_media_record(uuid, uuid, text, text, text, text, text, int, int) from public, anon;
revoke execute on function public.import_media_paths(uuid) from public, anon;
grant execute on function public.import_media_record(uuid, uuid, text, text, text, text, text, int, int) to authenticated;
grant execute on function public.import_media_paths(uuid) to authenticated;

commit;
