import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, run, superQuery } from './harness';

// Blueprint Phase 1 on PGlite: goals, client instructions, the note and client tag columns, and intake profile fields.
// The earlier migrations are applied in order, as the import tests do, so the notes and client tables exist as they do
// in the app. The Phase 1 migration then runs as it is.

const EARLIER = [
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
  for (const file of [
    ...EARLIER,
    '20261120100000_foundation.sql',
    '20261121100000_client_workspace.sql',
    '20261121110000_client_tags_grant.sql',
    '20261121120000_audit_workspace_actions.sql',
    '20261121130000_client_tags_table.sql',
    '20261121140000_program_phases.sql',
    '20261121150000_client_profile_update.sql',
    '20261121160000_intake_profile_mapping.sql',
  ]) {
    await asSuperuser(db);
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8').replace('create extension if not exists pg_cron;', ''));
  }
  await seed(db);
});

afterAll(async () => {
  await db?.close();
});

describe('goals: the coach of the account writes them, and the client reads only their own', () => {
  let goalId = '';

  it('a coach adds a goal for one of their clients', async () => {
    const result = await run<{ id: string }>(
      db,
      U.coachA,
      'insert into public.goals (account_id, client_id, title) values ($1, $2, $3) returning id',
      [ACCOUNT.a, CLIENT.c1, 'Sleep seven hours'],
    );
    expect(result.error).toBeNull();
    goalId = result.rows[0].id;
  });

  it('the coach reads the goals of their client', async () => {
    const result = await run<{ title: string }>(db, U.coachA, 'select title from public.goals where client_id = $1', [CLIENT.c1]);
    expect(result.rows).toEqual([{ title: 'Sleep seven hours' }]);
  });

  it('the client reads their own goal', async () => {
    const result = await run<{ title: string }>(db, U.client1, 'select title from public.goals where id = $1', [goalId]);
    expect(result.rows).toEqual([{ title: 'Sleep seven hours' }]);
  });

  it('another client cannot read that goal', async () => {
    const result = await run(db, U.client2, 'select id from public.goals where id = $1', [goalId]);
    expect(result.rows).toEqual([]);
  });

  it('a client cannot add, change or delete a goal', async () => {
    const add = await run(db, U.client1, 'insert into public.goals (account_id, client_id, title) values ($1, $2, $3)', [ACCOUNT.a, CLIENT.c1, 'Mine']);
    expect(add.error).not.toBeNull();
    const change = await run(db, U.client1, 'update public.goals set title = $2 where id = $1', [goalId, 'Changed']);
    expect(change.error).toBeNull();
    expect((await superQuery<{ title: string }>(db, 'select title from public.goals where id = $1', [goalId]))[0].title).toBe(
      'Sleep seven hours',
    );
    const remove = await run(db, U.client1, 'delete from public.goals where id = $1', [goalId]);
    expect(remove.error).toBeNull();
    expect((await superQuery(db, 'select id from public.goals where id = $1', [goalId])).length).toBe(1);
  });

  it('a coach of another account cannot read or write this account’s goals', async () => {
    const read = await run(db, U.coachB, 'select id from public.goals where client_id = $1', [CLIENT.c1]);
    expect(read.rows).toEqual([]);
    const write = await run(db, U.coachB, 'insert into public.goals (account_id, client_id, title) values ($1, $2, $3)', [ACCOUNT.a, CLIENT.c1, 'Theirs']);
    expect(write.error).not.toBeNull();
  });

  it('nothing is readable without signing in', async () => {
    await db.exec('set role anon');
    try {
      await expect(db.query('select id from public.goals')).rejects.toThrow();
    } finally {
      await db.exec('reset role');
    }
  });

  it('a goal is done exactly when it has a completion time', async () => {
    const doneWithoutTime = await run(db, U.coachA, "update public.goals set status = 'done' where id = $1", [goalId]);
    expect(doneWithoutTime.error).not.toBeNull();
    const openWithTime = await run(db, U.coachA, "update public.goals set completed_at = now() where id = $1", [goalId]);
    expect(openWithTime.error).not.toBeNull();
    const done = await run(db, U.coachA, "update public.goals set status = 'done', completed_at = now() where id = $1", [goalId]);
    expect(done.error).toBeNull();
  });

  it('an unknown status is refused', async () => {
    const result = await run(db, U.coachA, "update public.goals set status = 'maybe' where id = $1", [goalId]);
    expect(result.error).not.toBeNull();
  });
});

describe('client instructions: one document per client', () => {
  it('a coach writes the instructions and reads them back', async () => {
    const insert = await run(db, U.coachA, 'insert into public.client_instructions (client_id, account_id, body) values ($1, $2, $3)', [
      CLIENT.c1,
      ACCOUNT.a,
      'Eat breakfast.',
    ]);
    expect(insert.error).toBeNull();
    const update = await run(db, U.coachA, 'update public.client_instructions set body = $2 where client_id = $1', [CLIENT.c1, 'Eat breakfast daily.']);
    expect(update.error).toBeNull();
    const read = await run<{ body: string }>(db, U.coachA, 'select body from public.client_instructions where client_id = $1', [CLIENT.c1]);
    expect(read.rows).toEqual([{ body: 'Eat breakfast daily.' }]);
  });

  it('a second document for the same client is refused', async () => {
    const again = await superQuery(
      db,
      "insert into public.client_instructions (client_id, account_id, body) values ($1, $2, 'Again')",
      [CLIENT.c1, ACCOUNT.a],
    ).catch((error: Error) => error);
    expect(again).toBeInstanceOf(Error);
  });

  it('the client reads their own document, and another client cannot read it', async () => {
    const own = await run<{ body: string }>(db, U.client1, 'select body from public.client_instructions where client_id = $1', [CLIENT.c1]);
    expect(own.rows).toEqual([{ body: 'Eat breakfast daily.' }]);
    const other = await run(db, U.client2, 'select body from public.client_instructions where client_id = $1', [CLIENT.c1]);
    expect(other.rows).toEqual([]);
  });

  it('a client cannot change their instructions', async () => {
    const result = await run(db, U.client1, 'update public.client_instructions set body = $2 where client_id = $1', [CLIENT.c1, 'Mine']);
    expect(result.error).toBeNull();
    const read = await run<{ body: string }>(db, U.coachA, 'select body from public.client_instructions where client_id = $1', [CLIENT.c1]);
    expect(read.rows).toEqual([{ body: 'Eat breakfast daily.' }]);
  });

  it('a coach of another account cannot read or write them', async () => {
    const read = await run(db, U.coachB, 'select body from public.client_instructions where client_id = $1', [CLIENT.c1]);
    expect(read.rows).toEqual([]);
    const write = await run(db, U.coachB, 'update public.client_instructions set body = $2 where client_id = $1', [CLIENT.c1, 'Theirs']);
    expect(write.error).toBeNull();
    const after = await superQuery<{ body: string }>(db, 'select body from public.client_instructions where client_id = $1', [CLIENT.c1]);
    expect(after[0].body).toBe('Eat breakfast daily.');
  });

  it('a document longer than the limit is refused', async () => {
    const long = 'x'.repeat(20001);
    const result = await run(db, U.coachA, 'update public.client_instructions set body = $2 where client_id = $1', [CLIENT.c1, long]);
    expect(result.error).not.toBeNull();
  });
});

describe('notes and client tags: the new columns', () => {
  it('a note is not pinned and has no tags unless set', async () => {
    const [note] = await superQuery<{ pinned: boolean; tags: string[] }>(
      db,
      "insert into public.client_coach_notes (account_id, client_id, body) values ($1, $2, 'Plain note') returning pinned, tags",
      [ACCOUNT.a, CLIENT.c1],
    );
    expect(note).toEqual({ pinned: false, tags: [] });
  });

  it('a note cannot have more than ten tags', async () => {
    const tooMany = superQuery(
      db,
      "insert into public.client_coach_notes (account_id, client_id, body, tags) values ($1, $2, 'Tagged', $3)",
      [ACCOUNT.a, CLIENT.c1, Array.from({ length: 11 }, (_, index) => `t${index}`)],
    );
    await expect(tooMany).rejects.toThrow();
  });

  it('the clients table still holds the imported phase unchanged', async () => {
    const [row] = await superQuery<{ phase: string | null }>(db, 'select phase from public.clients where id = $1', [CLIENT.c1]);
    expect(row).toEqual({ phase: null });
  });
});

describe('intake answers: a question can name the profile field it fills', () => {
  let formId = '';

  beforeAll(async () => {
    const [form] = await superQuery<{ id: string }>(
      db,
      "insert into public.forms (account_id, type, title) values ($1, 'questionnaire', 'Intake') returning id",
      [ACCOUNT.a],
    );
    formId = form.id;
  });

  it('a question maps to the goal or the timezone', async () => {
    await superQuery(
      db,
      "insert into public.form_questions (account_id, form_id, position, type, label, profile_field) values ($1, $2, 0, 'short_text', 'Your goal', 'goal')",
      [ACCOUNT.a, formId],
    );
    const [row] = await superQuery<{ profile_field: string }>(
      db,
      'select profile_field from public.form_questions where form_id = $1 and position = 0',
      [formId],
    );
    expect(row.profile_field).toBe('goal');
  });

  it('a question cannot map to any other field, including the name, email and birth date, which stay with the coach', async () => {
    for (const field of ['name', 'contact_email', 'birth_date', 'favourite_colour']) {
      const other = superQuery(
        db,
        'insert into public.form_questions (account_id, form_id, position, type, label, profile_field) values ($1, $2, 9, $3, $4, $5)',
        [ACCOUNT.a, formId, 'short_text', `Field ${field}`, field],
      );
      await expect(other).rejects.toThrow();
    }
  });

  it('a question with no profile field is still allowed', async () => {
    await superQuery(
      db,
      "insert into public.form_questions (account_id, form_id, position, type, label) values ($1, $2, 2, 'long_text', 'Anything else')",
      [ACCOUNT.a, formId],
    );
  });
});
