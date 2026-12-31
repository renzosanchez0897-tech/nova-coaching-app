import { describe, expect, it } from 'vitest';
import { CONSENT_VERSION, isConsentVersion } from '@/lib/consent';

describe('consent version', () => {
  it('is the draft placeholder, not an approved version', () => {
    expect(CONSENT_VERSION).toBe('draft-unapproved-1');
    expect(isConsentVersion(CONSENT_VERSION)).toBe(true);
  });

  it('accepts lowercase labels with digits, dots, dashes and underscores', () => {
    expect(isConsentVersion('2026-01')).toBe(true);
    expect(isConsentVersion('v1.2_final')).toBe(true);
    expect(isConsentVersion('a')).toBe(true);
  });

  it('accepts exactly 40 characters and refuses 41', () => {
    expect(isConsentVersion('a'.repeat(40))).toBe(true);
    expect(isConsentVersion('a'.repeat(41))).toBe(false);
  });

  it('refuses an empty version', () => {
    expect(isConsentVersion('')).toBe(false);
  });

  it('refuses uppercase, spaces, and leading punctuation', () => {
    expect(isConsentVersion('Draft-1')).toBe(false);
    expect(isConsentVersion('draft 1')).toBe(false);
    expect(isConsentVersion('-draft')).toBe(false);
    expect(isConsentVersion('.draft')).toBe(false);
  });
});
