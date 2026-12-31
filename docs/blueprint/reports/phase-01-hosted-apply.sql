-- Hosted apply review: Phase 0 foundation, then the seven Phase 1 migrations, in the order they will run.
-- Nothing here has been run against the hosted project. Each file is the same file that ran locally.

-- ===== supabase/migrations/20261120100000_foundation.sql =====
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

-- ===== supabase/migrations/20261121100000_client_workspace.sql =====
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

-- ===== supabase/migrations/20261121110000_client_tags_grant.sql =====
-- =====================================================================
-- 20261121110000_client_tags_grant.sql
-- Blueprint Phase 1. clients is read one column at a time (20261119160000_hide_import_ids.sql revokes the table-wide select),
-- so the tags column that 20261121100000_client_workspace.sql adds needs its own select grant before the coach's list can read it.
-- Like the other columns the coach sets, a client can read their own tags through the same grant. No write grant is added.
-- Safe to run twice.
-- =====================================================================

begin;

grant select (tags) on public.clients to authenticated;

commit;

-- The API server keeps its own copy of the schema; tell it about the new grant.
notify pgrst, 'reload schema';

-- ===== supabase/migrations/20261121120000_audit_workspace_actions.sql =====
-- =====================================================================
-- 20261121120000_audit_workspace_actions.sql
-- Blueprint Phase 1, decision approved by the coach: widen the list of audit actions so the client workspace writes can
-- be recorded (Part A rule 11). The registry records a write under the tool's name, so the new actions are the write
-- tools' names, plus the intake mapping and the seeding of program phases.
--
-- Every value already allowed stays allowed, so every existing audit row still passes.
-- Safe to run twice.
-- =====================================================================

begin;

alter table public.audit_events drop constraint if exists audit_events_action_check;
alter table public.audit_events add constraint audit_events_action_check check (action in (
  -- Existing
  'consent_accept', 'client_export', 'client_delete',
  -- Phase 1: client workspace writes, one per registry tool
  'upsert_goal', 'add_client_note', 'update_client_note', 'update_instructions', 'set_client_tags',
  'update_client_profile', 'set_client_phase', 'update_phase', 'set_intake_profile_field',
  -- Phase 1: written by the database, not by a tool
  'intake.profile_mapped', 'seed_program_phases'
));

commit;

-- ===== supabase/migrations/20261121130000_client_tags_table.sql =====
-- =====================================================================
-- 20261121130000_client_tags_table.sql
-- Blueprint Phase 1, decision approved by the coach: client tags are coach only, so they move from a column on clients
-- (which clients can read) to their own table with coach-only row rules. The column that 20261121100000 added is dropped;
-- nothing has written to it yet, so no data moves.
--
-- client_tags             one row per tag on a client. At most ten per client, each one to thirty characters.
-- replace_client_tags     sets a client's whole tag list in one transaction. It runs as the signed-in coach, so the row
--                         rules apply.
-- Safe to run twice.
-- =====================================================================

begin;

create table if not exists public.client_tags (
  account_id uuid not null references public.accounts (id) on delete cascade,
  client_id uuid not null,
  tag text not null check (char_length(tag) between 1 and 30),
  created_at timestamptz not null default now(),
  primary key (client_id, tag),
  foreign key (client_id, account_id) references public.clients (id, account_id) on delete cascade
);

create index if not exists client_tags_account_tag on public.client_tags (account_id, tag);

alter table public.client_tags enable row level security;

drop policy if exists client_tags_coach_all on public.client_tags;
create policy client_tags_coach_all on public.client_tags for all to authenticated
  using (public.is_coach_of(account_id))
  with check (public.is_coach_of(account_id));

grant select, insert, delete on public.client_tags to authenticated;

-- The column from 20261121100000 goes. Its column grant from 20261121110000 goes with it.
alter table public.clients drop constraint if exists clients_tags_count;
alter table public.clients drop column if exists tags;

-- Sets the whole tag list of one client. Not visible to the coach means not found. The list is checked before any row
-- is written, so a bad list changes nothing.
create or replace function public.replace_client_tags(p_client_id uuid, p_tags text[])
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_account uuid;
begin
  select c.account_id into v_account from public.clients c where c.id = p_client_id;
  if v_account is null then
    raise exception 'not_found';
  end if;
  if cardinality(p_tags) > 10 then
    raise exception 'too_many_tags';
  end if;
  if exists (select 1 from unnest(p_tags) as t where char_length(t) not between 1 and 30) then
    raise exception 'invalid_tag';
  end if;

  delete from public.client_tags where client_id = p_client_id;
  insert into public.client_tags (account_id, client_id, tag)
  select distinct v_account, p_client_id, t from unnest(p_tags) as t;
end;
$$;

revoke execute on function public.replace_client_tags(uuid, text[]) from public, anon;
grant execute on function public.replace_client_tags(uuid, text[]) to authenticated;

commit;

-- ===== supabase/migrations/20261121140000_program_phases.sql =====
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

-- ===== supabase/migrations/20261121150000_client_profile_update.sql =====
-- =====================================================================
-- 20261121150000_client_profile_update.sql
-- Blueprint Phase 1. clients has no coach update policy (the join code and the delete go through functions too), so the
-- coach's edits to a client's name and contact email go through this function. It runs as the definer and checks the
-- caller is a coach of the client's account. The check constraints on the columns still apply.
-- Safe to run twice.
-- =====================================================================

begin;

create or replace function public.update_client_profile(p_client_id uuid, p_name text, p_contact_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account uuid;
begin
  select cl.account_id into v_account from public.clients cl where cl.id = p_client_id;
  if v_account is null or not public.is_coach_of(v_account) then
    raise exception 'not_found';
  end if;
  update public.clients
  set name = btrim(p_name),
      contact_email = nullif(btrim(p_contact_email), '')
  where id = p_client_id;
end;
$$;

revoke execute on function public.update_client_profile(uuid, text, text) from public, anon;
grant execute on function public.update_client_profile(uuid, text, text) to authenticated;

commit;

-- ===== supabase/migrations/20261121160000_intake_profile_mapping.sql =====
-- =====================================================================
-- 20261121160000_intake_profile_mapping.sql
-- Blueprint Phase 1, decision approved by the coach: an intake answer can fill only the goal and the timezone. Name,
-- email and birth date stay with the coach (a birth-date change would affect the 18-and-over and minors rules).
--
-- form_questions.profile_field     narrowed from five values to goal and timezone.
-- map_intake_answer               after an answer is saved, a questionnaire answer whose question names a profile field
--                                 updates that field on the client. Check-in and daily-habit answers are never mapped.
--                                 An invalid timezone is left alone. Each mapping writes one audit row.
-- Safe to run twice.
-- =====================================================================

begin;

alter table public.form_questions drop constraint if exists form_questions_profile_field;
alter table public.form_questions add constraint form_questions_profile_field
  check (profile_field is null or profile_field in ('goal', 'timezone'));

create or replace function public.map_intake_answer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  m record;
  v_value text;
begin
  select q.profile_field, s.client_id, s.account_id, f.type into m
  from public.form_submissions s
  join public.forms f on f.id = s.form_id
  left join public.form_questions q on q.id = new.question_id
  where s.id = new.submission_id;

  if m.profile_field is null or m.type <> 'questionnaire' then
    return new;
  end if;
  v_value := nullif(btrim(coalesce(new.value_text, new.value_number::text, '')), '');
  if v_value is null then
    return new;
  end if;

  if m.profile_field = 'goal' then
    update public.clients set goal = left(v_value, 280) where id = m.client_id;
  elsif m.profile_field = 'timezone' then
    if not exists (select 1 from pg_catalog.pg_timezone_names where name = v_value) then
      return new;
    end if;
    update public.clients set timezone = left(v_value, 64) where id = m.client_id;
  end if;

  insert into public.audit_events (account_id, actor_user_id, action, subject_id, actor)
  values (m.account_id, auth.uid(), 'intake.profile_mapped', m.client_id, 'system:intake');
  return new;
end;
$$;

drop trigger if exists form_answers_map_intake on public.form_answers;
create trigger form_answers_map_intake after insert on public.form_answers
  for each row execute function public.map_intake_answer();

commit;
