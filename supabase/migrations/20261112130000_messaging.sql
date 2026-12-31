-- =====================================================================
-- 20261112130000_messaging.sql
-- U5 one-to-one messaging. One thread per client, between that client and the coaches of the client's account.
-- Not in this migration: group chat, broadcasts, attachments, Realtime.
--
-- Access is by role: the coaches of the account, and the linked client. Nobody else.
-- Writers:
--   conversations            ensure_conversation()
--   messages                 send_message(), edit_message() (sender, 15 minutes), delete_message() (sender, 15 minutes)
--   conversation_members     mark_conversation_read() only. The row holds the member's read marker (last_read_at).
-- No insert, update or delete policy or grant exists on these tables for clients or coaches.
-- S9: a membership row cannot move to another conversation or account. guard_member_move() rejects it, ported from
-- reference/bundle-fixed (private.guard_member_move, with workspace_id renamed to account_id).
-- =====================================================================

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  created_at timestamptz not null default now(),
  unique (account_id, client_id),
  unique (id, account_id),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  conversation_id uuid not null,
  sender_id uuid not null references auth.users (id) on delete cascade,
  -- Null once deleted. The row stays so the thread can say a message was deleted.
  body text check (body is null or char_length(body) between 1 and 5000),
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  foreign key (conversation_id, account_id) references public.conversations (id, account_id) on delete cascade,
  check (deleted_at is not null or body is not null),
  check (deleted_at is null or body is null)
);

create index messages_conversation_time on public.messages (conversation_id, created_at);

create table public.conversation_members (
  conversation_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id uuid not null,
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, user_id),
  foreign key (conversation_id, account_id) references public.conversations (id, account_id) on delete cascade
);

-- S9 guard, ported from reference/bundle-fixed. A membership row never moves to another conversation or account.
create or replace function public.guard_member_move()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.conversation_id is distinct from old.conversation_id or new.account_id is distinct from old.account_id then
    raise exception 'A membership row cannot move to another conversation or account' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger guard_member_move before update on public.conversation_members
  for each row execute function public.guard_member_move();

-- The caller can see the thread: a coach of its account, or the client it belongs to.
create or replace function public.can_access_conversation(p_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.conversations c
    where c.id = p_conversation_id
      and (public.is_coach_of(c.account_id) or c.client_id = public.my_client_id())
  );
$$;

alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.conversation_members enable row level security;

create policy conversations_select on public.conversations for select to authenticated
  using (public.is_coach_of(account_id) or client_id = public.my_client_id());

create policy messages_select on public.messages for select to authenticated
  using (public.can_access_conversation(conversation_id));

-- A member reads only their own read marker row.
create policy conversation_members_select on public.conversation_members for select to authenticated
  using (user_id = auth.uid());

-- Same grant shape as slice 1: select for anon and authenticated, with RLS deciding the rows. No write grant.
revoke all on public.conversations, public.messages, public.conversation_members from anon, authenticated;
grant select on public.conversations, public.messages, public.conversation_members to anon, authenticated;

-- A coach or the linked client opens the thread. The thread is created on first use.
create or replace function public.ensure_conversation(p_client_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.clients%rowtype;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select * into c from public.clients where id = p_client_id;
  if c.id is null or not (public.is_coach_of(c.account_id) or c.user_id = auth.uid()) then
    raise exception 'not_allowed';
  end if;
  insert into public.conversations (account_id, client_id)
  values (c.account_id, c.id)
  on conflict (account_id, client_id) do nothing;
  select cv.id into v_id from public.conversations cv where cv.account_id = c.account_id and cv.client_id = c.id;
  return v_id;
end;
$$;

-- Body rules: trimmed of spaces, tabs and line breaks, 1 to 5000 characters.
create or replace function public.send_message(p_conversation_id uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  cv public.conversations%rowtype;
  v_body text;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select * into cv from public.conversations where id = p_conversation_id;
  if cv.id is null or not public.can_access_conversation(cv.id) then
    raise exception 'not_allowed';
  end if;
  v_body := btrim(coalesce(p_body, ''), ' ' || chr(9) || chr(10) || chr(13));
  if char_length(v_body) = 0 then
    raise exception 'message_required';
  end if;
  if char_length(v_body) > 5000 then
    raise exception 'message_too_long';
  end if;
  insert into public.messages (account_id, conversation_id, sender_id, body)
  values (cv.account_id, cv.id, auth.uid(), v_body)
  returning id into v_id;
  return v_id;
end;
$$;

-- The sender edits within 15 minutes of created_at. The window is inclusive: exactly 15 minutes is allowed.
create or replace function public.edit_message(p_message_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.messages%rowtype;
  v_body text;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select * into m from public.messages where id = p_message_id;
  if m.id is null or m.sender_id <> auth.uid() or not public.can_access_conversation(m.conversation_id) then
    raise exception 'not_allowed';
  end if;
  if m.deleted_at is not null then
    raise exception 'not_found';
  end if;
  if now() - m.created_at > interval '15 minutes' then
    raise exception 'edit_window_closed';
  end if;
  v_body := btrim(coalesce(p_body, ''), ' ' || chr(9) || chr(10) || chr(13));
  if char_length(v_body) = 0 then
    raise exception 'message_required';
  end if;
  if char_length(v_body) > 5000 then
    raise exception 'message_too_long';
  end if;
  update public.messages set body = v_body, edited_at = now() where id = m.id;
end;
$$;

-- The sender deletes within the same 15 minutes. The body is cleared and the row stays as a deleted message.
create or replace function public.delete_message(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.messages%rowtype;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select * into m from public.messages where id = p_message_id;
  if m.id is null or m.sender_id <> auth.uid() or not public.can_access_conversation(m.conversation_id) then
    raise exception 'not_allowed';
  end if;
  if m.deleted_at is not null then
    raise exception 'not_found';
  end if;
  if now() - m.created_at > interval '15 minutes' then
    raise exception 'edit_window_closed';
  end if;
  update public.messages set body = null, deleted_at = now() where id = m.id;
end;
$$;

-- Records that the caller has read the thread. This is the only writer of conversation_members.
create or replace function public.mark_conversation_read(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  cv public.conversations%rowtype;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select * into cv from public.conversations where id = p_conversation_id;
  if cv.id is null or not public.can_access_conversation(cv.id) then
    raise exception 'not_allowed';
  end if;
  insert into public.conversation_members (conversation_id, user_id, account_id, last_read_at)
  values (cv.id, auth.uid(), cv.account_id, now())
  on conflict (conversation_id, user_id) do update set last_read_at = excluded.last_read_at;
end;
$$;

revoke execute on function public.ensure_conversation(uuid) from public, anon;
revoke execute on function public.send_message(uuid, text) from public, anon;
revoke execute on function public.edit_message(uuid, text) from public, anon;
revoke execute on function public.delete_message(uuid) from public, anon;
revoke execute on function public.mark_conversation_read(uuid) from public, anon;
grant execute on function public.ensure_conversation(uuid) to authenticated;
grant execute on function public.send_message(uuid, text) to authenticated;
grant execute on function public.edit_message(uuid, text) to authenticated;
grant execute on function public.delete_message(uuid) to authenticated;
grant execute on function public.mark_conversation_read(uuid) to authenticated;
