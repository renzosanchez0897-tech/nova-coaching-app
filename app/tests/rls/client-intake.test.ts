import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, U, seed } from './fixtures';

// The welcome questions: one form per account, given to each client once. A client answers it once; the coach reads the
// answers. A coach gets no form of their own, and one client cannot see another's answers.

let db: PGlite;
let formId = '';

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
});

afterAll(async () => {
  await db?.close();
});

describe('the welcome questions', () => {
  it('a coach gets no client form', async () => {
    const result = await run<{ id: string | null }>(db, U.coachA, 'select public.ensure_client_intake() as id');
    expect(result.error).toBeNull();
    expect(result.rows[0].id).toBeNull();
  });

  it('the first client who asks gets the form, with the seven questions', async () => {
    const result = await run<{ id: string }>(db, U.client1, 'select public.ensure_client_intake() as id');
    expect(result.error).toBeNull();
    formId = result.rows[0].id;
    expect(formId).toBeTruthy();

    const questions = await superQuery<{ label: string; type: string; required: boolean }>(
      db,
      'select label, type, required from public.form_questions where form_id = $1 order by position',
      [formId],
    );
    expect(questions.map((row) => row.type)).toEqual(['number', 'number', 'long_text', 'long_text', 'long_text', 'long_text', 'short_text']);
    expect(questions.every((row) => row.required)).toBe(true);
    expect(questions[0].label).toBe('How old are you?');
  });

  it('asking again gives the same form, and the client is given it once', async () => {
    const again = await run<{ id: string }>(db, U.client1, 'select public.ensure_client_intake() as id');
    expect(again.rows[0].id).toBe(formId);
    const assignments = await superQuery<{ n: string }>(
      db,
      'select count(*)::text as n from public.form_assignments where form_id = $1 and client_id = (select id from public.clients where user_id = $2 limit 1) and ended_at is null',
      [formId, U.client1],
    );
    expect(assignments[0].n).toBe('1');
  });

  it('a second client of the account is given the same form', async () => {
    const result = await run<{ id: string }>(db, U.client2, 'select public.ensure_client_intake() as id');
    expect(result.rows[0].id).toBe(formId);
    const forms = await superQuery<{ n: string }>(
      db,
      `select count(*)::text as n from public.forms where account_id = $1 and system_key = 'client_intake'`,
      [ACCOUNT.a],
    );
    expect(forms[0].n).toBe('1');
  });

  it('the client sends the answers, and the coach reads them; the other client does not see them', async () => {
    const questions = await superQuery<{ id: string }>(
      db,
      'select id from public.form_questions where form_id = $1 order by position',
      [formId],
    );
    const answers = {
      [questions[0].id]: 34,
      [questions[1].id]: 80,
      [questions[2].id]: 'none',
      [questions[3].id]: 'none',
      [questions[4].id]: 'Push and pull, three days a week',
      [questions[5].id]: 'Creatine',
      [questions[6].id]: 'Iron Gym',
    };
    const sent = await run(db, U.client1, 'select public.submit_form($1::uuid, $2::jsonb, current_date) as id', [formId, JSON.stringify(answers)]);
    expect(sent.error).toBeNull();

    const coachSees = await run<{ n: string }>(db, U.coachA, 'select count(*)::text as n from public.form_submissions where form_id = $1', [formId]);
    expect(coachSees.rows[0].n).toBe('1');

    const otherSees = await run<{ n: string }>(db, U.client2, 'select count(*)::text as n from public.form_submissions where form_id = $1', [formId]);
    expect(otherSees.rows[0].n).toBe('0');
  });

  it('a client who has sent them cannot send them again', async () => {
    const questions = await superQuery<{ id: string }>(db, 'select id from public.form_questions where form_id = $1 order by position', [formId]);
    const answers = { [questions[0].id]: 35, [questions[1].id]: 81, [questions[2].id]: 'none', [questions[3].id]: 'none', [questions[4].id]: 'x', [questions[5].id]: 'none', [questions[6].id]: 'x' };
    const again = await run(db, U.client1, 'select public.submit_form($1::uuid, $2::jsonb, current_date) as id', [formId, JSON.stringify(answers)]);
    expect(again.error).not.toBeNull();
  });
});
