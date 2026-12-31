-- =====================================================================
-- 20261121130000_client_tags_table.sql
-- Blueprint Phase 1, decision approved by the coach: client tags are coach only, so they move from a column on clients
-- (which clients can read) to their own table with coach-only row rules. The column that 20261121100000 added is dropped;
-- nothing has written to it yet, so no data moves.
--
-- client_tags             one row per tag on a client. At most ten per client, each one to thirty characters.
-- replace_client_tags     sets a client's whole tag list in one transaction. It runs as the signed-in coach, so the row
--                         rules apply.
-- Safe to run twice.
-- =====================================================================

begin;

create table if not exists public.client_tags (
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  tag text not null check (char_length(tag) between 1 and 30),
  created_at timestamptz not null default now(),
  primary key (client_id, tag),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create index if not exists client_tags_account_tag on public.client_tags (account_id, tag);

alter table public.client_tags enable row level security;

drop policy if exists client_tags_coach_all on public.client_tags;
create policy client_tags_coach_all on public.client_tags for all to authenticated
  using (public.is_coach_of(account_id))
  with check (public.is_coach_of(account_id));

grant select, insert, delete on public.client_tags to authenticated;

-- The column from 20261121100000 goes. Its column grant from 20261121110000 goes with it.
alter table public.clients drop constraint if exists clients_tags_count;
alter table public.clients drop column if exists tags;

-- Sets the whole tag list of one client. Not visible to the coach means not found. The list is checked before any row
-- is written, so a bad list changes nothing.
create or replace function public.replace_client_tags(p_client_id uuid, p_tags text[])
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_account uuid;
begin
  select c.account_id into v_account from public.clients c where c.id = p_client_id;
  if v_account is null then
    raise exception 'not_found';
  end if;
  if cardinality(p_tags) > 10 then
    raise exception 'too_many_tags';
  end if;
  if exists (select 1 from unnest(p_tags) as t where char_length(t) not between 1 and 30) then
    raise exception 'invalid_tag';
  end if;

  delete from public.client_tags where client_id = p_client_id;
  insert into public.client_tags (account_id, client_id, tag)
  select distinct v_account, p_client_id, t from unnest(p_tags) as t;
end;
$$;

revoke execute on function public.replace_client_tags(uuid, text[]) from public, anon;
grant execute on function public.replace_client_tags(uuid, text[]) to authenticated;

commit;
