import { describe, expect, it } from 'vitest';
import { greetingFirstName } from '@/lib/greeting';

describe('greetingFirstName', () => {
  it('uses the first word of a real name, capitalised', () => {
    expect(greetingFirstName(['renzo sanchez'], 'someone@example.com')).toBe('Renzo');
    expect(greetingFirstName(['Maria Lopez'], 'maria@example.com')).toBe('Maria');
  });

  it('never shows the email name that the app stores as a placeholder', () => {
    expect(greetingFirstName(['coach0897'], 'coach0897@example.com')).toBeNull();
    expect(greetingFirstName(['Coach0897'], 'coach0897@example.com')).toBeNull();
  });

  it('skips a placeholder profile name and uses the real sign-up name instead', () => {
    expect(greetingFirstName(['coach0897', 'Renzo Sanchez'], 'coach0897@example.com')).toBe('Renzo');
  });

  it('uses the name typed on the coach sign-up when the stored names are only the email name', () => {
    expect(greetingFirstName(['coach0897', 'coach0897', 'Renzo Sanchez'], 'coach0897@example.com')).toBe('Renzo');
  });

  it('prefers the profile name over the sign-up name when both are real', () => {
    expect(greetingFirstName(['Ana Ruiz', 'Anita'], 'ana@example.com')).toBe('Ana');
  });

  it('returns null when nothing usable is on file', () => {
    expect(greetingFirstName([null, undefined, '   '], 'someone@example.com')).toBeNull();
    expect(greetingFirstName([], null)).toBeNull();
  });

  it('never accepts an email address as a name', () => {
    expect(greetingFirstName(['coach0897@example.com'], 'coach0897@example.com')).toBeNull();
    expect(greetingFirstName(['coach@studio.com'], 'other@example.com')).toBeNull();
  });

  it('ignores values that are not text', () => {
    expect(greetingFirstName([42, { name: 'Renzo' }, 'Lee'], 'someone@example.com')).toBe('Lee');
  });
});
