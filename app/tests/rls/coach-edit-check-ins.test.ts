import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// A coach of the account edits or deletes a weekly check-in. A client, or a coach of another account, cannot. A daily log
// is not a check-in and cannot be changed this way.

let db: PGlite;
let weekly: string;
let daily: string;
let weightQ: string;
let energyQ: string;
let notesQ: string;
let submission: string;
let legacySubmission: string;
let legacyCheckIn: string;

beforeAll(async () => {
  // The 3-step check-in (20261214100000) replaced the three-question default form these tests are written for; the
  // rules they test did not change.
  db = await createDatabaseWithLatest({ stopBefore: '20261214100000_check_in_wizard.sql' });
  await seed(db);
  await superQuery(db, 'select public.ensure_default_forms($1::uuid)', [ACCOUNT.a]);
  weekly = (await superQuery<{ id: string }>(db, `select id from public.forms where account_id = $1 and system_key = 'weekly_check_in'`, [ACCOUNT.a]))[0].id;
  daily = (await superQuery<{ id: string }>(db, `select id from public.forms where account_id = $1 and system_key = 'daily_log'`, [ACCOUNT.a]))[0].id;
  const questions = await superQuery<{ id: string; position: number }>(db, 'select id, position from public.form_questions where form_id = $1 order by position', [weekly]);
  [weightQ, energyQ, notesQ] = questions.map((row) => row.id);
  await run(db, U.coachA, 'select public.assign_form($1::uuid, array[$2::uuid])', [weekly, CLIENT.c1]);

  submission = (await superQuery<{ id: string }>(
    db,
    `insert into public.form_submissions (account_id, client_id, form_id, for_date) values ($1, $2, $3, '2026-11-23') returning id`,
    [ACCOUNT.a, CLIENT.c1, weekly],
  ))[0].id;
  await superQuery(
    db,
    `insert into public.form_answers (account_id, submission_id, question_id, question_label, value_number) values ($1, $2, $3, 'Weight', 80)`,
    [ACCOUNT.a, submission, weightQ],
  );

  legacyCheckIn = (await superQuery<{ id: string }>(
    db,
    `insert into public.check_ins (account_id, client_id, week_start, weight, weight_unit, energy) values ($1, $2, '2026-11-16', 70, 'kg', 3) returning id`,
    [ACCOUNT.a, CLIENT.c1],
  ))[0].id;
  legacySubmission = (await superQuery<{ id: string }>(
    db,
    `insert into public.form_submissions (account_id, client_id, form_id, for_date, legacy_source, legacy_id) values ($1, $2, $3, '2026-11-16', 'check_ins', $4) returning id`,
    [ACCOUNT.a, CLIENT.c1, weekly, legacyCheckIn],
  ))[0].id;
});

afterAll(async () => {
  await db?.close();
});

describe('a coach edits a check-in', () => {
  it('the coach of the account replaces the answers', async () => {
    const result = await run(db, U.coachA, 'select public.coach_replace_check_in_answers($1::uuid, $2::jsonb)', [
      submission,
      JSON.stringify({ [weightQ]: 82, [energyQ]: 3, [notesQ]: 'updated' }),
    ]);
    expect(result.error).toBeNull();
    const answers = await superQuery<{ question_label: string; value_number: string | null; value_text: string | null }>(
      db,
      'select question_label, value_number, value_text from public.form_answers where submission_id = $1 order by question_label',
      [submission],
    );
    expect(answers.map((row) => [row.question_label, row.value_number === null ? null : Number(row.value_number), row.value_text])).toEqual([
      ['Energy', 3, null],
      ['Notes', null, 'updated'],
      ['Weight', 82, null],
    ]);
  });

  it('a required answer cannot be left out', async () => {
    const result = await run(db, U.coachA, 'select public.coach_replace_check_in_answers($1::uuid, $2::jsonb)', [
      submission,
      JSON.stringify({ [energyQ]: 3 }),
    ]);
    expect(result.error).toContain('answer_required');
  });

  it('a client cannot edit it (denied)', async () => {
    const result = await run(db, U.client1, 'select public.coach_replace_check_in_answers($1::uuid, $2::jsonb)', [
      submission,
      JSON.stringify({ [weightQ]: 90, [energyQ]: 3 }),
    ]);
    expect(result.error).toContain('not_allowed');
  });

  it('a coach of another account cannot edit it (denied)', async () => {
    const result = await run(db, U.coachB, 'select public.coach_replace_check_in_answers($1::uuid, $2::jsonb)', [
      submission,
      JSON.stringify({ [weightQ]: 90, [energyQ]: 3 }),
    ]);
    expect(result.error).toContain('not_allowed');
  });

  it('a daily log cannot be changed this way (denied)', async () => {
    const dailySubmission = (await superQuery<{ id: string }>(
      db,
      `insert into public.form_submissions (account_id, client_id, form_id, for_date) values ($1, $2, $3, '2026-11-23') returning id`,
      [ACCOUNT.a, CLIENT.c1, daily],
    ))[0].id;
    const result = await run(db, U.coachA, 'select public.coach_replace_check_in_answers($1::uuid, $2::jsonb)', [dailySubmission, JSON.stringify({})]);
    expect(result.error).toContain('not_a_check_in');
  });
});

describe('a coach deletes a check-in', () => {
  it('a client and a coach of another account cannot delete it (denied)', async () => {
    expect((await run(db, U.client1, 'select public.coach_delete_check_in($1::uuid)', [submission])).error).toContain('not_allowed');
    expect((await run(db, U.coachB, 'select public.coach_delete_check_in($1::uuid)', [submission])).error).toContain('not_allowed');
  });

  it('the coach of the account deletes it, with its answers', async () => {
    const result = await run(db, U.coachA, 'select public.coach_delete_check_in($1::uuid)', [submission]);
    expect(result.error).toBeNull();
    const left = await superQuery<{ n: string }>(
      db,
      'select (select count(*) from public.form_submissions where id = $1)::text as n',
      [submission],
    );
    expect(left[0].n).toBe('0');
    const answersLeft = await superQuery<{ n: string }>(db, 'select count(*)::text as n from public.form_answers where submission_id = $1', [submission]);
    expect(answersLeft[0].n).toBe('0');
  });

  it('deleting a check-in made from the old form also removes its old row', async () => {
    const result = await run(db, U.coachA, 'select public.coach_delete_check_in($1::uuid)', [legacySubmission]);
    expect(result.error).toBeNull();
    const oldRow = await superQuery<{ n: string }>(db, 'select count(*)::text as n from public.check_ins where id = $1', [legacyCheckIn]);
    expect(oldRow[0].n).toBe('0');
  });
});
