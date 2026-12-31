-- =====================================================================
-- 20261125110000_daily_log.sql
-- The daily log (client build phase C4, without the coach's configurable fields). One row per client per day: weight,
-- sleep, energy, mood and a note. The client writes it through save_daily_log; the coach of the account can read it.
--
-- daily_logs        one row per client per day. Weight is stored in kg (the canonical unit); the client's own unit is shown.
-- save_daily_log    saves the day (creates it or replaces it). A day can be logged from two days back to one day ahead,
--                   so a client in another time zone is not refused near midnight.
-- Weight is NOT written to body_metrics: imported history uses the same table, and a daily entry must not replace it.
-- Safe to run twice.
-- =====================================================================

begin;

create table if not exists public.daily_logs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  log_date date not null,
  weight_kg numeric(6, 2) check (weight_kg is null or weight_kg between 20 and 500),
  sleep_hours numeric(3, 1) check (sleep_hours is null or sleep_hours between 0 and 24),
  energy int check (energy is null or energy between 1 and 10),
  mood int check (mood is null or mood between 1 and 10),
  notes text check (notes is null or char_length(notes) <= 1000),
  updated_at timestamptz not null default now(),
  unique (client_id, log_date),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create index if not exists daily_logs_client_date on public.daily_logs (client_id, log_date);

alter table public.daily_logs enable row level security;

drop policy if exists daily_logs_client_select on public.daily_logs;
create policy daily_logs_client_select on public.daily_logs for select to authenticated
  using (client_id = public.my_client_id());

drop policy if exists daily_logs_coach_select on public.daily_logs;
create policy daily_logs_coach_select on public.daily_logs for select to authenticated
  using (public.is_coach_of(account_id));

revoke all on public.daily_logs from anon, authenticated;
grant select on public.daily_logs to authenticated;

create or replace function public.save_daily_log(
  p_date date,
  p_weight_kg numeric,
  p_sleep_hours numeric,
  p_energy int,
  p_mood int,
  p_notes text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client record;
begin
  select c.id, c.account_id into v_client from public.clients c where c.id = public.my_client_id();
  if v_client.id is null then
    raise exception 'not_found';
  end if;
  if p_date is null or p_date > current_date + 1 or p_date < current_date - 2 then
    raise exception 'outside_window';
  end if;

  insert into public.daily_logs (account_id, client_id, log_date, weight_kg, sleep_hours, energy, mood, notes, updated_at)
  values (v_client.account_id, v_client.id, p_date, p_weight_kg, p_sleep_hours, p_energy, p_mood, nullif(btrim(coalesce(p_notes, '')), ''), now())
  on conflict (client_id, log_date) do update set
    weight_kg = excluded.weight_kg,
    sleep_hours = excluded.sleep_hours,
    energy = excluded.energy,
    mood = excluded.mood,
    notes = excluded.notes,
    updated_at = now();
end;
$$;

revoke execute on function public.save_daily_log(date, numeric, numeric, int, int, text) from public, anon;
grant execute on function public.save_daily_log(date, numeric, numeric, int, int, text) to authenticated;

commit;
