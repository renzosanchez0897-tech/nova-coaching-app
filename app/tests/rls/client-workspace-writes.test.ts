import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, run, superQuery } from './harness';

// Blueprint Phase 1, the writes: client tags (their own table), program phases and their history, the profile update,
// intake answers that fill the goal and the timezone, and the list of audit actions.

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

let db: PGlite;

beforeAll(async () => {
  db = await createDatabase();
  await db.exec(CRON_STUB);
  // The foundation migration adds the audit actor column, so it runs before the Phase 1 migrations, as it does in order.
  const files = [...MIGRATIONS.slice(0, 11), '20261120100000_foundation.sql', ...MIGRATIONS.slice(11)];
  for (const file of files) {
    await asSuperuser(db);
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8').replace('create extension if not exists pg_cron;', ''));
  }
  await seed(db);
});

afterAll(async () => {
  await db?.close();
});

const phaseIdNamed = async (accountId: string, name: string): Promise<string> => {
  const [row] = await superQuery<{ id: string }>(db, 'select id from public.phases where account_id = $1 and name = $2', [accountId, name]);
  return row.id;
};

describe('client tags: coach only, in their own table, set in one step', () => {
  it('a coach sets the tags of their client and reads them back', async () => {
    const set = await run(db, U.coachA, 'select public.replace_client_tags($1, $2)', [CLIENT.c1, ['vip', 'new']]);
    expect(set.error).toBeNull();
    const read = await run<{ tag: string }>(db, U.coachA, 'select tag from public.client_tags where client_id = $1 order by tag', [CLIENT.c1]);
    expect(read.rows).toEqual([{ tag: 'new' }, { tag: 'vip' }]);
  });

  it('setting the tags again replaces the list', async () => {
    await run(db, U.coachA, 'select public.replace_client_tags($1, $2)', [CLIENT.c1, ['follow-up']]);
    const read = await run<{ tag: string }>(db, U.coachA, 'select tag from public.client_tags where client_id = $1', [CLIENT.c1]);
    expect(read.rows).toEqual([{ tag: 'follow-up' }]);
  });

  it('a list of more than ten tags, or a tag outside one to thirty characters, is refused and changes nothing', async () => {
    const tooMany = await run(db, U.coachA, 'select public.replace_client_tags($1, $2)', [
      CLIENT.c1,
      Array.from({ length: 11 }, (_, index) => `t${index}`),
    ]);
    expect(tooMany.error).toContain('too_many_tags');
    const empty = await run(db, U.coachA, 'select public.replace_client_tags($1, $2)', [CLIENT.c1, ['']]);
    expect(empty.error).toContain('invalid_tag');
    const read = await superQuery<{ tag: string }>(db, 'select tag from public.client_tags where client_id = $1', [CLIENT.c1]);
    expect(read).toEqual([{ tag: 'follow-up' }]);
  });

  it('a client cannot read the tags of their own client, and no other coach can', async () => {
    expect((await run(db, U.client1, 'select tag from public.client_tags where client_id = $1', [CLIENT.c1])).rows).toEqual([]);
    expect((await run(db, U.coachB, 'select tag from public.client_tags where client_id = $1', [CLIENT.c1])).rows).toEqual([]);
  });

  it('another coach cannot set the tags of this client', async () => {
    const result = await run(db, U.coachB, 'select public.replace_client_tags($1, $2)', [CLIENT.c1, ['mine']]);
    expect(result.error).toContain('not_found');
    const read = await superQuery<{ tag: string }>(db, 'select tag from public.client_tags where client_id = $1', [CLIENT.c1]);
    expect(read).toEqual([{ tag: 'follow-up' }]);
  });
});

describe('program phases: the defaults, the coach’s own, and the client’s current phase', () => {
  it('every account gets Start, Build and Maintain, and the coach reads them in order', async () => {
    const read = await run<{ name: string }>(db, U.coachA, 'select name from public.phases where account_id = $1 order by position', [ACCOUNT.a]);
    expect(read.rows.map((row) => row.name)).toEqual(['Start', 'Build', 'Maintain']);
    const other = await run<{ name: string }>(db, U.coachB, 'select name from public.phases where account_id = $1', [ACCOUNT.a]);
    expect(other.rows).toEqual([]);
  });

  it('a client cannot read the phases of the account', async () => {
    const read = await run(db, U.client1, 'select id from public.phases where account_id = $1', [ACCOUNT.a]);
    expect(read.rows).toEqual([]);
  });

  it('the coach can rename a phase, but not give two phases the same name', async () => {
    const rename = await run(db, U.coachA, "update public.phases set name = 'Foundations' where account_id = $1 and name = 'Start'", [ACCOUNT.a]);
    expect(rename.error).toBeNull();
    const clash = await run(db, U.coachA, "update public.phases set name = 'Build' where account_id = $1 and name = 'Foundations'", [ACCOUNT.a]);
    expect(clash.error).not.toBeNull();
    await run(db, U.coachA, "update public.phases set name = 'Start' where account_id = $1 and name = 'Foundations'", [ACCOUNT.a]);
  });

  it('the seed is written to the audit log', async () => {
    const rows = await superQuery<{ n: number }>(db, "select count(*)::int as n from public.audit_events where action = 'seed_program_phases'");
    expect(rows[0].n).toBeGreaterThanOrEqual(2);
  });
});

describe('moving a client between phases', () => {
  let buildId = '';
  let startId = '';

  beforeAll(async () => {
    buildId = await phaseIdNamed(ACCOUNT.a, 'Build');
    startId = await phaseIdNamed(ACCOUNT.a, 'Start');
  });

  it('a coach moves a client to a phase, and the move is in the history', async () => {
    const move = await run(db, U.coachA, 'select public.set_client_program_phase($1, $2, $3)', [CLIENT.c1, buildId, 'Starting the build']);
    expect(move.error).toBeNull();
    const [client] = await superQuery<{ program_phase_id: string | null }>(db, 'select program_phase_id from public.clients where id = $1', [CLIENT.c1]);
    expect(client.program_phase_id).toBe(buildId);
    const history = await superQuery<{ from_phase_id: string | null; to_phase_id: string; note: string }>(
      db,
      'select from_phase_id, to_phase_id, note from public.phase_history where client_id = $1',
      [CLIENT.c1],
    );
    expect(history).toEqual([{ from_phase_id: null, to_phase_id: buildId, note: 'Starting the build' }]);
  });

  it('moving to the phase the client is already in writes no history row', async () => {
    await run(db, U.coachA, 'select public.set_client_program_phase($1, $2, $3)', [CLIENT.c1, buildId, null]);
    const [{ n }] = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.phase_history where client_id = $1', [CLIENT.c1]);
    expect(n).toBe(1);
  });

  it('a client reads their own phase id, and another client cannot read it', async () => {
    const own = await run<{ program_phase_id: string }>(db, U.client1, 'select program_phase_id from public.clients where id = $1', [CLIENT.c1]);
    expect(own.rows).toEqual([{ program_phase_id: buildId }]);
    const other = await run(db, U.client2, 'select program_phase_id from public.clients where id = $1', [CLIENT.c1]);
    expect(other.rows).toEqual([]);
  });

  it('a client cannot move themself, and another coach cannot move the client', async () => {
    const self = await run(db, U.client1, 'select public.set_client_program_phase($1, $2, null)', [CLIENT.c1, startId]);
    expect(self.error).toContain('not_found');
    const otherCoach = await run(db, U.coachB, 'select public.set_client_program_phase($1, $2, null)', [CLIENT.c1, startId]);
    expect(otherCoach.error).toContain('not_found');
  });

  it('a phase of another account cannot be used', async () => {
    const theirs = await phaseIdNamed(ACCOUNT.b, 'Build');
    const result = await run(db, U.coachA, 'select public.set_client_program_phase($1, $2, null)', [CLIENT.c1, theirs]);
    expect(result.error).toContain('not_found');
  });

  it('the history cannot be changed or removed, even by the coach', async () => {
    const change = await run(db, U.coachA, "update public.phase_history set note = 'changed'", []);
    expect(change.error).not.toBeNull();
    const remove = await run(db, U.coachA, 'delete from public.phase_history', []);
    expect(remove.error).not.toBeNull();
  });

  it('moving a client back to no phase is allowed and recorded', async () => {
    await run(db, U.coachA, 'select public.set_client_program_phase($1, $2, null)', [CLIENT.c1, null]);
    const [client] = await superQuery<{ program_phase_id: string | null }>(db, 'select program_phase_id from public.clients where id = $1', [CLIENT.c1]);
    expect(client.program_phase_id).toBeNull();
    const [{ n }] = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.phase_history where client_id = $1', [CLIENT.c1]);
    expect(n).toBe(2);
  });
});

describe('the profile update: the coach’s name and contact email', () => {
  it('a coach changes the name and the contact email of their client', async () => {
    const update = await run(db, U.coachA, 'select public.update_client_profile($1, $2, $3)', [CLIENT.c1, '  Client One Renamed ', 'one@example.test']);
    expect(update.error).toBeNull();
    const [row] = await superQuery<{ name: string; contact_email: string }>(db, 'select name, contact_email from public.clients where id = $1', [CLIENT.c1]);
    expect(row).toEqual({ name: 'Client One Renamed', contact_email: 'one@example.test' });
  });

  it('a blank name is refused, and a blank email is stored as none', async () => {
    const blank = await run(db, U.coachA, 'select public.update_client_profile($1, $2, $3)', [CLIENT.c1, '   ', null]);
    expect(blank.error).not.toBeNull();
    const cleared = await run(db, U.coachA, 'select public.update_client_profile($1, $2, $3)', [CLIENT.c1, 'Client One', '  ']);
    expect(cleared.error).toBeNull();
    const [row] = await superQuery<{ contact_email: string | null }>(db, 'select contact_email from public.clients where id = $1', [CLIENT.c1]);
    expect(row.contact_email).toBeNull();
  });

  it('another coach and the client themself cannot change it', async () => {
    expect((await run(db, U.coachB, 'select public.update_client_profile($1, $2, $3)', [CLIENT.c1, 'Mine', null])).error).toContain('not_found');
    expect((await run(db, U.client1, 'select public.update_client_profile($1, $2, $3)', [CLIENT.c1, 'Mine', null])).error).toContain('not_found');
  });
});

describe('intake answers fill the goal and the timezone, and nothing else', () => {
  let intakeForm = '';
  let checkInForm = '';
  let goalQuestion = '';
  let zoneQuestion = '';
  let checkInGoalQuestion = '';

  beforeAll(async () => {
    const [intake] = await superQuery<{ id: string }>(
      db,
      "insert into public.forms (account_id, type, title) values ($1, 'questionnaire', 'Welcome intake') returning id",
      [ACCOUNT.a],
    );
    intakeForm = intake.id;
    const [checkIn] = await superQuery<{ id: string }>(
      db,
      "insert into public.forms (account_id, type, title) values ($1, 'check_in', 'Weekly check-in') returning id",
      [ACCOUNT.a],
    );
    checkInForm = checkIn.id;
    const [goal] = await superQuery<{ id: string }>(
      db,
      "insert into public.form_questions (account_id, form_id, position, type, label, profile_field) values ($1, $2, 0, 'short_text', 'Your goal', 'goal') returning id",
      [ACCOUNT.a, intakeForm],
    );
    goalQuestion = goal.id;
    const [zone] = await superQuery<{ id: string }>(
      db,
      "insert into public.form_questions (account_id, form_id, position, type, label, profile_field) values ($1, $2, 1, 'short_text', 'Your timezone', 'timezone') returning id",
      [ACCOUNT.a, intakeForm],
    );
    zoneQuestion = zone.id;
    const [checkInGoal] = await superQuery<{ id: string }>(
      db,
      "insert into public.form_questions (account_id, form_id, position, type, label, profile_field) values ($1, $2, 0, 'short_text', 'Goal this week', 'goal') returning id",
      [ACCOUNT.a, checkInForm],
    );
    checkInGoalQuestion = checkInGoal.id;
  });

  async function answer(formId: string, questionId: string, label: string, value: string, forDate: string) {
    const [submission] = await superQuery<{ id: string }>(
      db,
      'insert into public.form_submissions (account_id, client_id, form_id, for_date) values ($1, $2, $3, $4) returning id',
      [ACCOUNT.a, CLIENT.c2, formId, forDate],
    );
    await superQuery(
      db,
      'insert into public.form_answers (account_id, submission_id, question_id, question_label, value_text) values ($1, $2, $3, $4, $5)',
      [ACCOUNT.a, submission.id, questionId, label, value],
    );
  }

  it('an intake goal answer becomes the client’s goal', async () => {
    await answer(intakeForm, goalQuestion, 'Your goal', 'Run a 10k', '2026-11-19');
    const [row] = await superQuery<{ goal: string }>(db, 'select goal from public.clients where id = $1', [CLIENT.c2]);
    expect(row.goal).toBe('Run a 10k');
  });

  it('a valid timezone answer becomes the client’s timezone, and an unknown one is left alone', async () => {
    await answer(intakeForm, zoneQuestion, 'Your timezone', 'Europe/Berlin', '2026-11-20');
    const [valid] = await superQuery<{ timezone: string }>(db, 'select timezone from public.clients where id = $1', [CLIENT.c2]);
    expect(valid.timezone).toBe('Europe/Berlin');
    await answer(intakeForm, zoneQuestion, 'Your timezone', 'Mars/Olympus', '2026-11-21');
    const [kept] = await superQuery<{ timezone: string }>(db, 'select timezone from public.clients where id = $1', [CLIENT.c2]);
    expect(kept.timezone).toBe('Europe/Berlin');
  });

  it('a check-in answer is never mapped to the profile, even when its question names a field', async () => {
    await answer(checkInForm, checkInGoalQuestion, 'Goal this week', 'Sleep more', '2026-11-18');
    const [row] = await superQuery<{ goal: string }>(db, 'select goal from public.clients where id = $1', [CLIENT.c2]);
    expect(row.goal).toBe('Run a 10k');
  });

  it('each mapping writes an audit row, with the client and the system actor', async () => {
    const rows = await superQuery<{ n: number }>(
      db,
      "select count(*)::int as n from public.audit_events where action = 'intake.profile_mapped' and subject_id = $1 and actor = 'system:intake'",
      [CLIENT.c2],
    );
    expect(rows[0].n).toBe(2);
  });
});

describe('the audit list: only the approved actions', () => {
  it('a workspace action is recorded through the audit function', async () => {
    const result = await run(db, U.coachA, 'select public.record_audit_event($1, $2, null, $3)', [ACCOUNT.a, 'upsert_goal', 'user']);
    expect(result.error).toBeNull();
  });

  it('an action that is not on the list is refused', async () => {
    const result = await run(db, U.coachA, 'select public.record_audit_event($1, $2, null, $3)', [ACCOUNT.a, 'made.up', 'user']);
    expect(result.error).not.toBeNull();
  });
});
