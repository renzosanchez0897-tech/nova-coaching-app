import { describe, expect, it } from 'vitest';
import { readSection, SECTION_UNAVAILABLE, sectionFailure } from '@/lib/section-read';

describe('sectionFailure (error mapping)', () => {
  it('maps an undefined column (42703) to a missing column', () => {
    expect(sectionFailure({ code: '42703', message: 'column "needs_dob" does not exist' })).toBe('missing_column');
  });

  it('maps an undefined table (42P01) and a table missing from the API schema cache (PGRST205) to a missing table', () => {
    expect(sectionFailure({ code: '42P01' })).toBe('missing_table');
    expect(sectionFailure({ code: 'PGRST205' })).toBe('missing_table');
  });

  it('maps any other code, or no code at all, to a plain failed query', () => {
    expect(sectionFailure({ code: '42501' })).toBe('query_failed');
    expect(sectionFailure({ code: null, message: 'network error' })).toBe('query_failed');
    expect(sectionFailure({})).toBe('query_failed');
  });
});

describe('readSection', () => {
  it('returns the rows when the read succeeds', () => {
    expect(readSection<{ id: string }>({ data: [{ id: 'a' }], error: null })).toEqual({ ok: true, rows: [{ id: 'a' }] });
  });

  it('returns no rows, not a failure, when the read succeeds with no data', () => {
    expect(readSection<{ id: string }>({ data: null, error: null })).toEqual({ ok: true, rows: [] });
  });

  it('turns a missing column into a failed section rather than a throw', () => {
    const read = () => readSection({ data: null, error: { code: '42703', message: 'column "unit_pref" does not exist' } });
    expect(read).not.toThrow();
    expect(read()).toEqual({ ok: false, failure: 'missing_column' });
  });

  it('keeps no part of the database message, only the kind of failure', () => {
    const read = readSection({ data: null, error: { code: '42P01', message: 'relation "some_table" does not exist' } });
    expect(JSON.stringify(read)).not.toContain('some_table');
  });

  it('gives the plain notice text for every unavailable section', () => {
    expect(SECTION_UNAVAILABLE).toBe('This section is not available yet.');
  });
});
