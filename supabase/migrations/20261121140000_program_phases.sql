-- =====================================================================
-- 20261121140000_program_phases.sql
-- Blueprint Phase 1, decision approved by the coach: program phases sit beside the imported phase. clients.phase (active,
-- paused, finished, on_hold, imported, from the client import) is not changed. The new column is program_phase_id.
--
-- phases                  the coach's program phases (Start, Build, Maintain by default; the coach can rename them).
-- phase_history           one row each time a client moves between phases. Append only: the coach can add rows, never
--                         change or remove them.
-- clients.program_phase_id, the client's current phase. A trigger checks that the phase is in the client's account.
-- seed_program_phases     adds the defaults to an account that has none. Every account gets them on creation, and the
--                         accounts that exist now get them here. Each seed writes one audit row.
-- set_client_program_phase, moves a client to a phase and writes the history row. The coach is checked: the function
--                         runs as the signed-in coach, and the row rules apply.
-- Safe to run twice.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- Phases.
-- ---------------------------------------------------------------------
create table if not exists public.phases (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  position int not null default 0 check (position >= 0),
  description text check (description is null or char_length(description) <= 300),
  color text not null default '#0f766e' check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, account_id),
  unique (account_id, name)
);

create index if not exists phases_account_position on public.phases (account_id, position);

drop trigger if exists phases_touch_updated_at on public.phases;
create trigger phases_touch_updated_at before update on public.phases
  for each row execute function public.touch_updated_at();

alter table public.phases enable row level security;

drop policy if exists phases_coach_all on public.phases;
create policy phases_coach_all on public.phases for all to authenticated
  using (public.is_coach_of(account_id))
  with check (public.is_coach_of(account_id));

grant select, insert, update, delete on public.phases to authenticated;

-- ---------------------------------------------------------------------
-- Phase history: append only.
-- ---------------------------------------------------------------------
create table if not exists public.phase_history (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  from_phase_id uuid references public.phases (id) on delete set null,
  to_phase_id uuid references public.phases (id) on delete set null,
  note text check (note is null or char_length(note) <= 300),
  changed_by uuid references auth.users (id) on delete set null,
  changed_at timestamptz not null default now(),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create index if not exists phase_history_client on public.phase_history (client_id, changed_at);

alter table public.phase_history enable row level security;

drop policy if exists phase_history_coach_select on public.phase_history;
create policy phase_history_coach_select on public.phase_history for select to authenticated
  using (public.is_coach_of(account_id));

drop policy if exists phase_history_coach_insert on public.phase_history;
create policy phase_history_coach_insert on public.phase_history for insert to authenticated
  with check (public.is_coach_of(account_id));

grant select, insert on public.phase_history to authenticated;

-- ---------------------------------------------------------------------
-- The client's current phase. Clients can read the id; the name is the coach's.
-- ---------------------------------------------------------------------
alter table public.clients add column if not exists program_phase_id uuid references public.phases (id) on delete set null;
create index if not exists clients_program_phase on public.clients (program_phase_id);

-- A foreign key cannot check that the phase belongs to the same account, so a trigger does.
create or replace function public.clients_phase_same_account()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.program_phase_id is not null and not exists (
    select 1 from public.phases p where p.id = new.program_phase_id and p.account_id = new.account_id
  ) then
    raise exception 'phase_other_account';
  end if;
  return new;
end;
$$;

drop trigger if exists clients_phase_same_account on public.clients;
create trigger clients_phase_same_account before insert or update of program_phase_id, account_id on public.clients
  for each row execute function public.clients_phase_same_account();

grant select (program_phase_id) on public.clients to authenticated;

-- ---------------------------------------------------------------------
-- Seeding the defaults.
-- ---------------------------------------------------------------------
create or replace function public.seed_program_phases(p_account uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.phases where account_id = p_account) then
    return;
  end if;
  insert into public.phases (account_id, name, position, description, color) values
    (p_account, 'Start', 0, 'The first weeks, while the routine is set up.', '#0f766e'),
    (p_account, 'Build', 1, 'Working toward the goal.', '#2563eb'),
    (p_account, 'Maintain', 2, 'Keeping the results.', '#7c3aed');
  insert into public.audit_events (account_id, actor_user_id, action, subject_id, actor)
  values (p_account, null, 'seed_program_phases', null, 'system:seed');
end;
$$;

revoke execute on function public.seed_program_phases(uuid) from public, anon, authenticated;

create or replace function public.accounts_seed_program_phases()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.seed_program_phases(new.id);
  return new;
end;
$$;

drop trigger if exists accounts_seed_program_phases on public.accounts;
create trigger accounts_seed_program_phases after insert on public.accounts
  for each row execute function public.accounts_seed_program_phases();

do $$
declare
  a record;
begin
  for a in select id from public.accounts loop
    perform public.seed_program_phases(a.id);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- Moving a client between phases. clients has no coach update policy, so this runs as the definer, and checks the caller
-- is a coach of the client's account. A client that is not theirs means not found, so nothing about it is revealed.
-- ---------------------------------------------------------------------
create or replace function public.set_client_program_phase(p_client_id uuid, p_phase_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
begin
  select cl.id, cl.account_id, cl.program_phase_id into c
  from public.clients cl
  where cl.id = p_client_id;
  if c.id is null or not public.is_coach_of(c.account_id) then
    raise exception 'not_found';
  end if;
  if p_phase_id is not null and not exists (
    select 1 from public.phases p where p.id = p_phase_id and p.account_id = c.account_id
  ) then
    raise exception 'not_found';
  end if;
  if c.program_phase_id is not distinct from p_phase_id then
    return;
  end if;

  update public.clients set program_phase_id = p_phase_id where id = p_client_id;
  insert into public.phase_history (account_id, client_id, from_phase_id, to_phase_id, note, changed_by)
  values (c.account_id, p_client_id, c.program_phase_id, p_phase_id, nullif(btrim(p_note), ''), auth.uid());
end;
$$;

revoke execute on function public.set_client_program_phase(uuid, uuid, text) from public, anon;
grant execute on function public.set_client_program_phase(uuid, uuid, text) to authenticated;

commit;
