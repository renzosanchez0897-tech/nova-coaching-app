-- =====================================================================
-- 20261210100000_automations_stripe.sql
-- The coach's Automations tab: the Stripe connection, and the automations the coach defines.
--
-- stripe_connections  one row per account once Stripe is connected. Coaches read it. Only the server writes it, from the
--                     Stripe connect step (not built yet). Until then the account has no row: "not connected".
-- automations         what the coach set up. New ones start paused (enabled = false). Nothing runs them yet.
--                     In this version an automation never messages a client by itself: its actions only make a draft
--                     for the coach to review, a private note, or an alert. The blueprint lets a coach switch on
--                     auto-send per automation later (docs/blueprint/BUILD_SCRIPT.md, rule 6). That is not built here.
--
-- The trigger and action lists must match app/src/lib/automations.ts.
-- Safe to run twice.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- Stripe connection
-- ---------------------------------------------------------------------
create table if not exists public.stripe_connections (
  account_id uuid primary key references public.accounts (id) on delete cascade,
  stripe_account_id text,
  mode text not null default 'test' check (mode in ('test', 'live')),
  status text not null default 'not_connected' check (status in ('not_connected', 'pending', 'connected', 'error')),
  connected_by uuid references auth.users (id) on delete set null,
  connected_at timestamptz,
  updated_at timestamptz not null default now(),
  check (status <> 'connected' or stripe_account_id is not null)
);

alter table public.stripe_connections enable row level security;

drop policy if exists stripe_connections_coach_select on public.stripe_connections;
create policy stripe_connections_coach_select on public.stripe_connections for select to authenticated
  using (public.is_coach_of(account_id));

-- No insert, update or delete policy: a coach cannot write the connection from the browser.
revoke all on public.stripe_connections from anon, authenticated;
grant select on public.stripe_connections to authenticated;

-- ---------------------------------------------------------------------
-- Automations
-- ---------------------------------------------------------------------
create table if not exists public.automations (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  trigger_kind text not null check (
    trigger_kind in ('client_joined', 'check_in_submitted', 'stripe_payment_succeeded', 'stripe_payment_failed')
  ),
  action_kind text not null check (action_kind in ('draft_message', 'coach_note', 'notify_coach')),
  enabled boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (account_id, name)
);

alter table public.automations enable row level security;

drop policy if exists automations_coach_select on public.automations;
create policy automations_coach_select on public.automations for select to authenticated
  using (public.is_coach_of(account_id));

drop policy if exists automations_coach_insert on public.automations;
create policy automations_coach_insert on public.automations for insert to authenticated
  with check (public.is_coach_of(account_id) and created_by = auth.uid() and enabled = false);

drop policy if exists automations_coach_delete on public.automations;
create policy automations_coach_delete on public.automations for delete to authenticated
  using (public.is_coach_of(account_id));

revoke all on public.automations from anon, authenticated;
grant select, insert, delete on public.automations to authenticated;

commit;
