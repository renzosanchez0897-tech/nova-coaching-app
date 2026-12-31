import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCOUNT, U, seed } from './fixtures';
import { createDatabase, MIGRATIONS_DIR, run, superQuery } from './harness';

// Phase 0 foundation on PGlite: domain events, the outbox, the jobs runner, feature switches and the audit helper.
// The migration schedules pg_cron, which PGlite does not have. The test swaps that one statement for a stand-in
// schedule table, so the rest of the migration runs as it is.

let db: PGlite;

beforeAll(async () => {
  db = await createDatabase();
  const sql = readFileSync(path.join(MIGRATIONS_DIR, '20261120100000_foundation.sql'), 'utf8').replace(
    'create extension if not exists pg_cron;',
    '',
  );
  await db.exec(`
    create schema if not exists cron;
    create table if not exists cron.job (jobid serial, jobname text, schedule text, command text);
    create or replace function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$ select 1::bigint $$;
    create or replace function cron.unschedule(job_name text) returns boolean language sql as $$ select true $$;
  `);
  await db.exec(sql);
  await seed(db);
});

afterAll(async () => {
  await db?.close();
});

const ONE_MINUTE = 60_000;

describe('domain events: a coach writes and reads its own account only', () => {
  it('a coach records an event for its account and reads it back', async () => {
    const insert = await run(db, U.coachA, "insert into public.domain_events (account_id, type, payload) values ($1, 'client.created', '{}')", [ACCOUNT.a]);
    expect(insert.error).toBeNull();
    const read = await run(db, U.coachA, 'select type from public.domain_events where account_id = $1', [ACCOUNT.a]);
    expect(read.rows).toEqual([{ type: 'client.created' }]);
  });

  it('a coach of another account cannot read or write the events of this account', async () => {
    const read = await run(db, U.ownerB, 'select type from public.domain_events where account_id = $1', [ACCOUNT.a]);
    expect(read.rows).toEqual([]);
    const write = await run(db, U.ownerB, "insert into public.domain_events (account_id, type) values ($1, 'client.created')", [ACCOUNT.a]);
    expect(write.error).not.toBeNull();
  });

  it('an event with an unknown type is refused', async () => {
    const result = await run(db, U.coachA, "insert into public.domain_events (account_id, type) values ($1, 'made.up')", [ACCOUNT.a]);
    expect(result.error).not.toBeNull();
  });

  it('no one can change or delete an event, since neither is granted', async () => {
    const update = await run(db, U.coachA, "update public.domain_events set type = 'client.created' where account_id = $1", [ACCOUNT.a]);
    expect(update.error).not.toBeNull();
    const remove = await run(db, U.coachA, 'delete from public.domain_events where account_id = $1', [ACCOUNT.a]);
    expect(remove.error).not.toBeNull();
  });
});

describe('the outbox: nothing is sent by the app, and a non-user message starts as a draft', () => {
  it('a coach queues a message written by the user', async () => {
    const result = await run(
      db,
      U.coachA,
      "insert into public.outbound_messages (account_id, channel, kind, body, status) values ($1, 'in_app', 'note', 'Hello', 'queued')",
      [ACCOUNT.a],
    );
    expect(result.error).toBeNull();
  });

  it('a message from an assistant or an automation must start as a draft', async () => {
    const queued = await run(
      db,
      U.coachA,
      "insert into public.outbound_messages (account_id, channel, kind, body, status, created_by_actor) values ($1, 'in_app', 'reply', 'Hi', 'queued', 'assistant')",
      [ACCOUNT.a],
    );
    expect(queued.error).toContain('non_user_message_must_be_draft');
    const draft = await run(
      db,
      U.coachA,
      "insert into public.outbound_messages (account_id, channel, kind, body, status, created_by_actor) values ($1, 'in_app', 'reply', 'Hi', 'draft', 'automation:abc')",
      [ACCOUNT.a],
    );
    expect(draft.error).toBeNull();
  });

  it('a coach cannot mark a message sent: only the delivery job can', async () => {
    const result = await run(
      db,
      U.coachA,
      "update public.outbound_messages set status = 'sent', sent_at = now() where account_id = $1 and status = 'queued'",
      [ACCOUNT.a],
    );
    expect(result.error).toContain('sent_by_delivery_only');
  });

  it('a coach can cancel a queued message', async () => {
    const result = await run(
      db,
      U.coachA,
      "update public.outbound_messages set status = 'cancelled' where account_id = $1 and status = 'queued' and body = 'Hello'",
      [ACCOUNT.a],
    );
    expect(result.error).toBeNull();
    expect(result.affected).toBe(1);
  });

  it('a coach of another account reads none of these messages', async () => {
    const result = await run(db, U.ownerB, 'select id from public.outbound_messages where account_id = $1', [ACCOUNT.a]);
    expect(result.rows).toEqual([]);
  });

  it('sending is off by default, and a delivery run leaves the queued rows queued', async () => {
    const setting = await superQuery<{ value: string }>(db, "select value from public.system_settings where key = 'sending_enabled'");
    expect(setting[0].value).toBe('false');
    const outbox = await superQuery<{ status: string }>(db, "select status from public.outbound_messages where account_id = $1 and body = 'Hello'", [ACCOUNT.a]);
    expect(outbox[0].status).toBe('cancelled');
    await superQuery(db, "insert into public.outbound_messages (account_id, channel, kind, body, status) values ($1, 'email', 'note', 'Still waiting', 'queued')", [ACCOUNT.a]);
    await superQuery(db, "insert into public.jobs (kind, run_at) values ('deliver_outbox', now() - interval '1 minute')");
    await superQuery(db, 'select public.run_due_jobs(now())');
    const after = await superQuery<{ status: string }>(db, "select status from public.outbound_messages where body = 'Still waiting'");
    expect(after[0].status).toBe('queued');
  });

  it('the sending switch is invisible to coaches and clients', async () => {
    const read = await run(db, U.coachA, 'select value from public.system_settings');
    expect(read.error).not.toBeNull();
  });
});

describe('the jobs runner: a job runs when it is due, and not before', () => {
  it('a coach queues a test job, and it does not run before its time', async () => {
    const runAt = new Date(Date.now() + ONE_MINUTE).toISOString();
    const queued = await run(db, U.coachA, "insert into public.jobs (account_id, kind, run_at) values ($1, 'noop', $2)", [ACCOUNT.a, runAt]);
    expect(queued.error).toBeNull();
    const early = await superQuery<{ n: number }>(db, 'select public.run_due_jobs(now())::int as n');
    expect(early[0].n).toBe(0);
  });

  it('the same job runs once its time has come', async () => {
    const later = new Date(Date.now() + 2 * ONE_MINUTE);
    const ran = await superQuery<{ n: number }>(db, 'select public.run_due_jobs($1::timestamptz)::int as n', [later.toISOString()]);
    expect(ran[0].n).toBeGreaterThanOrEqual(1);
    const job = await superQuery<{ status: string }>(db, "select status from public.jobs where account_id = $1 and kind = 'noop' order by created_at desc limit 1", [ACCOUNT.a]);
    expect(job[0].status).toBe('done');
  });

  it('a coach cannot queue a system job, and cannot see another account’s jobs', async () => {
    const system = await run(db, U.coachA, "insert into public.jobs (account_id, kind, run_at) values ($1, 'deliver_outbox', now())", [ACCOUNT.a]);
    expect(system.error).not.toBeNull();
    const others = await run(db, U.ownerB, 'select id from public.jobs where account_id = $1', [ACCOUNT.a]);
    expect(others.rows).toEqual([]);
  });

  it('a job that is not a known kind is refused by the table', async () => {
    const result = await superQuery(db, "insert into public.jobs (kind, run_at) values ('made_up', now())").then(
      () => null,
      (error: Error) => error.message,
    );
    expect(result).toContain('jobs_kind_check');
  });
});

describe('feature switches: the owner sets them, the account reads them', () => {
  it('the owner turns a feature on, and the coaches of the account read it', async () => {
    const turn = await run(db, U.ownerA, "insert into public.account_features (account_id, feature, enabled) values ($1, 'calendar', true)", [ACCOUNT.a]);
    expect(turn.error).toBeNull();
    const read = await run(db, U.coachA, 'select feature, enabled from public.account_features where account_id = $1', [ACCOUNT.a]);
    expect(read.rows).toEqual([{ feature: 'calendar', enabled: true }]);
  });

  it('a coach on the team cannot switch a feature on or off', async () => {
    const write = await run(db, U.coachA, "update public.account_features set enabled = false where account_id = $1", [ACCOUNT.a]);
    expect(write.affected).toBe(0);
    const insert = await run(db, U.coachA, "insert into public.account_features (account_id, feature, enabled) values ($1, 'league', true)", [ACCOUNT.a]);
    expect(insert.error).not.toBeNull();
  });

  it('a feature name outside the list is refused', async () => {
    const result = await run(db, U.ownerA, "insert into public.account_features (account_id, feature, enabled) values ($1, 'billing', true)", [ACCOUNT.a]);
    expect(result.error).not.toBeNull();
  });
});

describe('the audit helper: a coach records an audited action with its actor', () => {
  it('a coach records an action, and the actor is kept on the row', async () => {
    const result = await run<{ id: string }>(db, U.coachA, "select public.record_audit_event($1, 'client_export', null, 'user') as id", [ACCOUNT.a]);
    expect(result.error).toBeNull();
    const row = await superQuery<{ actor: string; action: string }>(db, 'select actor, action from public.audit_events where id = $1', [result.rows[0].id]);
    expect(row[0]).toEqual({ actor: 'user', action: 'client_export' });
  });

  it('a coach of another account cannot record against this account', async () => {
    const result = await run(db, U.ownerB, "select public.record_audit_event($1, 'client_export', null, 'user')", [ACCOUNT.a]);
    expect(result.error).toContain('not_allowed');
  });

  it('a signed-out visitor cannot record anything', async () => {
    const result = await run(db, null, "select public.record_audit_event($1, 'client_export', null, 'user')", [ACCOUNT.a]);
    expect(result.error).not.toBeNull();
  });

  it('an action outside the audit list is refused by the table: the list is a question for the owner, not a silent change', async () => {
    const result = await run(db, U.coachA, "select public.record_audit_event($1, 'client.updated', null, 'user')", [ACCOUNT.a]);
    expect(result.error).toContain('audit_events_action_check');
  });

  it('an empty actor is refused', async () => {
    const result = await run(db, U.coachA, "select public.record_audit_event($1, 'client_export', null, '')", [ACCOUNT.a]);
    expect(result.error).toContain('invalid_input');
  });
});
