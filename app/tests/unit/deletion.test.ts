import { describe, expect, it } from 'vitest';
import { nameConfirmed } from '@/lib/deletion';

describe('confirm-name rule for deleting a client', () => {
  it('confirms when the typed name equals the client name exactly', () => {
    expect(nameConfirmed('Client One', 'Client One')).toBe(true);
  });

  it('refuses a different case', () => {
    expect(nameConfirmed('Client One', 'client one')).toBe(false);
  });

  it('refuses a trailing or leading space, because the rule is not trimmed', () => {
    expect(nameConfirmed('Client One', 'Client One ')).toBe(false);
    expect(nameConfirmed('Client One', ' Client One')).toBe(false);
  });

  it('refuses an empty or partial name', () => {
    expect(nameConfirmed('Client One', '')).toBe(false);
    expect(nameConfirmed('Client One', 'Client')).toBe(false);
  });

  it('never confirms against an empty client name', () => {
    expect(nameConfirmed('', '')).toBe(false);
  });
});
