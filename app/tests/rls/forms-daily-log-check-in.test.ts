import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// Phase 10, step 2: the Daily log and the Weekly check-in are forms. The old rows of check_ins and daily_logs are copied
// into their default forms, and the copy can run again without copying anything twice.

let db: PGlite;

type Answer = { position: number; value_number: string | null; value_text: string | null };
const num = (value: string | null) => (value === null ? null : Number(value));

const answersFor = (submissionId: string) =>
  superQuery<Answer>(
    db,
    `select q.position, fa.value_number, fa.value_text
       from public.form_answers fa
       join public.form_questions q on q.id = fa.question_id
      where fa.submission_id = $1
      order by q.position`,
    [submissionId],
  );

const submissionOf = async (legacyId: string) =>
  (await superQuery<{ id: string; form_id: string; for_date: string; reviewed_by: string | null }>(
    db,
    'select id, form_id, for_date::text, reviewed_by from public.form_submissions where legacy_id = $1',
    [legacyId],
  ))[0];

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
  // The seeded account has no default forms yet, because the migration ran before the seed.
  await superQuery(db, 'select public.ensure_default_forms($1::uuid)', [ACCOUNT.a]);
  await superQuery(db, 'select public.copy_legacy_rows_to_forms()');
});

afterAll(async () => {
  await db?.close();
});

describe('default forms', () => {
  it('creates one weekly check-in form and one daily log form per account, and never a second one', async () => {
    await superQuery(db, 'select public.ensure_default_forms($1::uuid)', [ACCOUNT.a]);
    const forms = await superQuery<{ system_key: string; type: string; questions: string }>(
      db,
      `select f.system_key, f.type, count(q.id)::text as questions
         from public.forms f left join public.form_questions q on q.form_id = f.id
        where f.account_id = $1 and f.system_key is not null
        group by f.system_key, f.type
        order by f.system_key`,
      [ACCOUNT.a],
    );
    expect(forms).toEqual([
      // Since the 3-step check-in (20261214100000): the Daily Log has HRV, workout and meal plan, and the check-in has
      // the wizard's 17 questions.
      { system_key: 'daily_log', type: 'daily_habits', questions: '8' },
      { system_key: 'weekly_check_in', type: 'check_in', questions: '17' },
    ]);
  });
});

describe('copying the weekly check-in rows', () => {
  let weekly: string;
  let legacyFull: string;
  let legacyPartial: string;

  beforeAll(async () => {
    legacyFull = (await superQuery<{ id: string }>(
      db,
      `insert into public.check_ins (account_id, client_id, week_start, weight, weight_unit, energy, notes, submitted_at, updated_at, reviewed_at, reviewed_by)
       values ($1, $2, '2026-11-23', 80.5, 'kg', 4, 'Felt good', '2026-11-23 18:00+00', '2026-11-23 18:00+00', '2026-11-24 09:00+00', $3)
       returning id`,
      [ACCOUNT.a, CLIENT.c1, U.coachA],
    ))[0].id;
    legacyPartial = (await superQuery<{ id: string }>(
      db,
      `insert into public.check_ins (account_id, client_id, week_start, weight, weight_unit, energy, notes)
       values ($1, $2, '2026-11-23', 165, 'lb', 3, null) returning id`,
      [ACCOUNT.a, CLIENT.c2],
    ))[0].id;
    await superQuery(db, 'select public.copy_legacy_rows_to_forms()');
    weekly = (await superQuery<{ id: string }>(
      db,
      `select id from public.forms where account_id = $1 and system_key = 'weekly_check_in'`,
      [ACCOUNT.a],
    ))[0].id;
  });

  it('copies each check-in into the weekly check-in form, with its weight, energy and notes', async () => {
    const submission = await submissionOf(legacyFull);
    expect(submission.form_id).toBe(weekly);
    expect(submission.for_date).toBe('2026-11-23');
    const answers = await answersFor(submission.id);
    expect(answers.map((a) => [a.position, num(a.value_number), a.value_text])).toEqual([
      [0, 80.5, null],
      [1, 4, null],
      [2, null, 'Felt good'],
    ]);
  });

  it('keeps the review, and leaves out an answer the old row did not have', async () => {
    expect((await submissionOf(legacyFull)).reviewed_by).toBe(U.coachA);
    const submission = await submissionOf(legacyPartial);
    const answers = await answersFor(submission.id);
    expect(answers.map((a) => a.position)).toEqual([0, 1]);
  });

  it('copies nothing twice when the copy runs again', async () => {
    const countCheckIns = async () =>
      Number(
        (await superQuery<{ n: string }>(
          db,
          `select count(*)::text as n from public.form_submissions where legacy_source = 'check_ins'`,
        ))[0].n,
      );
    const before = await countCheckIns();
    expect(before).toBeGreaterThanOrEqual(2);
    await superQuery(db, 'select public.copy_legacy_rows_to_forms()');
    expect(await countCheckIns()).toBe(before);
  });
});

describe('copying the daily log rows', () => {
  beforeAll(async () => {
    await superQuery(
      db,
      `insert into public.daily_logs (account_id, client_id, log_date, weight_kg, sleep_hours, energy, mood, notes)
       values ($1, $2, '2026-11-29', 79.9, 7.5, 6, 7, 'Good day'),
              ($1, $2, '2026-11-28', 80.1, null, null, null, null)`,
      [ACCOUNT.a, CLIENT.c1],
    );
    await superQuery(db, 'select public.copy_legacy_rows_to_forms()');
  });

  it('copies each answer the old row had, in the daily log form', async () => {
    const full = (await superQuery<{ id: string }>(
      db,
      `select s.id from public.form_submissions s
         join public.daily_logs d on d.id = s.legacy_id
        where s.legacy_source = 'daily_logs' and d.log_date = '2026-11-29'`,
    ))[0].id;
    const answers = await answersFor(full);
    expect(answers.map((a) => [a.position, num(a.value_number), a.value_text])).toEqual([
      [0, 79.9, null],
      [1, 7.5, null],
      [2, 6, null],
      [3, 7, null],
      [4, null, 'Good day'],
    ]);
  });

  it('copies only the weight for a day that has nothing else', async () => {
    const partial = (await superQuery<{ id: string }>(
      db,
      `select s.id from public.form_submissions s
         join public.daily_logs d on d.id = s.legacy_id
        where s.legacy_source = 'daily_logs' and d.log_date = '2026-11-28'`,
    ))[0].id;
    expect((await answersFor(partial)).map((a) => a.position)).toEqual([0]);
  });
});

describe('who can read the copied rows', () => {
  it('a client reads only their own submissions; another client reads none of them (denied)', async () => {
    const own = await run(db, U.client1, 'select id from public.form_submissions where client_id = $1', [CLIENT.c1]);
    expect(own.rows.length).toBeGreaterThan(0);
    const other = await run(db, U.client2, 'select id from public.form_submissions where client_id = $1', [CLIENT.c1]);
    expect(other.rows).toHaveLength(0);
  });

  it('the coach of account A reads them; the coach of account B reads none (denied)', async () => {
    const coach = await run(db, U.coachA, 'select id from public.form_submissions where account_id = $1', [ACCOUNT.a]);
    expect(coach.rows.length).toBeGreaterThan(0);
    const outsider = await run(db, U.coachB, 'select id from public.form_submissions where account_id = $1', [ACCOUNT.a]);
    expect(outsider.rows).toHaveLength(0);
  });
});

describe('question types', () => {
  it('accepts the new field types and refuses one that does not exist', async () => {
    const form = (await superQuery<{ id: string }>(
      db,
      `select id from public.forms where account_id = $1 and system_key = 'daily_log'`,
      [ACCOUNT.a],
    ))[0].id;
    const accepted = await superQuery(
      db,
      `insert into public.form_questions (account_id, form_id, position, type, label, config)
       values ($1, $2, 20, 'yes_no', 'Took supplements', '{}'::jsonb)`,
      [ACCOUNT.a, form],
    ).then(() => null, (error: Error) => error.message);
    expect(accepted).toBeNull();
    const refused = await superQuery(
      db,
      `insert into public.form_questions (account_id, form_id, position, type, label)
       values ($1, $2, 21, 'hologram', 'Nope')`,
      [ACCOUNT.a, form],
    ).then(() => null, (error: Error) => error.message);
    expect(refused).toMatch(/form_questions_type_check/);
  });
});
