import { describe, expect, it } from 'vitest';
import { ImportReadError, importReadMessage, isMissingTableError, readableDatabaseError } from '@/lib/import/db-errors';

describe('isMissingTableError', () => {
  it('recognises the Postgres and PostgREST codes for a missing table', () => {
    expect(isMissingTableError({ code: '42P01' })).toBe(true);
    expect(isMissingTableError({ code: 'PGRST205' })).toBe(true);
  });

  it('does not treat other errors as a missing table', () => {
    expect(isMissingTableError({ code: '42501' })).toBe(false);
    expect(isMissingTableError({ code: null })).toBe(false);
    expect(isMissingTableError({})).toBe(false);
  });
});

describe('readableDatabaseError', () => {
  it('returns a real Error that carries the code and the message', () => {
    const error = readableDatabaseError({ code: '42501', message: 'permission denied' }, 'Past imports could not be loaded');
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('Past imports could not be loaded (code 42501): permission denied');
  });

  it('still works when the code and message are missing', () => {
    const error = readableDatabaseError({}, 'Past imports could not be loaded');
    expect(error.message).toBe('Past imports could not be loaded (code none): unknown database error');
  });
});

describe('ImportReadError', () => {
  it('keeps the table and the code of the failed read', () => {
    const error = new ImportReadError('food_aliases', { code: '42P01', message: 'relation does not exist' });
    expect(error).toBeInstanceOf(Error);
    expect(error.table).toBe('food_aliases');
    expect(error.code).toBe('42P01');
  });
});

describe('importReadMessage', () => {
  it('names the table and says to apply the migrations when the table is missing', () => {
    const message = importReadMessage(new ImportReadError('food_aliases', { code: '42P01' }));
    expect(message).toContain('food_aliases');
    expect(message).toContain('Apply the latest migrations');
    expect(message).toContain('Nothing was written');
  });

  it('names the table for any other failed read', () => {
    const message = importReadMessage(new ImportReadError('foods', { code: '42501' }));
    expect(message).toBe('The check could not read foods. Nothing was written.');
  });

  it('gives a plain message for anything that is not a read failure', () => {
    expect(importReadMessage(new Error('boom'))).toBe('The file could not be checked. Nothing was written.');
    expect(importReadMessage(undefined)).toBe('The file could not be checked. Nothing was written.');
  });
});
