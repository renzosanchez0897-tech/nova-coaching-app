-- =====================================================================
-- 20261126110000_lab_results.sql
-- Lab results entered by the coach, one marker at a time (Labs on the coach's side and the client's Labs tab).
--
-- lab_results          one row per marker per test date. A coach enters it as 'pending'. It counts only once the
--                      coach confirms it. Only the coach of the account can read it: a client sees nothing here until
--                      the privacy review for lab data is done (see docs/upgrade-plan.md, section 4).
-- confirm_lab_result   the only way to confirm. Writes the time and the coach. Direct updates are refused.
-- Safe to run twice.
-- =====================================================================

begin;

create table if not exists public.lab_results (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  marker text not null check (char_length(marker) between 1 and 80),
  value numeric(10, 3) not null check (value >= 0 and value < 100000),
  unit text not null check (char_length(unit) between 1 and 20),
  reference_low numeric(10, 3) check (reference_low is null or reference_low >= 0),
  reference_high numeric(10, 3) check (reference_high is null or reference_high >= 0),
  taken_on date not null,
  status text not null default 'pending' check (status in ('pending', 'confirmed')),
  entered_by uuid references auth.users (id) on delete set null,
  confirmed_by uuid references auth.users (id) on delete set null,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint lab_results_range_order check (
    reference_low is null or reference_high is null or reference_low <= reference_high
  ),
  constraint lab_results_confirmed_pair check ((status = 'confirmed') = (confirmed_at is not null)),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create index if not exists lab_results_account_taken_idx on public.lab_results (account_id, taken_on);
create index if not exists lab_results_client_taken_idx on public.lab_results (client_id, taken_on);

alter table public.lab_results enable row level security;

drop policy if exists lab_results_coach_select on public.lab_results;
create policy lab_results_coach_select on public.lab_results for select to authenticated
  using (public.is_coach_of(account_id));

-- A new row is always pending, entered by the coach who is signed in.
drop policy if exists lab_results_coach_insert on public.lab_results;
create policy lab_results_coach_insert on public.lab_results for insert to authenticated
  with check (public.is_coach_of(account_id) and status = 'pending' and entered_by = auth.uid());

-- No update policy: a row is changed only through confirm_lab_result, so a confirmed row cannot be edited.
drop policy if exists lab_results_coach_delete on public.lab_results;
create policy lab_results_coach_delete on public.lab_results for delete to authenticated
  using (public.is_coach_of(account_id));

create or replace function public.confirm_lab_result(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account uuid;
begin
  select r.account_id into v_account from public.lab_results r where r.id = p_id;
  if v_account is null or not public.is_coach_of(v_account) then
    raise exception 'not_found';
  end if;
  update public.lab_results
     set status = 'confirmed', confirmed_at = now(), confirmed_by = auth.uid()
   where id = p_id and status = 'pending';
end;
$$;

revoke execute on function public.confirm_lab_result(uuid) from public, anon;
grant execute on function public.confirm_lab_result(uuid) to authenticated;

revoke all on public.lab_results from anon, authenticated;
grant select, insert, delete on public.lab_results to authenticated;

commit;
