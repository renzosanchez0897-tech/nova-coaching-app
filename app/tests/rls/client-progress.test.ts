import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// The client's progress: my_weekly_progress returns the client's own weekly check-in answers from every version of the
// form. Other clients' answers and the daily log are not in it.

let db: PGlite;

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);

  // Two versions of the weekly check-in (one archived), and a daily log form with a weight question.
  const forms = await superQuery<{ id: string }>(
    db,
    `insert into public.forms (account_id, type, title, status)
     values ($1, 'check_in', 'Weekly v1', 'archived'), ($1, 'check_in', 'Weekly v2', 'active'), ($1, 'daily_habits', 'Daily', 'active')
     returning id`,
    [ACCOUNT.a],
  );
  const [v1, v2, daily] = forms.map((row) => row.id);

  // A scale needs its bounds, so 1 to 5 is given to every scale question.
  const question = async (formId: string, position: number, type: string, label: string) =>
    (await superQuery<{ id: string }>(
      db,
      `insert into public.form_questions (account_id, form_id, position, type, label, required, options, min_value, max_value)
       values ($1, $2, $3, $4, $5, false, '[]'::jsonb, $6, $7) returning id`,
      [ACCOUNT.a, formId, position, type, label, type === 'scale' ? 1 : null, type === 'scale' ? 5 : null],
    ))[0].id;

  const v1Weight = await question(v1, 0, 'number', 'Weight (kg)');
  const v1Energy = await question(v1, 1, 'scale', 'Energy');
  const v2Weight = await question(v2, 0, 'number', 'Weight (kg)');
  const v2Energy = await question(v2, 1, 'scale', 'Energy');
  const v2Photos = await question(v2, 2, 'photo', 'Progress photos');
  const dailyWeight = await question(daily, 0, 'number', 'Weight (kg)');

  const submission = async (formId: string, clientId: string, forDate: string) =>
    (await superQuery<{ id: string }>(
      db,
      `insert into public.form_submissions (account_id, client_id, form_id, for_date)
       values ($1, $2, $3, $4) returning id`,
      [ACCOUNT.a, clientId, formId, forDate],
    ))[0].id;

  const answer = async (submissionId: string, questionId: string, label: string, value: { num?: number; json?: unknown }) =>
    superQuery(
      db,
      `insert into public.form_answers (account_id, submission_id, question_id, question_label, value_number, value_json)
       values ($1, $2, $3, $4, $5, $6)`,
      [ACCOUNT.a, submissionId, questionId, label, value.num ?? null, value.json === undefined ? null : JSON.stringify(value.json)],
    );

  const c1Old = await submission(v1, CLIENT.c1, '2026-10-05');
  await answer(c1Old, v1Weight, 'Weight (kg)', { num: 80 });
  await answer(c1Old, v1Energy, 'Energy', { num: 3 });

  const c1New = await submission(v2, CLIENT.c1, '2026-11-02');
  await answer(c1New, v2Weight, 'Weight (kg)', { num: 78.5 });
  await answer(c1New, v2Energy, 'Energy', { num: 4 });
  await answer(c1New, v2Photos, 'Progress photos', { json: [{ slot: 'Front', path: `${ACCOUNT.a}/${CLIENT.c1}/front.jpg` }] });

  const c1Daily = await submission(daily, CLIENT.c1, '2026-11-03');
  await answer(c1Daily, dailyWeight, 'Weight (kg)', { num: 99 });

  const c2 = await submission(v2, CLIENT.c2, '2026-11-02');
  await answer(c2, v2Weight, 'Weight (kg)', { num: 90 });
});

afterAll(async () => {
  await db?.close();
});

describe('the client progress function', () => {
  it('gives the client their own weekly check-in answers from every version, oldest first', async () => {
    const result = await run<{ for_date: string; question_label: string; value_number: string | null }>(
      db,
      U.client1,
      `select to_char(for_date, 'YYYY-MM-DD') as for_date, question_label, value_number from public.my_weekly_progress()`,
    );
    expect(result.error).toBeNull();
    expect(result.rows.map((row) => [row.for_date, row.question_label])).toEqual([
      ['2026-10-05', 'Weight (kg)'],
      ['2026-10-05', 'Energy'],
      ['2026-11-02', 'Weight (kg)'],
      ['2026-11-02', 'Energy'],
      ['2026-11-02', 'Progress photos'],
    ]);
  });

  it('leaves out the daily log and the other client’s answers', async () => {
    const result = await run<{ for_date: string; value_number: string | null }>(
      db,
      U.client1,
      'select for_date, value_number from public.my_weekly_progress()',
    );
    expect(result.rows.some((row) => row.for_date === '2026-11-03')).toBe(false);
    expect(result.rows.some((row) => row.value_number !== null && Number(row.value_number) === 90)).toBe(false);
  });

  it('gives the other client only their own answers', async () => {
    const result = await run<{ value_number: string | null }>(db, U.client2, 'select value_number from public.my_weekly_progress()');
    expect(result.rows.map((row) => Number(row.value_number))).toEqual([90]);
  });

  it('gives a coach nothing, since the function is for a client’s own answers', async () => {
    const result = await run(db, U.coachA, 'select * from public.my_weekly_progress()');
    expect(result.rows).toHaveLength(0);
  });
});
