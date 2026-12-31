-- =====================================================================
-- 20261209100000_client_labs.sql
-- Blood work from the client. The client uploads a PDF or an image of a lab report to a private bucket, under the client's
-- own path. The coach of the account sees it on the Labs page, and the client sees and removes their own uploads.
-- Storage bucket: client-labs (private, 15 MB, PDF, JPEG or PNG). The bytes go to storage through a signed upload URL;
-- the app checks the stored object before it writes the row.
-- Safe to run twice.
-- =====================================================================

begin;

insert into storage.buckets (id, name, public) values ('client-labs', 'client-labs', false)
  on conflict (id) do nothing;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types'
  ) then
    execute $sql$
      update storage.buckets
         set file_size_limit = 15728640,
             allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png']
       where id = 'client-labs'
    $sql$;
  end if;
end $$;

-- Storage rules: a client reaches only files under their own account and client path. The coach reads the files of
-- their own account.
drop policy if exists client_labs_client_insert on storage.objects;
create policy client_labs_client_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'client-labs'
    and public.media_client_id_from_path(storage.objects.name) = public.my_client_id()
    and public.account_id_from_path(storage.objects.name) = public.my_client_account_id()
  );

drop policy if exists client_labs_client_select on storage.objects;
create policy client_labs_client_select on storage.objects for select to authenticated
  using (
    bucket_id = 'client-labs'
    and public.media_client_id_from_path(storage.objects.name) = public.my_client_id()
    and public.account_id_from_path(storage.objects.name) = public.my_client_account_id()
  );

drop policy if exists client_labs_client_delete on storage.objects;
create policy client_labs_client_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'client-labs'
    and public.media_client_id_from_path(storage.objects.name) = public.my_client_id()
    and public.account_id_from_path(storage.objects.name) = public.my_client_account_id()
  );

drop policy if exists client_labs_coach_select on storage.objects;
create policy client_labs_coach_select on storage.objects for select to authenticated
  using (
    bucket_id = 'client-labs'
    and public.is_coach_of(public.account_id_from_path(storage.objects.name))
  );

-- ---------------------------------------------------------------------
-- One row per uploaded file. Written by the client after the file is in storage. No update: a client removes a file and
-- uploads it again.
-- ---------------------------------------------------------------------
create table if not exists public.client_lab_uploads (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  uploaded_by uuid references auth.users (id) on delete set null,
  title text not null check (char_length(title) between 1 and 120),
  taken_on date not null,
  storage_path text not null unique check (char_length(storage_path) between 1 and 300),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes integer not null check (size_bytes between 1 and 15728640),
  created_at timestamptz not null default now(),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade,
  check (storage_path like account_id::text || '/' || client_id::text || '/%')
);

create index if not exists client_lab_uploads_client_time on public.client_lab_uploads (client_id, created_at desc);

alter table public.client_lab_uploads enable row level security;

drop policy if exists client_lab_uploads_client_select on public.client_lab_uploads;
create policy client_lab_uploads_client_select on public.client_lab_uploads for select to authenticated
  using (client_id = public.my_client_id() and account_id = public.my_client_account_id());

drop policy if exists client_lab_uploads_coach_select on public.client_lab_uploads;
create policy client_lab_uploads_coach_select on public.client_lab_uploads for select to authenticated
  using (public.is_coach_of(account_id));

drop policy if exists client_lab_uploads_client_insert on public.client_lab_uploads;
create policy client_lab_uploads_client_insert on public.client_lab_uploads for insert to authenticated
  with check (
    client_id = public.my_client_id()
    and account_id = public.my_client_account_id()
    and uploaded_by = auth.uid()
  );

drop policy if exists client_lab_uploads_client_delete on public.client_lab_uploads;
create policy client_lab_uploads_client_delete on public.client_lab_uploads for delete to authenticated
  using (client_id = public.my_client_id() and account_id = public.my_client_account_id());

revoke all on public.client_lab_uploads from anon, authenticated;
grant select, insert, delete on public.client_lab_uploads to authenticated;

commit;
