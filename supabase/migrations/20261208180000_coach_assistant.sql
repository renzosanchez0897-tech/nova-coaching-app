-- =====================================================================
-- 20261208180000_coach_assistant.sql
-- Blueprint Phase 10: the in-app assistant. A coach's chats belong to that coach: no other coach of the account, and no
-- client, can read them. Each reply and each proposed change is a row. Each model call is recorded with its token counts,
-- so this month's use can be read against the budget. The app checks the account feature 'ai_assistant' before it runs.
-- Safe to run twice.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- Chats: one coach's conversation with the assistant. An optional client it is about.
-- ---------------------------------------------------------------------
create table if not exists public.assistant_chats (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id uuid references public.clients (id) on delete set null,
  title text not null check (char_length(title) between 1 and 120),
  mode text not null default 'do' check (mode in ('do', 'teach')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists assistant_chats_user_time on public.assistant_chats (user_id, updated_at desc);

alter table public.assistant_chats enable row level security;

drop policy if exists assistant_chats_own_select on public.assistant_chats;
create policy assistant_chats_own_select on public.assistant_chats for select to authenticated
  using (user_id = auth.uid() and public.is_coach_of(account_id));

-- A chat can name only a client of its own account.
drop policy if exists assistant_chats_own_insert on public.assistant_chats;
create policy assistant_chats_own_insert on public.assistant_chats for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.is_coach_of(account_id)
    and (client_id is null or exists (select 1 from public.clients c where c.id = client_id and c.account_id = assistant_chats.account_id))
  );

drop policy if exists assistant_chats_own_update on public.assistant_chats;
create policy assistant_chats_own_update on public.assistant_chats for update to authenticated
  using (user_id = auth.uid() and public.is_coach_of(account_id))
  with check (
    user_id = auth.uid()
    and public.is_coach_of(account_id)
    and (client_id is null or exists (select 1 from public.clients c where c.id = client_id and c.account_id = assistant_chats.account_id))
  );

drop policy if exists assistant_chats_own_delete on public.assistant_chats;
create policy assistant_chats_own_delete on public.assistant_chats for delete to authenticated
  using (user_id = auth.uid() and public.is_coach_of(account_id));

revoke all on public.assistant_chats from anon, authenticated;
grant select, insert, update, delete on public.assistant_chats to authenticated;

-- ---------------------------------------------------------------------
-- Messages: what the coach wrote, what the assistant replied, and each proposed change with its status.
-- A proposed change waits as 'pending' until the coach approves or declines it. Nothing is changed before that.
-- ---------------------------------------------------------------------
create table if not exists public.assistant_messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.assistant_chats (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'proposal')),
  body text not null default '' check (char_length(body) <= 20000),
  tool_name text check (tool_name is null or char_length(tool_name) between 1 and 80),
  tool_title text check (tool_title is null or char_length(tool_title) <= 120),
  tool_input jsonb check (tool_input is null or jsonb_typeof(tool_input) = 'object'),
  proposal_status text check (proposal_status is null or proposal_status in ('pending', 'approved', 'declined', 'failed')),
  result text check (result is null or char_length(result) <= 500),
  created_at timestamptz not null default now(),
  check ((role = 'proposal') = (proposal_status is not null)),
  check (role <> 'proposal' or tool_name is not null)
);

create index if not exists assistant_messages_chat_time on public.assistant_messages (chat_id, created_at);

alter table public.assistant_messages enable row level security;

drop policy if exists assistant_messages_own_select on public.assistant_messages;
create policy assistant_messages_own_select on public.assistant_messages for select to authenticated
  using (
    exists (
      select 1 from public.assistant_chats c
      where c.id = chat_id and c.user_id = auth.uid() and c.account_id = assistant_messages.account_id and public.is_coach_of(c.account_id)
    )
  );

drop policy if exists assistant_messages_own_insert on public.assistant_messages;
create policy assistant_messages_own_insert on public.assistant_messages for insert to authenticated
  with check (
    exists (
      select 1 from public.assistant_chats c
      where c.id = chat_id and c.user_id = auth.uid() and c.account_id = assistant_messages.account_id and public.is_coach_of(c.account_id)
    )
  );

drop policy if exists assistant_messages_own_update on public.assistant_messages;
create policy assistant_messages_own_update on public.assistant_messages for update to authenticated
  using (
    exists (
      select 1 from public.assistant_chats c
      where c.id = chat_id and c.user_id = auth.uid() and c.account_id = assistant_messages.account_id and public.is_coach_of(c.account_id)
    )
  )
  with check (
    exists (
      select 1 from public.assistant_chats c
      where c.id = chat_id and c.user_id = auth.uid() and c.account_id = assistant_messages.account_id and public.is_coach_of(c.account_id)
    )
  );

drop policy if exists assistant_messages_own_delete on public.assistant_messages;
create policy assistant_messages_own_delete on public.assistant_messages for delete to authenticated
  using (
    exists (
      select 1 from public.assistant_chats c
      where c.id = chat_id and c.user_id = auth.uid() and c.account_id = assistant_messages.account_id and public.is_coach_of(c.account_id)
    )
  );

revoke all on public.assistant_messages from anon, authenticated;
grant select, insert, update, delete on public.assistant_messages to authenticated;

-- ---------------------------------------------------------------------
-- Usage: one row per model call. Coaches of the account can read it and add to it; nothing edits or deletes it.
-- ---------------------------------------------------------------------
create table if not exists public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  feature text not null check (feature in ('assistant_chat')),
  model text not null check (char_length(model) between 1 and 80),
  input_tokens integer not null check (input_tokens >= 0),
  output_tokens integer not null check (output_tokens >= 0),
  created_at timestamptz not null default now()
);

create index if not exists ai_usage_account_time on public.ai_usage (account_id, created_at);

alter table public.ai_usage enable row level security;

drop policy if exists ai_usage_coach_select on public.ai_usage;
create policy ai_usage_coach_select on public.ai_usage for select to authenticated
  using (public.is_coach_of(account_id));

drop policy if exists ai_usage_coach_insert on public.ai_usage;
create policy ai_usage_coach_insert on public.ai_usage for insert to authenticated
  with check (user_id = auth.uid() and public.is_coach_of(account_id));

revoke all on public.ai_usage from anon, authenticated;
grant select, insert on public.ai_usage to authenticated;

-- The tokens this account has used this month. Counts every coach's calls, so the budget is per account.
create or replace function public.ai_tokens_this_month(p_account uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(u.input_tokens + u.output_tokens), 0)::bigint
  from public.ai_usage u
  where u.account_id = p_account
    and u.created_at >= date_trunc('month', now())
    and public.is_coach_of(p_account);
$$;

revoke execute on function public.ai_tokens_this_month(uuid) from public, anon;
grant execute on function public.ai_tokens_this_month(uuid) to authenticated;

commit;
