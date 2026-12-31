-- =====================================================================
-- 20261119200000_readiness.sql
-- Build step 8: readiness and switch-over. A new file; the earlier migrations are not edited.
--
-- account_settings   one row per account, written by the owner: the app name (branding), the welcome message, and the
--                    intake decision (repeat, shorter, or none). The account's coaches can read it. No other user can,
--                    and nothing here is sent to anyone.
-- Safe to run twice.
-- =====================================================================

begin;

create table if not exists public.account_settings (
  account_id uuid primary key references public.accounts (id) on delete cascade,
  app_name text check (app_name is null or char_length(app_name) between 1 and 40),
  welcome_message text check (welcome_message is null or char_length(welcome_message) between 1 and 2000),
  intake_decision text check (intake_decision is null or intake_decision in ('repeat', 'shorter', 'none')),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

alter table public.account_settings enable row level security;

drop policy if exists account_settings_coach_select on public.account_settings;
create policy account_settings_coach_select on public.account_settings for select to authenticated
  using (public.is_coach_of(account_id));

drop policy if exists account_settings_owner_insert on public.account_settings;
create policy account_settings_owner_insert on public.account_settings for insert to authenticated
  with check (public.is_owner_of(account_id));

drop policy if exists account_settings_owner_update on public.account_settings;
create policy account_settings_owner_update on public.account_settings for update to authenticated
  using (public.is_owner_of(account_id))
  with check (public.is_owner_of(account_id));

-- No delete policy: a settings row is kept for the life of its account.
revoke all on public.account_settings from anon, authenticated;
grant select, insert, update on public.account_settings to authenticated;

commit;
