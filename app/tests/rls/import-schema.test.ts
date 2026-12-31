import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { ACCOUNT, ADULT_BIRTH_DATE, CLIENT, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, run, superQuery } from './harness';

// Build step 1 of the import: the schema only (20261119100000_import_schema.sql). The migration is applied after
// createDatabase(), which stops before the library swap, as the other new-module files do. Each denied case sits
// next to an allowed case. Fixture data is test data only.

const MIGRATION = '20261119100000_import_schema.sql';
const NEW_TABLES = [
  'import_batches', 'import_batch_rows', 'body_metrics', 'imported_submissions', 'imported_submission_answers',
  'check_in_media', 'nutrition_targets', 'programs', 'program_weeks', 'program_days', 'program_day_exercises',
] as const;
const TABLE_LIST = NEW_TABLES.map((name) => `'${name}'`).join(', ');

let db: PGlite;
const fx: Record<string, string> = {};

const applyMigration = async (): Promise<void> => {
  await asSuperuser(db);
  await db.exec(readFileSync(path.join(MIGRATIONS_DIR, MIGRATION), 'utf8'));
};

// Runs as the superuser, so RLS does not apply and only the table's own constraints can refuse. Returns the error text.
async function superError(sql: string, params: unknown[] = []): Promise<string | null> {
  await asSuperuser(db);
  try {
    await db.query(sql, params);
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

const one = async (sql: string, params: unknown[] = []): Promise<string> =>
  (await superQuery<{ id: string }>(db, sql, params))[0].id;

const count = async (sql: string, params: unknown[] = []): Promise<number> =>
  (await superQuery<{ n: number }>(db, sql, params))[0].n;

// Insert attempts that the coach of account B or a client must be refused by RLS. Each one would otherwise be valid.
const insertAttempts = (user: string): [string, string, unknown[]][] => [
  ['import_batches', 'insert into public.import_batches (account_id, created_by, source) values ($1, $2, $3)', [ACCOUNT.a, user, 'intruder']],
  ['import_batch_rows', 'insert into public.import_batch_rows (account_id, batch_id, table_name, record_id, action) values ($1, $2, $3, $4, $5)',
    [ACCOUNT.a, fx.batchA, 'clients', CLIENT.c1, 'created']],
  ['body_metrics', `insert into public.body_metrics (account_id, client_id, metric, measured_on, original_value, original_unit, canonical_value)
    values ($1, $2, 'weight', '2026-12-01', 80, 'kg', 80)`, [ACCOUNT.a, CLIENT.c1]],
  ['imported_submissions', `insert into public.imported_submissions (account_id, client_id, kind, form_title, submitted_on)
    values ($1, $2, 'intake', 'Intake', '2026-12-01')`, [ACCOUNT.a, CLIENT.c1]],
  ['imported_submission_answers', 'insert into public.imported_submission_answers (account_id, submission_id, position, question_text) values ($1, $2, 5, $3)',
    [ACCOUNT.a, fx.subA, 'Question']],
  ['check_in_media', `insert into public.check_in_media (account_id, client_id, submission_id, kind, storage_path, mime_type, size_bytes)
    values ($1, $2, $3, 'photo', $4, 'image/png', 10)`, [ACCOUNT.a, CLIENT.c1, fx.subA, `${ACCOUNT.a}/${CLIENT.c1}/intruder.png`]],
  ['nutrition_targets', `insert into public.nutrition_targets (account_id, client_id, starts_on, kcal, protein_g, carbs_g, fat_g)
    values ($1, $2, '2026-12-01', 1800, 100, 150, 50)`, [ACCOUNT.a, CLIENT.c1]],
  ['programs', `insert into public.programs (account_id, client_id, name, starts_on) values ($1, $2, 'Intruder', '2026-12-01')`,
    [ACCOUNT.a, CLIENT.c1]],
  ['program_weeks', 'insert into public.program_weeks (account_id, program_id, week_number) values ($1, $2, 9)', [ACCOUNT.a, fx.programA]],
  ['program_days', 'insert into public.program_days (account_id, program_id, week_id, day_number) values ($1, $2, $3, 9)',
    [ACCOUNT.a, fx.programA, fx.weekA]],
  ['program_day_exercises', `insert into public.program_day_exercises (account_id, program_id, day_id, position, exercise_name, sets)
    values ($1, $2, $3, 9, 'Row', 3)`, [ACCOUNT.a, fx.programA, fx.dayA]],
];

beforeAll(async () => {
  db = await createDatabase();
  await applyMigration();
  await seed(db);

  fx.batchA = await one(
    `insert into public.import_batches (account_id, created_by, source, file_name, status, applied_at)
     values ($1, $2, 'test', 'fixture-a.csv', 'applied', now()) returning id`,
    [ACCOUNT.a, U.coachA],
  );
  fx.batchB = await one(
    `insert into public.import_batches (account_id, created_by, source, file_name, status, applied_at)
     values ($1, $2, 'test', 'fixture-b.csv', 'applied', now()) returning id`,
    [ACCOUNT.b, U.coachB],
  );
  fx.formA = await one(`insert into public.forms (account_id, type, title) values ($1, 'check_in', 'Weekly check-in') returning id`, [ACCOUNT.a]);
  fx.formB = await one(`insert into public.forms (account_id, type, title) values ($1, 'check_in', 'Other check-in') returning id`, [ACCOUNT.b]);

  fx.bodyA = await one(
    `insert into public.body_metrics (account_id, client_id, metric, measured_on, original_value, original_unit, canonical_value, import_batch_id)
     values ($1, $2, 'weight', '2026-11-01', 80.5, 'kg', 80.5, $3) returning id`,
    [ACCOUNT.a, CLIENT.c1, fx.batchA],
  );
  fx.bodyB = await one(
    `insert into public.body_metrics (account_id, client_id, metric, measured_on, original_value, original_unit, canonical_value)
     values ($1, $2, 'weight', '2026-11-01', 170, 'lb', 77.1) returning id`,
    [ACCOUNT.b, CLIENT.cB],
  );
  fx.subA = await one(
    `insert into public.imported_submissions (account_id, client_id, kind, form_id, form_title, submitted_on, submitted_at, import_batch_id)
     values ($1, $2, 'check_in', $3, 'Weekly check-in', '2026-11-02', now(), $4) returning id`,
    [ACCOUNT.a, CLIENT.c1, fx.formA, fx.batchA],
  );
  fx.answerA = await one(
    `insert into public.imported_submission_answers (account_id, submission_id, position, question_text, answer_text)
     values ($1, $2, 0, 'How did you sleep?', '7 hours') returning id`,
    [ACCOUNT.a, fx.subA],
  );
  fx.mediaA = await one(
    `insert into public.check_in_media (account_id, client_id, submission_id, kind, storage_path, mime_type, size_bytes)
     values ($1, $2, $3, 'photo', $4, 'image/jpeg', 1000) returning id`,
    [ACCOUNT.a, CLIENT.c1, fx.subA, `${ACCOUNT.a}/${CLIENT.c1}/week1.jpg`],
  );
  fx.nutA = await one(
    `insert into public.nutrition_targets (account_id, client_id, starts_on, kcal, protein_g, carbs_g, fat_g)
     values ($1, $2, '2026-11-01', 2000, 150, 200, 60) returning id`,
    [ACCOUNT.a, CLIENT.c1],
  );
  fx.programA = await one(
    `insert into public.programs (account_id, client_id, name, starts_on, read_only, import_batch_id)
     values ($1, $2, 'Block 1', '2026-11-01', true, $3) returning id`,
    [ACCOUNT.a, CLIENT.c1, fx.batchA],
  );
  fx.weekA = await one(`insert into public.program_weeks (account_id, program_id, week_number) values ($1, $2, 1) returning id`, [ACCOUNT.a, fx.programA]);
  fx.dayA = await one(
    `insert into public.program_days (account_id, program_id, week_id, day_number, title, notes)
     values ($1, $2, $3, 1, 'Push', 'Heavy day') returning id`,
    [ACCOUNT.a, fx.programA, fx.weekA],
  );
  fx.exA = await one(
    `insert into public.program_day_exercises (account_id, program_id, day_id, position, exercise_name, sets, reps, rest_seconds)
     values ($1, $2, $3, 0, 'Bench press', 3, '8', 90) returning id`,
    [ACCOUNT.a, fx.programA, fx.dayA],
  );
  fx.rowA = await one(
    `insert into public.import_batch_rows (account_id, batch_id, table_name, record_id, action, external_id, message)
     values ($1, $2, 'body_metrics', $3, 'created', 'fixture-1', 'Imported') returning id`,
    [ACCOUNT.a, fx.batchA, fx.bodyA],
  );
  fx.rowB = await one(
    `insert into public.import_batch_rows (account_id, batch_id, table_name, record_id, action)
     values ($1, $2, 'clients', $3, 'created') returning id`,
    [ACCOUNT.b, fx.batchB, CLIENT.cB],
  );
});

afterAll(async () => {
  await db?.close();
});

describe('the migration applies to a fresh database and changes the clients table as specified', () => {
  it('creates all eleven new tables, each with RLS on', async () => {
    const tables = await superQuery<{ relname: string; relrowsecurity: boolean }>(
      db,
      `select relname, relrowsecurity from pg_class where relname in (${TABLE_LIST}) and relnamespace = 'public'::regnamespace`,
    );
    expect(tables).toHaveLength(NEW_TABLES.length);
    expect(tables.every((row) => row.relrowsecurity)).toBe(true);
  });

  it('adds the clients columns, and an imported client has unit_pref kg, needs_dob false and no user', async () => {
    const columns = await superQuery<{ column_name: string }>(
      db,
      `select column_name from information_schema.columns where table_schema = 'public' and table_name = 'clients'
       and column_name in ('phone', 'sex', 'start_date', 'goal', 'package', 'unit_pref', 'timezone', 'needs_dob',
         'import_source', 'external_id', 'import_batch_id')`,
    );
    expect(columns).toHaveLength(11);
    const imported = await superQuery<{ id: string; unit_pref: string; needs_dob: boolean; user_id: string | null }>(
      db,
      `insert into public.clients (account_id, name, status, import_source, external_id)
       values ($1, 'Imported One', 'imported', 'test', 'EXT-1') returning id, unit_pref, needs_dob, user_id`,
      [ACCOUNT.a],
    );
    expect(imported[0].unit_pref).toBe('kg');
    expect(imported[0].needs_dob).toBe(false);
    expect(imported[0].user_id).toBeNull();
    fx.importedOne = imported[0].id;
  });

  it('a second run changes nothing: the same policies, the same status rule, and no error', async () => {
    const before = await superQuery<{ policies: number; status_rule: string }>(
      db,
      `select (select count(*) from pg_policies where tablename in (${TABLE_LIST}))::int as policies,
              (select pg_get_constraintdef(oid) from pg_constraint where conname = 'clients_status_check'
                and conrelid = 'public.clients'::regclass) as status_rule`,
    );
    await applyMigration();
    const after = await superQuery<{ policies: number; status_rule: string }>(
      db,
      `select (select count(*) from pg_policies where tablename in (${TABLE_LIST}))::int as policies,
              (select pg_get_constraintdef(oid) from pg_constraint where conname = 'clients_status_check'
                and conrelid = 'public.clients'::regclass) as status_rule`,
    );
    expect(after).toEqual(before);
  });
});

describe('clients: the unit, the status and the import source', () => {
  it('a unit other than kg or lb is refused; kg is the default (checked above)', async () => {
    const error = await superError(
      `insert into public.clients (account_id, name, status, unit_pref) values ($1, 'Bad Unit', 'invited', 'stone')`,
      [ACCOUNT.a],
    );
    expect(error).toContain('check constraint');
  });

  it('an imported client with a user is refused: an imported client has no user until it joins', async () => {
    const error = await superError(
      `insert into public.clients (account_id, name, status, user_id) values ($1, 'Linked Import', 'imported', $2)`,
      [ACCOUNT.a, U.newUser],
    );
    expect(error).toContain('clients_check');
  });

  it('the same source and external id is refused for one account, and allowed for another account', async () => {
    const duplicate = await superError(
      `insert into public.clients (account_id, name, status, import_source, external_id) values ($1, 'Dup', 'imported', 'test', 'EXT-1')`,
      [ACCOUNT.a],
    );
    expect(duplicate).toContain('duplicate key');
    const otherAccount = await superQuery<{ id: string }>(
      db,
      `insert into public.clients (account_id, name, status, import_source, external_id) values ($1, 'Same Id Elsewhere', 'imported', 'test', 'EXT-1') returning id`,
      [ACCOUNT.b],
    );
    expect(otherAccount).toHaveLength(1);
  });

  it('two imported clients with no external id are both allowed, and a source without an id is refused', async () => {
    const first = await superQuery<{ id: string }>(db, `insert into public.clients (account_id, name, status) values ($1, 'No Id One', 'imported') returning id`, [ACCOUNT.a]);
    const second = await superQuery<{ id: string }>(db, `insert into public.clients (account_id, name, status) values ($1, 'No Id Two', 'imported') returning id`, [ACCOUNT.a]);
    expect(first[0].id).not.toBe(second[0].id);
    const pair = await superError(`insert into public.clients (account_id, name, status, import_source) values ($1, 'Source Only', 'imported', 'test')`, [ACCOUNT.a]);
    expect(pair).toContain('clients_import_pair');
  });

  it('an imported client may have no birth date, so there is no not-null rule on it; sex must be on the list', async () => {
    const noDob = await superQuery<{ birth_date: string | null }>(
      db,
      `insert into public.clients (account_id, name, status, needs_dob) values ($1, 'No DOB', 'imported', true) returning birth_date`,
      [ACCOUNT.a],
    );
    expect(noDob[0].birth_date).toBeNull();
    const badSex = await superError(`insert into public.clients (account_id, name, status, sex) values ($1, 'Bad Sex', 'invited', 'robot')`, [ACCOUNT.a]);
    expect(badSex).toContain('check constraint');
  });
});

describe('body metrics: the unit fits the metric, the canonical value is in range, one value per day', () => {
  const metricRow = (metric: string, day: string, unit: string, original: number, canonical: number) =>
    superError(
      `insert into public.body_metrics (account_id, client_id, metric, measured_on, original_value, original_unit, canonical_value)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [ACCOUNT.a, CLIENT.c1, metric, day, original, unit, canonical],
    );

  it('lb on body fat is refused; a percent on body fat is accepted', async () => {
    const lb = await metricRow('body_fat', '2026-11-05', 'lb', 40, 18);
    expect(lb).toContain('body_metrics_unit_fits');
    const percent = await metricRow('body_fat', '2026-11-05', '%', 18.5, 18.5);
    expect(percent).toBeNull();
  });

  it('a weight in lb is accepted when the canonical value is kg; a length in kg is refused, and in or cm are accepted', async () => {
    expect(await metricRow('weight', '2026-11-03', 'lb', 176, 79.8)).toBeNull();
    expect(await metricRow('waist', '2026-11-03', 'kg', 80, 80)).toContain('body_metrics_unit_fits');
    expect(await metricRow('waist', '2026-11-03', 'cm', 80, 80)).toBeNull();
    expect(await metricRow('chest', '2026-11-03', 'in', 40, 101.6)).toBeNull();
  });

  it('a weight outside 20 to 500 kg is refused at either end; body fat outside 1 to 70 is refused', async () => {
    expect(await metricRow('weight', '2026-11-04', 'kg', 600, 600)).toContain('body_metrics_canonical_range');
    expect(await metricRow('weight', '2026-11-04', 'kg', 10, 10)).toContain('body_metrics_canonical_range');
    expect(await metricRow('weight', '2026-11-04', 'kg', 80, 80)).toBeNull();
    expect(await metricRow('body_fat', '2026-11-04', '%', 75, 75)).toContain('body_metrics_canonical_range');
  });

  it('a second value for the same client, metric and day is refused', async () => {
    const duplicate = await metricRow('weight', '2026-11-01', 'kg', 81, 81);
    expect(duplicate).toContain('duplicate key');
  });
});

describe('imported submissions, answers and photos', () => {
  const media = (path: string, mime: string, size: number, kind = 'photo') =>
    superError(
      `insert into public.check_in_media (account_id, client_id, submission_id, kind, storage_path, mime_type, size_bytes)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [ACCOUNT.a, CLIENT.c1, fx.subA, kind, path, mime, size],
    );

  it('a photo must sit under its own account and client folder, be a known image type, and be 1 byte to 15 MB', async () => {
    expect(await media(`${ACCOUNT.b}/${CLIENT.c1}/x.jpg`, 'image/jpeg', 100)).toContain('check constraint');
    expect(await media(`${ACCOUNT.a}/${CLIENT.cB}/x.jpg`, 'image/jpeg', 100)).toContain('check constraint');
    expect(await media(`${ACCOUNT.a}/${CLIENT.c1}/x.gif`, 'image/gif', 100)).toContain('check constraint');
    expect(await media(`${ACCOUNT.a}/${CLIENT.c1}/x.jpg`, 'image/jpeg', 0)).toContain('check constraint');
    expect(await media(`${ACCOUNT.a}/${CLIENT.c1}/x.jpg`, 'image/jpeg', 15728641)).toContain('check constraint');
    expect(await media(`${ACCOUNT.a}/${CLIENT.c1}/x.mp4`, 'image/jpeg', 100, 'video')).toContain('check constraint');
    expect(await media(`${ACCOUNT.a}/${CLIENT.c1}/max.webp`, 'image/webp', 15728640)).toBeNull();
  });

  it('a submission may link only to a form of its own account', async () => {
    const error = await superError(
      `insert into public.imported_submissions (account_id, client_id, kind, form_id, form_title, submitted_on)
       values ($1, $2, 'check_in', $3, 'Linked', '2026-11-06')`,
      [ACCOUNT.a, CLIENT.c1, fx.formB],
    );
    expect(error).toContain('foreign key');
  });

  it('timeline_visible defaults to true, and an answer position is unique within its submission', async () => {
    const visible = await superQuery<{ timeline_visible: boolean }>(db, 'select timeline_visible from public.imported_submissions where id = $1', [fx.subA]);
    expect(visible[0].timeline_visible).toBe(true);
    const duplicate = await superError(
      `insert into public.imported_submission_answers (account_id, submission_id, position, question_text) values ($1, $2, 0, 'Again')`,
      [ACCOUNT.a, fx.subA],
    );
    expect(duplicate).toContain('duplicate key');
  });
});

describe('nutrition targets', () => {
  it('one target per client and start date; calories 0 to 10000; macros 0 or more', async () => {
    const duplicate = await superError(
      `insert into public.nutrition_targets (account_id, client_id, starts_on, kcal, protein_g, carbs_g, fat_g)
       values ($1, $2, '2026-11-01', 1800, 100, 150, 50)`,
      [ACCOUNT.a, CLIENT.c1],
    );
    expect(duplicate).toContain('duplicate key');
    const tooHigh = await superError(
      `insert into public.nutrition_targets (account_id, client_id, starts_on, kcal, protein_g, carbs_g, fat_g)
       values ($1, $2, '2026-11-02', 10001, 100, 150, 50)`,
      [ACCOUNT.a, CLIENT.c1],
    );
    expect(tooHigh).toContain('check constraint');
    const negative = await superError(
      `insert into public.nutrition_targets (account_id, client_id, starts_on, kcal, protein_g, carbs_g, fat_g)
       values ($1, $2, '2026-11-02', 1800, -1, 150, 50)`,
      [ACCOUNT.a, CLIENT.c1],
    );
    expect(negative).toContain('check constraint');
  });
});

describe('read-only history: a read-only program and its rows are not edited or deleted, except through the import batch', () => {
  it('the coach cannot update the program, or delete it (refused: read_only_history)', async () => {
    const update = await run(db, U.coachA, 'update public.programs set name = $2 where id = $1', [fx.programA, 'Renamed']);
    expect(update.error).toContain('read_only_history');
    const del = await run(db, U.coachA, 'delete from public.programs where id = $1', [fx.programA]);
    expect(del.error).toContain('read_only_history');
    expect(await count('select count(*)::int as n from public.programs where id = $1 and name = $2', [fx.programA, 'Block 1'])).toBe(1);
  });

  it('the coach cannot change a week, a day or an exercise of it (refused: read_only_history)', async () => {
    expect((await run(db, U.coachA, 'update public.program_weeks set week_number = 7 where id = $1', [fx.weekA])).error).toContain('read_only_history');
    expect((await run(db, U.coachA, 'update public.program_days set title = $2 where id = $1', [fx.dayA, 'Changed'])).error).toContain('read_only_history');
    expect((await run(db, U.coachA, 'delete from public.program_day_exercises where id = $1', [fx.exA])).error).toContain('read_only_history');
    expect(await count('select count(*)::int as n from public.program_day_exercises where id = $1', [fx.exA])).toBe(1);
  });

  it('with app.import_batch set to the program\'s batch id, the same update goes through for the coach, in that transaction', async () => {
    await db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.coachA, role: 'authenticated' })]);
      await tx.exec('set local role authenticated');
      await tx.query("select set_config('app.import_batch', $1, true)", [fx.batchA]);
      await tx.query('update public.programs set name = $2 where id = $1', [fx.programA, 'Block 1 (re-run)']);
      await tx.query('update public.program_days set notes = $2 where id = $1', [fx.dayA, 'Re-run notes']);
    });
    expect(await count('select count(*)::int as n from public.programs where id = $1 and name = $2', [fx.programA, 'Block 1 (re-run)'])).toBe(1);
    expect(await count('select count(*)::int as n from public.program_days where id = $1 and notes = $2', [fx.dayA, 'Re-run notes'])).toBe(1);
  });

  it('another batch id does not unlock it: the update is refused and nothing changes', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.coachA, role: 'authenticated' })]);
        await tx.exec('set local role authenticated');
        await tx.query("select set_config('app.import_batch', $1, true)", [fx.batchB]);
        await tx.query('update public.programs set name = $2 where id = $1', [fx.programA, 'Sneaky']);
      }),
    ).rejects.toThrow('read_only_history');
    expect(await count('select count(*)::int as n from public.programs where id = $1 and name = $2', [fx.programA, 'Sneaky'])).toBe(0);
  });

  it('a program that is not read-only can be edited by the coach (allowed)', async () => {
    const free = await one(
      `insert into public.programs (account_id, client_id, name, starts_on, read_only) values ($1, $2, 'Free plan', '2026-11-01', false) returning id`,
      [ACCOUNT.a, CLIENT.c1],
    );
    const edit = await run(db, U.coachA, 'update public.programs set name = $2 where id = $1 returning id', [free, 'Free plan (edited)']);
    expect(edit.error).toBeNull();
    expect(edit.affected).toBe(1);
  });

  it('deleting a client through delete_client removes its read-only history by cascade (allowed)', async () => {
    const made = await run<{ id: string }>(db, U.coachA, 'select public.add_client($1, $2, null, $3, $4) as id', [
      ACCOUNT.a,
      'Cascade Client',
      'CSCD2345',
      ADULT_BIRTH_DATE,
    ]);
    expect(made.error).toBeNull();
    const clientId = made.rows[0].id;
    const program = await one(`insert into public.programs (account_id, client_id, name, starts_on) values ($1, $2, 'Gone block', '2026-11-01') returning id`, [ACCOUNT.a, clientId]);
    const week = await one(`insert into public.program_weeks (account_id, program_id, week_number) values ($1, $2, 1) returning id`, [ACCOUNT.a, program]);
    const day = await one(`insert into public.program_days (account_id, program_id, week_id, day_number) values ($1, $2, $3, 1) returning id`, [ACCOUNT.a, program, week]);
    await superError(`insert into public.program_day_exercises (account_id, program_id, day_id, position, exercise_name, sets) values ($1, $2, $3, 0, 'Squat', 3)`, [ACCOUNT.a, program, day]);

    const removed = await run(db, U.coachA, 'select public.delete_client($1, $2)', [clientId, 'Cascade Client']);
    expect(removed.error).toBeNull();
    expect(await count('select count(*)::int as n from public.programs where client_id = $1', [clientId])).toBe(0);
    expect(await count('select count(*)::int as n from public.program_weeks where program_id = $1', [program])).toBe(0);
    expect(await count('select count(*)::int as n from public.program_days where program_id = $1', [program])).toBe(0);
    expect(await count('select count(*)::int as n from public.program_day_exercises where program_id = $1', [program])).toBe(0);
  });
});

describe('RLS: a coach of account B and a client cannot read or write account A in any new table', () => {
  it('a coach of account A reads its own rows in every new table (allowed)', async () => {
    for (const table of NEW_TABLES) {
      const own = await run(db, U.coachA, `select id from public.${table} where account_id = $1`, [ACCOUNT.a]);
      expect(own.error, table).toBeNull();
      expect(own.rows.length, table).toBeGreaterThan(0);
    }
  });

  it('a coach of account B reads none of account A\'s rows (denied), and cannot update or delete them (0 rows)', async () => {
    for (const table of NEW_TABLES) {
      const read = await run(db, U.coachB, `select id from public.${table} where account_id = $1`, [ACCOUNT.a]);
      expect(read.error, table).toBeNull();
      expect(read.rows, table).toHaveLength(0);
      const update = await run(db, U.coachB, `update public.${table} set account_id = account_id where account_id = $1`, [ACCOUNT.a]);
      expect(update.affected, table).toBe(0);
      const del = await run(db, U.coachB, `delete from public.${table} where account_id = $1`, [ACCOUNT.a]);
      expect(del.affected, table).toBe(0);
    }
    expect(await count('select count(*)::int as n from public.body_metrics where account_id = $1', [ACCOUNT.a])).toBeGreaterThan(0);
  });

  it('a coach of account B cannot insert a row into account A in any new table (denied by RLS)', async () => {
    for (const [table, sql, params] of insertAttempts(U.coachB)) {
      const result = await run(db, U.coachB, sql, params);
      expect(result.error, table).toContain('row-level security');
    }
  });

  it('a client reads none of the new tables, including its own rows (denied), and cannot insert into them (denied)', async () => {
    for (const table of NEW_TABLES) {
      const read = await run(db, U.client1, `select id from public.${table}`);
      expect(read.error, table).toBeNull();
      expect(read.rows, table).toHaveLength(0);
    }
    for (const [table, sql, params] of insertAttempts(U.client1)) {
      const result = await run(db, U.client1, sql, params);
      expect(result.error, table).toContain('row-level security');
    }
  });

  it('anonymous users get no access to the new tables (denied by the grants)', async () => {
    for (const table of NEW_TABLES) {
      const read = await run(db, null, `select id from public.${table}`);
      expect(read.error, table).toContain('permission denied');
    }
  });

  it('a coach of account A can add a row in its own account (allowed)', async () => {
    const added = await run(
      db,
      U.coachA,
      `insert into public.nutrition_targets (account_id, client_id, starts_on, kcal, protein_g, carbs_g, fat_g)
       values ($1, $2, '2026-12-05', 1900, 120, 180, 55)`,
      [ACCOUNT.a, CLIENT.c1],
    );
    expect(added.error).toBeNull();
  });
});
