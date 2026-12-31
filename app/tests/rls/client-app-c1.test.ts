import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, run, superQuery } from './harness';

// Client build phase C1: preferences, the profile, purpose consents, privacy requests and notifications.
// The client reads and writes through functions; these tests check the rules the functions and the row policies enforce.

// The Phase 1 migrations in the order client-workspace-writes.test.ts applies them, then the starting phase migration.
const MIGRATIONS = [
  '20261118110000_supplements_habits.sql',
  '20261118120000_privacy_supplements_habits.sql',
  '20261118130000_supplements_habits_fixes.sql',
  '20261119100000_import_schema.sql',
  '20261119110000_import_history.sql',
  '20261119120000_import_apply.sql',
  '20261119130000_import_media.sql',
  '20261119140000_import_extensions.sql',
  '20261119150000_client_settings.sql',
  '20261119160000_hide_import_ids.sql',
  '20261119180000_food_aliases.sql',
  '20261121100000_client_workspace.sql',
  '20261121110000_client_tags_grant.sql',
  '20261121120000_audit_workspace_actions.sql',
  '20261121130000_client_tags_table.sql',
  '20261121140000_program_phases.sql',
  '20261121150000_client_profile_update.sql',
  '20261121160000_intake_profile_mapping.sql',
];

// The foundation migration schedules pg_cron, which PGlite does not have. A stand-in keeps the rest of it as it is.
const CRON_STUB = `
  create schema if not exists cron;
  create table if not exists cron.job (jobid serial, jobname text, schedule text, command text);
  create or replace function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$ select 1::bigint $$;
  create or replace function cron.unschedule(job_name text) returns boolean language sql as $$ select true $$;
`;

const VERSION = 'draft-unapproved-1';

let db: PGlite;
let workoutA: string;

beforeAll(async () => {
  db = await createDatabase();
  await db.exec(CRON_STUB);
  // The foundation migration adds the audit actor column, so it runs before the Phase 1 migrations, as it does in order.
  const files = [
    ...MIGRATIONS.slice(0, 11),
    '20261120100000_foundation.sql',
    ...MIGRATIONS.slice(11),
    '20261123100000_add_client_phase.sql',
    '20261123110000_client_app_c1.sql',
  ];
  for (const file of files) {
    await asSuperuser(db);
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8').replace('create extension if not exists pg_cron;', ''));
  }
  workoutA = (await seed(db)).workoutA;
});

afterAll(async () => {
  await db?.close();
});

describe('client preferences', () => {
  it('saves the signed-in client’s units and reminder, and the coach of the account can read them', async () => {
    const saved = await run(db, U.client1, 'select public.save_client_preferences($1, $2, $3, $4, $5, $6, $7, $8)', [
      'lb', 'in', 'f', 'mi', 'lb', false, false, '07:30',
    ]);
    expect(saved.error).toBeNull();
    const own = await run<{ weight_unit: string; daily_log_reminder: string }>(db, U.client1, 'select weight_unit, daily_log_reminder from public.client_preferences');
    expect(own.rows).toEqual([{ weight_unit: 'lb', daily_log_reminder: '07:30' }]);
    const coach = await run<{ weight_unit: string }>(db, U.coachA, 'select weight_unit from public.client_preferences where client_id = $1', [CLIENT.c1]);
    expect(coach.rows).toEqual([{ weight_unit: 'lb' }]);
  });

  it('hides one client’s preferences from another client and from another account’s coach', async () => {
    const other = await run(db, U.client2, 'select 1 from public.client_preferences where client_id = $1', [CLIENT.c1]);
    expect(other.rows).toHaveLength(0);
    const foreign = await run(db, U.coachB, 'select 1 from public.client_preferences where client_id = $1', [CLIENT.c1]);
    expect(foreign.rows).toHaveLength(0);
  });

  it('refuses a reminder that is not on a 15-minute slot', async () => {
    const bad = await run(db, U.client1, 'select public.save_client_preferences($1, $2, $3, $4, $5, $6, $7, $8)', [
      'kg', 'cm', 'c', 'km', 'kg', true, false, '07:10',
    ]);
    expect(bad.error).not.toBeNull();
  });

  it('does not let a client write the table directly', async () => {
    const direct = await run(db, U.client1, "update public.client_preferences set weight_unit = 'lb' where client_id = $1", [CLIENT.c1]);
    expect(direct.error).toContain('permission denied');
  });
});

describe('client profile', () => {
  it('saves the name and phone for an adult client', async () => {
    const saved = await run(db, U.client1, 'select public.save_client_profile($1, $2, $3, $4)', ['Client One', '+1 555 0100', 'Prefer not to say', '1990-05-01']);
    expect(saved.error).toBeNull();
    await asSuperuser(db);
    const [client] = await superQuery<{ name: string }>(db, 'select name from public.clients where id = $1', [CLIENT.c1]);
    expect(client.name).toBe('Client One');
    const [profile] = await superQuery<{ phone: string }>(db, 'select phone from public.client_profiles where client_id = $1', [CLIENT.c1]);
    expect(profile.phone).toBe('+1 555 0100');
  });

  it('refuses a changed birth date that makes the client under 18, and a future one', async () => {
    const minor = await run(db, U.client1, 'select public.save_client_profile($1, $2, $3, $4)', ['Client One', null, null, '2015-01-01']);
    expect(minor.error).toContain('guardian_consent_required');
    const future = await run(db, U.client1, 'select public.save_client_profile($1, $2, $3, $4)', ['Client One', null, null, '2999-01-01']);
    expect(future.error).toContain('invalid_birth_date');
  });

  it('refuses an empty name and writes nothing', async () => {
    const empty = await run(db, U.client1, 'select public.save_client_profile($1, $2, $3, $4)', ['   ', null, null, '1990-05-01']);
    expect(empty.error).toContain('invalid_input');
  });
});

describe('purpose consents', () => {
  it('records a grant and a withdrawal, and the latest row is the current state', async () => {
    expect((await run(db, U.client1, 'select public.record_purpose_consent($1, $2, $3, $4)', ['ai', 'granted', VERSION, null])).error).toBeNull();
    expect((await run(db, U.client1, 'select public.record_purpose_consent($1, $2, $3, $4)', ['ai', 'withdrawn', VERSION, null])).error).toBeNull();
    await asSuperuser(db);
    const events = await superQuery<{ action: string }>(
      db,
      "select action from public.purpose_consent_events where client_id = $1 and purpose = 'ai' order by created_at, id",
      [CLIENT.c1],
    );
    expect(events.map((event) => event.action)).toEqual(['granted', 'withdrawn']);
  });

  it('refuses a grant for a client under 18, and lets that client withdraw', async () => {
    await asSuperuser(db);
    await superQuery(db, 'update public.clients set birth_date = $2 where id = $1', [CLIENT.c2, '2012-01-01']);
    const grant = await run(db, U.client2, 'select public.record_purpose_consent($1, $2, $3, $4)', ['marketing', 'granted', VERSION, null]);
    expect(grant.error).toContain('guardian_consent_required');
    const withdraw = await run(db, U.client2, 'select public.record_purpose_consent($1, $2, $3, $4)', ['marketing', 'withdrawn', VERSION, null]);
    expect(withdraw.error).toBeNull();
  });

  it('refuses a grant when the client has no birth date on record', async () => {
    await asSuperuser(db);
    await superQuery(db, 'update public.clients set birth_date = null where id = $1', [CLIENT.c2]);
    const grant = await run(db, U.client2, 'select public.record_purpose_consent($1, $2, $3, $4)', ['sharing', 'granted', VERSION, 'Dr Example']);
    expect(grant.error).toContain('birth_date_required');
  });

  it('refuses an unknown purpose, and hides the events from another client', async () => {
    const unknown = await run(db, U.client1, 'select public.record_purpose_consent($1, $2, $3, $4)', ['ads', 'granted', VERSION, null]);
    expect(unknown.error).toContain('invalid_input');
    const other = await run(db, U.client2, 'select 1 from public.purpose_consent_events where client_id = $1', [CLIENT.c1]);
    expect(other.rows).toHaveLength(0);
  });

  it('refuses a direct insert into the events', async () => {
    const direct = await run(db, U.client1, "insert into public.purpose_consent_events (account_id, client_id, purpose, action, version) values ($1, $2, 'ai', 'granted', 'x')", [ACCOUNT.a, CLIENT.c1]);
    expect(direct.error).toContain('permission denied');
  });
});

describe('privacy requests', () => {
  it('records a request the client makes, and the coach of the account can read it', async () => {
    const made = await run<{ id: string }>(db, U.client1, 'select public.create_privacy_request($1, $2) as id', ['access', 'Please send me a copy.']);
    expect(made.error).toBeNull();
    const coach = await run<{ kind: string; status: string }>(db, U.coachA, 'select kind, status from public.privacy_requests where client_id = $1', [CLIENT.c1]);
    expect(coach.rows).toEqual([{ kind: 'access', status: 'open' }]);
    const other = await run(db, U.client2, 'select 1 from public.privacy_requests where client_id = $1', [CLIENT.c1]);
    expect(other.rows).toHaveLength(0);
  });

  it('refuses an unknown kind', async () => {
    const bad = await run(db, U.client1, 'select public.create_privacy_request($1, $2)', ['sell', null]);
    expect(bad.error).toContain('invalid_input');
  });
});

describe('notifications', () => {
  const visible = (client: string) =>
    run<{ id: string; kind: string; link: string }>(db, client, 'select id, kind, link from public.notifications where dismissed_at is null');

  it('tells the client when the coach assigns a plan, and only that client', async () => {
    const before = (await visible(U.client1)).rows.length;
    const otherBefore = (await visible(U.client2)).rows.length;
    const assigned = await run(db, U.coachA, 'select public.assign_workout($1, $2, $3)', [CLIENT.c1, workoutA, '2026-11-23']);
    expect(assigned.error).toBeNull();
    const own = await visible(U.client1);
    expect(own.rows.length).toBe(before + 1);
    expect(own.rows.some((row) => row.kind === 'plan_assigned' && row.link === '/app/today')).toBe(true);
    expect((await visible(U.client2)).rows.length).toBe(otherBefore);
  });

  it('marks notifications read, dismisses one, then clears the rest', async () => {
    const [first] = (await visible(U.client1)).rows;
    expect((await run(db, U.client1, 'select public.mark_notifications_read()')).error).toBeNull();
    await asSuperuser(db);
    const unread = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.notifications where client_id = $1 and read_at is null and dismissed_at is null', [CLIENT.c1]);
    expect(unread[0].n).toBe(0);
    expect((await run(db, U.client1, 'select public.dismiss_notifications($1)', [first.id])).error).toBeNull();
    const afterOne = await visible(U.client1);
    expect(afterOne.rows.some((row) => row.id === first.id)).toBe(false);
    expect((await run(db, U.client1, 'select public.dismiss_notifications(null)')).error).toBeNull();
    expect((await visible(U.client1)).rows).toHaveLength(0);
  });

  it('refuses a direct insert from the client', async () => {
    const direct = await run(db, U.client1, "insert into public.notifications (account_id, client_id, kind, title) values ($1, $2, 'notice', 'Hi')", [ACCOUNT.a, CLIENT.c1]);
    expect(direct.error).toContain('permission denied');
  });
});
