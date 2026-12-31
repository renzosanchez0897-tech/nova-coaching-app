-- =====================================================================
-- 20261126100000_coaching_sessions.sql
-- Coaching sessions: a booked call or meeting between a coach and a client. Shown on the coach's Calendar and on the
-- client's Sessions tab.
--
-- coaching_sessions   one row per session. The coach of the account writes it. The client reads their own rows.
--                     There is no notes column: coach notes live in client_coach_notes, which the client never sees.
-- Safe to run twice.
-- =====================================================================

begin;

create table if not exists public.coaching_sessions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  title text not null check (char_length(title) between 1 and 80),
  starts_at timestamptz not null,
  duration_minutes int not null check (duration_minutes between 5 and 480),
  status text not null default 'scheduled' check (status in ('scheduled', 'done', 'cancelled')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create index if not exists coaching_sessions_account_starts_idx on public.coaching_sessions (account_id, starts_at);
create index if not exists coaching_sessions_client_starts_idx on public.coaching_sessions (client_id, starts_at);

alter table public.coaching_sessions enable row level security;

drop policy if exists coaching_sessions_coach_all on public.coaching_sessions;
create policy coaching_sessions_coach_all on public.coaching_sessions for all to authenticated
  using (public.is_coach_of(account_id))
  with check (public.is_coach_of(account_id));

drop policy if exists coaching_sessions_client_select on public.coaching_sessions;
create policy coaching_sessions_client_select on public.coaching_sessions for select to authenticated
  using (client_id = public.my_client_id());

drop trigger if exists coaching_sessions_touch_updated_at on public.coaching_sessions;
create trigger coaching_sessions_touch_updated_at before update on public.coaching_sessions
  for each row execute function public.touch_updated_at();

revoke all on public.coaching_sessions from anon, authenticated;
grant select, insert, update, delete on public.coaching_sessions to authenticated;

commit;
