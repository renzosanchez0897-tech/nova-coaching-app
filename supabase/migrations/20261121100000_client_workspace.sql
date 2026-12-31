-- =====================================================================
-- 20261121100000_client_workspace.sql
-- Blueprint Phase 1 (client workspace). Additive only: no existing column or table is changed or removed.
--
-- goals                  one row per goal a coach sets for a client. Coach writes; the client reads their own.
-- client_instructions    one rich-text document per client, visible to the client. Coach writes; the client reads their own.
-- clients.tags           coach-set tags, used by the list filter.
-- client_coach_notes     pinned and tags columns. The existing RLS (coach only) is unchanged.
-- form_questions         profile_field: which profile field an intake answer fills in.
--
-- Not in this file, because the coach has not answered yet (see the Phase 1 report): program phases (clients.phase_id,
-- phases, phase history). clients.phase (imported, status-like) is kept as it is.
-- Safe to run twice.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- Client tags. Up to ten; each tag is checked for length by the app, since a check constraint cannot look inside an array.
-- ---------------------------------------------------------------------
alter table public.clients add column if not exists tags text[] not null default '{}';
alter table public.clients drop constraint if exists clients_tags_count;
alter table public.clients add constraint clients_tags_count check (cardinality(tags) <= 10);

-- ---------------------------------------------------------------------
-- Notes: pin and tags.
-- ---------------------------------------------------------------------
alter table public.client_coach_notes add column if not exists pinned boolean not null default false;
alter table public.client_coach_notes add column if not exists tags text[] not null default '{}';
alter table public.client_coach_notes drop constraint if exists client_coach_notes_tags_count;
alter table public.client_coach_notes add constraint client_coach_notes_tags_count check (cardinality(tags) <= 10);
create index if not exists client_coach_notes_pinned on public.client_coach_notes (client_id, created_at) where pinned;

-- ---------------------------------------------------------------------
-- Intake answers map to profile fields. Only these five can be filled from an intake.
-- ---------------------------------------------------------------------
alter table public.form_questions add column if not exists profile_field text;
alter table public.form_questions drop constraint if exists form_questions_profile_field;
alter table public.form_questions add constraint form_questions_profile_field
  check (profile_field is null or profile_field in ('name', 'contact_email', 'birth_date', 'goal', 'timezone'));

-- ---------------------------------------------------------------------
-- Goals.
-- ---------------------------------------------------------------------
create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  title text not null check (char_length(title) between 1 and 120),
  target text check (target is null or char_length(target) <= 200),
  due_on date,
  status text not null default 'open' check (status in ('open', 'done', 'dropped')),
  completed_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade,
  -- A goal is done exactly when it has a completion time.
  check ((status = 'done') = (completed_at is not null))
);

create index if not exists goals_client on public.goals (client_id, created_at);

drop trigger if exists goals_touch_updated_at on public.goals;
create trigger goals_touch_updated_at before update on public.goals
  for each row execute function public.touch_updated_at();

alter table public.goals enable row level security;

drop policy if exists goals_coach_all on public.goals;
create policy goals_coach_all on public.goals for all to authenticated
  using (public.is_coach_of(account_id))
  with check (public.is_coach_of(account_id));

drop policy if exists goals_client_select on public.goals;
create policy goals_client_select on public.goals for select to authenticated
  using (client_id = public.my_client_id());

grant select, insert, update, delete on public.goals to authenticated;

-- ---------------------------------------------------------------------
-- Client instructions: one document per client.
-- ---------------------------------------------------------------------
create table if not exists public.client_instructions (
  client_id uuid primary key,
  account_id uuid not null references public.accounts (id) on delete cascade,
  body text not null default '' check (char_length(body) <= 20000),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

drop trigger if exists client_instructions_touch_updated_at on public.client_instructions;
create trigger client_instructions_touch_updated_at before update on public.client_instructions
  for each row execute function public.touch_updated_at();

alter table public.client_instructions enable row level security;

drop policy if exists client_instructions_coach_all on public.client_instructions;
create policy client_instructions_coach_all on public.client_instructions for all to authenticated
  using (public.is_coach_of(account_id))
  with check (public.is_coach_of(account_id));

drop policy if exists client_instructions_client_select on public.client_instructions;
create policy client_instructions_client_select on public.client_instructions for select to authenticated
  using (client_id = public.my_client_id());

grant select, insert, update, delete on public.client_instructions to authenticated;

commit;
