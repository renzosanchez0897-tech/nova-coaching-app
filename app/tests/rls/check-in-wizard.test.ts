import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';
import { registry } from '@/lib/tools';

// Phase 4: the 3-step check-in and the Daily Log trackers are form questions with keys, the old weekly check-in is
// replaced, a client edits a check-in until it is reviewed, and the coach sets the schedule and the trackers.

const MIGRATION = path.resolve(__dirname, '../../../supabase/migrations/20261214100000_check_in_wizard.sql');
const REPLACE = /-- replace:start\n([\s\S]*?)-- replace:end/.exec(readFileSync(MIGRATION, 'utf8'))![1];

const WIZARD_KEYS = [
  'weight', 'energy', 'sleep_quality', 'stress', 'digestion', 'recovery', 'sleep_hours', 'symptoms', 'workout',
  'meal_plan', 'photos', 'waist', 'hips', 'chest', 'arms', 'legs', 'notes',
];

let db: PGlite;
let today: string;

const questionIds = async (formId: string) =>
  Object.fromEntries(
    (
      await superQuery<{ key: string; id: string }>(db, `select config ->> 'key' as key, id from public.form_questions where form_id = $1`, [formId])
    ).map((row) => [row.key, row.id]),
  ) as Record<string, string>;

const systemForm = async (account: string, key: 'weekly_check_in' | 'daily_log') =>
  (await superQuery<{ id: string }>(db, 'select id from public.forms where account_id = $1 and system_key = $2', [account, key]))[0]?.id;

const activeForm = async (client: string, type: 'check_in' | 'daily_habits') =>
  (
    await superQuery<{ form_id: string }>(
      db,
      'select form_id from public.form_assignments where client_id = $1 and form_type = $2 and ended_at is null',
      [client, type],
    )
  ).map((row) => row.form_id);

const submit = (user: string, formId: string, answers: Record<string, unknown>, date: string) =>
  run<{ id: string }>(db, user, 'select public.submit_form($1::uuid, $2::jsonb, $3::date) as id', [formId, JSON.stringify(answers), date]);

// The required sliders and sleep hours of the wizard, by question id.
const required = (ids: Record<string, string>, energy = 7) => ({
  [ids.energy]: energy,
  [ids.sleep_quality]: 6,
  [ids.stress]: 4,
  [ids.digestion]: 8,
  [ids.recovery]: 5,
  [ids.sleep_hours]: 7.5,
});

const isoMinus = async (days: number) => (await superQuery<{ d: string }>(db, `select (current_date - $1::int)::text as d`, [days]))[0].d;
const mondayOf = async (date: string) => (await superQuery<{ d: string }>(db, `select date_trunc('week', $1::date)::date::text as d`, [date]))[0].d;

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
  today = (await superQuery<{ d: string }>(db, 'select current_date::text as d'))[0].d;
});

afterAll(async () => {
  await db.close();
});

describe('default forms', () => {
  it('gives a new account the 3-step check-in, with a key on every question', async () => {
    await superQuery(db, 'select public.ensure_default_forms($1)', [ACCOUNT.a]);
    const form = await systemForm(ACCOUNT.a, 'weekly_check_in');
    const rows = await superQuery<{ key: string; type: string; unit: string | null }>(
      db,
      `select config ->> 'key' as key, type, unit from public.form_questions where form_id = $1 order by position`,
      [form],
    );
    expect(rows.map((row) => row.key)).toEqual(WIZARD_KEYS);
    expect(rows.find((row) => row.key === 'weight')?.unit).toBe('kg');
    expect(rows.find((row) => row.key === 'waist')?.unit).toBe('cm');
    expect(rows.find((row) => row.key === 'photos')?.type).toBe('photo');
  });

  it('gives the Daily Log its tracker questions once, with keys on the first five', async () => {
    await superQuery(db, 'select public.ensure_default_forms($1)', [ACCOUNT.a]);
    await superQuery(db, 'select public.ensure_default_forms($1)', [ACCOUNT.a]);
    const form = await systemForm(ACCOUNT.a, 'daily_log');
    const keys = (
      await superQuery<{ key: string }>(db, `select config ->> 'key' as key from public.form_questions where form_id = $1 order by position`, [form])
    ).map((row) => row.key);
    expect(keys).toEqual(['weight', 'sleep', 'energy', 'mood', 'notes', 'hrv', 'workout', 'meal_plan']);
  });

  it('is not callable by a coach or a client', async () => {
    expect((await run(db, U.coachA, 'select public.add_check_in_wizard_questions($1, $1)', [ACCOUNT.a])).error).toMatch(/permission denied/);
    expect((await run(db, U.client1, 'select public.ensure_default_forms($1)', [ACCOUNT.a])).error).toMatch(/permission denied/);
  });
});

describe('replacing the old weekly check-in', () => {
  it('deletes every version with its answers, keeps a coach form, and assigns the new check-in', async () => {
    // The old setup: a three-question weekly check-in (version 2) with an archived version 1, assigned to client 1,
    // with one sent check-in. Client 2 has the coach's own check-in form instead.
    const old = await systemForm(ACCOUNT.a, 'weekly_check_in');
    await superQuery(db, `delete from public.form_questions where form_id = $1`, [old]);
    await superQuery(
      db,
      `insert into public.form_questions (account_id, form_id, position, type, label, required, unit, min_value, max_value)
       values ($1, $2, 0, 'number', 'Weight', true, 'kg', 20, 500), ($1, $2, 1, 'rating', 'Energy', true, null, 1, 5)`,
      [ACCOUNT.a, old],
    );
    const archived = (
      await superQuery<{ id: string }>(
        db,
        `insert into public.forms (account_id, type, title, status) values ($1, 'check_in', 'Weekly check-in', 'archived') returning id`,
        [ACCOUNT.a],
      )
    )[0].id;
    const own = (
      await superQuery<{ id: string }>(db, `insert into public.forms (account_id, type, title) values ($1, 'check_in', 'My own') returning id`, [ACCOUNT.a])
    )[0].id;
    await superQuery(db, `delete from public.form_assignments where client_id in ($1, $2) and form_type = 'check_in'`, [CLIENT.c1, CLIENT.c2]);
    await superQuery(
      db,
      `insert into public.form_assignments (account_id, client_id, form_id, form_type) values ($1, $2, $3, 'check_in'), ($1, $4, $5, 'check_in')`,
      [ACCOUNT.a, CLIENT.c1, old, CLIENT.c2, own],
    );
    const oldIds = Object.fromEntries(
      (await superQuery<{ label: string; id: string }>(db, 'select label, id from public.form_questions where form_id = $1', [old])).map((row) => [row.label, row.id]),
    );
    const sent = await submit(U.client1, old, { [oldIds.Weight]: 80, [oldIds.Energy]: 4 }, await mondayOf(today));
    expect(sent.error).toBeNull();

    await superQuery(db, REPLACE);

    const left = await superQuery(db, 'select id from public.forms where id in ($1, $2)', [old, archived]);
    expect(left).toHaveLength(0);
    expect(await superQuery(db, 'select id from public.form_submissions where id = $1', [sent.rows[0].id])).toHaveLength(0);
    expect(await superQuery(db, 'select id from public.form_answers where submission_id = $1', [sent.rows[0].id])).toHaveLength(0);

    const wizard = await systemForm(ACCOUNT.a, 'weekly_check_in');
    expect(Object.keys(await questionIds(wizard)).sort()).toEqual([...WIZARD_KEYS].sort());
    expect(await activeForm(CLIENT.c1, 'check_in')).toEqual([wizard]);
    expect(await activeForm(CLIENT.c2, 'check_in')).toEqual([own]);
    // The other account is not touched beyond its own replacement.
    expect(await activeForm(CLIENT.cB, 'check_in')).toEqual([await systemForm(ACCOUNT.b, 'weekly_check_in')]);
  });

  it('runs twice without deleting the new check-in or its answers', async () => {
    const wizard = await systemForm(ACCOUNT.a, 'weekly_check_in');
    const ids = await questionIds(wizard);
    const sent = await submit(U.client1, wizard, required(ids), await isoMinus(14));
    expect(sent.error).toBeNull();
    await superQuery(db, REPLACE);
    expect(await systemForm(ACCOUNT.a, 'weekly_check_in')).toBe(wizard);
    expect(await superQuery(db, 'select id from public.form_submissions where id = $1', [sent.rows[0].id])).toHaveLength(1);
  });
});

describe('sending and editing a check-in', () => {
  let wizard: string;
  let ids: Record<string, string>;
  let first: string;

  beforeAll(async () => {
    wizard = await systemForm(ACCOUNT.a, 'weekly_check_in');
    ids = await questionIds(wizard);
  });

  it('saves every answer of the wizard', async () => {
    const result = await submit(
      U.client1,
      wizard,
      {
        ...required(ids),
        [ids.weight]: 81.83,
        [ids.symptoms]: ['Bloating', 'Fatigue'],
        [ids.workout]: 'Upper A',
        [ids.meal_plan]: 'Mostly',
        [ids.waist]: 82.5,
        [ids.notes]: 'Good week.\nSlept better.',
      },
      today,
    );
    expect(result.error).toBeNull();
    first = result.rows[0].id;
    const count = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.form_answers where submission_id = $1', [first]);
    expect(count[0].n).toBe(12);
  });

  it('refuses a symptom or a meal plan answer that is not an option', async () => {
    expect((await submit(U.client1, wizard, { ...required(ids), [ids.symptoms]: ['Flu'] }, today)).error).toMatch(/invalid_answer/);
    expect((await submit(U.client1, wizard, { ...required(ids), [ids.meal_plan]: 'Always' }, today)).error).toMatch(/invalid_answer/);
  });

  it('lets the client change it before the coach reviews it', async () => {
    const result = await submit(U.client1, wizard, { ...required(ids, 9) }, today);
    expect(result.error).toBeNull();
    expect(result.rows[0].id).toBe(first);
    const energy = await superQuery<{ value_number: string }>(
      db,
      'select value_number::text from public.form_answers where submission_id = $1 and question_id = $2',
      [first, ids.energy],
    );
    expect(Number(energy[0].value_number)).toBe(9);
  });

  it('refuses a second check-in in the same week, and allows the next week', async () => {
    const monday = await mondayOf(today);
    const other = monday === today ? null : monday;
    if (other) expect((await submit(U.client1, wizard, required(ids), other)).error).toMatch(/already_submitted/);
    const lastWeek = await isoMinus(7);
    expect((await submit(U.client1, wizard, required(ids), lastWeek)).error).toBeNull();
  });

  it('refuses a change once the coach has reviewed it', async () => {
    expect((await run(db, U.coachA, 'select public.mark_form_submission_reviewed($1::uuid)', [first])).error).toBeNull();
    expect((await submit(U.client1, wizard, required(ids, 3), today)).error).toMatch(/already_reviewed/);
  });

  it('still lets a Daily Log day be replaced', async () => {
    await superQuery(db, `delete from public.form_assignments where client_id = $1 and form_type = 'daily_habits'`, [CLIENT.c1]);
    const daily = await systemForm(ACCOUNT.a, 'daily_log');
    await superQuery(db, `insert into public.form_assignments (account_id, client_id, form_id, form_type) values ($1, $2, $3, 'daily_habits')`, [
      ACCOUNT.a,
      CLIENT.c1,
      daily,
    ]);
    const dailyIds = await questionIds(daily);
    expect((await submit(U.client1, daily, { [dailyIds.hrv]: 55, [dailyIds.meal_plan]: 'Fully' }, today)).error).toBeNull();
    expect((await submit(U.client1, daily, { [dailyIds.hrv]: 61, [dailyIds.workout]: 'Rest day' }, today)).error).toBeNull();
    expect((await submit(U.client1, daily, { [dailyIds.hrv]: 900 }, today)).error).toMatch(/out_of_range/);
  });
});

describe('the client gets the default forms', () => {
  it('assigns the check-in and the Daily Log when missing, once', async () => {
    await superQuery(db, `delete from public.form_assignments where client_id = $1`, [CLIENT.c2]);
    expect((await run(db, U.client2, 'select public.ensure_my_check_in_forms()')).error).toBeNull();
    expect((await run(db, U.client2, 'select public.ensure_my_check_in_forms()')).error).toBeNull();
    expect(await activeForm(CLIENT.c2, 'check_in')).toEqual([await systemForm(ACCOUNT.a, 'weekly_check_in')]);
    expect(await activeForm(CLIENT.c2, 'daily_habits')).toEqual([await systemForm(ACCOUNT.a, 'daily_log')]);
  });

  it('leaves the check-in out when check-ins are off', async () => {
    await superQuery(db, `delete from public.form_assignments where client_id = $1`, [CLIENT.c2]);
    await superQuery(db, `update public.clients set checkins_enabled = false where id = $1`, [CLIENT.c2]);
    expect((await run(db, U.client2, 'select public.ensure_my_check_in_forms()')).error).toBeNull();
    expect(await activeForm(CLIENT.c2, 'check_in')).toEqual([]);
    expect(await activeForm(CLIENT.c2, 'daily_habits')).toHaveLength(1);
    await superQuery(db, `update public.clients set checkins_enabled = true where id = $1`, [CLIENT.c2]);
  });

  it('is refused to a coach, who is not a client', async () => {
    expect((await run(db, U.coachA, 'select public.ensure_my_check_in_forms()')).error).toMatch(/not_allowed/);
  });
});

describe("the coach's schedule and trackers", () => {
  const setCheckIns = (user: string, client: string, enabled: boolean | null, day: string | null, every: number | null, start: string | null) =>
    run(db, user, 'select public.set_client_check_ins($1::uuid, $2::boolean, $3::text, $4::int, $5::date)', [client, enabled, day, every, start]);
  const settings = async (client: string) =>
    (
      await superQuery<{ checkins_enabled: boolean; checkin_day: string | null; checkin_every_weeks: number | null; checkins_start_on: string | null; daily_log_trackers: string[] }>(
        db,
        'select checkins_enabled, checkin_day, checkin_every_weeks, checkins_start_on::text, daily_log_trackers from public.clients where id = $1',
        [client],
      )
    )[0];

  it('sets the day, the cadence and the start date', async () => {
    expect((await setCheckIns(U.coachA, CLIENT.c1, true, 'fri', 2, today)).error).toBeNull();
    expect(await settings(CLIENT.c1)).toMatchObject({ checkins_enabled: true, checkin_day: 'fri', checkin_every_weeks: 2, checkins_start_on: today });
  });

  it('turns check-ins off and keeps the day and cadence', async () => {
    expect((await setCheckIns(U.coachA, CLIENT.c1, false, null, null, null)).error).toBeNull();
    expect(await settings(CLIENT.c1)).toMatchObject({ checkins_enabled: false, checkin_day: 'fri', checkin_every_weeks: 2, checkins_start_on: null });
  });

  it('refuses a bad day, cadence or start date', async () => {
    expect((await setCheckIns(U.coachA, CLIENT.c1, true, 'someday', 2, null)).error).toMatch(/invalid_input/);
    expect((await setCheckIns(U.coachA, CLIENT.c1, true, 'mon', 5, null)).error).toMatch(/invalid_input/);
    expect((await setCheckIns(U.coachA, CLIENT.c1, null, 'mon', 1, null)).error).toMatch(/invalid_input/);
    expect((await setCheckIns(U.coachA, CLIENT.c1, true, 'mon', 1, '2020-01-01')).error).toMatch(/invalid_input/);
  });

  it('is refused to another account and to the client', async () => {
    expect((await setCheckIns(U.coachB, CLIENT.c1, true, 'mon', 1, null)).error).toMatch(/not_found/);
    expect((await setCheckIns(U.client1, CLIENT.c1, true, 'mon', 1, null)).error).toMatch(/not_found/);
    expect((await run(db, U.coachB, 'select public.set_client_daily_log_trackers($1::uuid, $2::text[])', [CLIENT.c1, ['weight']])).error).toMatch(/not_found/);
  });

  it('stores the trackers in a fixed order and refuses unknown ones', async () => {
    const set = (trackers: string[]) => run(db, U.coachA, 'select public.set_client_daily_log_trackers($1::uuid, $2::text[])', [CLIENT.c1, trackers]);
    expect((await set(['meals', 'weight', 'weight', 'hrv'])).error).toBeNull();
    expect((await settings(CLIENT.c1)).daily_log_trackers).toEqual(['weight', 'hrv', 'meals']);
    expect((await set(['weight', 'steps'])).error).toMatch(/invalid_input/);
    expect((await set([])).error).toBeNull();
    expect((await settings(CLIENT.c1)).daily_log_trackers).toEqual([]);
  });

  it('lets the client read their own settings but not change them directly', async () => {
    const read = await run<{ checkins_enabled: boolean; daily_log_trackers: string[] }>(
      db,
      U.client1,
      'select checkins_enabled, checkins_start_on, daily_log_trackers from public.clients where id = $1',
      [CLIENT.c1],
    );
    expect(read.error).toBeNull();
    expect(read.rows).toHaveLength(1);
    const write = await run(db, U.client1, 'update public.clients set checkins_enabled = true where id = $1', [CLIENT.c1]);
    expect(write.error ?? (write.affected === 0 ? 'no rows' : null)).not.toBeNull();
  });
});

describe('the audit list takes every coach tool', () => {
  it('records each registry write under its own name, so a save is never reported as failed', async () => {
    const writes = registry.tools.filter((tool) => tool.effect === 'write').map((tool) => tool.name);
    expect(writes).toContain('set_client_check_ins');
    for (const name of writes) {
      const result = await run(db, U.coachA, 'select public.record_audit_event($1, $2, null, $3)', [ACCOUNT.a, name, 'user']);
      expect(result.error, name).toBeNull();
    }
  });
});
