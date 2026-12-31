import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { ACCOUNT, ADULT_BIRTH_DATE, CLIENT, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, run, superQuery } from './harness';

// U9 part 1: supplements and habits (20261118110000) and the privacy functions that cover them (20261118120000).
// The two files are applied on top of the default database, which stops before the library swap, as the other
// files do. Each denied case sits next to an allowed case for the same table or function.

const NEW_MIGRATIONS = [
  '20261118110000_supplements_habits.sql',
  '20261118120000_privacy_supplements_habits.sql',
  '20261118130000_supplements_habits_fixes.sql',
];
const NEW_TABLES = ['supplements', 'habits', 'supplement_assignments', 'habit_assignments', 'supplement_logs', 'habit_logs'];
const TABLE_LIST = NEW_TABLES.map((name) => `'${name}'`).join(', ');

type Dates = {
  today: string;
  tomorrow: string;
  plus2: string;
  minus2: string;
  minus3: string;
  minus5: string;
  minus10: string;
  minus11: string;
};

let db: PGlite;
let d: Dates;
const ids: Record<string, string> = {};

const insertId = async (user: string, sql: string, params: unknown[]): Promise<string> => {
  const result = await run<{ id: string }>(db, user, sql, params);
  if (result.error) throw new Error(`insert failed: ${result.error}`);
  return result.rows[0].id;
};

const logSupplement = (user: string, assignment: string, date: string, taken: boolean) =>
  run<{ id: string }>(db, user, 'select public.log_supplement($1::uuid, $2::date, $3::boolean) as id', [assignment, date, taken]);

const logHabit = (user: string, assignment: string, date: string, done: boolean) =>
  run<{ id: string }>(db, user, 'select public.log_habit($1::uuid, $2::date, $3::boolean) as id', [assignment, date, done]);

const count = async (sql: string, params: unknown[] = []): Promise<number> => (await superQuery<{ n: number }>(db, sql, params))[0].n;

const fingerprint = async (): Promise<string> => {
  const rows = await superQuery<{ fp: string }>(
    db,
    `select md5(string_agg(x, '|' order by x)) as fp from (
       select 'policy:' || tablename || ':' || policyname || ':' || cmd || ':' || coalesce(qual, '') || ':' || coalesce(with_check, '') as x
         from pg_policies where tablename in (${TABLE_LIST})
       union all
       select 'table:' || relname || ':' || relrowsecurity::text || ':' || coalesce(relacl::text, '')
         from pg_class where relname in (${TABLE_LIST}) and relnamespace = 'public'::regnamespace
       union all
       select 'column:' || c.relname || ':' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text
         from pg_attribute a join pg_class c on c.oid = a.attrelid
         where c.relname in (${TABLE_LIST}) and c.relnamespace = 'public'::regnamespace and a.attnum > 0 and not a.attisdropped
       union all
       select 'constraint:' || r.relname || ':' || con.conname || ':' || pg_get_constraintdef(con.oid)
         from pg_constraint con join pg_class r on r.oid = con.conrelid
         where r.relname in (${TABLE_LIST}) and r.relnamespace = 'public'::regnamespace
       union all
       select 'index:' || indexname || ':' || indexdef from pg_indexes where tablename in (${TABLE_LIST})
       union all
       select 'trigger:' || c.relname || ':' || pg_get_triggerdef(t.oid)
         from pg_trigger t join pg_class c on c.oid = t.tgrelid
         where c.relname in (${TABLE_LIST}) and not t.tgisinternal
       union all
       select 'fn:' || p.proname || ':' || md5(pg_get_functiondef(p.oid)) || ':' || coalesce(p.proacl::text, '')
         from pg_proc p
         where p.pronamespace = 'public'::regnamespace
           and p.proname in ('log_supplement', 'log_habit', 'my_supplement_items', 'my_habit_items', 'export_client', 'delete_client',
             'supplement_assignments_check_overlap', 'habit_assignments_check_overlap')
     ) s`,
  );
  return rows[0].fp;
};

beforeAll(async () => {
  db = await createDatabase();
  for (const file of NEW_MIGRATIONS) {
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }
  await seed(db);

  d = (
    await superQuery<Dates>(
      db,
      `select current_date::text as today, (current_date + 1)::text as tomorrow, (current_date + 2)::text as plus2,
              (current_date - 2)::text as minus2,
              (current_date - 3)::text as minus3, (current_date - 5)::text as minus5, (current_date - 10)::text as minus10,
              (current_date - 11)::text as minus11`,
    )
  )[0];

  // Library rows, as the coach of each account.
  ids.vitaminA = await insertId(
    U.coachA,
    `insert into public.supplements (account_id, name, default_dose, created_by) values ($1, 'Vitamin D', '1000 IU', $2) returning id`,
    [ACCOUNT.a, U.coachA],
  );
  ids.omegaA = await insertId(
    U.coachA,
    `insert into public.supplements (account_id, name, default_dose, created_by) values ($1, 'Omega-3', '1 g', $2) returning id`,
    [ACCOUNT.a, U.coachA],
  );
  ids.creatineB = await insertId(
    U.coachB,
    `insert into public.supplements (account_id, name, default_dose, created_by) values ($1, 'Creatine', '5 g', $2) returning id`,
    [ACCOUNT.b, U.coachB],
  );
  ids.walkA = await insertId(
    U.coachA,
    `insert into public.habits (account_id, name, description, created_by) values ($1, 'Walk 8,000 steps', 'A daily walk.', $2) returning id`,
    [ACCOUNT.a, U.coachA],
  );
  ids.habitB = await insertId(
    U.coachB,
    `insert into public.habits (account_id, name, created_by) values ($1, 'Lights out by 23:00', $2) returning id`,
    [ACCOUNT.b, U.coachB],
  );

  // Assignments, as the coach of each account.
  ids.saC1 = await insertId(
    U.coachA,
    `insert into public.supplement_assignments (account_id, client_id, supplement_id, dose, timing, starts_on, ends_on, created_by)
     values ($1, $2, $3, '2000 IU', 'with breakfast', $4::date, null, $5) returning id`,
    [ACCOUNT.a, CLIENT.c1, ids.vitaminA, d.minus5, U.coachA],
  );
  ids.saC1Ended = await insertId(
    U.coachA,
    `insert into public.supplement_assignments (account_id, client_id, supplement_id, dose, starts_on, ends_on, created_by)
     values ($1, $2, $3, '1 g', $4::date, $5::date, $6) returning id`,
    [ACCOUNT.a, CLIENT.c1, ids.omegaA, d.minus10, d.minus3, U.coachA],
  );
  ids.saC2 = await insertId(
    U.coachA,
    `insert into public.supplement_assignments (account_id, client_id, supplement_id, dose, starts_on, created_by)
     values ($1, $2, $3, '1000 IU', $4::date, $5) returning id`,
    [ACCOUNT.a, CLIENT.c2, ids.vitaminA, d.minus5, U.coachA],
  );
  ids.saB = await insertId(
    U.coachB,
    `insert into public.supplement_assignments (account_id, client_id, supplement_id, dose, starts_on, created_by)
     values ($1, $2, $3, '5 g', $4::date, $5) returning id`,
    [ACCOUNT.b, CLIENT.cB, ids.creatineB, d.minus5, U.coachB],
  );
  ids.haC1 = await insertId(
    U.coachA,
    `insert into public.habit_assignments (account_id, client_id, habit_id, starts_on, created_by)
     values ($1, $2, $3, $4::date, $5) returning id`,
    [ACCOUNT.a, CLIENT.c1, ids.walkA, d.minus5, U.coachA],
  );
  ids.haC2 = await insertId(
    U.coachA,
    `insert into public.habit_assignments (account_id, client_id, habit_id, starts_on, created_by)
     values ($1, $2, $3, $4::date, $5) returning id`,
    [ACCOUNT.a, CLIENT.c2, ids.walkA, d.minus5, U.coachA],
  );
  ids.haB = await insertId(
    U.coachB,
    `insert into public.habit_assignments (account_id, client_id, habit_id, starts_on, created_by)
     values ($1, $2, $3, $4::date, $5) returning id`,
    [ACCOUNT.b, CLIENT.cB, ids.habitB, d.minus5, U.coachB],
  );

  // Client 1 accepts the privacy text. Client 2 never does, so it is the consent case.
  const accepted = await run(db, U.client1, 'select public.accept_consent($1) as id', ['test-supplements-1']);
  expect(accepted.error).toBeNull();

  // Client 1 ticks both items for today. The later tests start from this state.
  const supplementToday = await logSupplement(U.client1, ids.saC1, d.today, true);
  expect(supplementToday.error).toBeNull();
  ids.logSupC1 = supplementToday.rows[0].id;
  const habitToday = await logHabit(U.client1, ids.haC1, d.today, true);
  expect(habitToday.error).toBeNull();
  ids.logHabC1 = habitToday.rows[0].id;
});

afterAll(async () => {
  await db?.close();
});

describe('the new tables have RLS on, and no client or coach can write the logs directly', () => {
  it('RLS is on for every new table, and the log tables have no write policy', async () => {
    const rls = await superQuery<{ relname: string; relrowsecurity: boolean }>(
      db,
      `select relname, relrowsecurity from pg_class where relname in (${TABLE_LIST}) and relnamespace = 'public'::regnamespace order by relname`,
    );
    expect(rls).toHaveLength(NEW_TABLES.length);
    expect(rls.every((row) => row.relrowsecurity)).toBe(true);
    const logWritePolicies = await count(
      `select count(*)::int as n from pg_policies where tablename in ('supplement_logs', 'habit_logs') and cmd <> 'SELECT'`,
    );
    expect(logWritePolicies).toBe(0);
  });
});

describe('a coach of account B cannot read or change account A\'s library', () => {
  it('a coach of account A reads its library (allowed); a coach of account B reads none of it (denied)', async () => {
    const own = await run(db, U.coachA, 'select id from public.supplements where account_id = $1', [ACCOUNT.a]);
    expect(own.rows).toHaveLength(2);
    const other = await run(db, U.coachB, 'select id from public.supplements where account_id = $1', [ACCOUNT.a]);
    expect(other.rows).toHaveLength(0);
    const otherHabits = await run(db, U.coachB, 'select id from public.habits where account_id = $1', [ACCOUNT.a]);
    expect(otherHabits.rows).toHaveLength(0);
    const ownB = await run(db, U.coachB, 'select id from public.supplements where account_id = $1', [ACCOUNT.b]);
    expect(ownB.rows).toHaveLength(1);
  });

  it('a coach of account B cannot add or change an item in account A (denied)', async () => {
    const add = await run(
      db,
      U.coachB,
      `insert into public.supplements (account_id, name, created_by) values ($1, 'Intruder', $2)`,
      [ACCOUNT.a, U.coachB],
    );
    expect(add.error).toContain('row-level security');
    const edit = await run(db, U.coachB, `update public.supplements set notes = 'changed' where id = $1`, [ids.vitaminA]);
    expect(edit.error).toBeNull();
    expect(edit.affected).toBe(0);
    const remove = await run(db, U.coachB, 'delete from public.supplements where id = $1', [ids.vitaminA]);
    expect(remove.affected).toBe(0);
    expect(await count('select count(*)::int as n from public.supplements where id = $1 and notes is null', [ids.vitaminA])).toBe(1);
    expect(await count('select count(*)::int as n from public.supplements where account_id = $1', [ACCOUNT.a])).toBe(2);
  });
});

describe('a coach of account B cannot read or assign account A\'s assignments and logs', () => {
  it('a coach of account B reads none of account A\'s assignments or logs (denied)', async () => {
    expect((await run(db, U.coachB, 'select id from public.supplement_assignments where account_id = $1', [ACCOUNT.a])).rows).toHaveLength(0);
    expect((await run(db, U.coachB, 'select id from public.habit_assignments where account_id = $1', [ACCOUNT.a])).rows).toHaveLength(0);
    expect((await run(db, U.coachB, 'select id from public.supplement_logs where account_id = $1', [ACCOUNT.a])).rows).toHaveLength(0);
    expect((await run(db, U.coachB, 'select id from public.habit_logs where account_id = $1', [ACCOUNT.a])).rows).toHaveLength(0);
  });

  it('a coach of account B cannot assign to a client of account A (denied)', async () => {
    const supplement = await run(
      db,
      U.coachB,
      `insert into public.supplement_assignments (account_id, client_id, supplement_id, dose, starts_on, created_by)
       values ($1, $2, $3, 'x', $4::date, $5)`,
      [ACCOUNT.a, CLIENT.c1, ids.vitaminA, d.today, U.coachB],
    );
    expect(supplement.error).toContain('row-level security');
    const habit = await run(
      db,
      U.coachB,
      `insert into public.habit_assignments (account_id, client_id, habit_id, starts_on, created_by)
       values ($1, $2, $3, $4::date, $5)`,
      [ACCOUNT.a, CLIENT.c1, ids.walkA, d.today, U.coachB],
    );
    expect(habit.error).toContain('row-level security');
  });

  it('an assignment cannot cross accounts: a client of A with account B, or a library item of B for a client of A (refused by the foreign keys)', async () => {
    const wrongAccount = await run(
      db,
      U.coachB,
      `insert into public.supplement_assignments (account_id, client_id, supplement_id, dose, starts_on, created_by)
       values ($1, $2, $3, 'x', $4::date, $5)`,
      [ACCOUNT.b, CLIENT.c1, ids.creatineB, d.today, U.coachB],
    );
    expect(wrongAccount.error).not.toBeNull();
    const foreignItem = await run(
      db,
      U.coachA,
      `insert into public.supplement_assignments (account_id, client_id, supplement_id, dose, starts_on, created_by)
       values ($1, $2, $3, 'x', $4::date, $5)`,
      [ACCOUNT.a, CLIENT.c1, ids.creatineB, d.today, U.coachA],
    );
    expect(foreignItem.error).not.toBeNull();
    const foreignHabit = await run(
      db,
      U.coachA,
      `insert into public.habit_assignments (account_id, client_id, habit_id, starts_on, created_by)
       values ($1, $2, $3, $4::date, $5)`,
      [ACCOUNT.a, CLIENT.c1, ids.habitB, d.today, U.coachA],
    );
    expect(foreignHabit.error).not.toBeNull();
  });
});

describe('a linked client reads only its own rows, and writes none of them', () => {
  it('client 1 reads its own assignments (allowed); client 2 reads none of them (denied)', async () => {
    const own = await run<{ id: string }>(db, U.client1, 'select id from public.supplement_assignments order by id');
    expect(own.rows.map((row) => row.id).sort()).toEqual([ids.saC1, ids.saC1Ended].sort());
    const other = await run(db, U.client2, 'select id from public.supplement_assignments where client_id = $1', [CLIENT.c1]);
    expect(other.rows).toHaveLength(0);
    const ownHabits = await run(db, U.client1, 'select id from public.habit_assignments');
    expect(ownHabits.rows.map((row) => row.id)).toEqual([ids.haC1]);
    const otherHabits = await run(db, U.client2, 'select id from public.habit_assignments where client_id = $1', [CLIENT.c1]);
    expect(otherHabits.rows).toHaveLength(0);
  });

  it('client 1 reads its own logs (allowed) and not client 2\'s (denied)', async () => {
    const own = await run(db, U.client1, 'select id from public.supplement_logs');
    expect(own.rows.map((row) => row.id)).toEqual([ids.logSupC1]);
    const otherSupplement = await run(db, U.client1, 'select id from public.supplement_logs where client_id = $1', [CLIENT.c2]);
    expect(otherSupplement.rows).toHaveLength(0);
    const otherHabit = await run(db, U.client1, 'select id from public.habit_logs where client_id = $1', [CLIENT.c2]);
    expect(otherHabit.rows).toHaveLength(0);
    const ownHabit = await run(db, U.client1, 'select id from public.habit_logs');
    expect(ownHabit.rows.map((row) => row.id)).toEqual([ids.logHabC1]);
  });

  it('client 1 reads no library rows (denied): supplements and habits are coach-only', async () => {
    expect((await run(db, U.client1, 'select id from public.supplements')).rows).toHaveLength(0);
    expect((await run(db, U.client1, 'select id from public.habits')).rows).toHaveLength(0);
  });

  it('client 1 cannot change its assignments (updates and deletes affect 0 rows) and cannot add one (denied)', async () => {
    const update = await run(db, U.client1, `update public.supplement_assignments set dose = 'hacked' where id = $1`, [ids.saC1]);
    expect(update.affected).toBe(0);
    const del = await run(db, U.client1, 'delete from public.supplement_assignments where id = $1', [ids.saC1]);
    expect(del.affected).toBe(0);
    const habitUpdate = await run(db, U.client1, `update public.habit_assignments set ends_on = $1::date where id = $2`, [d.minus3, ids.haC1]);
    expect(habitUpdate.affected).toBe(0);
    const add = await run(
      db,
      U.client1,
      `insert into public.supplement_assignments (account_id, client_id, supplement_id, dose, starts_on) values ($1, $2, $3, 'x', $4::date)`,
      [ACCOUNT.a, CLIENT.c1, ids.vitaminA, d.today],
    );
    expect(add.error).not.toBeNull();
    expect(await count(`select count(*)::int as n from public.supplement_assignments where dose = 'hacked'`)).toBe(0);
    expect(await count('select count(*)::int as n from public.supplement_assignments where id = $1', [ids.saC1])).toBe(1);
  });

  it('client 1 cannot add or change library rows (denied)', async () => {
    const add = await run(db, U.client1, `insert into public.supplements (account_id, name, created_by) values ($1, 'Mine', $2)`, [ACCOUNT.a, U.client1]);
    expect(add.error).not.toBeNull();
    expect(await count(`select count(*)::int as n from public.supplements where name = 'Mine'`)).toBe(0);
  });
});

describe('direct writes to the logs are refused: only log_supplement and log_habit write them', () => {
  it('client 1 cannot insert, update or delete a log directly (denied)', async () => {
    const insert = await run(
      db,
      U.client1,
      `insert into public.supplement_logs (account_id, client_id, assignment_id, log_date, taken) values ($1, $2, $3, $4::date, true)`,
      [ACCOUNT.a, CLIENT.c1, ids.saC1, d.minus2],
    );
    expect(insert.error).toContain('permission denied');
    const update = await run(db, U.client1, 'update public.supplement_logs set taken = false where id = $1', [ids.logSupC1]);
    expect(update.error).toContain('permission denied');
    const del = await run(db, U.client1, 'delete from public.habit_logs where id = $1', [ids.logHabC1]);
    expect(del.error).toContain('permission denied');
    const habitInsert = await run(
      db,
      U.client1,
      `insert into public.habit_logs (account_id, client_id, assignment_id, log_date, done) values ($1, $2, $3, $4::date, true)`,
      [ACCOUNT.a, CLIENT.c1, ids.haC1, d.minus2],
    );
    expect(habitInsert.error).toContain('permission denied');
    expect(await count('select count(*)::int as n from public.supplement_logs')).toBe(1);
  });

  it('a coach cannot write a log directly either (denied), though it reads them (allowed)', async () => {
    const insert = await run(
      db,
      U.coachA,
      `insert into public.habit_logs (account_id, client_id, assignment_id, log_date, done) values ($1, $2, $3, $4::date, true)`,
      [ACCOUNT.a, CLIENT.c1, ids.haC1, d.minus2],
    );
    expect(insert.error).toContain('permission denied');
    const read = await run(db, U.coachA, 'select id from public.supplement_logs where client_id = $1', [CLIENT.c1]);
    expect(read.rows.map((row) => row.id)).toEqual([ids.logSupC1]);
  });

  it('anonymous users read nothing from the new tables, and cannot run the functions (denied)', async () => {
    for (const table of ['supplements', 'habits', 'supplement_assignments', 'supplement_logs', 'habit_logs']) {
      const result = await run(db, null, `select id from public.${table}`);
      expect(result.error, table).toContain('permission denied');
    }
    const logged = await run(db, null, 'select public.log_supplement($1::uuid, $2::date, true)', [ids.saC1, d.today]);
    expect(logged.error).toContain('permission denied');
    const items = await run(db, null, 'select * from public.my_supplement_items($1::date)', [d.today]);
    expect(items.error).toContain('permission denied');
  });
});

describe('log_supplement and log_habit: consent, the client, the dates and the assignment', () => {
  it('client 2 has an assignment but no consent, so it cannot log (denied), for either kind of item', async () => {
    const supplement = await logSupplement(U.client2, ids.saC2, d.today, true);
    expect(supplement.error).toContain('consent_required');
    expect(supplement.error).toContain('42501');
    const habit = await logHabit(U.client2, ids.haC2, d.today, true);
    expect(habit.error).toContain('consent_required');
    expect(await count('select count(*)::int as n from public.supplement_logs where client_id = $1', [CLIENT.c2])).toBe(0);
  });

  it('client 1 with consent logs its own item (allowed, and the log from setup is there)', async () => {
    expect(ids.logSupC1).toMatch(/^[0-9a-f-]{36}$/);
    expect(ids.logHabC1).toMatch(/^[0-9a-f-]{36}$/);
    expect(await count('select count(*)::int as n from public.supplement_logs where assignment_id = $1 and taken', [ids.saC1])).toBe(1);
    expect(await count('select count(*)::int as n from public.habit_logs where assignment_id = $1 and done', [ids.haC1])).toBe(1);
  });

  it('client 1 cannot log another client\'s assignment (denied)', async () => {
    const supplement = await logSupplement(U.client1, ids.saC2, d.today, true);
    expect(supplement.error).toContain('not_allowed');
    const habit = await logHabit(U.client1, ids.haC2, d.today, true);
    expect(habit.error).toContain('not_allowed');
  });

  it('a coach cannot log for a client (denied)', async () => {
    const supplement = await logSupplement(U.coachA, ids.saC1, d.today, true);
    expect(supplement.error).toContain('not_allowed');
    const habit = await logHabit(U.coachA, ids.haC1, d.today, true);
    expect(habit.error).toContain('not_allowed');
  });

  it('a day two days ahead is refused for both kinds of item (denied); tomorrow is covered in the fixes block below', async () => {
    const supplement = await logSupplement(U.client1, ids.saC1, d.plus2, true);
    expect(supplement.error).toContain('future_date');
    const habit = await logHabit(U.client1, ids.haC1, d.plus2, true);
    expect(habit.error).toContain('future_date');
  });

  it('a day before the start or after the end of the assignment is refused (denied); a day inside it is allowed', async () => {
    const afterEnd = await logSupplement(U.client1, ids.saC1Ended, d.minus2, true);
    expect(afterEnd.error).toContain('outside_assignment');
    const beforeStart = await logSupplement(U.client1, ids.saC1, d.minus10, true);
    expect(beforeStart.error).toContain('outside_assignment');
    const beforeStartHabit = await logHabit(U.client1, ids.haC1, d.minus11, true);
    expect(beforeStartHabit.error).toContain('outside_assignment');
    const inside = await logSupplement(U.client1, ids.saC1Ended, d.minus5, true);
    expect(inside.error).toBeNull();
  });

  it('a missing value is refused (denied)', async () => {
    const nullTaken = await logSupplement(U.client1, ids.saC1, d.today, null as unknown as boolean);
    expect(nullTaken.error).toContain('invalid_input');
    const nullDate = await run(db, U.client1, 'select public.log_habit($1::uuid, null::date, true)', [ids.haC1]);
    expect(nullDate.error).toContain('invalid_input');
  });

  it('logging the same day again replaces the value and keeps one row (upsert), for a supplement', async () => {
    const untick = await logSupplement(U.client1, ids.saC1, d.today, false);
    expect(untick.error).toBeNull();
    expect(untick.rows[0].id).toBe(ids.logSupC1);
    expect(await count('select count(*)::int as n from public.supplement_logs where assignment_id = $1 and log_date = $2::date', [ids.saC1, d.today])).toBe(1);
    expect(await count('select count(*)::int as n from public.supplement_logs where assignment_id = $1 and not taken', [ids.saC1])).toBe(1);

    const tickAgain = await logSupplement(U.client1, ids.saC1, d.today, true);
    expect(tickAgain.error).toBeNull();
    expect(tickAgain.rows[0].id).toBe(ids.logSupC1);
    expect(await count('select count(*)::int as n from public.supplement_logs where assignment_id = $1', [ids.saC1])).toBe(1);
    expect(await count('select count(*)::int as n from public.supplement_logs where assignment_id = $1 and taken', [ids.saC1])).toBe(1);
  });

  it('logging the same day again replaces the value and keeps one row (upsert), for a habit', async () => {
    const again = await logHabit(U.client1, ids.haC1, d.today, true);
    expect(again.error).toBeNull();
    expect(again.rows[0].id).toBe(ids.logHabC1);
    expect(await count('select count(*)::int as n from public.habit_logs where assignment_id = $1', [ids.haC1])).toBe(1);
  });

  it('a refused log leaves the day as it was', async () => {
    const refused = await logSupplement(U.client1, ids.saC1, d.plus2, false);
    expect(refused.error).toContain('future_date');
    expect(await count('select count(*)::int as n from public.supplement_logs where assignment_id = $1 and taken', [ids.saC1])).toBe(1);
  });
});

describe('my_supplement_items and my_habit_items: a client sees its own active items, with names', () => {
  it('client 1 sees its ticked supplement for today, with the name, dose and timing from the assignment', async () => {
    const items = await run(db, U.client1, 'select * from public.my_supplement_items($1::date)', [d.today]);
    expect(items.error).toBeNull();
    expect(items.rows).toEqual([
      { assignment_id: ids.saC1, item_name: 'Vitamin D', dose: '2000 IU', timing: 'with breakfast', taken: true },
    ]);
  });

  it('an ended assignment drops out after its last day, and an open one stays (client 1 on minus 2 and minus 5)', async () => {
    const onMinusTwo = await run<{ item_name: string }>(db, U.client1, 'select item_name from public.my_supplement_items($1::date)', [d.minus2]);
    expect(onMinusTwo.rows.map((row) => row.item_name)).toEqual(['Vitamin D']);
    const onMinusFive = await run<{ item_name: string }>(db, U.client1, 'select item_name from public.my_supplement_items($1::date)', [d.minus5]);
    expect(onMinusFive.rows.map((row) => row.item_name)).toEqual(['Omega-3', 'Vitamin D']);
  });

  it('client 1 sees its habit with the name and the day\'s done state; client 2 sees only its own supplement', async () => {
    const habits = await run(db, U.client1, 'select assignment_id, item_name, description, done from public.my_habit_items($1::date)', [d.today]);
    expect(habits.rows).toEqual([{ assignment_id: ids.haC1, item_name: 'Walk 8,000 steps', description: 'A daily walk.', done: true }]);
    const other = await run<{ assignment_id: string }>(db, U.client2, 'select assignment_id from public.my_supplement_items($1::date)', [d.today]);
    expect(other.rows.map((row) => row.assignment_id)).toEqual([ids.saC2]);
  });

  it('a coach gets no rows from these functions, because it is not a linked client', async () => {
    const supplements = await run(db, U.coachA, 'select * from public.my_supplement_items($1::date)', [d.today]);
    expect(supplements.rows).toHaveLength(0);
    const habits = await run(db, U.coachA, 'select * from public.my_habit_items($1::date)', [d.today]);
    expect(habits.rows).toHaveLength(0);
  });
});

// Fixes (20261118130000): future days, overlapping assignments, and ending an assignment. These use their own clients,
// so the counts above are not affected. The window client is linked to U.newUser2, which is not used elsewhere here.
describe('fixes: future days, overlapping assignments, and ending an assignment', () => {
  let windowClient: string;
  let otherClient: string;
  let zinc: string;
  let magnesium: string;
  let stretch: string;
  let zincEndsLater: string;
  let zincNow: string;
  let stretchEarly: string;
  let stretchLater: string;

  const day = async (offset: number): Promise<string> =>
    (await superQuery<{ d: string }>(db, 'select (current_date + $1::int)::text as d', [offset]))[0].d;

  const addSupplement = (client: string, item: string, from: string, to: string | null) =>
    run<{ id: string }>(
      db,
      U.coachA,
      `insert into public.supplement_assignments (account_id, client_id, supplement_id, dose, starts_on, ends_on, created_by)
       values ($1, $2, $3, '1 unit', $4::date, $5::date, $6) returning id`,
      [ACCOUNT.a, client, item, from, to, U.coachA],
    );

  const addHabit = (client: string, item: string, from: string, to: string | null) =>
    run<{ id: string }>(
      db,
      U.coachA,
      `insert into public.habit_assignments (account_id, client_id, habit_id, starts_on, ends_on, created_by)
       values ($1, $2, $3, $4::date, $5::date, $6) returning id`,
      [ACCOUNT.a, client, item, from, to, U.coachA],
    );

  beforeAll(async () => {
    const made = await run<{ id: string }>(db, U.coachA, 'select public.add_client($1, $2, null, $3, $4) as id', [
      ACCOUNT.a,
      'Window Client',
      'WNDW2345',
      ADULT_BIRTH_DATE,
    ]);
    expect(made.error).toBeNull();
    windowClient = made.rows[0].id;
    const twin = await run<{ id: string }>(db, U.coachA, 'select public.add_client($1, $2, null, $3, $4) as id', [
      ACCOUNT.a,
      'Window Two',
      'WNDW3456',
      ADULT_BIRTH_DATE,
    ]);
    expect(twin.error).toBeNull();
    otherClient = twin.rows[0].id;

    const joined = await run<{ join_with_code: string }>(db, U.newUser2, `select public.join_with_code($1, 'Window') as join_with_code`, [
      'WNDW2345',
    ]);
    expect(joined.rows[0]?.join_with_code).toBe('ok');
    const accepted = await run(db, U.newUser2, 'select public.accept_consent($1) as id', ['test-window-1']);
    expect(accepted.error).toBeNull();

    zinc = await insertId(U.coachA, `insert into public.supplements (account_id, name, created_by) values ($1, 'Zinc', $2) returning id`, [ACCOUNT.a, U.coachA]);
    magnesium = await insertId(U.coachA, `insert into public.supplements (account_id, name, created_by) values ($1, 'Magnesium', $2) returning id`, [ACCOUNT.a, U.coachA]);
    stretch = await insertId(U.coachA, `insert into public.habits (account_id, name, created_by) values ($1, 'Stretch', $2) returning id`, [ACCOUNT.a, U.coachA]);
  });

  describe('an overlap for the same client and item is refused with assignment_overlaps', () => {
    it('a dated assignment that starts on the last day of another one overlaps (dates are inclusive) and is refused', async () => {
      const first = await addSupplement(windowClient, zinc, await day(-20), await day(-12));
      expect(first.error).toBeNull();
      const sameDay = await addSupplement(windowClient, zinc, await day(-12), null);
      expect(sameDay.error).toContain('assignment_overlaps');
    });

    it('an open-ended assignment that starts before another one ends is refused', async () => {
      const early = await addSupplement(windowClient, zinc, await day(-30), null);
      expect(early.error).toContain('assignment_overlaps');
    });

    it('a back-to-back assignment is allowed: it starts the day after the other one ends', async () => {
      const next = await addSupplement(windowClient, zinc, await day(-11), null);
      expect(next.error).toBeNull();
      zincEndsLater = next.rows[0].id;
    });

    it('an open-ended assignment blocks a new one for the same item; a different item, or the same item for another client, is not blocked', async () => {
      const blocked = await addSupplement(windowClient, zinc, await day(-5), null);
      expect(blocked.error).toContain('assignment_overlaps');
      const otherItem = await addSupplement(windowClient, magnesium, await day(-5), null);
      expect(otherItem.error).toBeNull();
      const otherClientSameItem = await addSupplement(otherClient, zinc, await day(-20), null);
      expect(otherClientSameItem.error).toBeNull();
    });

    it('a habit overlap is refused the same way, and a back-to-back habit is allowed', async () => {
      const first = await addHabit(windowClient, stretch, await day(-20), await day(-15));
      expect(first.error).toBeNull();
      stretchEarly = first.rows[0].id;
      const overlap = await addHabit(windowClient, stretch, await day(-15), null);
      expect(overlap.error).toContain('assignment_overlaps');
      const backToBack = await addHabit(windowClient, stretch, await day(-14), null);
      expect(backToBack.error).toBeNull();
      stretchLater = backToBack.rows[0].id;
    });

    it('an update that extends an assignment into another one is refused (the existing row keeps its end date)', async () => {
      const extend = await run(db, U.coachA, 'update public.habit_assignments set ends_on = $1::date where id = $2', [await day(-14), stretchEarly]);
      expect(extend.error).toContain('assignment_overlaps');
      expect(await count('select count(*)::int as n from public.habit_assignments where id = $1 and ends_on = $2::date', [stretchEarly, await day(-15)])).toBe(1);
    });
  });

  describe('an ended assignment no longer blocks a new one', () => {
    it('the coach ends the open zinc assignment on day -3, through RLS (allowed); a new one from day -2 is then allowed', async () => {
      const blocked = await addSupplement(windowClient, zinc, await day(-2), null);
      expect(blocked.error).toContain('assignment_overlaps');
      const ended = await run(db, U.coachA, 'update public.supplement_assignments set ends_on = $1::date where id = $2 returning id', [
        await day(-3),
        zincEndsLater,
      ]);
      expect(ended.error).toBeNull();
      expect(ended.affected).toBe(1);
      const fresh = await addSupplement(windowClient, zinc, await day(-2), null);
      expect(fresh.error).toBeNull();
      zincNow = fresh.rows[0].id;
    });
  });

  describe('future days: today and tomorrow are allowed, two days ahead is refused', () => {
    it('today and tomorrow are logged (allowed) for a supplement and a habit; two days ahead is refused (denied)', async () => {
      const today = await day(0);
      const tomorrow = await day(1);
      const plus2 = await day(2);
      expect((await logSupplement(U.newUser2, zincNow, today, true)).error).toBeNull();
      expect((await logSupplement(U.newUser2, zincNow, tomorrow, true)).error).toBeNull();
      expect((await logSupplement(U.newUser2, zincNow, plus2, true)).error).toContain('future_date');
      expect((await logHabit(U.newUser2, stretchLater, today, true)).error).toBeNull();
      expect((await logHabit(U.newUser2, stretchLater, tomorrow, true)).error).toBeNull();
      expect((await logHabit(U.newUser2, stretchLater, plus2, true)).error).toContain('future_date');
      expect(await count('select count(*)::int as n from public.supplement_logs where assignment_id = $1', [zincNow])).toBe(2);
    });
  });

  describe('ending an assignment', () => {
    it('the coach ends the assignment for today onward; logging after that end date is refused (outside_assignment)', async () => {
      const ended = await run(db, U.coachA, 'update public.supplement_assignments set ends_on = $1::date where id = $2', [await day(-1), zincNow]);
      expect(ended.affected).toBe(1);
      const after = await logSupplement(U.newUser2, zincNow, await day(0), true);
      expect(after.error).toContain('outside_assignment');
    });

    it('another coach and the linked client cannot end it (updates affect 0 rows), and the end date stays as it was', async () => {
      const other = await run(db, U.coachB, 'update public.supplement_assignments set ends_on = null where id = $1', [zincNow]);
      expect(other.affected).toBe(0);
      const client = await run(db, U.newUser2, 'update public.supplement_assignments set ends_on = null where id = $1', [zincNow]);
      expect(client.affected).toBe(0);
      expect(await count('select count(*)::int as n from public.supplement_assignments where id = $1 and ends_on = $2::date', [zincNow, await day(-1)])).toBe(1);
    });

    it('an end date before the start date is refused by the database (denied)', async () => {
      const before = await run(db, U.coachA, 'update public.supplement_assignments set ends_on = $1::date where id = $2', [await day(-5), zincNow]);
      expect(before.error).toContain('check constraint');
    });

    it('the coach reads the window client\'s logs (allowed); a coach of account B reads none (denied)', async () => {
      const own = await run(db, U.coachA, 'select id from public.supplement_logs where client_id = $1', [windowClient]);
      expect(own.rows.length).toBeGreaterThan(0);
      const other = await run(db, U.coachB, 'select id from public.supplement_logs where client_id = $1', [windowClient]);
      expect(other.rows).toHaveLength(0);
    });
  });
});

describe('privacy: export_client and delete_client cover the new rows', () => {
  type ExportNew = {
    client: { name: string };
    supplement_assignments: { name: string; dose: string; timing: string | null; starts_on: string; ends_on: string | null; logs: { log_date: string; taken: boolean }[] }[];
    habit_assignments: { name: string; starts_on: string; ends_on: string | null; logs: { log_date: string; done: boolean }[] }[];
  };

  let leaver: string;

  beforeAll(async () => {
    const made = await run<{ id: string }>(db, U.coachA, 'select public.add_client($1, $2, null, $3, $4) as id', [
      ACCOUNT.a,
      'Supplement Leaver',
      'SPDEL234',
      ADULT_BIRTH_DATE,
    ]);
    expect(made.error).toBeNull();
    leaver = made.rows[0].id;

    // Linked rows for this client, written as the superuser, with one logged day each.
    const supplementAssignment = await superQuery<{ id: string }>(
      db,
      `insert into public.supplement_assignments (account_id, client_id, supplement_id, dose, timing, starts_on)
       values ($1, $2, $3, '500 IU', 'at night', $4::date) returning id`,
      [ACCOUNT.a, leaver, ids.vitaminA, d.minus5],
    );
    await superQuery(
      db,
      `insert into public.supplement_logs (account_id, client_id, assignment_id, log_date, taken)
       values ($1, $2, $3, $4::date, true)`,
      [ACCOUNT.a, leaver, supplementAssignment[0].id, d.minus5],
    );
    const habitAssignment = await superQuery<{ id: string }>(
      db,
      `insert into public.habit_assignments (account_id, client_id, habit_id, starts_on) values ($1, $2, $3, $4::date) returning id`,
      [ACCOUNT.a, leaver, ids.walkA, d.minus5],
    );
    await superQuery(
      db,
      `insert into public.habit_logs (account_id, client_id, assignment_id, log_date, done) values ($1, $2, $3, $4::date, true)`,
      [ACCOUNT.a, leaver, habitAssignment[0].id, d.minus5],
    );
  });

  it('a coach of the account exports the supplement and habit assignments with their logs (allowed)', async () => {
    const r = await run<{ data: ExportNew }>(db, U.coachA, 'select public.export_client($1) as data', [leaver]);
    expect(r.error).toBeNull();
    const data = r.rows[0].data;
    expect(data.supplement_assignments).toEqual([
      {
        name: 'Vitamin D',
        dose: '500 IU',
        timing: 'at night',
        starts_on: d.minus5,
        ends_on: null,
        logs: [{ log_date: d.minus5, taken: true }],
      },
    ]);
    expect(data.habit_assignments).toEqual([
      { name: 'Walk 8,000 steps', starts_on: d.minus5, ends_on: null, logs: [{ log_date: d.minus5, done: true }] },
    ]);
    const text = JSON.stringify(data);
    expect(text).not.toContain(ACCOUNT.a);
    expect(text).not.toContain('join_code');
    expect(text).not.toContain('A daily walk.');
  });

  it('the linked client exports its own new rows (allowed); a coach of account B cannot export them (denied)', async () => {
    const own = await run<{ data: ExportNew }>(db, U.client1, 'select public.export_client($1) as data', [CLIENT.c1]);
    expect(own.error).toBeNull();
    expect(own.rows[0].data.supplement_assignments.map((row) => row.name).sort()).toEqual(['Omega-3', 'Vitamin D']);
    expect(own.rows[0].data.habit_assignments.map((row) => row.name)).toEqual(['Walk 8,000 steps']);
    const other = await run(db, U.coachB, 'select public.export_client($1) as data', [CLIENT.c1]);
    expect(other.error).toContain('not_allowed');
    const otherClient = await run(db, U.client2, 'select public.export_client($1) as data', [CLIENT.c1]);
    expect(otherClient.error).toContain('not_allowed');
  });

  it('delete_client refuses a wrong name and a coach of account B (denied)', async () => {
    const wrong = await run(db, U.coachA, 'select public.delete_client($1, $2)', [leaver, 'supplement leaver']);
    expect(wrong.error).toContain('confirm_name_mismatch');
    const other = await run(db, U.coachB, 'select public.delete_client($1, $2)', [leaver, 'Supplement Leaver']);
    expect(other.error).toContain('not_allowed');
    expect(await count('select count(*)::int as n from public.clients where id = $1', [leaver])).toBe(1);
  });

  it('the right name removes the client\'s logs and assignments, and keeps the library rows (allowed)', async () => {
    const libraryBefore = await count('select count(*)::int as n from public.supplements where account_id = $1', [ACCOUNT.a]);
    const habitsBefore = await count('select count(*)::int as n from public.habits where account_id = $1', [ACCOUNT.a]);
    expect(await count('select count(*)::int as n from public.supplement_logs where client_id = $1', [leaver])).toBe(1);
    expect(await count('select count(*)::int as n from public.habit_logs where client_id = $1', [leaver])).toBe(1);

    const r = await run(db, U.coachA, 'select public.delete_client($1, $2)', [leaver, 'Supplement Leaver']);
    expect(r.error).toBeNull();

    expect(await count('select count(*)::int as n from public.clients where id = $1', [leaver])).toBe(0);
    expect(await count('select count(*)::int as n from public.supplement_assignments where client_id = $1', [leaver])).toBe(0);
    expect(await count('select count(*)::int as n from public.supplement_logs where client_id = $1', [leaver])).toBe(0);
    expect(await count('select count(*)::int as n from public.habit_assignments where client_id = $1', [leaver])).toBe(0);
    expect(await count('select count(*)::int as n from public.habit_logs where client_id = $1', [leaver])).toBe(0);

    expect(await count('select count(*)::int as n from public.supplements where account_id = $1', [ACCOUNT.a])).toBe(libraryBefore);
    expect(await count('select count(*)::int as n from public.habits where account_id = $1', [ACCOUNT.a])).toBe(habitsBefore);
    expect(await count('select count(*)::int as n from public.supplements where id = $1', [ids.vitaminA])).toBe(1);
    expect(await count('select count(*)::int as n from public.habits where id = $1', [ids.walkA])).toBe(1);
  });

  it('the delete writes one audit row with no item names, doses or log values', async () => {
    const audit = await superQuery<{ row: string }>(
      db,
      `select to_jsonb(a)::text as row from public.audit_events a where a.subject_id = $1 and a.action = 'client_delete'`,
      [leaver],
    );
    expect(audit).toHaveLength(1);
    expect(audit[0].row).not.toMatch(/Vitamin|Walk|Omega|500 IU|at night|taken|done|Supplement Leaver/);
  });
});

describe('the migrations apply cleanly and a second run changes nothing', () => {
  it('running both files again succeeds and leaves the policies, columns, functions and grants as they were', async () => {
    const before = await fingerprint();
    for (const file of NEW_MIGRATIONS) {
      await asSuperuser(db);
      await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
    }
    expect(await fingerprint()).toBe(before);
  });
});
