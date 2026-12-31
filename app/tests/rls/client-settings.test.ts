import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, run, superQuery } from './harness';
import { pgRpc } from '../import/adapters';

// Client settings (20261119150000_client_settings.sql), on PGlite: the phase, the check-in day and interval, the
// muscle group 'Unassigned', the coach notes (coach only), what a linked client can read of its own settings, and the
// apply's refusal of a repeated coach note. Invented fixtures only.

const MIGRATIONS = [
  '20261118110000_supplements_habits.sql',
  '20261118120000_privacy_supplements_habits.sql',
  '20261118130000_supplements_habits_fixes.sql',
  '20261119100000_import_schema.sql',
  '20261119110000_import_history.sql',
  '20261119120000_import_apply.sql',
  '20261119130000_import_media.sql',
  '20261119140000_import_extensions.sql',
  '20261119150000_client_settings.sql',
  '20261119160000_hide_import_ids.sql',
  '20261119180000_food_aliases.sql',
];

let db: PGlite;
const fx: Record<string, string> = {};

// The database error from a superuser statement, or null when it ran.
async function superError(sql: string, params: unknown[] = []): Promise<string | null> {
  await asSuperuser(db);
  try {
    await db.query(sql, params);
    return null;
  } catch (error) {
    return (error as { message?: string }).message ?? String(error);
  }
}

const count = async (sql: string, params: unknown[] = []): Promise<number> =>
  (await superQuery<{ n: number }>(db, sql, params))[0].n;

beforeAll(async () => {
  db = await createDatabase();
  for (const file of MIGRATIONS) {
    await asSuperuser(db);
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }
  await seed(db);
  // A coach note for the first client, written by the owner (as the database owner, for the fixture).
  const note = await superQuery<{ id: string }>(
    db,
    `insert into public.client_coach_notes (account_id, client_id, body, created_by)
     values ($1, $2, 'Fixture note', $3) returning id`,
    [ACCOUNT.a, CLIENT.c1, U.ownerA],
  );
  fx.note = note[0].id;
});

afterAll(async () => {
  await db?.close();
});

describe('client columns: phase, check-in day and check-in interval', () => {
  it('a phase is one of the five values; any other value is refused', async () => {
    for (const phase of ['active', 'paused', 'finished', 'on_hold', 'imported']) {
      expect(await superError(`update public.clients set phase = $2 where id = $1`, [CLIENT.c2, phase]), phase).toBeNull();
    }
    expect(await superError(`update public.clients set phase = 'archived' where id = $1`, [CLIENT.c2])).toContain('check constraint');
  });

  it('a check-in day is one of the seven short days; the interval is a whole number from 1 to 4', async () => {
    expect(await superError(`update public.clients set checkin_day = 'mon', checkin_every_weeks = 4 where id = $1`, [CLIENT.c2])).toBeNull();
    expect(await superError(`update public.clients set checkin_day = 'monday', checkin_every_weeks = 1 where id = $1`, [CLIENT.c2]))
      .toContain('check constraint');
    expect(await superError(`update public.clients set checkin_every_weeks = 5 where id = $1`, [CLIENT.c2])).toContain('check constraint');
    expect(await superError(`update public.clients set checkin_every_weeks = 0 where id = $1`, [CLIENT.c2])).toContain('check constraint');
  });

  it('the check-in day and the interval are set together, or both left empty', async () => {
    expect(await superError(`update public.clients set checkin_day = 'tue', checkin_every_weeks = null where id = $1`, [CLIENT.c2]))
      .toContain('clients_checkin_pair');
    expect(await superError(`update public.clients set checkin_day = null, checkin_every_weeks = 2 where id = $1`, [CLIENT.c2]))
      .toContain('clients_checkin_pair');
    expect(await superError(`update public.clients set checkin_day = null, checkin_every_weeks = null where id = $1`, [CLIENT.c2])).toBeNull();
  });
});

describe('the muscle group: the nine values, and Unassigned', () => {
  it('each of the nine values and Unassigned is accepted; any other value is refused', async () => {
    for (const group of ['Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Glutes', 'Core', 'Full body', 'Cardio', 'Unassigned']) {
      expect(
        await superError(
          `insert into public.exercises (account_id, name, muscle_group, created_by) values ($1, $2, $3, $4)`,
          [ACCOUNT.a, `Fixture ${group}`, group, U.ownerA],
        ),
        group,
      ).toBeNull();
    }
    expect(
      await superError(`insert into public.exercises (account_id, name, muscle_group, created_by) values ($1, 'Fixture bad', 'Neck', $2)`, [ACCOUNT.a, U.ownerA]),
    ).toContain('check constraint');
  });
});

describe('client coach notes: the coaches of the account only', () => {
  it('a coach of the account reads, writes, changes and deletes a note', async () => {
    const read = await run<{ n: number }>(db, U.coachA, 'select count(*)::int as n from public.client_coach_notes where account_id = $1', [ACCOUNT.a]);
    expect(read.rows[0].n).toBe(1);
    const inserted = await run<{ id: string }>(
      db,
      U.coachA,
      `insert into public.client_coach_notes (account_id, client_id, body, created_by) values ($1, $2, 'Coach note', $3) returning id`,
      [ACCOUNT.a, CLIENT.c1, U.coachA],
    );
    expect(inserted.error).toBeNull();
    const updated = await run(db, U.coachA, `update public.client_coach_notes set body = 'Coach note, changed' where id = $1`, [inserted.rows[0].id]);
    expect(updated.affected).toBe(1);
    const deleted = await run(db, U.coachA, 'delete from public.client_coach_notes where id = $1', [inserted.rows[0].id]);
    expect(deleted.affected).toBe(1);
  });

  it('a linked client reads none of the notes, and writes none (refused)', async () => {
    const read = await run<{ n: number }>(db, U.client1, 'select count(*)::int as n from public.client_coach_notes where account_id = $1', [ACCOUNT.a]);
    expect(read.error).toBeNull();
    expect(read.rows[0].n).toBe(0);
    const inserted = await run(
      db,
      U.client1,
      `insert into public.client_coach_notes (account_id, client_id, body, created_by) values ($1, $2, 'Client try', $3)`,
      [ACCOUNT.a, CLIENT.c1, U.client1],
    );
    expect(inserted.error).toContain('row-level security');
    const updated = await run(db, U.client1, 'update public.client_coach_notes set body = $2 where id = $1', [fx.note, 'Client changed']);
    expect(updated.affected).toBe(0);
    const deleted = await run(db, U.client1, 'delete from public.client_coach_notes where id = $1', [fx.note]);
    expect(deleted.affected).toBe(0);
    expect(await count('select count(*)::int as n from public.client_coach_notes where id = $1', [fx.note])).toBe(1);
  });

  it('a coach of another account reads none of the notes; anon is refused', async () => {
    const other = await run<{ n: number }>(db, U.coachB, 'select count(*)::int as n from public.client_coach_notes where account_id = $1', [ACCOUNT.a]);
    expect(other.rows[0].n).toBe(0);
    const anon = await run(db, null, 'select count(*)::int as n from public.client_coach_notes');
    expect(anon.error).toContain('permission denied');
  });

  it('a note body is 1 to 5000 characters', async () => {
    expect(
      await superError(`insert into public.client_coach_notes (account_id, client_id, body) values ($1, $2, '')`, [ACCOUNT.a, CLIENT.c1]),
    ).toContain('check constraint');
    expect(
      await superError(`insert into public.client_coach_notes (account_id, client_id, body) values ($1, $2, $3)`, [ACCOUNT.a, CLIENT.c1, 'x'.repeat(5001)]),
    ).toContain('check constraint');
  });
});

describe('a linked client reads its own phase and check-in settings', () => {
  it('the linked client reads phase, checkin_day and checkin_every_weeks of its own row, and none of another client', async () => {
    await superError(`update public.clients set phase = 'active', checkin_day = 'mon', checkin_every_weeks = 1 where id = $1`, [CLIENT.c1]);
    const own = await run<{ phase: string; checkin_day: string; checkin_every_weeks: number }>(
      db,
      U.client1,
      'select phase, checkin_day, checkin_every_weeks from public.clients where id = $1',
      [CLIENT.c1],
    );
    expect(own.error).toBeNull();
    expect(own.rows).toEqual([{ phase: 'active', checkin_day: 'mon', checkin_every_weeks: 1 }]);
    const other = await run(db, U.client1, 'select phase from public.clients where id = $1', [CLIENT.c2]);
    expect(other.rows).toEqual([]);
  });
});

describe('the import writes the client settings, and refuses a repeated coach note', () => {
  let firstBatch = '';
  const emptyPayload = {
    meal_plans: [], nutrition_logs: [], workout_logs: [], supplements: [], body_metrics: [], check_ins: [],
    check_in_answers: [], intakes: [], intake_answers: [], exercises: [], programs: [], nutrition_targets: [],
    supplement_assignments: [], habit_answers: [], coach_notes: [],
  };
  const clientRow = {
    row: 2, external_id: 'CS-1', name: 'Settings client', email: null, phone: null, birth_date: '1991-01-01', sex: null,
    start_date: null, goal: null, package: null, unit_pref: 'kg', timezone: null, needs_dob: false,
    phase: 'active', checkin_day: 'mon', checkin_every_weeks: 2,
  };
  const applyArgs = (payload: Record<string, unknown>) => ({
    p_account: ACCOUNT.a,
    p_source: 'cs-src',
    p_file_name: 'settings.zip',
    p_payload: payload,
    p_coach_confirmed: true,
    p_allow_under18: [],
  });

  it('the import stores the phase and the check-in settings, and writes a coach note', async () => {
    const result = await pgRpc(db, U.ownerA)('import_apply', applyArgs({
      ...emptyPayload,
      clients: [clientRow],
      coach_notes: [{ row: 2, external_id: 'CN-1', client_external_id: 'CS-1', body: 'Repeat me', log_date: '2026-11-02' }],
    }));
    expect(result.error).toBeNull();
    const stored = await superQuery<{ phase: string; checkin_day: string; checkin_every_weeks: number }>(
      db,
      `select phase, checkin_day, checkin_every_weeks from public.clients where import_source = 'cs-src'`,
    );
    expect(stored).toEqual([{ phase: 'active', checkin_day: 'mon', checkin_every_weeks: 2 }]);
    expect(await count(`select count(*)::int as n from public.client_coach_notes where import_source = 'cs-src'`)).toBe(1);
    firstBatch = (result.data as { batch_id: string }).batch_id;
  });

  it('a second coach note with the same body for the same client, under another id, is refused (duplicate_coach_note)', async () => {
    const result = await pgRpc(db, U.ownerA)('import_apply', applyArgs({
      ...emptyPayload,
      coach_notes: [{ row: 3, external_id: 'CN-2', client_external_id: 'CS-1', body: 'Repeat me', log_date: '2026-11-03' }],
    }));
    expect(result.error?.message).toBe('duplicate_coach_note');
    expect(await count(`select count(*)::int as n from public.client_coach_notes where import_source = 'cs-src'`)).toBe(1);
  });

  it('a rerun of the same coach note changes nothing; rolling back the batch that created it removes the note', async () => {
    const rerun = await pgRpc(db, U.ownerA)('import_apply', applyArgs({
      ...emptyPayload,
      clients: [clientRow],
      coach_notes: [{ row: 2, external_id: 'CN-1', client_external_id: 'CS-1', body: 'Repeat me', log_date: '2026-11-02' }],
    }));
    expect(rerun.error).toBeNull();
    const counts = (rerun.data as { counts: Record<string, Record<string, number>> }).counts;
    expect(counts.client_coach_notes).toEqual({ unchanged: 1 });

    const rolled = await pgRpc(db, U.ownerA)('import_rollback', { p_batch: firstBatch });
    expect(rolled.error).toBeNull();
    expect(await count(`select count(*)::int as n from public.client_coach_notes where import_source = 'cs-src'`)).toBe(0);
  });
});
