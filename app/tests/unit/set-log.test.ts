import { describe, expect, it } from 'vitest';
import { validateSetLog } from '@/lib/set-log';

const base = { setNumber: 2, sets: 3, reps: '8', weight: '60', done: true };

describe('validateSetLog', () => {
  it('accepts a done set with reps and weight', () => {
    expect(validateSetLog(base)).toEqual({
      ok: true,
      value: { setNumber: 2, repsDone: 8, weight: 60, done: true },
    });
  });

  it('stores blank reps and weight as null for a set not yet done', () => {
    expect(validateSetLog({ ...base, reps: '', weight: '', done: false })).toEqual({
      ok: true,
      value: { setNumber: 2, repsDone: null, weight: null, done: false },
    });
  });

  it('needs reps before a set can be marked done', () => {
    expect(validateSetLog({ ...base, reps: '' })).toEqual({ ok: false, error: 'Enter reps before marking the set done.' });
  });

  it('rejects a set number outside the assignment', () => {
    expect(validateSetLog({ ...base, setNumber: 4 }).ok).toBe(false);
    expect(validateSetLog({ ...base, setNumber: 0 }).ok).toBe(false);
  });

  it('keeps reps between 0 and 100 and whole', () => {
    expect(validateSetLog({ ...base, reps: '0' }).ok).toBe(true);
    expect(validateSetLog({ ...base, reps: '100' }).ok).toBe(true);
    expect(validateSetLog({ ...base, reps: '101' }).ok).toBe(false);
    expect(validateSetLog({ ...base, reps: '7.5' }).ok).toBe(false);
  });

  it('keeps weight non-negative with at most one decimal', () => {
    expect(validateSetLog({ ...base, weight: '62.5' }).ok).toBe(true);
    expect(validateSetLog({ ...base, weight: '62.55' }).ok).toBe(false);
    expect(validateSetLog({ ...base, weight: '-1' }).ok).toBe(false);
  });
});
