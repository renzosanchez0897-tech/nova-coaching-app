import { afterEach, describe, expect, it, vi } from 'vitest';

const sendMailMock = vi.fn();
const closeMock = vi.fn();
const createTransportMock = vi.fn((options: unknown) => {
  void options;
  return { sendMail: sendMailMock, close: closeMock };
});
vi.mock('nodemailer', () => ({ default: { createTransport: (options: unknown) => createTransportMock(options) } }));

import { canSendMail, clientInviteEmail, coachInviteEmail, escapeHtml, parseFrom, sendMail, smtpSettings, testMailboxUrl } from '@/lib/mail';
import { isInviteEmail, toInvitePreview } from '@/lib/invite';

const SMTP = { SMTP_HOST: 'smtp.example.test', SMTP_PORT: '587', SMTP_USER: 'login', SMTP_PASS: 'secret', MAIL_FROM: 'NOVA <coach@example.test>' };
const MESSAGE = { to: 'new@example.test', toName: 'Nina', subject: 'Hi', text: 'Text', html: '<p>Html</p>' };

afterEach(() => {
  vi.restoreAllMocks();
  sendMailMock.mockReset();
  closeMock.mockReset();
  createTransportMock.mockClear();
});

describe('mail settings', () => {
  it('needs host, login, key and sender; the port defaults to 587', () => {
    expect(smtpSettings({ ...SMTP, SMTP_PORT: undefined })).toEqual({ host: 'smtp.example.test', port: 587, user: 'login', pass: 'secret', from: 'NOVA <coach@example.test>' });
    for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM'] as const) {
      expect(smtpSettings({ ...SMTP, [key]: ' ' })).toBeNull();
    }
    expect(smtpSettings({ ...SMTP, SMTP_PORT: 'abc' })).toBeNull();
  });

  it('uses the local test mailbox only outside production', () => {
    expect(testMailboxUrl({ NODE_ENV: 'development' })).toBe('http://127.0.0.1:54324');
    expect(testMailboxUrl({ NODE_ENV: 'test', MAILPIT_URL: 'http://mail.local:8025/' })).toBe('http://mail.local:8025');
    expect(testMailboxUrl({ NODE_ENV: 'production' })).toBeNull();
  });

  it('says whether an email can go out', () => {
    expect(canSendMail({ ...SMTP, NODE_ENV: 'production' })).toBe(true);
    expect(canSendMail({ NODE_ENV: 'development' })).toBe(true);
    expect(canSendMail({ NODE_ENV: 'production' })).toBe(false);
  });

  it('reads a sender with or without a name', () => {
    expect(parseFrom('NOVA <coach@example.test>')).toEqual({ name: 'NOVA', address: 'coach@example.test' });
    expect(parseFrom('"Coach Team" <a@b.test>')).toEqual({ name: 'Coach Team', address: 'a@b.test' });
    expect(parseFrom('a@b.test')).toEqual({ name: '', address: 'a@b.test' });
  });
});

describe('sendMail', () => {
  it('sends over SMTP with TLS on port 587 and closes the connection', async () => {
    sendMailMock.mockResolvedValue({ messageId: 'x' });
    expect(await sendMail(MESSAGE, SMTP)).toEqual({ ok: true });
    expect(createTransportMock).toHaveBeenCalledWith(expect.objectContaining({ host: 'smtp.example.test', port: 587, secure: false, requireTLS: true, auth: { user: 'login', pass: 'secret' } }));
    expect(sendMailMock).toHaveBeenCalledWith(expect.objectContaining({ from: 'NOVA <coach@example.test>', to: { name: 'Nina', address: 'new@example.test' }, subject: 'Hi' }));
    expect(closeMock).toHaveBeenCalled();
  });

  it('uses implicit TLS on port 465', async () => {
    sendMailMock.mockResolvedValue({});
    await sendMail(MESSAGE, { ...SMTP, SMTP_PORT: '465' });
    expect(createTransportMock).toHaveBeenCalledWith(expect.objectContaining({ port: 465, secure: true, requireTLS: false }));
  });

  it('reports a failed SMTP send without logging the server reply', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    sendMailMock.mockRejectedValue(Object.assign(new Error('535 bad key secret-detail'), { code: 'EAUTH' }));
    expect(await sendMail(MESSAGE, SMTP)).toEqual({ ok: false, reason: 'send_failed' });
    expect(log).toHaveBeenCalledWith('mail: SMTP send failed', 'EAUTH');
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret-detail');
    expect(closeMock).toHaveBeenCalled();
  });

  it('in development without SMTP, posts to the test mailbox', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    expect(await sendMail(MESSAGE, { NODE_ENV: 'development' })).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://127.0.0.1:54324/api/v1/send');
    const body = JSON.parse(String((init as RequestInit).body));
    expect(body).toMatchObject({ To: [{ Email: 'new@example.test', Name: 'Nina' }], Subject: 'Hi', Text: 'Text', HTML: '<p>Html</p>' });
    expect(createTransportMock).not.toHaveBeenCalled();
  });

  it('a test mailbox that is down or refuses is a failed send', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('ECONNREFUSED')).mockResolvedValueOnce(new Response('no', { status: 400 }));
    expect(await sendMail(MESSAGE, { NODE_ENV: 'development' })).toEqual({ ok: false, reason: 'send_failed' });
    expect(await sendMail(MESSAGE, { NODE_ENV: 'development' })).toEqual({ ok: false, reason: 'send_failed' });
  });

  it('in production without SMTP, nothing is sent', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    expect(await sendMail(MESSAGE, { NODE_ENV: 'production' })).toEqual({ ok: false, reason: 'not_configured' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(createTransportMock).not.toHaveBeenCalled();
  });
});

describe('the Add coach email', () => {
  const input = { to: 'new@example.test', name: 'Nina', accountName: 'Peak Gym', invitedBy: 'Renzo', link: 'https://app.example/invite/abc' };

  it('names the sender and account, and carries the link in text and button', () => {
    const mail = coachInviteEmail(input);
    expect(mail.subject).toBe('Renzo added you as a coach on NOVA');
    expect(mail.text).toContain('Renzo added you as a coach of Peak Gym on NOVA.');
    expect(mail.text).toContain('https://app.example/invite/abc');
    expect(mail.html).toContain('href="https://app.example/invite/abc"');
    expect(mail.html).toContain('Create your coach profile');
    expect(mail).toMatchObject({ to: 'new@example.test', toName: 'Nina' });
  });

  it('falls back to the account name without a sender name', () => {
    expect(coachInviteEmail({ ...input, invitedBy: null }).subject).toBe('Peak Gym added you as a coach on NOVA');
  });

  it('escapes names in the HTML', () => {
    const mail = coachInviteEmail({ ...input, name: '<b>x</b>', accountName: 'A & "B"' });
    expect(mail.html).not.toContain('<b>x</b>');
    expect(mail.html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(mail.html).toContain('A &amp; &quot;B&quot;');
    expect(escapeHtml(`'`)).toBe('&#39;');
  });
});

describe('the client invite email', () => {
  const input = {
    to: 'ana@example.test',
    name: 'Ana',
    accountName: 'Peak Gym',
    invitedBy: 'Renzo',
    code: 'ABCD2345',
    link: 'https://app.example/sign-in#join=ABCD2345',
    appUrl: 'https://app.example',
  };

  it('carries the link, the code and the email to join with, in the text and in the design', () => {
    const mail = clientInviteEmail(input);
    expect(mail).toMatchObject({ to: 'ana@example.test', toName: 'Ana', subject: 'Renzo invited you to NOVA' });
    for (const part of ['https://app.example/sign-in#join=ABCD2345', 'ABCD2345', 'ana@example.test', '14 days']) {
      expect(mail.text).toContain(part);
      expect(mail.html).toContain(part);
    }
    expect(mail.text).toContain('Your join code: ABCD2345');
    expect(mail.html).toContain('href="https://app.example/sign-in#join=ABCD2345"');
  });

  it('falls back to the account name, and escapes names in the design', () => {
    expect(clientInviteEmail({ ...input, invitedBy: ' ' }).subject).toBe('Peak Gym invited you to NOVA');
    const mail = clientInviteEmail({ ...input, name: '<b>x</b>', invitedBy: 'A & B' });
    expect(mail.html).not.toContain('<b>x</b>');
    expect(mail.html).toContain('A &amp; B added you');
  });
});

describe('invite preview and email check', () => {
  it('a working invite carries its email, name, account and sender', () => {
    expect(toInvitePreview({ status: 'valid', email: 'a@b.test', invited_name: 'Nina', account_name: 'Gym', invited_by: 'Renzo' })).toEqual({
      status: 'valid',
      email: 'a@b.test',
      invitedName: 'Nina',
      accountName: 'Gym',
      invitedBy: 'Renzo',
    });
  });

  it('anything else carries no email; a working invite without an email counts as invalid', () => {
    expect(toInvitePreview({ status: 'used', email: null, account_name: 'Gym' })).toEqual({ status: 'used', accountName: 'Gym' });
    expect(toInvitePreview({ status: 'valid', email: null })).toEqual({ status: 'invalid', accountName: null });
    expect(toInvitePreview({ status: 'weird' })).toEqual({ status: 'invalid', accountName: null });
    expect(toInvitePreview(undefined)).toEqual({ status: 'invalid', accountName: null });
  });

  it('checks an email the same way the database does', () => {
    expect(isInviteEmail('a@b.co')).toBe(true);
    expect(isInviteEmail('a b@c.d')).toBe(false);
    expect(isInviteEmail('no-at.test')).toBe(false);
    expect(isInviteEmail(`${'a'.repeat(250)}@b.co`)).toBe(false);
  });
});
