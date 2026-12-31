import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// Phase 10, step 4: publishing the weekly check-in makes a new version. The old version is archived and keeps its
// answers, clients on it move to the new one, and nobody can publish for another account.

let db: PGlite;
let version1: string;
let version2: string;

const questions = [
  { type: 'number', label: 'Weight', unit: 'kg', min: 20, max: 500, required: true },
  { type: 'scale', label: 'Energy', min: 1, max: 5, required: true },
  { type: 'yes_no', label: 'Slept well', required: false },
];

const publish = (userId: string, title: string, items: unknown) =>
  run<{ id: string }>(db, userId, 'select public.publish_check_in_form($1::text, $2::jsonb) as id', [title, JSON.stringify(items)]);

const formVersion = async (formId: string) =>
  (await superQuery<{ version: number; status: string; system_key: string | null }>(
    db,
    'select version, status, system_key from public.forms where id = $1',
    [formId],
  ))[0];

beforeAll(async () => {
  // The 3-step check-in (20261214100000) replaced the three-question default form these tests are written for; the
  // rules they test did not change.
  db = await createDatabaseWithLatest({ stopBefore: '20261214100000_check_in_wizard.sql' });
  await seed(db);
  await superQuery(db, 'select public.ensure_default_forms($1::uuid)', [ACCOUNT.a]);
  version1 = (await superQuery<{ id: string }>(
    db,
    `select id from public.forms where account_id = $1 and system_key = 'weekly_check_in'`,
    [ACCOUNT.a],
  ))[0].id;
  await run(db, U.coachA, 'select public.assign_form($1::uuid, array[$2::uuid, $3::uuid])', [version1, CLIENT.c1, CLIENT.c2]);
  const [weightQuestion, energyQuestion] = (await superQuery<{ id: string }>(
    db,
    'select id from public.form_questions where form_id = $1 order by position limit 2',
    [version1],
  )).map((row) => row.id);
  // The first client answers the first version before it is replaced.
  const answered = await run(db, U.client1, 'select public.submit_form($1::uuid, $2::jsonb, current_date) as id', [
    version1,
    JSON.stringify({ [weightQuestion]: 80, [energyQuestion]: 3 }),
  ]);
  expect(answered.error).toBeNull();

  const published = await publish(U.coachA, 'Weekly check-in', questions);
  expect(published.error).toBeNull();
  version2 = published.rows[0].id;
});

afterAll(async () => {
  await db?.close();
});

describe('publishing a new version', () => {
  it('makes the new version current and archives the old one', async () => {
    expect(await formVersion(version1)).toEqual({ version: 1, status: 'archived', system_key: null });
    expect(await formVersion(version2)).toEqual({ version: 2, status: 'active', system_key: 'weekly_check_in' });
  });

  it('gives the new version its questions in order', async () => {
    const rows = await superQuery<{ label: string; type: string }>(
      db,
      'select label, type from public.form_questions where form_id = $1 order by position',
      [version2],
    );
    expect(rows).toEqual([
      { label: 'Weight', type: 'number' },
      { label: 'Energy', type: 'scale' },
      { label: 'Slept well', type: 'yes_no' },
    ]);
  });

  it('moves the clients on the old version to the new one', async () => {
    const active = await superQuery<{ client_id: string; form_id: string }>(
      db,
      `select client_id, form_id from public.form_assignments
        where account_id = $1 and form_type = 'check_in' and ended_at is null order by client_id`,
      [ACCOUNT.a],
    );
    expect(active).toHaveLength(2);
    expect(active.every((row) => row.form_id === version2)).toBe(true);
    const ended = await superQuery<{ n: string }>(
      db,
      'select count(*)::text as n from public.form_assignments where form_id = $1 and ended_at is not null',
      [version1],
    );
    expect(ended[0].n).toBe('2');
  });

  it('keeps the answers an old submission was made with', async () => {
    const answers = await superQuery<{ question_label: string; value_number: string }>(
      db,
      `select fa.question_label, fa.value_number
         from public.form_answers fa
         join public.form_submissions s on s.id = fa.submission_id
        where s.form_id = $1 and s.client_id = $2
        order by fa.question_label`,
      [version1, CLIENT.c1],
    );
    expect(answers).toEqual([
      { question_label: 'Energy', value_number: '3' },
      { question_label: 'Weight', value_number: '80' },
    ]);
  });

  it('a client cannot answer the old version any more (denied)', async () => {
    const result = await run(db, U.client1, 'select public.submit_form($1::uuid, $2::jsonb, current_date) as id', [
      version1,
      JSON.stringify({}),
    ]);
    expect(result.error).toContain('not_allowed');
  });

  it('a client answers the new version', async () => {
    const energy = (await superQuery<{ id: string }>(
      db,
      'select id from public.form_questions where form_id = $1 order by position offset 1 limit 1',
      [version2],
    ))[0].id;
    const weight = (await superQuery<{ id: string }>(
      db,
      'select id from public.form_questions where form_id = $1 order by position limit 1',
      [version2],
    ))[0].id;
    const result = await run(db, U.client1, 'select public.submit_form($1::uuid, $2::jsonb, current_date) as id', [
      version2,
      JSON.stringify({ [weight]: 79.5, [energy]: 4 }),
    ]);
    expect(result.error).toBeNull();
  });

  it('publishing again makes version 3 and archives version 2', async () => {
    const again = await publish(U.coachA, 'Weekly check-in', questions);
    expect(again.error).toBeNull();
    expect(await formVersion(version2)).toEqual({ version: 2, status: 'archived', system_key: null });
    expect(await formVersion(again.rows[0].id)).toEqual({ version: 3, status: 'active', system_key: 'weekly_check_in' });
  });
});

describe('who can publish', () => {
  it('a client cannot publish (denied)', async () => {
    const result = await publish(U.client1, 'Weekly check-in', questions);
    expect(result.error).toContain('not_allowed');
  });

  it('a coach of another account publishes only her own weekly check-in', async () => {
    const other = await publish(U.coachB, 'Their check-in', questions);
    expect(other.error).toBeNull();
    const current = await superQuery<{ n: string }>(
      db,
      `select count(*)::text as n from public.forms where account_id = $1 and system_key = 'weekly_check_in' and status = 'active'`,
      [ACCOUNT.a],
    );
    expect(current[0].n).toBe('1');
  });
});

describe('what a publish accepts', () => {
  it('refuses a question type that does not exist', async () => {
    const result = await publish(U.coachA, 'Weekly check-in', [{ type: 'hologram', label: 'Nope' }]);
    expect(result.error).toContain('invalid_input');
  });

  it('refuses more than six questions', async () => {
    const seven = Array.from({ length: 7 }, (_, index) => ({ type: 'text', label: `Question ${index + 1}` }));
    const result = await publish(U.coachA, 'Weekly check-in', seven);
    expect(result.error).toContain('invalid_input');
  });
});
