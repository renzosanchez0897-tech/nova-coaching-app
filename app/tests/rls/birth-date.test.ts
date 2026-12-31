import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import path from 'node:path';
import { addDays } from '@/lib/dates';
import { asSuperuser, createDatabase, migrationFiles, run, superQuery } from './harness';
import { ACCOUNT, U, seed } from './fixtures';

// Decision 4: add_client refuses clients under 18, and a missing or future birth date.
// Dates are computed from the database's own current_date, so the tests follow the same day the function checks.

let db: PGlite;
let today: string;

// The date 18 years before a given ISO date (the 29 February case is not used here, so the day always exists).
const yearsBefore = (iso: string, years: number) => `${Number(iso.slice(0, 4)) - years}${iso.slice(4)}`;

beforeAll(async () => {
  db = await createDatabase();
  await seed(db);
  today = (await superQuery<{ d: string }>(db, 'select current_date::text as d'))[0].d;
});

afterAll(async () => {
  await db?.close();
});

describe('the birth date migration', () => {
  it('runs after the four slice 1 migrations, and before the later modules in name order', () => {
    const names = migrationFiles().map((file) => path.basename(file));
    const birth = names.indexOf('20261111100000_birth_date.sql');
    expect(birth).toBe(4);
    expect(names.indexOf('20261112100000_privacy.sql')).toBeGreaterThan(birth);
    expect(names.indexOf('20261112110000_forms.sql')).toBeGreaterThan(names.indexOf('20261112100000_privacy.sql'));
    expect(names.slice(0, 4)).toEqual([
      '20261110100000_schema.sql',
      '20261110100100_rls.sql',
      '20261110100200_functions.sql',
      '20261110100300_seed_exercises.sql',
    ]);
  });

  it('adds a nullable date column to clients', async () => {
    const column = await superQuery<{ data_type: string; is_nullable: string }>(
      db,
      `select data_type, is_nullable from information_schema.columns
       where table_schema = 'public' and table_name = 'clients' and column_name = 'birth_date'`,
    );
    expect(column).toEqual([{ data_type: 'date', is_nullable: 'YES' }]);
  });

  it('keeps an existing client with no birth date valid', async () => {
    await asSuperuser(db);
    await expect(
      db.query(`insert into public.clients (account_id, name) values ($1, 'Honey')`, [ACCOUNT.a]),
    ).resolves.toBeDefined();
  });
});

describe('add_client birth date rule (18 or over)', () => {
  it('refuses a client who is 17 years and 364 days old, and stores no row', async () => {
    // The 18th birthday is tomorrow, so the client is 17 years and 364 days old today.
    const birth = addDays(yearsBefore(today, 18), 1);
    const result = await run(db, U.coachA, 'select public.add_client($1, $2, null, $3, $4) as id', [ACCOUNT.a, 'Too Young', 'YUNG2222', birth]);
    expect(result.error).toContain('client_under_18');
    const rows = await superQuery(db, `select id from public.clients where name = 'Too Young'`);
    expect(rows).toEqual([]);
  });

  it('accepts a client on the day of their 18th birthday and stores the date', async () => {
    const birth = yearsBefore(today, 18);
    const result = await run<{ id: string }>(db, U.coachA, 'select public.add_client($1, $2, null, $3, $4) as id', [ACCOUNT.a, 'Eighteen Today', 'ADLT2345', birth]);
    expect(result.error).toBeNull();
    const rows = await superQuery<{ birth_date: string }>(db, `select birth_date::text from public.clients where name = 'Eighteen Today'`);
    expect(rows[0].birth_date).toBe(birth);
  });

  it('accepts a 29 February birthday once the client is 18 (from 1 March)', async () => {
    // Born 2008-02-29: 18 from 1 March 2026, which has passed.
    const result = await run(db, U.coachA, 'select public.add_client($1, $2, null, $3, $4) as id', [ACCOUNT.a, 'Leap Day', 'LEAPYR23', '2008-02-29']);
    expect(result.error).toBeNull();
  });

  it('refuses a missing birth date', async () => {
    const result = await run(db, U.coachA, 'select public.add_client($1, $2, null, $3, $4) as id', [ACCOUNT.a, 'No Birth', 'NBDAY234', null]);
    expect(result.error).toContain('invalid_birth_date');
  });

  it('refuses a future birth date', async () => {
    const result = await run(db, U.coachA, 'select public.add_client($1, $2, null, $3, $4) as id', [ACCOUNT.a, 'Future', 'FUTR2345', addDays(today, 1)]);
    expect(result.error).toContain('invalid_birth_date');
  });
});
