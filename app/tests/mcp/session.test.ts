import { describe, expect, it } from 'vitest';
import { REMOTE_REFUSAL, openSession, type SessionConfig } from '../../mcp/session';
import { fakeClient, type FakeClient, type FakeOptions } from './fake-supabase';

const LOCAL = 'http://127.0.0.1:54321';
const REMOTE = 'https://project.example.supabase.co';
const PASSWORD = 'a-test-password-not-real';

const config = (overrides: Partial<SessionConfig> = {}): SessionConfig => ({
  url: LOCAL,
  anonKey: 'anon-key-test',
  email: 'coach@example.test',
  password: PASSWORD,
  allowRemote: false,
  ...overrides,
});

// Records each client it makes, so a test can see whether the database was reached at all.
function recordingMaker(options: FakeOptions = {}) {
  const made: FakeClient[] = [];
  const makeClient = (url: string, anonKey: string) => {
    expect(url).toBeTruthy();
    expect(anonKey).toBeTruthy();
    // The coach's membership, so the session can open.
    const client = fakeClient({ ...options, tables: { memberships: [{ user_id: 'user-1', account_id: 'account-1', role: 'owner', status: 'active' }], ...options.tables } });
    made.push(client);
    return client;
  };
  return { made, makeClient };
}

describe('openSession: configuration and the local-only rule', () => {
  it('refuses when the Supabase URL or the anon key is missing, and names the setting but not its value', async () => {
    const { made, makeClient } = recordingMaker();
    const missingUrl = await openSession(config({ url: '' }), makeClient)();
    expect(missingUrl).toEqual({ ok: false, message: expect.stringContaining('NEXT_PUBLIC_SUPABASE_URL') });
    const missingKey = await openSession(config({ anonKey: '' }), makeClient)();
    expect(missingKey).toEqual({ ok: false, message: expect.stringContaining('NEXT_PUBLIC_SUPABASE_ANON_KEY') });
    expect(made).toHaveLength(0);
  });

  it('refuses when the coach email or password is missing', async () => {
    const { made, makeClient } = recordingMaker();
    expect(await openSession(config({ email: '' }), makeClient)()).toEqual({ ok: false, message: expect.stringContaining('MCP_COACH_EMAIL') });
    expect(await openSession(config({ password: '' }), makeClient)()).toEqual({
      ok: false,
      message: expect.stringContaining('MCP_COACH_PASSWORD'),
    });
    expect(made).toHaveLength(0);
  });

  it('refuses a remote database unless MCP_ALLOW_REMOTE is set, and never reaches it', async () => {
    const { made, makeClient } = recordingMaker();
    expect(await openSession(config({ url: REMOTE }), makeClient)()).toEqual({ ok: false, message: REMOTE_REFUSAL });
    expect(made).toHaveLength(0);
  });

  it('opens a remote database only when the server config allows it', async () => {
    const { made, makeClient } = recordingMaker();
    const opened = await openSession(config({ url: REMOTE, allowRemote: true }), makeClient)();
    expect(opened.ok).toBe(true);
    expect(made).toHaveLength(1);
  });
});

describe('openSession: sign-in', () => {
  it('signs the coach in with the configured email and password', async () => {
    const { made, makeClient } = recordingMaker();
    await openSession(config(), makeClient)();
    expect(made[0].signInCalls).toEqual([{ email: 'coach@example.test', password: PASSWORD }]);
  });

  it('reports a failed sign-in without the password or the server message', async () => {
    const { makeClient } = recordingMaker({ signIn: 'fail' });
    const opened = await openSession(config(), makeClient)();
    expect(opened).toEqual({
      ok: false,
      message: 'Sign-in failed. Check MCP_COACH_EMAIL and MCP_COACH_PASSWORD in the MCP config. Nothing was run.',
    });
    expect(JSON.stringify(opened)).not.toContain(PASSWORD);
  });

  it('signs in once, keeps the session, and tries again after a failure', async () => {
    const { made, makeClient } = recordingMaker({ signIn: 'fail' });
    const open = openSession(config(), makeClient);
    expect((await open()).ok).toBe(false);
    expect((await open()).ok).toBe(false);
    expect(made).toHaveLength(2);

    const { made: okMade, makeClient: okMaker } = recordingMaker();
    const openOk = openSession(config(), okMaker);
    const first = await openOk();
    const second = await openOk();
    expect(okMade).toHaveLength(1);
    if (!first.ok || !second.ok) throw new Error('expected a session');
    expect(second.session).toBe(first.session);
  });
});

describe('the session it opens', () => {
  it('reads the clients through the coach session', async () => {
    const { makeClient } = recordingMaker({
      tables: { clients: [{ id: 'c1', name: 'Fixture One', status: 'active', phase: null, checkin_day: null, checkin_every_weeks: null, joined_at: null }] },
    });
    const opened = await openSession(config(), makeClient)();
    if (!opened.ok) throw new Error('expected a session');
    expect(await opened.session.reads.listClients()).toEqual([
      { id: 'c1', name: 'Fixture One', status: 'active', phase: null, checkin_day: null, checkin_every_weeks: null, joined_at: null },
    ]);
  });
});
