-- =====================================================================
-- 20261208110000_competitions.sql
-- Competitions: an event the coach adds for an athlete, on the Calendar. After the date the coach records the result
-- (placing, time or score) and a grade from 1 to 10.
--
-- competitions  one row per competition. The coach of the account reads and writes it. The client does not see it yet,
--               so there is no client policy.
-- Safe to run twice.
-- =====================================================================

begin;

create table if not exists public.competitions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  name text not null check (char_length(name) between 1 and 80),
  event_date date not null,
  location text check (location is null or char_length(location) <= 120),
  result text check (result is null or char_length(result) <= 80),
  grade smallint check (grade is null or grade between 1 and 10),
  graded_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A grade and the moment it was given are set together, or not at all.
  constraint competitions_grade_pair check ((grade is null) = (graded_at is null)),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create index if not exists competitions_account_date_idx on public.competitions (account_id, event_date);
create index if not exists competitions_client_date_idx on public.competitions (client_id, event_date);

alter table public.competitions enable row level security;

drop policy if exists competitions_coach_all on public.competitions;
create policy competitions_coach_all on public.competitions for all to authenticated
  using (public.is_coach_of(account_id))
  with check (public.is_coach_of(account_id));

drop trigger if exists competitions_touch_updated_at on public.competitions;
create trigger competitions_touch_updated_at before update on public.competitions
  for each row execute function public.touch_updated_at();

revoke all on public.competitions from anon, authenticated;
grant select, insert, update, delete on public.competitions to authenticated;

commit;
