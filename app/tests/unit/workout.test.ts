import { describe, expect, it } from 'vitest';
import { moveItem, validateWorkout, type WorkoutRowInput } from '@/lib/workout';

const goodRow: WorkoutRowInput = { exerciseId: 'ex-1', sets: '3', reps: '8-10', restSeconds: '90' };

describe('validateWorkout', () => {
  it('accepts a named workout with valid rows', () => {
    const result = validateWorkout({ name: ' Upper A ', notes: '', rows: [goodRow] });
    expect(result).toEqual({
      ok: true,
      value: { name: 'Upper A', notes: null, rows: [{ exerciseId: 'ex-1', sets: 3, reps: '8-10', restSeconds: 90 }] },
    });
  });

  it('requires a name', () => {
    const result = validateWorkout({ name: '  ', notes: '', rows: [goodRow] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.nameError).toBe('Enter a workout name.');
  });

  it('requires at least one exercise', () => {
    const result = validateWorkout({ name: 'Empty', notes: '', rows: [] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.formError).toBe('Add at least one exercise.');
  });

  it('marks each invalid row by its index and blocks the save', () => {
    const result = validateWorkout({
      name: 'Mixed',
      notes: '',
      rows: [
        goodRow,
        { exerciseId: '', sets: '3', reps: '8', restSeconds: '90' },
        { exerciseId: 'ex-2', sets: '11', reps: '8', restSeconds: '90' },
        { exerciseId: 'ex-3', sets: '3', reps: '', restSeconds: '90' },
        { exerciseId: 'ex-4', sets: '3', reps: '8', restSeconds: '601' },
        { exerciseId: 'ex-5', sets: '0', reps: '8', restSeconds: '90' },
        { exerciseId: 'ex-6', sets: '3', reps: '123456789012345678901', restSeconds: '90' },
      ],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.rowErrors).sort()).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(result.rowErrors[0]).toBeUndefined();
  });

  it('accepts sets from 1 to 10 and rest from 0 to 600', () => {
    for (const sets of ['1', '10']) {
      expect(validateWorkout({ name: 'X', notes: '', rows: [{ ...goodRow, sets }] }).ok).toBe(true);
    }
    for (const restSeconds of ['0', '600']) {
      expect(validateWorkout({ name: 'X', notes: '', rows: [{ ...goodRow, restSeconds }] }).ok).toBe(true);
    }
  });

  it('rejects decimals and negative numbers for sets and rest', () => {
    expect(validateWorkout({ name: 'X', notes: '', rows: [{ ...goodRow, sets: '2.5' }] }).ok).toBe(false);
    expect(validateWorkout({ name: 'X', notes: '', rows: [{ ...goodRow, restSeconds: '-5' }] }).ok).toBe(false);
  });
});

describe('moveItem', () => {
  it('swaps with the neighbour and leaves the ends alone', () => {
    expect(moveItem(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
  });
});
