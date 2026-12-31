-- =====================================================================
-- 20261125100000_cardio_sessions.sql
-- The cardio box. A coach assigns a cardio session on a client's overview page. The client sees it in the Cardio box on
-- Today (their dashboard) and marks it done there. Cardio is kept apart from strength workouts (assignments).
--
-- cardio_sessions          one row per session a coach assigns. The coach writes it. The client reads their own rows.
-- complete_cardio_session  the client marks one of their own sessions done, or not done again. Nothing else changes.
-- notify_cardio_assigned   a new session writes one plan_assigned notification for the client (a trigger).
-- Safe to run twice.
-- =====================================================================

begin;

create table if not exists public.cardio_sessions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  name text not null check (char_length(name) between 1 and 80),
  kind text not null default 'other' check (kind in ('run', 'walk', 'bike', 'row', 'swim', 'elliptical', 'other')),
  duration_minutes int not null check (duration_minutes between 1 and 600),
  intensity text check (intensity is null or intensity in ('easy', 'moderate', 'hard')),
  notes text check (notes is null or char_length(notes) <= 1000),
  assigned_on date not null,
  completed_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create index if not exists cardio_sessions_client_day on public.cardio_sessions (client_id, assigned_on);

alter table public.cardio_sessions enable row level security;

drop policy if exists cardio_sessions_coach_all on public.cardio_sessions;
create policy cardio_sessions_coach_all on public.cardio_sessions for all to authenticated
  using (public.is_coach_of(account_id))
  with check (public.is_coach_of(account_id));

drop policy if exists cardio_sessions_client_select on public.cardio_sessions;
create policy cardio_sessions_client_select on public.cardio_sessions for select to authenticated
  using (client_id = public.my_client_id());

revoke all on public.cardio_sessions from anon, authenticated;
grant select, insert, update, delete on public.cardio_sessions to authenticated;

-- The client marks one of their own sessions done (p_done true) or not done again (false). Anything else is refused.
create or replace function public.complete_cardio_session(p_id uuid, p_done boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client uuid := public.my_client_id();
begin
  if v_client is null then
    raise exception 'not_found';
  end if;
  update public.cardio_sessions
     set completed_at = case when p_done then coalesce(completed_at, now()) else null end
   where id = p_id and client_id = v_client;
  if not found then
    raise exception 'not_found';
  end if;
end;
$$;

revoke execute on function public.complete_cardio_session(uuid, boolean) from public, anon;
grant execute on function public.complete_cardio_session(uuid, boolean) to authenticated;

-- A new cardio session tells the client. Runs as the owner of the table, so the client needs no insert grant.
create or replace function public.notify_cardio_assigned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (account_id, client_id, kind, title, body, link)
  values (new.account_id, new.client_id, 'plan_assigned', 'New cardio from your coach', new.name, '/app/today');
  return new;
end;
$$;

drop trigger if exists cardio_sessions_notify_client on public.cardio_sessions;
create trigger cardio_sessions_notify_client after insert on public.cardio_sessions
  for each row execute function public.notify_cardio_assigned();

commit;
