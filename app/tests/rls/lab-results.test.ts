import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// Lab results: the coach enters them, and a row counts only after the coach confirms it. A client sees a confirmed row of
// their own once the client-results migration (20261209120000_client_lab_results.sql, the privacy gate) is in place.

let db: PGlite;
let labA: string; // account A, client 1, entered by the coach of A

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
  const created = await run<{ id: string }>(
    db,
    U.coachA,
    `insert into public.lab_results (account_id, client_id, marker, value, unit, reference_low, reference_high, taken_on, entered_by)
     values ($1, $2, 'Ferritin', 85, 'ug/L', 30, 300, '2026-11-01', $3) returning id`,
    [ACCOUNT.a, CLIENT.c1, U.coachA],
  );
  expect(created.error).toBeNull();
  labA = created.rows[0].id;
});

afterAll(async () => {
  await db?.close();
});

describe('a coach enters lab results for their own account', () => {
  it('the coach of account A enters a pending result (allowed); the coach of account B cannot enter one there (denied)', async () => {
    const allowed = await run(
      db,
      U.coachA,
      `insert into public.lab_results (account_id, client_id, marker, value, unit, taken_on, entered_by)
       values ($1, $2, 'Vitamin D', 62, 'nmol/L', '2026-11-01', $3)`,
      [ACCOUNT.a, CLIENT.c1, U.coachA],
    );
    expect(allowed.error).toBeNull();

    const denied = await run(
      db,
      U.coachB,
      `insert into public.lab_results (account_id, client_id, marker, value, unit, taken_on, entered_by)
       values ($1, $2, 'Vitamin D', 62, 'nmol/L', '2026-11-01', $3)`,
      [ACCOUNT.a, CLIENT.c1, U.coachB],
    );
    expect(denied.error).not.toBeNull();
  });

  it('a new result cannot be entered as confirmed (denied) or under another coach’s name (denied)', async () => {
    const confirmed = await run(
      db,
      U.coachA,
      `insert into public.lab_results (account_id, client_id, marker, value, unit, taken_on, entered_by, status, confirmed_at)
       values ($1, $2, 'Iron', 20, 'umol/L', '2026-11-01', $3, 'confirmed', now())`,
      [ACCOUNT.a, CLIENT.c1, U.coachA],
    );
    expect(confirmed.error).not.toBeNull();

    const otherName = await run(
      db,
      U.coachA,
      `insert into public.lab_results (account_id, client_id, marker, value, unit, taken_on, entered_by)
       values ($1, $2, 'Iron', 20, 'umol/L', '2026-11-01', $3)`,
      [ACCOUNT.a, CLIENT.c1, U.coachB],
    );
    expect(otherName.error).not.toBeNull();
  });

  it('a reference range must run from low to high', async () => {
    const reversed = await run(
      db,
      U.coachA,
      `insert into public.lab_results (account_id, client_id, marker, value, unit, reference_low, reference_high, taken_on, entered_by)
       values ($1, $2, 'Glucose', 5, 'mmol/L', 6, 4, '2026-11-01', $3)`,
      [ACCOUNT.a, CLIENT.c1, U.coachA],
    );
    expect(reversed.error).not.toBeNull();
  });
});

describe('only the coach confirms a result', () => {
  it('a direct update of a pending result changes nothing (0 rows), so the row stays pending', async () => {
    const direct = await run(db, U.coachA, `update public.lab_results set status = 'confirmed', confirmed_at = now() where id = $1`, [labA]);
    expect(direct.affected).toBe(0);
    const row = await superQuery<{ status: string }>(db, 'select status from public.lab_results where id = $1', [labA]);
    expect(row[0].status).toBe('pending');
  });

  it('the coach of account A confirms the result (allowed) and the time and the coach are recorded', async () => {
    const confirmed = await run(db, U.coachA, 'select public.confirm_lab_result($1)', [labA]);
    expect(confirmed.error).toBeNull();
    const row = await superQuery<{ status: string; confirmed_by: string; confirmed_at: string | null }>(
      db,
      'select status, confirmed_by, confirmed_at from public.lab_results where id = $1',
      [labA],
    );
    expect(row[0].status).toBe('confirmed');
    expect(row[0].confirmed_by).toBe(U.coachA);
    expect(row[0].confirmed_at).not.toBeNull();
  });

  it('the coach of account B cannot confirm account A’s result (denied), and confirming twice changes nothing', async () => {
    const denied = await run(db, U.coachB, 'select public.confirm_lab_result($1)', [labA]);
    expect(denied.error).not.toBeNull();

    const again = await run(db, U.coachA, 'select public.confirm_lab_result($1)', [labA]);
    expect(again.error).toBeNull();
    const row = await superQuery<{ confirmed_by: string }>(db, 'select confirmed_by from public.lab_results where id = $1', [labA]);
    expect(row[0].confirmed_by).toBe(U.coachA);
  });
});

describe('a client sees only confirmed results of their own', () => {
  it('client 1 reads confirmed results and no pending one', async () => {
    const pending = await run(
      db,
      U.coachA,
      `insert into public.lab_results (account_id, client_id, marker, value, unit, taken_on, entered_by)
       values ($1, $2, 'Pending marker', 1, 'x', '2026-11-01', $3)`,
      [ACCOUNT.a, CLIENT.c1, U.coachA],
    );
    expect(pending.error).toBeNull();

    const read = await run<{ status: string; client_id: string }>(db, U.client1, 'select status, client_id from public.lab_results');
    expect(read.error).toBeNull();
    expect(read.rows.length).toBeGreaterThan(0);
    expect(read.rows.every((row) => row.status === 'confirmed' && row.client_id === CLIENT.c1)).toBe(true);
  });

  it('client 2 reads none of client 1’s results (denied)', async () => {
    const read = await run(db, U.client2, 'select id from public.lab_results');
    expect(read.rows).toHaveLength(0);
  });

  it('the coach of account B reads none of account A’s results (denied)', async () => {
    const read = await run(db, U.coachB, 'select id from public.lab_results where account_id = $1', [ACCOUNT.a]);
    expect(read.rows).toHaveLength(0);
  });
});

describe('a coach removes a result of their own account', () => {
  it('the coach of account B deletes none (0 rows); the coach of account A deletes a result (allowed)', async () => {
    const denied = await run(db, U.coachB, 'delete from public.lab_results where id = $1', [labA]);
    expect(denied.affected).toBe(0);

    const allowed = await run(db, U.coachA, 'delete from public.lab_results where id = $1', [labA]);
    expect(allowed.affected).toBe(1);
  });
});
