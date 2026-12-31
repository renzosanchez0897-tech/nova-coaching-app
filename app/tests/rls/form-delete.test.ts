import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// A coach deletes a form they made. A form with no client answers goes, with its questions and assignments. A form that a
// client has answered is refused by the database: its answers are the client's record, so it is archived instead.

let db: PGlite;

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
});

afterAll(async () => {
  await db?.close();
});

async function makeForm(title: string): Promise<string> {
  const made = await run<{ id: string }>(
    db,
    U.coachA,
    `insert into public.forms (account_id, type, title, created_by) values ($1, 'questionnaire', $2, $3) returning id`,
    [ACCOUNT.a, title, U.coachA],
  );
  expect(made.error).toBeNull();
  return made.rows[0].id;
}

describe('deleting a form', () => {
  it('a form with no client answers is deleted, with its questions', async () => {
    const formId = await makeForm('Unanswered');
    await run(
      db,
      U.coachA,
      `insert into public.form_questions (account_id, form_id, position, type, label) values ($1, $2, 0, 'short_text', 'Name')`,
      [ACCOUNT.a, formId],
    );

    const removed = await run(db, U.coachA, 'delete from public.forms where id = $1', [formId]);
    expect(removed.error).toBeNull();
    expect(removed.affected).toBe(1);

    const left = await superQuery<{ n: string }>(db, 'select count(*)::text as n from public.form_questions where form_id = $1', [formId]);
    expect(left[0].n).toBe('0');
  });

  it('a form a client has answered is kept: the database refuses the delete', async () => {
    const formId = await makeForm('Answered');
    await superQuery(
      db,
      `insert into public.form_submissions (account_id, client_id, form_id, for_date) values ($1, $2, $3, '2026-12-01')`,
      [ACCOUNT.a, CLIENT.c1, formId],
    );

    const removed = await run(db, U.coachA, 'delete from public.forms where id = $1', [formId]);
    expect(removed.error).toContain('23503');
    expect(removed.affected).toBe(0);

    const kept = await superQuery<{ n: string }>(db, 'select count(*)::text as n from public.forms where id = $1', [formId]);
    expect(kept[0].n).toBe('1');
  });

  it('a coach of another account cannot delete the form', async () => {
    const formId = await makeForm('Mine only');
    const removed = await run(db, U.coachB, 'delete from public.forms where id = $1', [formId]);
    expect(removed.affected).toBe(0);
  });
});
