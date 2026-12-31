import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { CLIENT, U, seed } from './fixtures';

// Steps: the client saves a day's total and it replaces the day's total; the day's log keeps it. The coach of the client's
// account sets the step goal, and the client reads it. Nobody else can change either.

let db: PGlite;
let today = '';
let threeDaysAgo = '';

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
  const [row] = await superQuery<{ today: string; three: string }>(
    db,
    `select to_char(current_date, 'YYYY-MM-DD') as today, to_char(current_date - 3, 'YYYY-MM-DD') as three`,
  );
  today = row.today;
  threeDaysAgo = row.three;
});

afterAll(async () => {
  await db?.close();
});

describe('daily steps', () => {
  it('the client saves today’s total, and saving again replaces it', async () => {
    const first = await run(db, U.client1, 'select public.save_daily_steps($1::date, $2)', [today, 6240]);
    expect(first.error).toBeNull();
    const second = await run(db, U.client1, 'select public.save_daily_steps($1::date, $2)', [today, 7100]);
    expect(second.error).toBeNull();

    const read = await run<{ steps: number; rows: string }>(
      db,
      U.client1,
      `select steps, (select count(*) from public.daily_logs where log_date = $1::date)::text as rows from public.daily_logs where log_date = $1::date`,
      [today],
    );
    expect(read.rows).toEqual([{ steps: 7100, rows: '1' }]);
  });

  it('saving the day’s log keeps the steps for that day', async () => {
    const log = await run(db, U.client1, 'select public.save_daily_log($1::date, $2, null, null, null, null)', [today, 80]);
    expect(log.error).toBeNull();
    const read = await run<{ steps: number; weight_kg: string }>(
      db,
      U.client1,
      'select steps, weight_kg from public.daily_logs where log_date = $1::date',
      [today],
    );
    expect(read.rows.map((row) => [row.steps, Number(row.weight_kg)])).toEqual([[7100, 80]]);
  });

  it('refuses a day outside the window, and a total outside 0 to 100,000', async () => {
    const old = await run(db, U.client1, 'select public.save_daily_steps($1::date, $2)', [threeDaysAgo, 5000]);
    expect(old.error).not.toBeNull();
    const tooMany = await run(db, U.client1, 'select public.save_daily_steps($1::date, $2)', [today, 100001]);
    expect(tooMany.error).not.toBeNull();
    const negative = await run(db, U.client1, 'select public.save_daily_steps($1::date, $2)', [today, -1]);
    expect(negative.error).not.toBeNull();
  });

  it('the coach cannot save a client’s steps', async () => {
    const result = await run(db, U.coachA, 'select public.save_daily_steps($1::date, $2)', [today, 9000]);
    expect(result.error).not.toBeNull();
  });
});

describe('the step goal', () => {
  it('the goal starts at 10,000, and the client can read it', async () => {
    const read = await run<{ daily_step_goal: number }>(db, U.client1, 'select daily_step_goal from public.clients');
    expect(read.rows).toEqual([{ daily_step_goal: 10000 }]);
  });

  it('the coach of the account sets it, and a coach of another account or the client cannot', async () => {
    const set = await run(db, U.coachA, 'select public.set_client_step_goal($1, $2)', [CLIENT.c1, 12000]);
    expect(set.error).toBeNull();
    const read = await run<{ daily_step_goal: number }>(db, U.client1, 'select daily_step_goal from public.clients');
    expect(read.rows).toEqual([{ daily_step_goal: 12000 }]);

    const otherCoach = await run(db, U.coachB, 'select public.set_client_step_goal($1, $2)', [CLIENT.c1, 9000]);
    expect(otherCoach.error).not.toBeNull();
    const client = await run(db, U.client1, 'select public.set_client_step_goal($1, $2)', [CLIENT.c1, 9000]);
    expect(client.error).not.toBeNull();
  });

  it('refuses a goal outside 1,000 to 100,000', async () => {
    const low = await run(db, U.coachA, 'select public.set_client_step_goal($1, $2)', [CLIENT.c1, 500]);
    expect(low.error).not.toBeNull();
    const high = await run(db, U.coachA, 'select public.set_client_step_goal($1, $2)', [CLIENT.c1, 100001]);
    expect(high.error).not.toBeNull();
  });
});
