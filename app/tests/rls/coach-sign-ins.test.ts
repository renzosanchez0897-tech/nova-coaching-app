import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { ADULT_BIRTH_DATE, ACCOUNT, CLIENT, U, emailOf, seed } from './fixtures';
import { asUser, createDatabaseWithLatest, run, superQuery } from './harness';

// What the app notes for the separate watchman (coaching-platform/watchman), and the one query the watchman reads with.

const QUERY = readFileSync(path.resolve(process.cwd(), '..', 'watchman', 'overview.sql'), 'utf8');

type Overview = {
  sign_ins: { person: string; mine: boolean; device: string; place: string | null; new_device: boolean; still_open: boolean }[];
  unknown_sessions: { person: string; mine: boolean }[];
  wrong_email: { client_id: string; client: string; email: string; tries: number }[];
  wrong_codes: { tries: number; last_at: string | null };
  activity: { action: string; person: string | null; mine: boolean; by_client: boolean; client_id: string | null; client: string | null }[];
  requests: { id: string; kind: string; client_id: string; client: string; details: string | null }[];
};

const PHONE = 'a'.repeat(64);
const LAPTOP = 'b'.repeat(64);

let db: PGlite;

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
});

afterAll(async () => {
  await db?.close();
});

const openSession = async (user: string, minutesAgo = 0): Promise<string> => {
  const id = randomUUID();
  await superQuery(db, `insert into auth.sessions (id, user_id, created_at) values ($1, $2, clock_timestamp() - make_interval(mins => $3))`, [id, user, minutesAgo]);
  return id;
};

// Runs as a user inside one of their sign-ins: the session id is in the token, as Supabase puts it there.
const inSession = async <T>(user: string, session: string | null, sql: string, params: unknown[] = []): Promise<{ rows: T[]; error: string | null }> => {
  await asUser(db, user);
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: user, role: 'authenticated', ...(session ? { session_id: session } : {}) })]);
  try {
    return { rows: (await db.query<T>(sql, params)).rows, error: null };
  } catch (error) {
    return { rows: [], error: (error as Error).message };
  }
};

const note = async (user: string, session: string | null, device = PHONE, label = 'Safari on iPhone', place: string | null = 'Miami, United States') => {
  const result = await inSession<{ r: boolean }>(user, session, 'select public.record_coach_sign_in($1, $2, $3) as r', [device, label, place]);
  return result.error ?? result.rows[0].r;
};

const HOUR = 3_600_000;
let since = '';

const overview = async (account = ACCOUNT.a): Promise<Overview> =>
  (await superQuery<{ overview: Overview }>(db, QUERY.replaceAll('{{account}}', account).replaceAll('{{since}}', since)))[0].overview;

beforeAll(async () => {
  // The fixtures' own exports, joins and deletes happen before the watch starts.
  since = (await superQuery<{ t: string }>(db, 'select clock_timestamp()::text as t'))[0].t;
});

describe('who may read the notes', () => {
  it('nobody, through the app', async () => {
    for (const user of [U.ownerA, U.coachA, U.client1, null]) {
      expect((await run(db, user, 'select * from public.coach_sign_ins')).error).toMatch(/permission denied/);
      expect((await run(db, user, 'delete from public.coach_sign_ins')).error).toMatch(/permission denied/);
    }
    expect((await run(db, null, `select public.record_coach_sign_in('${PHONE}', 'x', null)`)).error).toMatch(/permission denied/);
  });

  it('the watchman query only reads', async () => {
    await superQuery(db, 'select 1');
    await db.exec('begin transaction read only');
    await db.query(QUERY.replaceAll('{{account}}', ACCOUNT.a).replaceAll('{{since}}', since));
    await db.exec('rollback');
  });
});

describe('sign-ins', () => {
  it('a device is new the first time and known after that', async () => {
    const first = await openSession(U.ownerA);
    expect(await note(U.ownerA, first)).toBe(true);
    const second = await openSession(U.ownerA);
    expect(await note(U.ownerA, second)).toBe(true);
    const third = await openSession(U.ownerA);
    expect(await note(U.ownerA, third, LAPTOP, 'Chrome on Mac', null)).toBe(true);

    const { sign_ins } = await overview();
    expect(sign_ins.map((s) => [s.device, s.new_device])).toEqual([
      ['Chrome on Mac', true],
      ['Safari on iPhone', false],
      ['Safari on iPhone', true],
    ]);
    expect(sign_ins[0]).toMatchObject({ person: 'Owner A', mine: true, place: null, still_open: true });
    expect(sign_ins[1].place).toBe('Miami, United States');
  });

  it('one sign-in is noted once', async () => {
    const session = await openSession(U.ownerA);
    await note(U.ownerA, session);
    const before = (await overview()).sign_ins.length;
    await note(U.ownerA, session, LAPTOP);
    expect((await overview()).sign_ins).toHaveLength(before);
  });

  it("another coach's device is theirs, not the owner's", async () => {
    const session = await openSession(U.coachA);
    expect(await note(U.coachA, session)).toBe(true);
    expect((await overview()).sign_ins[0]).toMatchObject({ person: 'Coach A', mine: false, new_device: true });
  });

  it('a client sign-in is not noted', async () => {
    const session = await openSession(U.client1);
    expect(await note(U.client1, session)).toBe(false);
    expect(await superQuery(db, 'select 1 from public.coach_sign_ins where user_id = $1', [U.client1])).toHaveLength(0);
  });

  it('refuses a bad device value, and ignores a call with no sign-in behind it', async () => {
    expect(await note(U.ownerA, await openSession(U.ownerA), 'not-a-hash')).toBe('invalid_input');
    expect(await note(U.ownerA, null)).toBe(false);
  });

  it('shows a sign-in that did not come through the app, once it has had time to be noted', async () => {
    await superQuery(db, 'delete from auth.sessions');
    await superQuery(db, `update public.memberships set created_at = now() - interval '30 days'`);
    const started = since;
    since = new Date(Date.now() - 24 * HOUR).toISOString();
    await openSession(U.ownerA, 0);
    expect((await overview()).unknown_sessions).toEqual([]);
    await openSession(U.ownerA, 10);
    await openSession(U.ownerB, 10);
    await openSession(U.client1, 10);
    await openSession(U.ownerA, 3 * 24 * 60);
    expect((await overview()).unknown_sessions).toMatchObject([{ person: 'Owner A', mine: true }]);
    since = started;
  });
});

describe('join codes', () => {
  it("shows who tried a client's code with the wrong email, only to that client's owner", async () => {
    const added = await run<{ id: string }>(db, U.coachA, 'select public.add_client($1, $2, $3, $4, $5) as id', [ACCOUNT.a, 'Someone Else', 'someone.else@example.test', 'EEEE2222', ADULT_BIRTH_DATE]);
    const tryCode = (code: string) => run<{ r: string }>(db, U.newUser, `select public.join_with_code($1, 'Joiner') as r`, [code]);
    expect((await tryCode('EEEE2222')).rows[0].r).toBe('wrong_email');
    expect((await tryCode('EEEE2222')).rows[0].r).toBe('wrong_email');
    expect((await tryCode('ZZZZ9999')).rows[0].r).toBe('invalid');

    const mine = await overview();
    expect(mine.wrong_email).toMatchObject([{ client_id: added.rows[0].id, client: 'Someone Else', email: emailOf(U.newUser), tries: 2 }]);
    expect(mine.wrong_codes.tries).toBe(1);

    const other = await overview(ACCOUNT.b);
    expect(other.wrong_email).toEqual([]);
    expect(JSON.stringify(other)).not.toContain(emailOf(U.newUser));
  });
});

describe('exports, deleted clients and privacy requests', () => {
  it('shows who exported whose data, and says when it was the client', async () => {
    expect((await run(db, U.coachA, 'select public.export_client($1)', [CLIENT.c1])).error).toBeNull();
    expect((await run(db, U.client1, 'select public.export_client($1)', [CLIENT.c1])).error).toBeNull();
    const exports = (await overview()).activity.filter((a) => a.action === 'client_export');
    expect(exports).toMatchObject([
      { person: 'Client One', by_client: true, client: 'Client One', mine: false },
      { person: 'Coach A', by_client: false, client: 'Client One', mine: false },
    ]);
    expect((await overview(ACCOUNT.b)).activity).toEqual([]);
  });

  it('leaves out what happened before the watch started', async () => {
    await superQuery(db, `insert into public.audit_events (account_id, actor_user_id, action, subject_id, created_at) values ($1, $2, 'client_delete', $3, now() - interval '40 days')`, [ACCOUNT.a, U.ownerA, CLIENT.c2]);
    expect((await overview()).activity.filter((a) => a.action === 'client_delete')).toEqual([]);
  });

  it('shows open requests however old, until they are answered', async () => {
    const asked = await run<{ id: string }>(db, U.client1, `select public.create_privacy_request('deletion', 'Please delete me') as id`);
    const id = asked.rows[0].id;
    await superQuery(db, `update public.privacy_requests set created_at = now() - interval '60 days' where id = $1`, [id]);
    expect((await overview()).requests).toMatchObject([{ id, kind: 'deletion', client_id: CLIENT.c1, client: 'Client One', details: 'Please delete me' }]);
    expect((await overview(ACCOUNT.b)).requests).toEqual([]);
    await superQuery(db, `update public.privacy_requests set status = 'declined' where id = $1`, [id]);
    expect((await overview()).requests).toEqual([]);
  });
});
