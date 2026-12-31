// Coach invite tokens. The raw token only ever appears in the link. The database stores its SHA-256 hash.
// A token is 24 random bytes, which is 32 base64url characters (192 bits). The minimum is 22 characters (132 bits).
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{22,128}$/;

export function createInviteToken(
  fillRandomBytes: (bytes: Uint8Array) => Uint8Array = (bytes) => globalThis.crypto.getRandomValues(bytes),
): string {
  return Buffer.from(fillRandomBytes(new Uint8Array(24))).toString('base64url');
}

export function isInviteToken(value: string): boolean {
  return TOKEN_PATTERN.test(value);
}

export function inviteUrl(origin: string, token: string): string {
  return `${origin}/invite/${token}`;
}

// The invite page's view of an invite, from coach_invite_preview. Only a working invite carries the email and name.
export type InviteStatus = 'valid' | 'used' | 'cancelled' | 'expired' | 'invalid';
export type InvitePreview =
  | { status: 'valid'; email: string; invitedName: string; accountName: string; invitedBy: string | null }
  | { status: Exclude<InviteStatus, 'valid'>; accountName: string | null };

const STATUSES: readonly InviteStatus[] = ['valid', 'used', 'cancelled', 'expired', 'invalid'];

export function toInvitePreview(row: unknown): InvitePreview {
  const value = (row ?? {}) as Record<string, unknown>;
  const text = (key: string) => (typeof value[key] === 'string' && (value[key] as string).trim() !== '' ? (value[key] as string) : null);
  const status = STATUSES.includes(value.status as InviteStatus) ? (value.status as InviteStatus) : 'invalid';
  const email = text('email');
  if (status === 'valid' && email) {
    return { status, email, invitedName: text('invited_name') ?? '', accountName: text('account_name') ?? 'the coaching account', invitedBy: text('invited_by') };
  }
  return { status: status === 'valid' ? 'invalid' : status, accountName: text('account_name') };
}

// The same rule as the database: something@something.something, no spaces, up to 254 characters.
export function isInviteEmail(value: string): boolean {
  return value.length >= 3 && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
