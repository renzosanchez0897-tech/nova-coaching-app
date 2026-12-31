import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// Phase 10, step 7: a coach of the account marks a weekly check-in made on a form as reviewed. The first review is kept.

let db: PGlite;
let submission: string;
let dailySubmission: string;

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
  await superQuery(db, 'select public.ensure_default_forms($1::uuid)', [ACCOUNT.a]);
  const weekly = (await superQuery<{ id: string }>(
    db,
    `select id from public.forms where account_id = $1 and system_key = 'weekly_check_in'`,
    [ACCOUNT.a],
  ))[0].id;
  const daily = (await superQuery<{ id: string }>(
    db,
    `select id from public.forms where account_id = $1 and system_key = 'daily_log'`,
    [ACCOUNT.a],
  ))[0].id;
  await run(db, U.coachA, 'select public.assign_form($1::uuid, array[$2::uuid])', [weekly, CLIENT.c1]);
  await run(db, U.coachA, 'select public.assign_form($1::uuid, array[$2::uuid])', [daily, CLIENT.c1]);
  submission = (await superQuery<{ id: string }>(
    db,
    `insert into public.form_submissions (account_id, client_id, form_id, for_date)
     values ($1, $2, $3, '2026-11-23') returning id`,
    [ACCOUNT.a, CLIENT.c1, weekly],
  ))[0].id;
  dailySubmission = (await superQuery<{ id: string }>(
    db,
    `insert into public.form_submissions (account_id, client_id, form_id, for_date)
     values ($1, $2, $3, '2026-11-23') returning id`,
    [ACCOUNT.a, CLIENT.c1, daily],
  ))[0].id;
});

afterAll(async () => {
  await db?.close();
});

describe('a coach reviews a check-in made on a form', () => {
  it('the coach of the account marks it reviewed, with herself and the time', async () => {
    const result = await run(db, U.coachA, 'select public.mark_form_submission_reviewed($1::uuid)', [submission]);
    expect(result.error).toBeNull();
    const row = await superQuery<{ reviewed_by: string | null; reviewed_at: string | null }>(
      db,
      'select reviewed_by, reviewed_at from public.form_submissions where id = $1',
      [submission],
    );
    expect(row[0].reviewed_by).toBe(U.coachA);
    expect(row[0].reviewed_at).not.toBeNull();
  });

  it('a second review keeps the first one', async () => {
    const before = await superQuery<{ reviewed_at: string }>(db, 'select reviewed_at::text from public.form_submissions where id = $1', [submission]);
    await run(db, U.coachA, 'select public.mark_form_submission_reviewed($1::uuid)', [submission]);
    const after = await superQuery<{ reviewed_at: string }>(db, 'select reviewed_at::text from public.form_submissions where id = $1', [submission]);
    expect(after[0].reviewed_at).toBe(before[0].reviewed_at);
  });

  it('a coach of another account cannot review it (denied)', async () => {
    const result = await run(db, U.coachB, 'select public.mark_form_submission_reviewed($1::uuid)', [submission]);
    expect(result.error).toContain('not_allowed');
  });

  it('a client cannot review it (denied)', async () => {
    const result = await run(db, U.client1, 'select public.mark_form_submission_reviewed($1::uuid)', [submission]);
    expect(result.error).toContain('not_allowed');
  });

  it('a daily log is not a check-in, so it cannot be reviewed this way (denied)', async () => {
    const result = await run(db, U.coachA, 'select public.mark_form_submission_reviewed($1::uuid)', [dailySubmission]);
    expect(result.error).toContain('not_a_check_in');
  });
});
