import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, U, emailOf, seed } from './fixtures';

// Add coach by email (20261215100000): the owner invites one email; only that email can join, once, within 7 days.
let db: PGlite;

const T = {
  main: 'email-invite-token-main-0001',
  wrong: 'email-invite-token-wrong-0001',
  resendOld: 'email-invite-token-resend-0001',
  resendNew: 'email-invite-token-resend-0002',
  cancel: 'email-invite-token-cancel-0001',
  expired: 'email-invite-token-expired-001',
};

type Preview = { status: string; email: string | null; invited_name: string | null; account_name: string | null; invited_by: string | null };

async function invite(owner: string, account: string, token: string, email: string, name: string) {
  return run<{ id: string }>(db, owner, 'select public.create_coach_invite($1, $2, $3, $4) as id', [account, token, email, name]);
}
async function preview(token: string): Promise<Preview> {
  const result = await run<Preview>(db, null, 'select * from public.coach_invite_preview($1)', [token]);
  if (result.error) throw new Error(result.error);
  return result.rows[0];
}
async function accept(user: string, token: string, name = 'New Coach'): Promise<string> {
  const result = await run<{ r: string }>(db, user, 'select public.accept_coach_invite($1, $2) as r', [token, name]);
  if (result.error) throw new Error(result.error);
  return result.rows[0].r;
}
async function audit(action: string): Promise<number> {
  const rows = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.audit_events where action = $1', [action]);
  return rows[0].n;
}

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
});

afterAll(async () => {
  await db.close();
});

describe('the owner adds a coach by email', () => {
  it('saves the email in lower case with the name, hashes the token, and writes an audit row', async () => {
    const created = await invite(U.ownerA, ACCOUNT.a, T.main, `  ${emailOf(U.newUser).toUpperCase()} `, 'Nina New');
    expect(created.error).toBeNull();
    const rows = await superQuery<{ email: string; invited_name: string; plain: boolean }>(
      db,
      'select email, invited_name, token_hash = $2 as plain from public.coach_invites where id = $1',
      [created.rows[0].id, T.main],
    );
    expect(rows).toEqual([{ email: emailOf(U.newUser), invited_name: 'Nina New', plain: false }]);
    expect(await audit('coach_invite_sent')).toBeGreaterThan(0);
  });

  it('refuses a coach who is not the owner, and the owner of another account', async () => {
    expect((await invite(U.coachA, ACCOUNT.a, 'email-invite-token-coach-0001', 'x@example.test', 'X')).error).toContain('not_allowed');
    expect((await invite(U.ownerB, ACCOUNT.a, 'email-invite-token-other-0001', 'x@example.test', 'X')).error).toContain('not_allowed');
  });

  it('refuses a bad email, an empty name, and someone already coaching in the account', async () => {
    expect((await invite(U.ownerA, ACCOUNT.a, 'email-invite-token-bad-00001', 'not-an-email', 'X')).error).toContain('invalid_email');
    expect((await invite(U.ownerA, ACCOUNT.a, 'email-invite-token-bad-00002', 'ok@example.test', '  ')).error).toContain('invalid_name');
    expect((await invite(U.ownerA, ACCOUNT.a, 'email-invite-token-bad-00003', emailOf(U.coachA), 'Coach A')).error).toContain('already_member');
  });

  it('allows 10 invites a day per account; the 11th is refused', async () => {
    for (let index = 0; index < 10; index += 1) {
      const result = await invite(U.ownerB, ACCOUNT.b, `email-invite-token-limit-${String(index).padStart(4, '0')}`, `limit${index}@example.test`, 'Limit');
      expect(result.error).toBeNull();
    }
    const eleventh = await invite(U.ownerB, ACCOUNT.b, 'email-invite-token-limit-0010', 'limit10@example.test', 'Limit');
    expect(eleventh.error).toContain('rate_limited');
  });
});

describe('the invite page preview', () => {
  it('shows a working invite with its email, name, account and sender to anyone holding the link', async () => {
    const shown = await preview(T.main);
    expect(shown).toMatchObject({ status: 'valid', email: emailOf(U.newUser), invited_name: 'Nina New', account_name: 'Account A' });
  });

  it('says invalid for an unknown or malformed token, without details', async () => {
    expect(await preview('email-invite-token-unknown-01')).toEqual({ status: 'invalid', email: null, invited_name: null, account_name: null, invited_by: null });
    expect((await preview('short')).status).toBe('invalid');
  });
});

describe('joining with the invite', () => {
  it('refuses a signed-in person with another email, and the invite keeps working', async () => {
    await invite(U.ownerA, ACCOUNT.a, T.wrong, emailOf(U.newUser2), 'Right Person');
    expect(await accept(U.newUser3, T.wrong)).toBe('wrong_email');
    expect(await superQuery(db, 'select id from public.memberships where user_id = $1', [U.newUser3])).toHaveLength(0);
    expect((await preview(T.wrong)).status).toBe('valid');
    expect(await accept(U.newUser2, T.wrong)).toBe('ok');
  });

  it('lets the invited email join once: a coach of the account, with a profile and an audit row', async () => {
    expect(await accept(U.newUser, T.main, 'Nina')).toBe('ok');
    const membership = await superQuery<{ role: string; status: string }>(db, 'select role, status from public.memberships where user_id = $1 and account_id = $2', [U.newUser, ACCOUNT.a]);
    expect(membership).toEqual([{ role: 'coach', status: 'active' }]);
    const profile = await superQuery<{ display_name: string }>(db, 'select display_name from public.profiles where user_id = $1', [U.newUser]);
    expect(profile).toEqual([{ display_name: 'Nina' }]);
    expect(await audit('coach_joined')).toBeGreaterThan(0);
    expect((await preview(T.main)).status).toBe('used');
    expect((await preview(T.main)).email).toBeNull();
    expect(await accept(U.newUser, T.main)).toBe('already_linked');
  });

  it('Resend: a new invite for the same email cancels the older link', async () => {
    await invite(U.ownerA, ACCOUNT.a, T.resendOld, emailOf(U.newUser5), 'Five');
    await invite(U.ownerA, ACCOUNT.a, T.resendNew, emailOf(U.newUser5), 'Five');
    expect((await preview(T.resendOld)).status).toBe('cancelled');
    expect(await accept(U.newUser5, T.resendOld)).toBe('invalid');
    expect(await accept(U.newUser5, T.resendNew)).toBe('ok');
  });

  it('a cancelled or expired invite does not work', async () => {
    const created = await invite(U.ownerA, ACCOUNT.a, T.cancel, emailOf(U.creator), 'Cancelled');
    const denied = await run(db, U.coachA, 'select public.revoke_coach_invite($1)', [created.rows[0].id]);
    expect(denied.error).toContain('not_found');
    const before = await audit('coach_invite_cancelled');
    expect((await run(db, U.ownerA, 'select public.revoke_coach_invite($1)', [created.rows[0].id])).error).toBeNull();
    expect(await audit('coach_invite_cancelled')).toBe(before + 1);
    expect(await accept(U.creator, T.cancel)).toBe('invalid');

    await invite(U.ownerA, ACCOUNT.a, T.expired, emailOf(U.creatorAgain), 'Expired');
    await superQuery(db, "update public.coach_invites set expires_at = now() - interval '1 minute' where token_hash = public.hash_secret($1)", [T.expired]);
    expect((await preview(T.expired)).status).toBe('expired');
    expect(await accept(U.creatorAgain, T.expired)).toBe('invalid');
  });

  it('an old link made without an email does not work', async () => {
    await superQuery(
      db,
      "insert into public.coach_invites (account_id, token_hash, created_by, expires_at) values ($1, public.hash_secret('email-invite-token-legacy-01'), $2, now() + interval '1 day')",
      [ACCOUNT.a, U.ownerA],
    );
    expect((await preview('email-invite-token-legacy-01')).status).toBe('invalid');
    expect(await accept(U.regenerate, 'email-invite-token-legacy-01')).toBe('invalid');
  });
});

describe('removing a coach', () => {
  it('writes an audit row with the removed coach', async () => {
    const membership = await superQuery<{ id: string }>(db, 'select id from public.memberships where user_id = $1 and account_id = $2', [U.newUser, ACCOUNT.a]);
    expect((await run(db, U.ownerA, 'select public.remove_coach($1)', [membership[0].id])).error).toBeNull();
    const rows = await superQuery<{ n: number }>(db, "select count(*)::int as n from public.audit_events where action = 'coach_removed' and subject_id = $1", [U.newUser]);
    expect(rows[0].n).toBe(1);
  });
});

describe('coach sign-up is closed', () => {
  it('no signed-in user and no visitor can create a coaching account; nothing is created', async () => {
    const before = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.accounts');
    for (const user of [U.rateLimited, U.client1, U.coachA, null]) {
      const result = await run(db, user, "select public.create_account('New Gym', 'kg', 'Pat')");
      expect(result.error).not.toBeNull();
    }
    const after = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.accounts');
    expect(after[0].n).toBe(before[0].n);
  });
});
