import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { ADULT_BIRTH_DATE, ACCOUNT, U, emailOf, seed } from './fixtures';
import { createDatabaseWithLatest, run, superQuery } from './harness';

// A join code only works with the email the coach saved for that client. Without this, any valid code worked with any
// email, and one client's sign-in opened another client's profile.

let db: PGlite;

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
});

afterAll(async () => {
  await db?.close();
});

const invite = async (name: string, email: string | null, code: string): Promise<string> => {
  const added = await run<{ id: string }>(db, U.coachA, 'select public.add_client($1, $2, $3, $4, $5) as id', [ACCOUNT.a, name, email, code, ADULT_BIRTH_DATE]);
  if (added.error) throw new Error(added.error);
  return added.rows[0].id;
};

const join = async (user: string, code: string) => {
  const result = await run<{ r: string }>(db, user, `select public.join_with_code($1, 'Joiner') as r`, [code]);
  return result.error ?? result.rows[0]?.r;
};

const clientRow = async (id: string) =>
  (await superQuery<{ status: string; user_id: string | null; used: boolean }>(db, 'select status, user_id, join_code_used_at is not null as used from public.clients where id = $1', [id]))[0];

describe('a join code and the client email', () => {
  it('refuses a code that belongs to a different email, and leaves that client as it was', async () => {
    const id = await invite('Someone Else', 'someone.else@example.test', 'EEEE2222');
    expect(await join(U.newUser, 'EEEE2222')).toBe('wrong_email');
    expect(await clientRow(id)).toEqual({ status: 'invited', user_id: null, used: false });
    // The person sees nothing of that client.
    expect((await run(db, U.newUser, 'select id from public.clients')).rows).toHaveLength(0);
  });

  it('the code still works afterwards for the right email', async () => {
    const id = await invite('Right Person', emailOf(U.newUser3), 'FFFF2222');
    expect(await join(U.newUser2, 'FFFF2222')).toBe('wrong_email');
    expect(await join(U.newUser3, 'FFFF2222')).toBe('ok');
    expect(await clientRow(id)).toEqual({ status: 'active', user_id: U.newUser3, used: true });
  });

  it('capital letters and spaces around the saved email do not matter', async () => {
    await invite('Capital Letters', `  ${emailOf(U.newUser4).toUpperCase()} `, 'GGGG2222');
    expect(await join(U.newUser4, 'GGGG2222')).toBe('ok');
  });

  it('a client with no saved email can still join with the code alone', async () => {
    await invite('No Email', null, 'HHHH2222');
    expect(await join(U.newUser5, 'HHHH2222')).toBe('ok');
  });

  it('works once the coach corrects a mistyped email', async () => {
    const id = await invite('Mistyped', 'mistpyed@example.test', 'JJJJ2222');
    expect(await join(U.expiredJoiner, 'JJJJ2222')).toBe('wrong_email');
    const fixed = await run(db, U.coachA, 'select public.update_client_profile($1, $2, $3)', [id, 'Mistyped', emailOf(U.expiredJoiner)]);
    expect(fixed.error).toBeNull();
    expect(await join(U.expiredJoiner, 'JJJJ2222')).toBe('ok');
  });

  it('counts as a failed try, so codes cannot be guessed this way', async () => {
    await invite('Guess Target', 'target@example.test', 'KKKK2222');
    for (let i = 0; i < 10; i += 1) expect(await join(U.rateLimited, 'KKKK2222')).toBe('wrong_email');
    expect(await join(U.rateLimited, 'KKKK2222')).toBe('rate_limited');
  });

  it('a wrong code is still just invalid', async () => {
    expect(await join(U.regenerate, 'ZZZZ9999')).toBe('invalid');
  });
});
