import nodemailer from 'nodemailer';

// Sends the app's own emails: the Add coach invite and the client invite. Server only.
//
// Live: SMTP settings from the environment (Brevo: smtp-relay.brevo.com, port 587, the SMTP login and SMTP key).
//   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and MAIL_FROM, the sender: "NOVA <coach@your-domain>". The sender
//   address must be one Brevo has verified.
// Development without SMTP settings: the email goes to the local test mailbox (Mailpit, http://127.0.0.1:54324).

export type MailMessage = { to: string; toName?: string; subject: string; text: string; html: string };
export type MailResult = { ok: true } | { ok: false; reason: 'not_configured' | 'send_failed' };

type Env = Record<string, string | undefined>;

export type SmtpSettings = { host: string; port: number; user: string; pass: string; from: string };

// The SMTP settings, or null when any is missing.
export function smtpSettings(env: Env = process.env): SmtpSettings | null {
  const host = env.SMTP_HOST?.trim();
  const user = env.SMTP_USER?.trim();
  const pass = env.SMTP_PASS?.trim();
  const from = env.MAIL_FROM?.trim();
  const port = Number(env.SMTP_PORT?.trim() || 587);
  if (!host || !user || !pass || !from || !Number.isInteger(port) || port <= 0) return null;
  return { host, port, user, pass, from };
}

// Local test mailbox, development only.
export function testMailboxUrl(env: Env = process.env): string | null {
  if (env.NODE_ENV === 'production') return null;
  return (env.MAILPIT_URL?.trim() || 'http://127.0.0.1:54324').replace(/\/+$/, '');
}

// Whether an email can go out from here. Pages hide their email choices when it cannot.
export function canSendMail(env: Env = process.env): boolean {
  return smtpSettings(env) !== null || testMailboxUrl(env) !== null;
}

const TIMEOUT_MS = 15_000;

export async function sendMail(message: MailMessage, env: Env = process.env): Promise<MailResult> {
  const smtp = smtpSettings(env);
  if (smtp) return sendSmtp(smtp, message);
  const mailbox = testMailboxUrl(env);
  if (mailbox) return sendToTestMailbox(mailbox, message, env.MAIL_FROM?.trim() || 'NOVA <no-reply@nova.test>');
  return { ok: false, reason: 'not_configured' };
}

async function sendSmtp(smtp: SmtpSettings, message: MailMessage): Promise<MailResult> {
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.port === 465,
    requireTLS: smtp.port !== 465,
    auth: { user: smtp.user, pass: smtp.pass },
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
  });
  try {
    await transport.sendMail({
      from: smtp.from,
      to: message.toName ? { name: message.toName, address: message.to } : message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    return { ok: true };
  } catch (error) {
    // The error can hold server replies; only its code goes to the log.
    console.error('mail: SMTP send failed', (error as { code?: string })?.code ?? 'unknown');
    return { ok: false, reason: 'send_failed' };
  } finally {
    transport.close();
  }
}

async function sendToTestMailbox(mailbox: string, message: MailMessage, from: string): Promise<MailResult> {
  const sender = parseFrom(from);
  try {
    const response = await fetch(`${mailbox}/api/v1/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        From: { Email: sender.address, Name: sender.name },
        To: [{ Email: message.to, Name: message.toName ?? '' }],
        Subject: message.subject,
        Text: message.text,
        HTML: message.html,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      console.error('mail: test mailbox refused the email', response.status);
      return { ok: false, reason: 'send_failed' };
    }
    return { ok: true };
  } catch {
    console.error('mail: test mailbox is not reachable');
    return { ok: false, reason: 'send_failed' };
  }
}

// "NOVA <coach@example.com>" or "coach@example.com".
export function parseFrom(from: string): { name: string; address: string } {
  const match = /^\s*(.*?)\s*<([^<>\s]+)>\s*$/.exec(from);
  if (match) return { name: match[1].replace(/^"|"$/g, ''), address: match[2] };
  return { name: '', address: from.trim() };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// The Add coach email. The link goes only here, never on screen.
export function coachInviteEmail(input: {
  to: string;
  name: string;
  accountName: string;
  invitedBy: string | null;
  link: string;
}): MailMessage {
  const who = input.invitedBy?.trim() || input.accountName;
  const subject = `${who} added you as a coach on NOVA`;
  const text = [
    `Hi ${input.name},`,
    '',
    `${who} added you as a coach of ${input.accountName} on NOVA.`,
    '',
    'Create your coach profile with this link:',
    input.link,
    '',
    'The link works once, for 7 days, and only with this email address.',
    'If you did not expect this email, you can ignore it.',
  ].join('\n');
  const e = escapeHtml;
  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:24px;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;">
    <tr><td style="padding:28px 28px 8px;font-size:20px;font-weight:bold;color:#0e7490;">NOVA</td></tr>
    <tr><td style="padding:8px 28px;font-size:16px;line-height:24px;">
      <p style="margin:0 0 12px;">Hi ${e(input.name)},</p>
      <p style="margin:0 0 20px;">${e(who)} added you as a coach of <strong>${e(input.accountName)}</strong> on NOVA.</p>
      <p style="margin:0 0 24px;">
        <a href="${e(input.link)}" style="display:inline-block;padding:12px 20px;background:#0e7490;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:bold;">Create your coach profile</a>
      </p>
      <p style="margin:0 0 12px;font-size:14px;line-height:20px;color:#475569;">The link works once, for 7 days, and only with this email address (${e(input.to)}).</p>
      <p style="margin:0 0 24px;font-size:14px;line-height:20px;color:#475569;">If you did not expect this email, you can ignore it.</p>
    </td></tr>
  </table>
</body>
</html>`;
  return { to: input.to, toName: input.name, subject, text, html };
}

// The client invite: the app's link and the join code. The code is also in the text, for when the link does not fill it in.
export function clientInviteEmail(input: {
  to: string;
  name: string;
  accountName: string;
  invitedBy: string | null;
  code: string;
  link: string;
  appUrl: string;
}): MailMessage {
  const who = input.invitedBy?.trim() || input.accountName;
  const subject = `${who} invited you to NOVA`;
  const text = [
    `Hi ${input.name},`,
    '',
    `${who} added you as a client on NOVA, the app for your training and nutrition.`,
    '',
    'Open NOVA and join with this link:',
    input.link,
    '',
    `Your join code: ${input.code}`,
    '',
    `Join with this email address: ${input.to}`,
    'The code works once, for 14 days.',
    '',
    `Next time, your app is here: ${input.appUrl}`,
    '',
    'If you did not expect this email, you can ignore it.',
  ].join('\n');
  const e = escapeHtml;
  const small = 'margin:0 0 12px;font-size:14px;line-height:20px;color:#475569;';
  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:24px;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;">
    <tr><td style="padding:28px 28px 8px;font-size:20px;font-weight:bold;color:#0e7490;">NOVA</td></tr>
    <tr><td style="padding:8px 28px 16px;font-size:16px;line-height:24px;">
      <p style="margin:0 0 12px;">Hi ${e(input.name)},</p>
      <p style="margin:0 0 20px;">${e(who)} added you as a client on NOVA, the app for your training and nutrition.</p>
      <p style="margin:0 0 24px;">
        <a href="${e(input.link)}" style="display:inline-block;padding:12px 20px;background:#0e7490;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:bold;">Open NOVA and join</a>
      </p>
      <p style="margin:0 0 4px;font-size:14px;line-height:20px;color:#475569;">Your join code</p>
      <p style="margin:0 0 20px;font-family:Menlo,Consolas,monospace;font-size:24px;line-height:32px;font-weight:bold;letter-spacing:3px;">${e(input.code)}</p>
      <p style="${small}">Join with this email address (${e(input.to)}). The code works once, for 14 days.</p>
      <p style="${small}">Next time, your app is here: <a href="${e(input.appUrl)}" style="color:#0e7490;">${e(input.appUrl)}</a></p>
      <p style="${small}">If you did not expect this email, you can ignore it.</p>
    </td></tr>
  </table>
</body>
</html>`;
  return { to: input.to, toName: input.name, subject, text, html };
}
