import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, U, seed } from './fixtures';

// Automations and the Stripe connection (20261210100000_automations_stripe.sql). A coach of the account reads, adds and
// deletes its automations, and new ones are saved paused. A coach of another account and a client see none of them.
// The Stripe connection is readable by the account's coach. Only the server writes it, so a coach cannot insert or change
// it from the browser, and a connected row must name a Stripe account.

let db: PGlite;

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
});

afterAll(async () => {
  await db?.close();
});

function addAutomation(
  user: string,
  overrides: { name?: string; trigger?: string; action?: string; enabled?: boolean; by?: string; account?: string } = {},
) {
  return run<{ id: string }>(
    db,
    user,
    `insert into public.automations (account_id, name, trigger_kind, action_kind, enabled, created_by)
     values ($1, $2, $3, $4, $5, $6) returning id`,
    [
      overrides.account ?? ACCOUNT.a,
      overrides.name ?? 'Welcome note',
      overrides.trigger ?? 'client_joined',
      overrides.action ?? 'draft_message',
      overrides.enabled ?? false,
      overrides.by ?? user,
    ],
  );
}

describe('a coach adds an automation', () => {
  it('a coach of the account saves a paused automation', async () => {
    const added = await addAutomation(U.coachA);
    expect(added.error).toBeNull();
    expect(added.rows).toHaveLength(1);
  });

  it('an automation cannot be saved as on (denied)', async () => {
    const added = await addAutomation(U.coachA, { name: 'On at once', enabled: true });
    expect(added.error).not.toBeNull();
  });

  it('the creator must be the signed-in coach (denied)', async () => {
    const added = await addAutomation(U.coachA, { name: 'Spoofed creator', by: U.coachARemoved });
    expect(added.error).not.toBeNull();
  });

  it('an unknown trigger is refused (denied)', async () => {
    const added = await addAutomation(U.coachA, { name: 'Unknown trigger', trigger: 'client_birthday' });
    expect(added.error).not.toBeNull();
  });

  it('an unknown action is refused (denied)', async () => {
    const added = await addAutomation(U.coachA, { name: 'Unknown action', action: 'send_message' });
    expect(added.error).not.toBeNull();
  });

  it('a name over 80 characters is refused (denied)', async () => {
    const added = await addAutomation(U.coachA, { name: 'x'.repeat(81) });
    expect(added.error).not.toBeNull();
  });

  it('a coach of another account cannot add to this one (denied)', async () => {
    const added = await addAutomation(U.coachB, { name: 'Intrude', account: ACCOUNT.a });
    expect(added.error).not.toBeNull();
  });

  it('a client cannot add an automation (denied)', async () => {
    const added = await addAutomation(U.client1, { name: 'Client made', by: U.client1 });
    expect(added.error).not.toBeNull();
  });
});

describe('who can read and change automations', () => {
  it('the coach of the account sees its automation', async () => {
    const seen = await run<{ name: string }>(db, U.coachA, 'select name from public.automations');
    expect(seen.error).toBeNull();
    expect(seen.rows.map((row) => row.name)).toEqual(['Welcome note']);
  });

  it('a coach of another account sees none of them', async () => {
    const seen = await run(db, U.coachB, 'select id from public.automations');
    expect(seen.rows).toHaveLength(0);
  });

  it('a client sees none of them', async () => {
    const seen = await run(db, U.client1, 'select id from public.automations');
    expect(seen.rows).toHaveLength(0);
  });

  it('a coach cannot change an automation, even her own (denied)', async () => {
    const changed = await run(db, U.coachA, `update public.automations set enabled = true where name = 'Welcome note'`);
    expect(changed.error).not.toBeNull();
    const [row] = await superQuery<{ enabled: boolean }>(db, `select enabled from public.automations where name = 'Welcome note'`);
    expect(row.enabled).toBe(false);
  });

  it('a coach of another account cannot delete it (silently filtered)', async () => {
    const deleted = await run<{ id: string }>(db, U.coachB, `delete from public.automations where name = 'Welcome note' returning id`);
    expect(deleted.rows).toHaveLength(0);
    const [count] = await superQuery<{ n: number }>(db, `select count(*)::int as n from public.automations where name = 'Welcome note'`);
    expect(count.n).toBe(1);
  });

  it('the coach deletes her own automation', async () => {
    const deleted = await run<{ id: string }>(db, U.coachA, `delete from public.automations where name = 'Welcome note' returning id`);
    expect(deleted.error).toBeNull();
    expect(deleted.rows).toHaveLength(1);
  });
});

describe('the Stripe connection', () => {
  it('a coach reads no connection before Stripe is connected', async () => {
    const seen = await run(db, U.coachA, 'select status from public.stripe_connections');
    expect(seen.error).toBeNull();
    expect(seen.rows).toHaveLength(0);
  });

  it('a coach cannot write the connection from the browser (denied)', async () => {
    const added = await run(
      db,
      U.coachA,
      `insert into public.stripe_connections (account_id, status) values ($1, 'pending') returning account_id`,
      [ACCOUNT.a],
    );
    expect(added.error).not.toBeNull();
  });

  it('a connected row must name a Stripe account (denied)', async () => {
    await expect(
      superQuery(db, `insert into public.stripe_connections (account_id, status) values ($1, 'connected')`, [ACCOUNT.b]),
    ).rejects.toThrow();
  });

  it('the server records a connection for the account', async () => {
    await superQuery(
      db,
      `insert into public.stripe_connections (account_id, stripe_account_id, mode, status, connected_by, connected_at)
       values ($1, 'acct_test_fixture_a', 'test', 'connected', $2, now())`,
      [ACCOUNT.a, U.ownerA],
    );
    const seen = await run<{ status: string }>(db, U.coachA, 'select status from public.stripe_connections');
    expect(seen.rows.map((row) => row.status)).toEqual(['connected']);
  });

  it('a coach of another account does not see it', async () => {
    const seen = await run(db, U.coachB, 'select status from public.stripe_connections');
    expect(seen.rows).toHaveLength(0);
  });

  it('a client does not see it', async () => {
    const seen = await run(db, U.client1, 'select status from public.stripe_connections');
    expect(seen.rows).toHaveLength(0);
  });

  it('a coach still cannot change the connection once it exists (denied)', async () => {
    const changed = await run(db, U.coachA, `update public.stripe_connections set mode = 'live' where account_id = $1`, [ACCOUNT.a]);
    expect(changed.error).not.toBeNull();
    const [row] = await superQuery<{ mode: string }>(db, `select mode from public.stripe_connections where account_id = $1`, [ACCOUNT.a]);
    expect(row.mode).toBe('test');
  });
});
