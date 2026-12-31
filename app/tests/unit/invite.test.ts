import { describe, expect, it } from 'vitest';
import { createInviteToken, inviteUrl, isInviteToken } from '@/lib/invite';
import { isUuid, parseDecimal, parseWhole } from '@/lib/input';

describe('invite tokens', () => {
  it('creates a 32-character URL-safe token', () => {
    const token = createInviteToken();
    expect(token).toHaveLength(32);
    expect(isInviteToken(token)).toBe(true);
  });

  it('rejects tokens with characters outside base64url or with bad length', () => {
    expect(isInviteToken('short')).toBe(false);
    expect(isInviteToken('a'.repeat(21))).toBe(false);
    expect(isInviteToken('a'.repeat(22))).toBe(true);
    expect(isInviteToken('abc/def+ghi/jkl+mno/pqr=stuv')).toBe(false);
  });

  it('builds the link from the origin and token', () => {
    expect(inviteUrl('https://coach.example', 'tok')).toBe('https://coach.example/invite/tok');
  });
});

describe('input parsing', () => {
  it('parses whole numbers only', () => {
    expect(parseWhole('10')).toBe(10);
    expect(parseWhole('1.5')).toBeNull();
    expect(parseWhole('-1')).toBeNull();
    expect(parseWhole('')).toBeNull();
  });

  it('parses decimals up to the given number of places', () => {
    expect(parseDecimal('72.5', 1)).toBe(72.5);
    expect(parseDecimal('72.55', 1)).toBeNull();
    expect(parseDecimal('72', 1)).toBe(72);
  });

  it('recognises UUIDs', () => {
    expect(isUuid('11111111-1111-4111-8111-111111111111')).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
  });
});
