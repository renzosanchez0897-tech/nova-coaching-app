import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// Phase 10, step 3: a client submits every new field type, a daily log can be changed on its day, a weekly check-in
// keeps its first answers, and a coach makes the default forms for her own account.

let db: PGlite;
let today: string;
let dailyForm: string;
let weeklyForm: string;
let questionIds: string[]; // the daily form's questions, in position order

const submit = (userId: string, formId: string, answers: unknown, forDate: string) =>
  run<{ id: string }>(db, userId, 'select public.submit_form($1::uuid, $2::jsonb, $3::date) as id', [formId, JSON.stringify(answers), forDate]);

const answerCount = (submissionId: string) =>
  superQuery<{ n: string }>(db, 'select count(*)::text as n from public.form_answers where submission_id = $1', [submissionId]);

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
  today = (await superQuery<{ d: string }>(db, 'select current_date::text as d'))[0].d;

  dailyForm = (await run<{ id: string }>(
    db,
    U.coachA,
    `insert into public.forms (account_id, type, title) values ($1, 'daily_habits', 'Daily check') returning id`,
    [ACCOUNT.a],
  )).rows[0].id;

  const questions: [string, string, Record<string, unknown>, boolean, number | null, number | null, string | null][] = [
    ['yes_no', 'Took vitamins', {}, false, null, null, null],
    ['number_pair', 'Blood pressure', { firstLabel: 'Systolic', secondLabel: 'Diastolic' }, false, null, null, 'mmHg'],
    ['number_note', 'Energy level', { notePrompt: 'How did it feel?' }, false, 0, 10, null],
    ['scale', 'Stress', {}, true, 1, 10, null],
    ['star_rating', 'Enjoyment', { stars: 5 }, false, null, null, null],
    ['opinion', 'How did it go', {}, false, null, null, null],
    ['text', 'Anything else', { multiline: false }, false, null, null, null],
  ];
  for (const [position, [type, label, config, required, min, max, unit]] of questions.entries()) {
    await run(
      db,
      U.coachA,
      `insert into public.form_questions (account_id, form_id, position, type, label, required, min_value, max_value, unit, config)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)`,
      [ACCOUNT.a, dailyForm, position, type, label, required, min, max, unit, JSON.stringify(config)],
    );
  }
  questionIds = (await superQuery<{ id: string }>(
    db,
    'select id from public.form_questions where form_id = $1 order by position',
    [dailyForm],
  )).map((row) => row.id);

  weeklyForm = (await run<{ id: string }>(
    db,
    U.coachA,
    `insert into public.forms (account_id, type, title) values ($1, 'check_in', 'Weekly') returning id`,
    [ACCOUNT.a],
  )).rows[0].id;
  await run(
    db,
    U.coachA,
    `insert into public.form_questions (account_id, form_id, position, type, label, required) values ($1, $2, 0, 'number', 'Weight', false)`,
    [ACCOUNT.a, weeklyForm],
  );

  await run(db, U.coachA, 'select public.assign_form($1::uuid, array[$2::uuid])', [dailyForm, CLIENT.c1]);
  await run(db, U.coachA, 'select public.assign_form($1::uuid, array[$2::uuid])', [weeklyForm, CLIENT.c1]);
});

afterAll(async () => {
  await db?.close();
});

// A complete, valid answer set for the daily form.
const complete = (stress: number) => ({
  [questionIds[0]]: true,
  [questionIds[1]]: { first: 120, second: 80 },
  [questionIds[2]]: { number: 7, note: 'slept well' },
  [questionIds[3]]: stress,
  [questionIds[4]]: 4,
  [questionIds[5]]: 4,
  [questionIds[6]]: 'Nothing more',
});

describe('a client submits the new field types', () => {
  it('accepts a complete set of answers', async () => {
    const result = await submit(U.client1, dailyForm, complete(5), today);
    expect(result.error).toBeNull();
    expect(await answerCount(result.rows[0].id)).toEqual([{ n: '7' }]);
  });

  it('refuses a missing required answer', async () => {
    const without: Record<string, unknown> = complete(5);
    delete without[questionIds[3]];
    const result = await submit(U.client1, dailyForm, without, '2020-02-01');
    expect(result.error).toContain('answer_required');
  });

  it('refuses a blood pressure pair with a missing half', async () => {
    const result = await submit(U.client1, dailyForm, { ...complete(5), [questionIds[1]]: { first: 120 } }, '2020-02-02');
    expect(result.error).toContain('invalid_answer');
  });

  it('refuses a scale answer outside its range', async () => {
    const result = await submit(U.client1, dailyForm, complete(11), '2020-02-03');
    expect(result.error).toContain('out_of_range');
  });

  it('refuses a line break in a one-line text answer', async () => {
    const result = await submit(U.client1, dailyForm, { ...complete(5), [questionIds[6]]: 'two\nlines' }, '2020-02-04');
    expect(result.error).toContain('invalid_answer');
  });

  it('refuses a form the client is not assigned to (denied)', async () => {
    const result = await submit(U.client2, dailyForm, complete(5), today);
    expect(result.error).toContain('not_allowed');
  });
});

describe('changing an answer', () => {
  it('a daily log can be changed on its day, and the new answers replace the old ones', async () => {
    const first = await submit(U.client1, dailyForm, complete(5), today);
    expect(first.error).toBeNull();
    const second = await submit(U.client1, dailyForm, complete(3), today);
    expect(second.error).toBeNull();
    expect(second.rows[0].id).toBe(first.rows[0].id);
    expect(await answerCount(second.rows[0].id)).toEqual([{ n: '7' }]);
    const stress = await superQuery<{ value_number: string }>(
      db,
      `select value_number from public.form_answers where submission_id = $1 and question_id = $2`,
      [second.rows[0].id, questionIds[3]],
    );
    expect(Number(stress[0].value_number)).toBe(3);
  });

  it('a daily log older than two days cannot be changed (denied)', async () => {
    const first = await submit(U.client1, dailyForm, complete(4), '2019-06-01');
    expect(first.error).toBeNull();
    const again = await submit(U.client1, dailyForm, complete(2), '2019-06-01');
    expect(again.error).toContain('already_submitted');
  });

  // Since the 3-step check-in (20261214100000): a check-in can be changed until the coach reviews it.
  it('a weekly check-in can be changed until the coach reviews it (denied after)', async () => {
    const first = await submit(U.client1, weeklyForm, { [(await questionOf(weeklyForm))]: 80 }, today);
    expect(first.error).toBeNull();
    const second = await submit(U.client1, weeklyForm, { [(await questionOf(weeklyForm))]: 81 }, today);
    expect(second.error).toBeNull();
    expect(second.rows[0].id).toBe(first.rows[0].id);
    expect((await run(db, U.coachA, 'select public.mark_form_submission_reviewed($1::uuid)', [first.rows[0].id])).error).toBeNull();
    const third = await submit(U.client1, weeklyForm, { [(await questionOf(weeklyForm))]: 82 }, today);
    expect(third.error).toContain('already_reviewed');
  });
});

async function questionOf(formId: string): Promise<string> {
  return (await superQuery<{ id: string }>(db, 'select id from public.form_questions where form_id = $1 order by position limit 1', [formId]))[0].id;
}

describe('a coach makes the default forms for her account', () => {
  it('the coach gets Weekly check-in and Daily log; a client cannot (denied)', async () => {
    const coach = await run(db, U.coachA, 'select public.ensure_my_default_forms()');
    expect(coach.error).toBeNull();
    const kinds = await superQuery<{ system_key: string }>(
      db,
      `select system_key from public.forms where account_id = $1 and system_key is not null order by system_key`,
      [ACCOUNT.a],
    );
    expect(kinds.map((row) => row.system_key)).toEqual(['daily_log', 'weekly_check_in']);
    const client = await run(db, U.client1, 'select public.ensure_my_default_forms()');
    expect(client.error).toContain('not_allowed');
  });

  it('running it again makes no second copy', async () => {
    await run(db, U.coachA, 'select public.ensure_my_default_forms()');
    const count = await superQuery<{ n: string }>(
      db,
      `select count(*)::text as n from public.forms where account_id = $1 and system_key is not null`,
      [ACCOUNT.a],
    );
    expect(count[0].n).toBe('2');
  });
});
