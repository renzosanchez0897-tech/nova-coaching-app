-- =====================================================================
-- 20261120100000_foundation.sql
-- Blueprint Phase 0: plumbing for the coach app. A new file; no existing table is changed except that audit_events gets
-- one nullable column (actor), which the audit helper needs. Nothing here sends anything.
--
-- pg_cron                pg_cron runs run_due_jobs() once a minute. Installed here so the schedule is in the migration.
-- domain_events          what happened (check-in submitted, phase changed, ...). Written by the tool registry.
-- outbound_messages      the outbox. Every message to a client waits here. Delivery is off until system_settings
--                        'sending_enabled' is 'true', and no delivery provider is wired yet.
-- jobs                   queued work with a run time. Processed by run_due_jobs().
-- system_settings        global switches. sending_enabled defaults to 'false'. No client or coach can read it.
-- account_features       feature switches per account, set by the owner. Absent means off.
-- record_audit_event     the only writer of an audit row from the app: the actor is recorded with every write.
-- Safe to run twice.
-- =====================================================================

begin;

create extension if not exists pg_cron;

-- ---------------------------------------------------------------------
-- Audit actor: who or what made the change (user, assistant, mcp:<connection>, automation:<id>).
-- ---------------------------------------------------------------------
alter table public.audit_events add column if not exists actor text check (actor is null or char_length(actor) <= 80);

-- ---------------------------------------------------------------------
-- Global switches. No authenticated access: only the definer functions below read them.
-- ---------------------------------------------------------------------
create table if not exists public.system_settings (
  key text primary key check (char_length(key) between 1 and 80),
  value text not null check (char_length(value) <= 500),
  updated_at timestamptz not null default now()
);

insert into public.system_settings (key, value) values ('sending_enabled', 'false') on conflict (key) do nothing;

alter table public.system_settings enable row level security;
revoke all on public.system_settings from anon, authenticated;

create or replace function public.outbox_may_send()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.value = 'true' from public.system_settings s where s.key = 'sending_enabled'), false);
$$;

-- ---------------------------------------------------------------------
-- Domain events: one row per meaningful change. Immutable.
-- ---------------------------------------------------------------------
create table if not exists public.domain_events (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid,
  type text not null check (type in (
    'client.created', 'client.phase_changed', 'check_in.submitted', 'check_in.reviewed', 'check_in.overdue',
    'daily_log.logged', 'message.received', 'lab.uploaded', 'grade.changed', 'phase.eligible', 'session.booked',
    'goal.completed'
  )),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 8000),
  created_at timestamptz not null default now(),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create index if not exists domain_events_account_time on public.domain_events (account_id, created_at);

alter table public.domain_events enable row level security;

drop policy if exists domain_events_coach_select on public.domain_events;
create policy domain_events_coach_select on public.domain_events for select to authenticated
  using (public.is_coach_of(account_id));

drop policy if exists domain_events_coach_insert on public.domain_events;
create policy domain_events_coach_insert on public.domain_events for insert to authenticated
  with check (public.is_coach_of(account_id));

revoke all on public.domain_events from anon, authenticated;
grant select, insert on public.domain_events to authenticated;

-- ---------------------------------------------------------------------
-- Outbox. A message that is not written by a user starts as a draft, and only the delivery job can mark it sent.
-- ---------------------------------------------------------------------
create table if not exists public.outbound_messages (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid,
  channel text not null check (channel in ('in_app', 'email', 'push')),
  kind text not null check (char_length(kind) between 1 and 60),
  body text not null check (char_length(body) between 1 and 4000),
  status text not null default 'draft' check (status in ('draft', 'approved', 'queued', 'sent', 'failed', 'cancelled')),
  created_by_actor text not null default 'user' check (char_length(created_by_actor) between 1 and 80),
  approved_by uuid references auth.users (id) on delete set null,
  send_after timestamptz,
  attempts int not null default 0 check (attempts >= 0),
  last_error text check (last_error is null or char_length(last_error) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  check (status <> 'sent' or sent_at is not null),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create index if not exists outbound_messages_queue on public.outbound_messages (status, send_after);

-- A message from anything other than the coach starts as a draft: an assistant or an automation never queues a send.
create or replace function public.outbound_messages_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and new.created_by_actor <> 'user' and new.status <> 'draft' then
    raise exception 'non_user_message_must_be_draft';
  end if;
  if new.status = 'sent' and coalesce(current_setting('app.outbox_delivery', true), '') <> 'on' then
    raise exception 'sent_by_delivery_only';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists outbound_messages_guard on public.outbound_messages;
create trigger outbound_messages_guard before insert or update on public.outbound_messages
  for each row execute function public.outbound_messages_guard();

alter table public.outbound_messages enable row level security;

drop policy if exists outbound_messages_coach_select on public.outbound_messages;
create policy outbound_messages_coach_select on public.outbound_messages for select to authenticated
  using (public.is_coach_of(account_id));

drop policy if exists outbound_messages_coach_insert on public.outbound_messages;
create policy outbound_messages_coach_insert on public.outbound_messages for insert to authenticated
  with check (public.is_coach_of(account_id));

drop policy if exists outbound_messages_coach_update on public.outbound_messages;
create policy outbound_messages_coach_update on public.outbound_messages for update to authenticated
  using (public.is_coach_of(account_id))
  with check (public.is_coach_of(account_id));

revoke all on public.outbound_messages from anon, authenticated;
grant select, insert, update on public.outbound_messages to authenticated;

-- ---------------------------------------------------------------------
-- Jobs. Coaches may queue a no-op test job only; system kinds are set by the database.
-- ---------------------------------------------------------------------
create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references public.accounts (id) on delete cascade,
  kind text not null check (kind in ('noop', 'deliver_outbox')),
  run_at timestamptz not null,
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  attempts int not null default 0 check (attempts >= 0),
  last_error text check (last_error is null or char_length(last_error) <= 300),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists jobs_due on public.jobs (status, run_at);

alter table public.jobs enable row level security;

drop policy if exists jobs_coach_select on public.jobs;
create policy jobs_coach_select on public.jobs for select to authenticated
  using (account_id is not null and public.is_coach_of(account_id));

drop policy if exists jobs_coach_insert on public.jobs;
create policy jobs_coach_insert on public.jobs for insert to authenticated
  with check (account_id is not null and kind = 'noop' and public.is_coach_of(account_id));

revoke all on public.jobs from anon, authenticated;
grant select, insert on public.jobs to authenticated;

-- Runs the jobs that are due. A failed job is retried a minute later, up to three attempts, then marked failed.
-- Delivery never sends in this phase: with sending off, outbox rows stay queued.
create or replace function public.run_due_jobs(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job record;
  v_done integer := 0;
begin
  for v_job in
    select j.id, j.kind, j.account_id, j.attempts
    from public.jobs j
    where j.status = 'queued' and j.run_at <= p_now
    order by j.run_at
    limit 50
    for update skip locked
  loop
    update public.jobs set status = 'running', attempts = attempts + 1 where id = v_job.id;
    begin
      if v_job.kind = 'noop' then
        null;
      elsif v_job.kind = 'deliver_outbox' then
        -- Sending is off by default. When it is on, the provider adapter (not wired yet) would deliver the queued rows.
        if not public.outbox_may_send() then
          null;
        end if;
      else
        raise exception 'unknown_job_kind';
      end if;
      update public.jobs set status = 'done', finished_at = p_now, last_error = null where id = v_job.id;
      v_done := v_done + 1;
    exception when others then
      update public.jobs
        set status = case when v_job.attempts + 1 >= 3 then 'failed' else 'queued' end,
            run_at = p_now + interval '1 minute',
            last_error = left(sqlerrm, 300),
            finished_at = case when v_job.attempts + 1 >= 3 then p_now else null end
        where id = v_job.id;
    end;
  end loop;
  return v_done;
end;
$$;

-- Schedule the runner every minute. Re-running this migration replaces the schedule rather than adding a second one.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'run-due-jobs') then
    perform cron.unschedule('run-due-jobs');
  end if;
end;
$$;

select cron.schedule('run-due-jobs', '* * * * *', $$select public.run_due_jobs()$$);

-- ---------------------------------------------------------------------
-- Feature switches. The owner sets them; coaches read them.
-- ---------------------------------------------------------------------
create table if not exists public.account_features (
  account_id uuid not null references public.accounts (id) on delete cascade,
  feature text not null check (feature in (
    'templates', 'automations', 'ai_assistant', 'ai_labs', 'ai_memory', 'check_in_builder', 'league', 'calendar', 'team'
  )),
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (account_id, feature)
);

alter table public.account_features enable row level security;

drop policy if exists account_features_coach_select on public.account_features;
create policy account_features_coach_select on public.account_features for select to authenticated
  using (public.is_coach_of(account_id));

drop policy if exists account_features_owner_write on public.account_features;
create policy account_features_owner_write on public.account_features for all to authenticated
  using (public.is_owner_of(account_id))
  with check (public.is_owner_of(account_id));

revoke all on public.account_features from anon, authenticated;
grant select, insert, update on public.account_features to authenticated;

-- ---------------------------------------------------------------------
-- Audit helper: the one way the app writes an audit row. The caller must be a coach of the account.
-- ---------------------------------------------------------------------
create or replace function public.record_audit_event(p_account uuid, p_action text, p_subject uuid, p_actor text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null or not public.is_coach_of(p_account) then
    raise exception 'not_allowed';
  end if;
  if p_action is null or char_length(p_action) not between 1 and 80 then
    raise exception 'invalid_input';
  end if;
  if p_actor is null or char_length(p_actor) not between 1 and 80 then
    raise exception 'invalid_input';
  end if;
  insert into public.audit_events (account_id, actor_user_id, action, subject_id, actor)
  values (p_account, auth.uid(), p_action, p_subject, p_actor)
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.record_audit_event(uuid, text, uuid, text) from public, anon;
grant execute on function public.record_audit_event(uuid, text, uuid, text) to authenticated;

revoke execute on function public.run_due_jobs(timestamptz) from public, anon, authenticated;
revoke execute on function public.outbox_may_send() from public, anon, authenticated;

commit;
