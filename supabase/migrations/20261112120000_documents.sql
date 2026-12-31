-- =====================================================================
-- 20261112120000_documents.sql
-- U4 documents: coaches upload PDFs to a private bucket and share each one with chosen clients.
-- Clients read and download only the documents shared with them (S5).
--
-- Storage object path: <account_id>/<document_id>.pdf (the bucket is coach-documents, private).
-- Writes:
--   documents            coaches of the account, through RLS.
--   document_shares      only share_document() and unshare_document(). No direct write grant or policy.
--   storage objects      coaches of the account, in their own account folder. Clients cannot write.
-- Limits: 10 MB and application/pdf, enforced in the table, in the bucket where Supabase supports it,
-- and in the app before upload.
-- =====================================================================

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  storage_path text not null unique,
  mime_type text not null default 'application/pdf' check (mime_type = 'application/pdf'),
  size_bytes bigint not null check (size_bytes between 1 and 10485760),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, account_id),
  -- The object path convention: <account_id>/<document_id>.pdf
  check (storage_path = account_id::text || '/' || id::text || '.pdf')
);

create index documents_account on public.documents (account_id);

-- A share ties a document to a client of the same account. The composite keys enforce that.
create table public.document_shares (
  document_id uuid not null,
  client_id uuid not null,
  account_id uuid not null,
  shared_at timestamptz not null default now(),
  primary key (document_id, client_id),
  foreign key (document_id, account_id) references public.documents (id, account_id) on delete cascade,
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create index document_shares_client on public.document_shares (client_id);

alter table public.documents enable row level security;
alter table public.document_shares enable row level security;

-- Coaches of the account read and write the documents of that account.
create policy documents_coach_all on public.documents for all to authenticated
  using (public.is_coach_of(account_id)) with check (public.is_coach_of(account_id));
-- A client reads a document only when it is shared with them.
create policy documents_client_select on public.documents for select to authenticated
  using (exists (
    select 1 from public.document_shares s
    where s.document_id = documents.id and s.client_id = public.my_client_id()
  ));

create policy document_shares_coach_select on public.document_shares for select to authenticated
  using (public.is_coach_of(account_id));
create policy document_shares_client_select on public.document_shares for select to authenticated
  using (client_id = public.my_client_id());

revoke all on public.documents, public.document_shares from anon, authenticated;
grant select on public.documents, public.document_shares to anon, authenticated;
grant insert, update, delete on public.documents to authenticated;

-- The account id from a storage path, or null when the first folder is not a uuid.
-- A CASE keeps a malformed path from raising an error inside a policy.
create or replace function public.account_id_from_path(p_name text)
returns uuid
language sql
stable
set search_path = ''
as $$
  select case
    when (storage.foldername(p_name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then ((storage.foldername(p_name))[1])::uuid
  end;
$$;

-- The private bucket. The size and type limits are set where this Supabase version has the columns.
insert into storage.buckets (id, name, public) values ('coach-documents', 'coach-documents', false)
  on conflict (id) do nothing;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit'
  ) then
    execute $sql$
      update storage.buckets
      set file_size_limit = 10485760, allowed_mime_types = array['application/pdf']
      where id = 'coach-documents'
    $sql$;
  end if;
end;
$$;

-- Storage: coaches of the account read and write their account folder. Clients read only shared documents.
create policy coach_documents_read on storage.objects for select to authenticated
  using (bucket_id = 'coach-documents' and public.is_coach_of(public.account_id_from_path(name)));
create policy coach_documents_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'coach-documents' and public.is_coach_of(public.account_id_from_path(name)));
create policy coach_documents_update on storage.objects for update to authenticated
  using (bucket_id = 'coach-documents' and public.is_coach_of(public.account_id_from_path(name)))
  with check (bucket_id = 'coach-documents' and public.is_coach_of(public.account_id_from_path(name)));
create policy coach_documents_delete on storage.objects for delete to authenticated
  using (bucket_id = 'coach-documents' and public.is_coach_of(public.account_id_from_path(name)));
create policy client_documents_read on storage.objects for select to authenticated
  using (bucket_id = 'coach-documents' and exists (
    select 1
    from public.documents d
    join public.document_shares s on s.document_id = d.id
    where d.storage_path = storage.objects.name and s.client_id = public.my_client_id()
  ));

-- A coach shares a document with clients of the document's account. Anything else is refused.
create or replace function public.share_document(p_document_id uuid, p_client_ids uuid[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.documents%rowtype;
  cid uuid;
  n int := 0;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select * into d from public.documents where id = p_document_id;
  if d.id is null or not public.is_coach_of(d.account_id) then
    raise exception 'not_allowed';
  end if;
  foreach cid in array coalesce(p_client_ids, '{}') loop
    if not exists (select 1 from public.clients c where c.id = cid and c.account_id = d.account_id) then
      raise exception 'client_not_in_account' using errcode = '42501';
    end if;
    insert into public.document_shares (document_id, client_id, account_id)
    values (d.id, cid, d.account_id)
    on conflict (document_id, client_id) do nothing;
    n := n + 1;
  end loop;
  return n;
end;
$$;

create or replace function public.unshare_document(p_document_id uuid, p_client_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.documents%rowtype;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select * into d from public.documents where id = p_document_id;
  if d.id is null or not public.is_coach_of(d.account_id) then
    raise exception 'not_allowed';
  end if;
  if not exists (select 1 from public.clients c where c.id = p_client_id and c.account_id = d.account_id) then
    raise exception 'client_not_in_account' using errcode = '42501';
  end if;
  delete from public.document_shares
  where document_id = d.id and client_id = p_client_id and account_id = d.account_id;
end;
$$;

revoke execute on function public.share_document(uuid, uuid[]) from public, anon;
revoke execute on function public.unshare_document(uuid, uuid) from public, anon;
grant execute on function public.share_document(uuid, uuid[]) to authenticated;
grant execute on function public.unshare_document(uuid, uuid) to authenticated;
