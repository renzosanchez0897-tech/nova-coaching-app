import { describe, expect, it } from 'vitest';
import {
  JOIN_CODE_ALPHABET,
  JOIN_CODE_LENGTH,
  generateJoinCode,
  isValidJoinCode,
  joinCodeFromHash,
  joinLink,
  normalizeJoinCode,
} from '@/lib/join-code';

describe('join code alphabet', () => {
  it('has 32 characters with no 0, O, 1 or I', () => {
    expect(JOIN_CODE_ALPHABET).toHaveLength(32);
    for (const banned of ['0', 'O', '1', 'I']) {
      expect(JOIN_CODE_ALPHABET).not.toContain(banned);
    }
    expect(new Set(JOIN_CODE_ALPHABET).size).toBe(32);
  });

  it('uses 8 characters', () => {
    expect(JOIN_CODE_LENGTH).toBe(8);
  });
});

describe('generateJoinCode', () => {
  it('returns 8 characters, all from the alphabet', () => {
    const code = generateJoinCode();
    expect(code).toHaveLength(8);
    expect(isValidJoinCode(code)).toBe(true);
  });

  it('maps each random byte modulo 32, so bytes 32 apart give the same character', () => {
    // 0 and 32 both map to 'A' (index 0). 31 and 63 both map to '9' (index 31).
    const code = generateJoinCode(() => Uint8Array.from([0, 31, 32, 63, 64, 95, 96, 127]));
    expect(code).toBe('A9A9A9A9');
    expect(isValidJoinCode(code)).toBe(true);
  });

  it('uses the first alphabet character for byte 0 and the last for byte 255', () => {
    const low = generateJoinCode(() => new Uint8Array(JOIN_CODE_LENGTH).fill(0));
    const high = generateJoinCode(() => new Uint8Array(JOIN_CODE_LENGTH).fill(255));
    expect(low).toBe('A'.repeat(8));
    expect(high).toBe('9'.repeat(8));
  });
});

describe('normalizeJoinCode and isValidJoinCode', () => {
  it('trims and uppercases what the client typed', () => {
    expect(normalizeJoinCode('  ab3cd7ef \n')).toBe('AB3CD7EF');
  });

  it('accepts a valid code and rejects wrong length, banned characters and lowercase', () => {
    expect(isValidJoinCode('AB3CD7EF')).toBe(true);
    expect(isValidJoinCode('AB3CD7E')).toBe(false);
    expect(isValidJoinCode('AB3CD7EFA')).toBe(false);
    expect(isValidJoinCode('AB0CD7EF')).toBe(false);
    expect(isValidJoinCode('ABOCD7EF')).toBe(false);
    expect(isValidJoinCode('AB1CD7EF')).toBe(false);
    expect(isValidJoinCode('ABICD7EF')).toBe(false);
    expect(isValidJoinCode('ab3cd7ef')).toBe(false);
  });
});

describe('the link in the invite email', () => {
  it('carries the code after the #, and the page reads it back', () => {
    const link = joinLink('https://app.example', 'ABCD2345');
    expect(link).toBe('https://app.example/sign-in#join=ABCD2345');
    expect(joinCodeFromHash(new URL(link).hash)).toBe('ABCD2345');
    expect(joinCodeFromHash('#join=abcd2345')).toBe('ABCD2345');
    // Something an email app added behind it.
    expect(joinCodeFromHash('#join=ABCD2345&utm_source=mail')).toBe('ABCD2345');
  });

  it('ignores anything that is not a join code', () => {
    for (const hash of ['', '#', '#join=', '#join=ABC', '#join=<script>', '#join=ABCD2345XX', '#other=ABCD2345']) {
      expect(joinCodeFromHash(hash)).toBe('');
    }
  });
});
