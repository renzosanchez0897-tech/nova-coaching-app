import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabase, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// U3 forms engine. Each denied case sits next to an allowed case for the same function or table.

let db: PGlite;
let today: string;
let yesterday: string;
let twoDaysAgo: string;

let formQ: string; // questionnaire in account A, assigned to client 1 in the tests
let formOther: string; // questionnaire in account A, not assigned to anyone
let formCheckIn1: string; // check-in form in account A
let formCheckIn2: string; // second check-in form in account A
let formB: string; // questionnaire in account B
let qWeight: string;
let qEnergy: string;
let qSlept: string;
let qDid: string;
let qNotes: string;
let qOtherQuestion: string;

beforeAll(async () => {
  db = await createDatabase();
  await seed(db);
  today = (await superQuery<{ d: string }>(db, 'select current_date::text as d'))[0].d;
  yesterday = (await superQuery<{ d: string }>(db, `select (current_date - 1)::text as d`))[0].d;
  twoDaysAgo = (await superQuery<{ d: string }>(db, `select (current_date - 2)::text as d`))[0].d;

  const makeForm = async (user: string, account: string, type: string, title: string): Promise<string> => {
    const r = await run<{ id: string }>(
      db,
      user,
      'insert into public.forms (account_id, type, title, created_by) values ($1, $2, $3, $4) returning id',
      [account, type, title, user],
    );
    if (r.error) throw new Error(`form insert failed: ${r.error}`);
    return r.rows[0].id;
  };
  const makeQuestion = async (user: string, account: string, formId: string, position: number, row: Record<string, unknown>): Promise<string> => {
    const r = await run<{ id: string }>(
      db,
      user,
      `insert into public.form_questions (account_id, form_id, position, type, label, required, options, unit, min_value, max_value)
       values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10) returning id`,
      [account, formId, position, row.type, row.label, row.required ?? false, JSON.stringify(row.options ?? []), row.unit ?? null, row.min ?? null, row.max ?? null],
    );
    if (r.error) throw new Error(`question insert failed: ${r.error}`);
    return r.rows[0].id;
  };

  formQ = await makeForm(U.coachA, ACCOUNT.a, 'questionnaire', 'Weekly questions');
  qWeight = await makeQuestion(U.coachA, ACCOUNT.a, formQ, 0, { type: 'number', label: 'Weight', required: true, min: 20, max: 500, unit: 'kg' });
  qEnergy = await makeQuestion(U.coachA, ACCOUNT.a, formQ, 1, { type: 'rating', label: 'Energy', required: true, min: 1, max: 5 });
  qSlept = await makeQuestion(U.coachA, ACCOUNT.a, formQ, 2, { type: 'single_choice', label: 'Slept well?', required: true, options: ['Yes', 'No'] });
  qDid = await makeQuestion(U.coachA, ACCOUNT.a, formQ, 3, { type: 'multiple_choice', label: 'Did', options: ['Run', 'Lift', 'Rest'] });
  qNotes = await makeQuestion(U.coachA, ACCOUNT.a, formQ, 4, { type: 'long_text', label: 'Notes' });

  formOther = await makeForm(U.coachA, ACCOUNT.a, 'questionnaire', 'Not assigned');
  qOtherQuestion = await makeQuestion(U.coachA, ACCOUNT.a, formOther, 0, { type: 'short_text', label: 'Anything' });
  formCheckIn1 = await makeForm(U.coachA, ACCOUNT.a, 'check_in', 'Check-in one');
  await makeQuestion(U.coachA, ACCOUNT.a, formCheckIn1, 0, { type: 'number', label: 'Weight', required: true, min: 20, max: 500, unit: 'kg' });
  formCheckIn2 = await makeForm(U.coachA, ACCOUNT.a, 'check_in', 'Check-in two');
  await makeQuestion(U.coachA, ACCOUNT.a, formCheckIn2, 0, { type: 'number', label: 'Weight', required: true, min: 20, max: 500, unit: 'kg' });
  formB = await makeForm(U.coachB, ACCOUNT.b, 'questionnaire', 'Account B form');
});

afterAll(async () => {
  await db?.close();
});

const assign = (user: string, formId: string, clientIds: string[]) =>
  run<{ n: number }>(db, user, 'select public.assign_form($1::uuid, $2::uuid[]) as n', [formId, `{${clientIds.join(',')}}`]);

const submit = (user: string, formId: string, answers: Record<string, unknown>, date: string) =>
  run<{ sid: string }>(db, user, 'select public.submit_form($1::uuid, $2::jsonb, $3::date) as sid', [formId, JSON.stringify(answers), date]);

const validAnswers = (): Record<string, unknown> => ({ [qWeight]: 72.5, [qEnergy]: 4, [qSlept]: 'Yes', [qDid]: ['Run'] });

describe('assign_form: a coach assigns forms to clients of the form account only', () => {
  it('a coach of the account assigns the form to its own client (allowed)', async () => {
    const r = await assign(U.coachA, formQ, [CLIENT.c1]);
    expect(r.error).toBeNull();
    expect(r.rows[0].n).toBe(1);
    expect(await superQuery(db, 'select id from public.form_assignments where form_id = $1 and client_id = $2 and ended_at is null', [formQ, CLIENT.c1])).toHaveLength(1);
  });

  it('a coach of account B cannot assign a form of account A (denied)', async () => {
    const r = await assign(U.coachB, formQ, [CLIENT.cB]);
    expect(r.error).toContain('not_allowed');
  });

  it('a coach of account A cannot assign its form to a client of account B (denied)', async () => {
    const r = await assign(U.coachA, formQ, [CLIENT.cB]);
    expect(r.error).toContain('client_not_in_account');
    expect(await superQuery(db, 'select id from public.form_assignments where client_id = $1', [CLIENT.cB])).toHaveLength(0);
  });

  it('a new check-in form replaces the active check-in form for the client (one active per client)', async () => {
    expect((await assign(U.coachA, formCheckIn1, [CLIENT.c2])).error).toBeNull();
    expect((await assign(U.coachA, formCheckIn2, [CLIENT.c2])).error).toBeNull();
    const active = await superQuery<{ form_id: string }>(
      db,
      `select form_id from public.form_assignments where client_id = $1 and form_type = 'check_in' and ended_at is null`,
      [CLIENT.c2],
    );
    expect(active.map((row) => row.form_id)).toEqual([formCheckIn2]);
  });

  it('a coach cannot write form_assignments directly (denied), while assign_form can (allowed)', async () => {
    const direct = await run(
      db,
      U.coachA,
      `insert into public.form_assignments (account_id, client_id, form_id, form_type) values ($1, $2, $3, 'questionnaire')`,
      [ACCOUNT.a, CLIENT.c2, formOther],
    );
    expect(direct.error).not.toBeNull();
    expect((await assign(U.coachA, formOther, [CLIENT.c2])).error).toBeNull();
  });
});

describe('clients cannot write submissions or answers directly; submit_form is the writer', () => {
  it('a valid submit by the assigned client is allowed and writes the answers with a label snapshot', async () => {
    const r = await submit(U.client1, formQ, validAnswers(), today);
    expect(r.error).toBeNull();
    const answers = await superQuery<{ question_label: string }>(
      db,
      `select question_label from public.form_answers where submission_id = $1 order by question_label`,
      [r.rows[0].sid],
    );
    expect(answers.map((row) => row.question_label)).toEqual(['Did', 'Energy', 'Slept well?', 'Weight']);
  });

  it('a direct insert into form_submissions by a client is denied', async () => {
    const r = await run(
      db,
      U.client1,
      `insert into public.form_submissions (account_id, client_id, form_id, for_date) values ($1, $2, $3, $4)`,
      [ACCOUNT.a, CLIENT.c1, formQ, yesterday],
    );
    expect(r.error).not.toBeNull();
  });

  it('a direct insert into form_answers by a client is denied', async () => {
    const sid = (await superQuery<{ id: string }>(db, 'select id from public.form_submissions where client_id = $1 limit 1', [CLIENT.c1]))[0].id;
    const r = await run(
      db,
      U.client1,
      `insert into public.form_answers (account_id, submission_id, question_id, question_label, value_text) values ($1, $2, $3, 'Forged', 'x')`,
      [ACCOUNT.a, sid, qNotes],
    );
    expect(r.error).not.toBeNull();
  });
});

describe('submit_form validation: refused answers leave nothing behind', () => {
  it('an out-of-range number is refused; the same answers with an in-range number are allowed', async () => {
    const low = await submit(U.client1, formQ, { ...validAnswers(), [qWeight]: 10 }, twoDaysAgo);
    expect(low.error).toContain('out_of_range');
    const ok = await submit(U.client1, formQ, validAnswers(), twoDaysAgo);
    expect(ok.error).toBeNull();
  });

  it('a missing required answer is refused', async () => {
    const rest = validAnswers();
    delete rest[qEnergy];
    const r = await submit(U.client1, formQ, rest, '2026-01-01');
    expect(r.error).toContain('answer_required');
  });

  it('a choice that is not in the options is refused', async () => {
    const r = await submit(U.client1, formQ, { ...validAnswers(), [qSlept]: 'Maybe' }, '2026-01-02');
    expect(r.error).toContain('invalid_answer');
  });

  it('an answer for a question the form does not have is refused', async () => {
    const r = await submit(U.client1, formQ, { ...validAnswers(), [qOtherQuestion]: 'x' }, '2026-01-03');
    expect(r.error).toContain('invalid_answer');
  });

  it('a second submit for the same form and day is refused, and the first answers stay', async () => {
    const again = await submit(U.client1, formQ, { ...validAnswers(), [qWeight]: 80 }, today);
    expect(again.error).toContain('already_submitted');
    const kept = await superQuery<{ value_number: number }>(
      db,
      `select a.value_number::float8 as value_number from public.form_answers a join public.form_submissions s on s.id = a.submission_id
       where s.client_id = $1 and s.form_id = $2 and s.for_date = $3 and a.question_id = $4`,
      [CLIENT.c1, formQ, today, qWeight],
    );
    expect(kept[0].value_number).toBe(72.5);
  });

  it('a submit for the previous day is allowed (the rule is one per day, not one ever)', async () => {
    const r = await submit(U.client1, formQ, validAnswers(), yesterday);
    expect(r.error).toBeNull();
  });

  it('a future date is refused', async () => {
    const r = await submit(U.client1, formQ, validAnswers(), '2999-01-01');
    expect(r.error).toContain('invalid_input');
  });

  it('a client cannot submit a form that is not assigned to them (denied), while the assigned form is allowed', async () => {
    const denied = await submit(U.client1, formOther, { [qOtherQuestion]: 'x' }, '2026-01-04');
    expect(denied.error).toContain('not_allowed');
    const allowed = await submit(U.client1, formQ, validAnswers(), '2026-01-05');
    expect(allowed.error).toBeNull();
  });
});

describe('clients see only the forms assigned to them', () => {
  it('client 1 sees the assigned form and not the unassigned one or the other account (allowed, then denied)', async () => {
    const r = await run<{ id: string }>(db, U.client1, 'select id from public.forms');
    const ids = r.rows.map((row) => row.id);
    expect(ids).toContain(formQ);
    expect(ids).not.toContain(formOther);
    expect(ids).not.toContain(formB);
  });

  it('client 2 sees none of client 1 forms, and cannot read the questions of them', async () => {
    const forms = await run<{ id: string }>(db, U.client2, 'select id from public.forms where id = $1', [formQ]);
    expect(forms.rows).toHaveLength(0);
    const questions = await run<{ id: string }>(db, U.client2, 'select id from public.form_questions where form_id = $1', [formQ]);
    expect(questions.rows).toHaveLength(0);
    const own = await run<{ id: string }>(db, U.client1, 'select id from public.form_questions where form_id = $1', [formQ]);
    expect(own.rows.length).toBeGreaterThan(0);
  });
});

describe('coaches read submissions of their own account only', () => {
  it('a coach of account A reads account A submissions (allowed); a coach of account B reads none (denied)', async () => {
    const allowed = await run(db, U.coachA, 'select id from public.form_submissions where account_id = $1', [ACCOUNT.a]);
    expect(allowed.rows.length).toBeGreaterThan(0);
    const denied = await run(db, U.coachB, 'select id from public.form_submissions where account_id = $1', [ACCOUNT.a]);
    expect(denied.rows).toHaveLength(0);
    const deniedAnswers = await run(db, U.coachB, 'select id from public.form_answers where account_id = $1', [ACCOUNT.a]);
    expect(deniedAnswers.rows).toHaveLength(0);
  });

  it('a client reads its own submissions (allowed) and another client reads none (denied)', async () => {
    const own = await run(db, U.client1, 'select id from public.form_submissions where client_id = $1', [CLIENT.c1]);
    expect(own.rows.length).toBeGreaterThan(0);
    const other = await run(db, U.client2, 'select id from public.form_submissions where client_id = $1', [CLIENT.c1]);
    expect(other.rows).toHaveLength(0);
  });

  it('a coach of account B cannot create a form in account A (denied), while the account A coach can (allowed)', async () => {
    const denied = await run(
      db,
      U.coachB,
      `insert into public.forms (account_id, type, title, created_by) values ($1, 'questionnaire', 'Intruder', $2)`,
      [ACCOUNT.a, U.coachB],
    );
    expect(denied.error).not.toBeNull();
    const allowed = await run(
      db,
      U.coachA,
      `insert into public.forms (account_id, type, title, created_by) values ($1, 'questionnaire', 'Fine', $2) returning id`,
      [ACCOUNT.a, U.coachA],
    );
    expect(allowed.error).toBeNull();
  });
});
