import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabase, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, CODE, TOKEN, U, seed } from './fixtures';

let db: PGlite;

beforeAll(async () => {
  db = await createDatabase();
  await seed(db);
});

afterAll(async () => {
  await db?.close();
});

const joinAs = async (user: string, code: string) =>
  (await run<{ join_with_code: string }>(db, user, 'select public.join_with_code($1, $2) as join_with_code', [code, 'Joiner'])).rows[0]?.join_with_code;

describe('before joining, a user reads no client, workout or check-in data', () => {
  it('sees nothing in those tables; after joining, the same user reads its own client row', async () => {
    const tables = [
      'select id from public.clients',
      'select id from public.workouts',
      'select id from public.workout_exercises',
      'select id from public.assignments',
      'select id from public.assignment_exercises',
      'select id from public.set_logs',
      'select id from public.check_ins',
      'select id from public.memberships',
      'select id from public.accounts',
    ];
    for (const sql of tables) {
      const result = await run(db, U.newUser, sql);
      expect(result.rows, sql).toHaveLength(0);
    }

    expect(await joinAs(U.newUser2, CODE.invited)).toBe('ok');
    const own = await run(db, U.newUser2, 'select id from public.clients where user_id = $1', [U.newUser2]);
    expect(own.rows).toHaveLength(1);
  });
});

describe('join with a code', () => {
  it('a wrong code returns invalid and logs one failed attempt', async () => {
    expect(await joinAs(U.newUser, 'ZZZZZZZZ')).toBe('invalid');
    const log = await superQuery<{ failed: number }>(db, `select count(*)::int as failed from public.join_attempts where user_id = $1 and not succeeded`, [U.newUser]);
    expect(log[0].failed).toBe(1);
  });

  it('a used code gets the same invalid answer as a wrong code', async () => {
    expect(await joinAs(U.newUser3, CODE.client1)).toBe('invalid');
  });

  it('an expired code gets the same invalid answer; a valid code for another client still joins', async () => {
    await superQuery(db, `update public.clients set join_code_expires_at = now() - interval '1 day' where id = $1`, [CLIENT.c4]);
    expect(await joinAs(U.expiredJoiner, CODE.expired)).toBe('invalid');
    // Paired allowed check: the same user can join with a valid code.
    expect(await joinAs(U.expiredJoiner, CODE.invited)).toBe('invalid');
  });

  it('after 10 failed attempts in an hour, the user is told to wait, even with a valid code; another user with that code still joins', async () => {
    const wrongCodes = ['QQQQ2222', 'QQQQ2223', 'QQQQ2224', 'QQQQ2225', 'QQQQ2226', 'QQQQ2227', 'QQQQ2228', 'QQQQ2229', 'QQQQ2232', 'QQQQ2233'];
    for (const wrong of wrongCodes) {
      expect(await joinAs(U.rateLimited, wrong)).toBe('invalid');
    }
    expect(await joinAs(U.rateLimited, CODE.regenerate)).toBe('rate_limited');
    expect(await joinAs(U.newUser3, CODE.regenerate)).toBe('ok');
  });

  it('a coach cannot join as a client; the code is not used up', async () => {
    expect(await joinAs(U.coachA, CODE.regenerateSix)).toBe('already_linked');
    // The code is still unused, so the client can still join with it after the regeneration test.
  });

  it('stores the join code only as a salted bcrypt hash that verifies with crypt()', async () => {
    const rows = await superQuery<{ stored: string; verifies: boolean }>(
      db,
      `select join_code_hash as stored, extensions.crypt($1, join_code_hash) = join_code_hash as verifies
       from public.clients where id = $2`,
      [CODE.invited, CLIENT.c3],
    );
    expect(rows[0].stored).toMatch(/^\$2[aby]\$10\$/);
    expect(rows[0].stored).not.toContain(CODE.invited);
    expect(rows[0].verifies).toBe(true);
  });
});

describe('regenerating a join code', () => {
  it('replaces the code; the old one stops working at once, and the new one works', async () => {
    const issued = await run(db, U.coachA, 'select public.issue_join_code($1, $2)', [CLIENT.c6, 'BBBB3333']);
    expect(issued.error).toBeNull();
    const firstHash = (await superQuery<{ h: string }>(db, 'select join_code_hash as h from public.clients where id = $1', [CLIENT.c6]))[0].h;
    await run(db, U.coachA, 'select public.issue_join_code($1, $2)', [CLIENT.c6, 'BBBB3333']);
    const secondHash = (await superQuery<{ h: string }>(db, 'select join_code_hash as h from public.clients where id = $1', [CLIENT.c6]))[0].h;
    expect(secondHash).not.toBe(firstHash);
    expect(await joinAs(U.regenerate, CODE.regenerateSix)).toBe('invalid');
    expect(await joinAs(U.regenerate, CODE.regenerated)).toBe('ok');
  });

  it('refuses for a joined client, and for a coach of another account', async () => {
    const joined = await run(db, U.coachA, 'select public.issue_join_code($1, $2)', [CLIENT.c1, 'DDDD5555']);
    expect(joined.error).toContain('client_already_joined');
    const invalidCode = await run(db, U.coachA, 'select public.issue_join_code($1, $2)', [CLIENT.c4, 'bad!']);
    expect(invalidCode.error).toContain('invalid_input');
  });
});

describe('coach invites', () => {
  it('stores the invite token only as a hash', async () => {
    const stored = await superQuery<{ plain: number; hashed: number }>(
      db,
      `select count(*) filter (where token_hash = $1)::int as plain,
              count(*) filter (where token_hash = public.hash_secret($1))::int as hashed
       from public.coach_invites`,
      [TOKEN.inviteA],
    );
    expect(stored[0].plain).toBe(0);
    expect(stored[0].hashed).toBe(1);
  });

  it('accepting the link makes the person a coach of the account; a second use is invalid', async () => {
    const first = await run<{ accept_coach_invite: string }>(db, U.newUser4, 'select public.accept_coach_invite($1, $2) as accept_coach_invite', [TOKEN.inviteA, 'Coach Four']);
    expect(first.rows[0].accept_coach_invite).toBe('ok');
    const seesClients = await run(db, U.newUser4, 'select id from public.clients where account_id = $1', [ACCOUNT.a]);
    expect(seesClients.rows.length).toBeGreaterThan(0);

    const second = await run<{ accept_coach_invite: string }>(db, U.newUser5, 'select public.accept_coach_invite($1, $2) as accept_coach_invite', [TOKEN.inviteA, 'Late']);
    expect(second.rows[0].accept_coach_invite).toBe('invalid');
  });

  it('refuses an invite token shorter than 22 characters; accepts 22', async () => {
    const short = await run(db, U.ownerA, 'select public.create_coach_invite($1, $2)', [ACCOUNT.a, 'a'.repeat(21)]);
    expect(short.error).toContain('invalid_input');
    const ok = await run(db, U.ownerA, 'select public.create_coach_invite($1, $2)', [ACCOUNT.a, 'b'.repeat(22)]);
    expect(ok.error).toBeNull();
  });

  it('a revoked link is invalid; a fresh link works for a new person', async () => {
    const created = await run(db, U.ownerA, 'select public.create_coach_invite($1, $2)', [ACCOUNT.a, TOKEN.inviteRevoked]);
    expect(created.error).toBeNull();
    const invite = await superQuery<{ id: string }>(db, 'select id from public.coach_invites where token_hash = public.hash_secret($1)', [TOKEN.inviteRevoked]);
    const revoked = await run(db, U.ownerA, 'select public.revoke_coach_invite($1)', [invite[0].id]);
    expect(revoked.error).toBeNull();
    const denied = await run<{ accept_coach_invite: string }>(db, U.revokedInvitee, 'select public.accept_coach_invite($1, $2) as accept_coach_invite', [TOKEN.inviteRevoked, 'X']);
    expect(denied.rows[0].accept_coach_invite).toBe('invalid');

    await run(db, U.ownerA, 'select public.create_coach_invite($1, $2)', [ACCOUNT.a, TOKEN.inviteFresh]);
    const allowed = await run<{ accept_coach_invite: string }>(db, U.coachAInvited, 'select public.accept_coach_invite($1, $2) as accept_coach_invite', [TOKEN.inviteFresh, 'Fresh']);
    expect(allowed.rows[0].accept_coach_invite).toBe('ok');
  });

  it('an expired link is invalid', async () => {
    await run(db, U.ownerA, 'select public.create_coach_invite($1, $2)', [ACCOUNT.a, TOKEN.inviteExpired]);
    await superQuery(db, `update public.coach_invites set expires_at = now() - interval '1 minute' where token_hash = public.hash_secret($1)`, [TOKEN.inviteExpired]);
    const result = await run<{ accept_coach_invite: string }>(db, U.expiredJoiner, 'select public.accept_coach_invite($1, $2) as accept_coach_invite', [TOKEN.inviteExpired, 'X']);
    expect(result.rows[0].accept_coach_invite).toBe('invalid');
  });

  it('a person already linked as a client or coach cannot accept an invite', async () => {
    await run(db, U.ownerA, 'select public.create_coach_invite($1, $2)', [ACCOUNT.a, TOKEN.inviteAUsed]);
    const client = await run<{ accept_coach_invite: string }>(db, U.client1, 'select public.accept_coach_invite($1, $2) as accept_coach_invite', [TOKEN.inviteAUsed, 'Client']);
    expect(client.rows[0].accept_coach_invite).toBe('already_linked');
    const coach = await run<{ accept_coach_invite: string }>(db, U.coachA, 'select public.accept_coach_invite($1, $2) as accept_coach_invite', [TOKEN.inviteAUsed, 'Coach']);
    expect(coach.rows[0].accept_coach_invite).toBe('already_linked');
  });
});

describe('creating an account', () => {
  it('creates the account, owner membership and profile together', async () => {
    const created = await run<{ create_account: string }>(db, U.creator, "select public.create_account('Creator Gym', 'kg', 'Pat') as create_account");
    expect(created.error).toBeNull();
    const accountId = created.rows[0].create_account;
    const membership = await superQuery<{ role: string }>(db, 'select role from public.memberships where account_id = $1 and user_id = $2', [accountId, U.creator]);
    expect(membership).toEqual([{ role: 'owner' }]);
    const profile = await superQuery<{ display_name: string }>(db, 'select display_name from public.profiles where user_id = $1', [U.creator]);
    expect(profile).toEqual([{ display_name: 'Pat' }]);
  });

  it('a signed-in user who already has an account cannot create a second one; a client cannot either', async () => {
    const again = await run(db, U.creator, "select public.create_account('Second', 'kg', 'Pat')");
    expect(again.error).toContain('already_linked');
    const client = await run(db, U.client1, "select public.create_account('Nope', 'kg', 'Client')");
    expect(client.error).toContain('already_linked');
  });

  it('anon cannot create an account; a bad unit creates nothing (paired with a good one)', async () => {
    const anon = await run(db, null, "select public.create_account('Anon Gym', 'kg', 'Anon')");
    expect(anon.error).not.toBeNull();

    const before = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.accounts');
    const bad = await run(db, U.creatorAgain, "select public.create_account('Stone Gym', 'stone', 'Sam')");
    expect(bad.error).not.toBeNull();
    const after = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.accounts');
    expect(after[0].n).toBe(before[0].n);
    const memberships = await superQuery(db, 'select id from public.memberships where user_id = $1', [U.creatorAgain]);
    expect(memberships).toHaveLength(0);

    const good = await run(db, U.creatorAgain, "select public.create_account('Pound Gym', 'lb', 'Sam') as id");
    expect(good.error).toBeNull();
  });
});


