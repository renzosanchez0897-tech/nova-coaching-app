import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { buildImportPlan } from '@/lib/import/plan';
import { applyImportPlan, rollbackImport } from '@/lib/import/apply';
import { readZip } from '@/lib/import/zip';
import type { ImportPlan, RpcCall } from '@/lib/import/types';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, run, superQuery } from './harness';
import { pgReader, pgRpc } from '../import/adapters';
import { writeZip } from '../import/zip-writer';

// The importer end to end on PGlite: dry run, apply, rerun, rollback, the under-18 override, bad rows and missing
// photos, the joined-client email, consent, and a check that no personal value reaches the logs or the batch rows.

// The harness stops before the library swap, and the supplement migrations come after it, so they are applied here too.
const MIGRATIONS = [
  '20261118110000_supplements_habits.sql',
  '20261118120000_privacy_supplements_habits.sql',
  '20261118130000_supplements_habits_fixes.sql',
  '20261119100000_import_schema.sql',
  '20261119110000_import_history.sql',
  '20261119120000_import_apply.sql',
  '20261119140000_import_extensions.sql',
  '20261119150000_client_settings.sql',
  '20261119160000_hide_import_ids.sql',
  '20261119180000_food_aliases.sql',
];
const TODAY = '2026-11-19';
const SAMPLE_ZIP = path.resolve(process.cwd(), 'public', 'templates', 'import-sample.zip');
const TEMPLATES = path.resolve(process.cwd(), 'templates', 'import-sample');

const DATA_TABLES = [
  'clients', 'body_metrics', 'imported_submissions', 'imported_submission_answers', 'nutrition_targets', 'programs',
  'program_weeks', 'program_days', 'program_day_exercises', 'meal_plans', 'meal_plan_meals', 'meal_plan_items',
  'nutrition_logs', 'workout_logs', 'supplements', 'exercises',
];

let db: PGlite;
let sampleFiles: Map<string, Uint8Array>;
let baseline: Record<string, number> = {};

const sampleZip = (): Uint8Array => new Uint8Array(readFileSync(SAMPLE_ZIP));

// The sample with some files replaced, removed or added. Everything else stays as the sample has it.
function variant(changes: { replace?: Record<string, string>; remove?: string[]; add?: Record<string, Uint8Array | string> }): Uint8Array {
  const files: Record<string, Uint8Array | string> = Object.fromEntries(sampleFiles);
  for (const name of changes.remove ?? []) delete files[name];
  for (const [name, text] of Object.entries(changes.replace ?? {})) files[name] = text;
  for (const [name, content] of Object.entries(changes.add ?? {})) files[name] = content;
  return writeZip(files);
}

const planFor = (zip: Uint8Array, account: string, user: string, source: string, allow: string[] = []): Promise<ImportPlan> =>
  buildImportPlan({ zip, source, today: TODAY, reader: pgReader(db, user, account), allowUnder18ExternalIds: allow });

const applyPlan = (plan: ImportPlan, account: string, user: string, source: string, allow: string[] = []) =>
  applyImportPlan({
    plan,
    accountId: account,
    source,
    fileName: 'import.zip',
    coachConfirmed: true,
    allowUnder18ExternalIds: allow,
    rpc: pgRpc(db, user),
  });

async function snapshot(account: string): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  for (const table of DATA_TABLES) {
    const rows = await superQuery<{ n: number }>(db, `select count(*)::int as n from public.${table} where account_id = $1`, [account]);
    result[table] = rows[0].n;
  }
  return result;
}

// Every value a row log or an issue message could carry, as the sample has it. None may appear in any message.
const PERSONAL = ['Sample Client', 'sample.a@example.test', 'sample.b@example.test', '+1 555 0100', '1990-04-12', 'Lose body fat', 'Build strength'];

beforeAll(async () => {
  db = await createDatabase();
  for (const file of MIGRATIONS) {
    await asSuperuser(db);
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }
  await seed(db);
  sampleFiles = readZip(sampleZip()).files;
  baseline = await snapshot(ACCOUNT.a);
});

afterAll(async () => {
  await db?.close();
});

describe('dry run on the sample: counts, and nothing written', () => {
  it('reports the sample as ready to apply, with the counts the sample has, and writes nothing', async () => {
    const before = await snapshot(ACCOUNT.a);
    const plan = await planFor(sampleZip(), ACCOUNT.a, U.ownerA, 'sample-2026');
    expect(plan.canApply).toBe(true);
    expect(plan.fileProblems).toEqual([]);
    expect(plan.counts.clients).toMatchObject({ rows: 3, ready: 3, errors: 0 });
    expect(plan.counts.clients.warnings).toBe(1);
    expect(plan.counts.body_metrics.ready).toBe(8);
    expect(plan.counts.check_ins.ready).toBe(4);
    expect(plan.counts.check_in_answers.ready).toBe(8);
    expect(plan.counts.intake_answers.ready).toBe(2);
    expect(plan.counts.programs.ready).toBe(1);
    expect(plan.counts.nutrition_targets.ready).toBe(1);
    expect(plan.counts.meal_plans.ready).toBe(1);
    expect(plan.counts.supplements.ready).toBe(2);
    expect(plan.photos).toMatchObject({ found: 3, ready: 3, pendingUpload: 3 });
    expect(plan.exercisesToCreate.sort()).toEqual(['Bench press', 'Goblet squat', 'Sample unassigned lift', 'Seated row']);
    expect(plan.clients).toEqual({ new: 3, matched: 0 });
    expect(await snapshot(ACCOUNT.a)).toEqual(before);
  });

  it('a row\'s problems name a column, never a value', async () => {
    const plan = await planFor(sampleZip(), ACCOUNT.a, U.ownerA, 'sample-2026');
    for (const item of plan.issues) {
      for (const personal of PERSONAL) expect(item.message).not.toContain(personal);
    }
  });
});

describe('apply: writes the sample in one transaction, and a rerun updates instead of duplicating', () => {
  let firstBatch = '';

  it('applies the sample: the rows are created, logged, and the library gets the names it did not have', async () => {
    const plan = await planFor(sampleZip(), ACCOUNT.a, U.ownerA, 'sample-2026');
    const result = await applyPlan(plan, ACCOUNT.a, U.ownerA, 'sample-2026');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    firstBatch = result.batchId;
    expect(result.counts.clients).toEqual({ created: 3 });
    expect(result.counts.body_metrics).toEqual({ created: 8 });
    expect(result.counts.imported_submissions).toEqual({ created: 5 });
    expect(result.counts.imported_submission_answers).toEqual({ created: 10 });
    expect(result.counts.programs).toEqual({ created: 1 });
    expect(result.counts.program_weeks).toEqual({ created: 2 });
    expect(result.counts.program_days).toEqual({ created: 4 });
    expect(result.counts.program_day_exercises).toEqual({ created: 8 });
    expect(result.counts.meal_plans).toEqual({ created: 1 });
    expect(result.counts.meal_plan_items).toEqual({ created: 6 });
    expect(result.counts.nutrition_targets).toEqual({ created: 1 });
    expect(result.counts.supplements).toEqual({ created: 2 });
    expect(result.counts.exercises).toEqual({ created: 4 });
    expect(result.exercisesCreated.sort()).toEqual(['Bench press', 'Goblet squat', 'Sample unassigned lift', 'Seated row']);
    const logged = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.import_batch_rows where batch_id = $1', [firstBatch]);
    // 54 before the extensions; +2 meal items, +1 meal, +2 supplement assignments and +3 habit answers in the sample.
    // 62 before the client settings; +1 exercise (the blank muscle group row) and +1 coach note in the sample.
    expect(logged[0].n).toBe(64);
    const batch = await superQuery<{ status: string; coach_confirmed_at: string | null }>(
      db,
      'select status, coach_confirmed_at from public.import_batches where id = $1',
      [firstBatch],
    );
    expect(batch[0].status).toBe('applied');
    expect(batch[0].coach_confirmed_at).not.toBeNull();
  });

  it('a rerun of the same file creates nothing and duplicates nothing; the rows match and stay unchanged', async () => {
    const after = await snapshot(ACCOUNT.a);
    const plan = await planFor(sampleZip(), ACCOUNT.a, U.ownerA, 'sample-2026');
    expect(plan.clients).toEqual({ new: 0, matched: 3 });
    const result = await applyPlan(plan, ACCOUNT.a, U.ownerA, 'sample-2026');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.counts.clients).toEqual({ unchanged: 3 });
    expect(result.counts.body_metrics).toEqual({ unchanged: 8 });
    expect(result.counts.exercises).toBeUndefined();
    expect(await snapshot(ACCOUNT.a)).toEqual(after);
  });

  it('a rerun with a changed name updates that row and logs it as updated', async () => {
    const changedClients = readFileSync(path.join(TEMPLATES, 'clients.csv'), 'utf8').replace('Sample Client A', 'Sample Client A (revised)');
    const changedPrograms = readFileSync(path.join(TEMPLATES, 'programs.json'), 'utf8').replace('"Strength block"', '"Strength block (rev 2)"');
    const zip = variant({ replace: { 'clients.csv': changedClients, 'programs.json': changedPrograms } });
    const plan = await planFor(zip, ACCOUNT.a, U.ownerA, 'sample-2026');
    const result = await applyPlan(plan, ACCOUNT.a, U.ownerA, 'sample-2026');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.counts.clients).toEqual({ updated: 1, unchanged: 2 });
    expect(result.counts.programs).toEqual({ updated: 1 });
    const updated = await superQuery<{ n: number }>(
      db,
      `select count(*)::int as n from public.import_batch_rows where batch_id = $1 and action = 'updated'`,
      [result.batchId],
    );
    expect(updated[0].n).toBeGreaterThanOrEqual(2);
    const rename = await superQuery<{ name: string }>(
      db,
      `select name from public.clients where account_id = $1 and external_id = 'SC-001' and import_source = 'sample-2026'`,
      [ACCOUNT.a],
    );
    expect(rename[0].name).toBe('Sample Client A (revised)');
  });

  it('the read-only program the import wrote cannot be edited by the coach by hand (refused: read_only_history)', async () => {
    const edit = await run(db, U.coachA, `update public.programs set name = 'Hand edit' where import_source = 'sample-2026'`);
    expect(edit.error).toContain('read_only_history');
  });
});

describe('rollback: deletes only the rows this batch created, and refuses while a later batch changed them', () => {
  it('refuses to roll back the first batch while the later rerun still stands (later_import_changed_rows)', async () => {
    const batches = await superQuery<{ id: string }>(
      db,
      `select id from public.import_batches where account_id = $1 and source = 'sample-2026' order by created_at`,
      [ACCOUNT.a],
    );
    expect(batches.length).toBeGreaterThanOrEqual(3);
    const refused = await rollbackImport({ batchId: batches[0].id, rpc: pgRpc(db, U.ownerA) as RpcCall });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('later_import_changed_rows');
  });

  it('rolls back the later batches, then the first one: the created rows go, and the seed and the starter library stay', async () => {
    const batches = await superQuery<{ id: string }>(
      db,
      `select id from public.import_batches where account_id = $1 and source = 'sample-2026' order by created_at`,
      [ACCOUNT.a],
    );
    const rpc = pgRpc(db, U.ownerA) as RpcCall;
    const later = await rollbackImport({ batchId: batches[2].id, rpc });
    expect(later.ok).toBe(true);
    const middle = await rollbackImport({ batchId: batches[1].id, rpc });
    expect(middle.ok).toBe(true);
    if (middle.ok) expect(middle.deleted).toEqual({});

    const first = await rollbackImport({ batchId: batches[0].id, rpc });
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.deleted.clients).toEqual({ deleted: 3 });
      expect(first.deleted.body_metrics).toEqual({ deleted: 8 });
      expect(first.deleted.meal_plan_items).toEqual({ deleted: 6 });
      expect(first.deleted.exercises).toEqual({ deleted: 4 });
    }
    expect(await snapshot(ACCOUNT.a)).toEqual(baseline);
    const seedClients = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.clients where account_id = $1', [ACCOUNT.a]);
    expect(seedClients[0].n).toBe(6);
    const starter = await superQuery<{ n: number }>(db, `select count(*)::int as n from public.exercises where name = 'Romanian deadlift' and account_id is null`, []);
    expect(starter[0].n).toBe(1);
    const again = await rollbackImport({ batchId: batches[0].id, rpc });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.code).toBe('already_rolled_back');
  });
});

describe('under 18: refused by default, imported only from the batch override list, and only for that external_id', () => {
  const MINORS = [
    'clients.csv',
    [
      'external_id,name,email,phone,birth_date,sex,start_date,goal,package,unit_pref,timezone',
      'SC-010,Minor Brother,minor.one@example.test,,2015-03-03,male,,,,kg,Europe/London',
      'SC-011,Minor Other,minor.two@example.test,,2014-08-08,female,,,,kg,Europe/London',
      'SC-001,Sample Client A,sample.a@example.test,,1990-04-12,female,2026-09-01,Build strength and sleep better,Monthly coaching,kg,Europe/London',
    ].join('\n') + '\n',
  ] as const;

  it('by default, both under-18 rows are errors and nothing for them is written', async () => {
    const plan = await planFor(variant({ replace: { [MINORS[0]]: MINORS[1] } }), ACCOUNT.b, U.ownerB, 'minor-2026');
    const codes = plan.issues.filter((item) => item.file === 'clients.csv' && item.code === 'under_minimum').map((item) => item.row);
    expect(codes.length).toBe(2);
    expect(plan.payload.clients.map((client) => client.external_id)).toEqual(['SC-001']);
    expect(plan.payload.clients.some((client) => client.external_id === 'SC-010')).toBe(false);
  });

  it('with its external_id on the override list, only that row is imported; the other minor stays refused', async () => {
    const zip = variant({ replace: { [MINORS[0]]: MINORS[1] } });
    const plan = await planFor(zip, ACCOUNT.b, U.ownerB, 'minor-2026', ['SC-010']);
    expect(plan.issues.some((item) => item.code === 'under_18_override' && item.row === 2)).toBe(true);
    expect(plan.issues.some((item) => item.code === 'under_minimum' && item.row === 3)).toBe(true);
    expect(plan.payload.clients.map((client) => client.external_id).sort()).toEqual(['SC-001', 'SC-010']);

    const result = await applyPlan(plan, ACCOUNT.b, U.ownerB, 'minor-2026', ['SC-010']);
    expect(result.ok).toBe(true);
    const stored = await superQuery<{ external_id: string; birth_date: string; name: string }>(
      db,
      `select external_id, birth_date::text as birth_date, name from public.clients where account_id = $1 and import_source = 'minor-2026' order by external_id`,
      [ACCOUNT.b],
    );
    expect(stored.map((row) => row.external_id)).toEqual(['SC-001', 'SC-010']);
    expect(stored.find((row) => row.external_id === 'SC-010')?.birth_date).toBe('2015-03-03');
    const logs = await superQuery<{ external_id: string; message: string }>(
      db,
      `select external_id, message from public.import_batch_rows where account_id = $1 and external_id = 'SC-010'`,
      [ACCOUNT.b],
    );
    expect(logs).toHaveLength(1);
    expect(logs[0].message).toContain('under-18 override');
    expect(logs[0].message).not.toContain('Minor Brother');
    expect(logs[0].message).not.toContain('2015-03-03');
  });

  it('the database refuses an under-18 client that is not on the list, even if a payload sends it (under_18_refused)', async () => {
    const plan = await planFor(variant({ replace: { [MINORS[0]]: MINORS[1] } }), ACCOUNT.b, U.ownerB, 'minor-2026');
    const payload = { ...plan.payload, clients: [...plan.payload.clients, { ...plan.payload.clients[0], external_id: 'SC-099', birth_date: '2013-01-01', email: null }] };
    const result = await pgRpc(db, U.ownerB)('import_apply', {
      p_account: ACCOUNT.b,
      p_source: 'minor-2026',
      p_file_name: 'x.zip',
      p_payload: payload,
      p_coach_confirmed: true,
      p_allow_under18: [],
    });
    expect(result.error?.message).toBe('under_18_refused');
  });
});

describe('bad rows and missing photos: reported, and the rest of the file still imports', () => {
  it('a missing photo and a row with a bad metric are reported, and the other rows apply', async () => {
    const bodyWithBadRow = readFileSync(path.join(TEMPLATES, 'body_metrics.csv'), 'utf8') + 'BM-099,SC-001,height,2026-09-02,170,cm\n';
    // Emails are removed here, so this file's clients are new and are not matched to the earlier test's clients.
    const clientsWithoutEmails = readFileSync(path.join(TEMPLATES, 'clients.csv'), 'utf8').replace(/sample\.[ab]@example\.test/g, '');
    const zip = variant({
      replace: { 'body_metrics.csv': bodyWithBadRow, 'clients.csv': clientsWithoutEmails },
      remove: ['media/photos/SC-002/2026-10-05-front.png'],
    });
    const plan = await planFor(zip, ACCOUNT.b, U.ownerB, 'broken-2026');
    expect(plan.canApply).toBe(true);
    expect(plan.issues.some((item) => item.file === 'check_in_media.csv' && item.code === 'missing_photo')).toBe(true);
    expect(plan.issues.some((item) => item.file === 'body_metrics.csv' && item.row === 10 && item.severity === 'error')).toBe(true);
    expect(plan.counts.body_metrics.ready).toBe(8);
    expect(plan.counts.check_ins.ready).toBe(4);

    const result = await applyPlan(plan, ACCOUNT.b, U.ownerB, 'broken-2026');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.counts.body_metrics).toEqual({ created: 8 });
  });

  it('a joined client\'s email is a conflict: reported, the row is not written, and the existing client is unchanged', async () => {
    await asSuperuser(db);
    await db.query(`update public.clients set contact_email = 'joined-b@example.test' where id = $1`, [CLIENT.cB]);
    const withJoinedEmail = readFileSync(path.join(TEMPLATES, 'clients.csv'), 'utf8') + 'SC-020,Someone Else,joined-b@example.test,,1991-01-01,,,,,kg,,,,\n';
    const plan = await planFor(variant({ replace: { 'clients.csv': withJoinedEmail } }), ACCOUNT.b, U.ownerB, 'joined-2026');
    expect(plan.issues.some((item) => item.code === 'email_conflict' && item.row === 5)).toBe(true);
    expect(plan.payload.clients.some((client) => client.external_id === 'SC-020')).toBe(false);
    const joined = await superQuery<{ import_source: string | null; name: string; contact_email: string }>(
      db,
      'select import_source, name, contact_email from public.clients where id = $1',
      [CLIENT.cB],
    );
    expect(joined).toEqual([{ import_source: null, name: 'Client B', contact_email: 'joined-b@example.test' }]);
  });
});

describe('consent, and no personal data in logs or batch rows', () => {
  it('without coach confirmation nothing is sent to the database', async () => {
    const plan = await planFor(sampleZip(), ACCOUNT.a, U.ownerA, 'sample-2026');
    const rpc = vi.fn(pgRpc(db, U.ownerA));
    const result = await applyImportPlan({ plan, accountId: ACCOUNT.a, source: 'sample-2026', fileName: 'x', coachConfirmed: false, rpc: rpc as RpcCall });
    expect(result.ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('the database refuses the same call when the coach has not confirmed', async () => {
    const plan = await planFor(sampleZip(), ACCOUNT.a, U.ownerA, 'sample-2026');
    const result = await pgRpc(db, U.ownerA)('import_apply', {
      p_account: ACCOUNT.a,
      p_source: 'sample-2026',
      p_file_name: 'x',
      p_payload: plan.payload,
      p_coach_confirmed: false,
      p_allow_under18: [],
    });
    expect(result.error?.message).toBe('consent_not_confirmed');
  });

  it('no batch row message carries a name, an email, a phone, a date of birth or a goal', async () => {
    const messages = await superQuery<{ message: string | null }>(db, 'select message from public.import_batch_rows');
    for (const row of messages) {
      for (const personal of PERSONAL) expect(row.message ?? '').not.toContain(personal);
    }
  });

  it('the database refuses a payload whose email belongs to another client, and writes nothing (email_conflict)', async () => {
    const crafted = {
      meal_plans: [], nutrition_logs: [], workout_logs: [], supplements: [], body_metrics: [], check_ins: [],
      check_in_answers: [], intakes: [], intake_answers: [], exercises: [], programs: [], nutrition_targets: [],
      clients: [{
        row: 2, external_id: 'SC-900', name: 'Crafted', email: 'sample.a@example.test', phone: null, birth_date: '1990-01-01',
        sex: null, start_date: null, goal: null, package: null, unit_pref: 'kg', timezone: null, needs_dob: false,
      }],
    };
    const result = await pgRpc(db, U.ownerB)('import_apply', {
      p_account: ACCOUNT.b,
      p_source: 'crafted-2026',
      p_file_name: 'x',
      p_payload: crafted,
      p_coach_confirmed: true,
      p_allow_under18: [],
    });
    expect(result.error?.message).toBe('email_conflict');
    const written = await superQuery<{ n: number }>(db, `select count(*)::int as n from public.clients where import_source = 'crafted-2026'`);
    expect(written[0].n).toBe(0);
  });

  it('a dry run and an apply write nothing to the console', async () => {
    const spies = [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error'), vi.spyOn(console, 'info')];
    try {
      const plan = await planFor(variant({ replace: { 'clients.csv': readFileSync(path.join(TEMPLATES, 'clients.csv'), 'utf8').replace('SC-003', 'SC-033') } }), ACCOUNT.b, U.ownerB, 'console-2026');
      await applyPlan(plan, ACCOUNT.b, U.ownerB, 'console-2026');
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
});

describe('logs, meal plans and the library: applied, guarded, and rolled back', () => {
  let batch = '';

  it('applies the nutrition and workout logs, the meal plan and the new exercise; the logs are read-only', async () => {
    const clientsWithoutEmails = readFileSync(path.join(TEMPLATES, 'clients.csv'), 'utf8').replace(/sample\.[ab]@example\.test/g, '');
    const zip = variant({
      replace: { 'clients.csv': clientsWithoutEmails },
      add: {
        'nutrition_logs.csv': 'external_id,client_external_id,log_date,meal_name,food_name,grams\nNL-1,SC-001,2026-09-02,Breakfast,"Greek yogurt, plain",200\n',
        'workout_logs.csv': 'external_id,client_external_id,performed_on,exercise_name,set_number,reps_done,weight,weight_unit\nWL-1,SC-001,2026-09-02,Romanian deadlift,1,8,60,kg\nWL-2,SC-001,2026-09-02,Mystery lift,1,8,,\n',
      },
    });
    const plan = await planFor(zip, ACCOUNT.b, U.ownerB, 'logs-2026');
    expect(plan.canApply).toBe(true);
    expect(plan.counts.nutrition_logs.ready).toBe(1);
    expect(plan.counts.workout_logs.ready).toBe(2);
    const result = await applyPlan(plan, ACCOUNT.b, U.ownerB, 'logs-2026');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    batch = result.batchId;
    expect(result.counts.nutrition_logs).toEqual({ created: 1 });
    expect(result.counts.workout_logs).toEqual({ created: 2 });
    expect(result.counts.meal_plans).toEqual({ created: 1 });
    expect(result.exercisesCreated).toEqual(['Mystery lift']);
    const edit = await run(db, U.coachB, `update public.workout_logs set reps_done = 1 where import_source = 'logs-2026' and external_id = 'WL-1'`);
    expect(edit.error).toContain('read_only_history');
  });

  it('rolls the batch back: the logs, the meal plan and the new exercise go; the library rows that existed stay', async () => {
    const result = await rollbackImport({ batchId: batch, rpc: pgRpc(db, U.ownerB) });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.deleted.workout_logs).toEqual({ deleted: 2 });
    expect(result.deleted.nutrition_logs).toEqual({ deleted: 1 });
    expect(result.deleted.meal_plans).toEqual({ deleted: 1 });
    expect(result.deleted.exercises).toEqual({ deleted: 1 });
    const mystery = await superQuery<{ n: number }>(db, `select count(*)::int as n from public.exercises where name = 'Mystery lift'`, []);
    expect(mystery[0].n).toBe(0);
    const bench = await superQuery<{ n: number }>(db, `select count(*)::int as n from public.exercises where name = 'Bench press' and account_id = $1`, [ACCOUNT.b]);
    expect(bench[0].n).toBe(1);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});
