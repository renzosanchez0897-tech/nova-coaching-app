import { beforeEach, describe, expect, it, vi } from 'vitest';

// The client invite: the coach adds a client with an email, and the client gets the app's link and the join code.

type Mail = { to: string; toName?: string; subject: string; text: string; html: string };

const state = vi.hoisted(() => ({
  rpcs: [] as { fn: string; args: Record<string, unknown> }[],
  rpcError: null as { message: string } | null,
  mails: [] as unknown[],
  mailOk: true,
  mailReady: true,
  rows: {} as Record<string, unknown>,
  filters: [] as unknown[][],
}));

vi.mock('@/lib/session', () => ({
  requireCoach: async () => ({ role: 'coach', userId: 'user-coach', accountId: 'account-1', isOwner: true }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('@/lib/request-origin', () => ({ emailLinkOrigin: async () => 'https://app.example' }));
vi.mock('@/lib/mail', async (original) => ({
  ...(await original<typeof import('@/lib/mail')>()),
  canSendMail: () => state.mailReady,
  sendMail: async (mail: unknown) => {
    state.mails.push(mail);
    return state.mailOk ? { ok: true } : { ok: false, reason: 'send_failed' };
  },
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpcs.push({ fn, args });
      return { error: state.rpcError };
    },
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => {
          state.filters.push([table, column, value]);
          return query;
        },
        maybeSingle: async () => ({ data: state.rows[table] ?? null, error: null }),
      };
      return query;
    },
  }),
}));

import { addClient, emailClientInvite } from '@/app/_actions/clients';

const CLIENT_ID = '3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f';

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries({ name: 'Ana Lopez', birthDate: '1990-05-01', ...values })) data.set(key, value);
  return data;
}

beforeEach(() => {
  state.rpcs = [];
  state.rpcError = null;
  state.mails = [];
  state.mailOk = true;
  state.mailReady = true;
  state.filters = [];
  state.rows = {
    profiles: { display_name: 'Renzo' },
    accounts: { name: 'Peak Gym' },
    clients: { name: 'Ana Lopez', contact_email: 'ana@example.test', status: 'invited' },
  };
});

describe('adding a client with the invite email', () => {
  it('emails the link and the same code the database got', async () => {
    const result = await addClient(null, form({ contactEmail: 'Ana@Example.test', emailInvite: 'on' }));
    const code = state.rpcs[0].args.p_join_code as string;
    expect(result?.code).toBe(code);
    expect(result?.message).toContain('the invite went to ana@example.test');
    expect(state.mails).toHaveLength(1);
    const mail = state.mails[0] as Mail;
    expect(mail).toMatchObject({ to: 'ana@example.test', toName: 'Ana Lopez', subject: 'Renzo invited you to NOVA' });
    expect(mail.text).toContain(`https://app.example/sign-in#join=${code}`);
    expect(mail.text).toContain(`Your join code: ${code}`);
  });

  it('sends nothing when the box is not ticked, or there is no email', async () => {
    await addClient(null, form({ contactEmail: 'ana@example.test' }));
    await addClient(null, form({ contactEmail: '', emailInvite: 'on' }));
    expect(state.rpcs).toHaveLength(2);
    expect(state.mails).toHaveLength(0);
  });

  it('sends nothing when the client is not added, and keeps the box as it was', async () => {
    state.rpcError = { message: 'invalid_input' };
    const result = await addClient(null, form({ contactEmail: 'ana@example.test', emailInvite: 'on' }));
    expect(state.mails).toHaveLength(0);
    expect(result?.values).toMatchObject({ emailInvite: 'on' });
  });

  it('keeps the client and shows the code when the email fails', async () => {
    state.mailOk = false;
    const result = await addClient(null, form({ contactEmail: 'ana@example.test', emailInvite: 'on' }));
    expect(result).toMatchObject({ code: expect.any(String), error: 'The invite email could not be sent.' });
    expect(result?.message).toContain('Ana Lopez is added');
  });
});

describe('sending the invite again', () => {
  it('makes a new code and emails it', async () => {
    const result = await emailClientInvite(CLIENT_ID);
    expect(state.rpcs).toEqual([{ fn: 'issue_join_code', args: { p_client_id: CLIENT_ID, p_join_code: result?.code } }]);
    expect((state.mails[0] as Mail).text).toContain(`#join=${result?.code}`);
    expect(result?.message).toContain('Invite sent to ana@example.test');
  });

  it('reads only a client of the coach’s own account', async () => {
    await emailClientInvite(CLIENT_ID);
    expect(state.filters).toContainEqual(['clients', 'account_id', 'account-1']);
  });

  it('leaves the old code alone when no email can go out', async () => {
    state.mailReady = false;
    expect(await emailClientInvite(CLIENT_ID)).toEqual({ error: 'Email sending is not set up yet, so no invite went out.' });

    state.mailReady = true;
    state.rows.clients = { name: 'Ana', contact_email: null, status: 'invited' };
    expect(await emailClientInvite(CLIENT_ID)).toEqual({ error: 'Save an email for this client first.' });

    state.rows.clients = { name: 'Ana', contact_email: 'ana@example.test', status: 'active' };
    expect(await emailClientInvite(CLIENT_ID)).toEqual({ error: 'Only a client who has not joined yet can get an invite.' });

    state.rows.clients = null;
    expect(await emailClientInvite(CLIENT_ID)).toHaveProperty('error');
    expect(state.rpcs).toHaveLength(0);
    expect(state.mails).toHaveLength(0);
  });

  it('shows the new code when the email fails, because the old one is gone', async () => {
    state.mailOk = false;
    const result = await emailClientInvite(CLIENT_ID);
    expect(result).toMatchObject({ code: state.rpcs[0].args.p_join_code, error: 'The invite email could not be sent.' });
    expect(result?.message).toContain('new join code');
  });
});
