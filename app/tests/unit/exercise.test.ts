import { describe, expect, it } from 'vitest';
import { validateExercise } from '@/lib/exercise';

describe('validateExercise', () => {
  it('accepts a name and a muscle group, with optional fields blank', () => {
    expect(validateExercise({ name: ' Cable row ', muscleGroup: 'Back', equipment: '', cue: '' })).toEqual({
      ok: true,
      value: { name: 'Cable row', muscleGroup: 'Back', equipment: null, cue: null },
    });
  });

  it('requires a name and a muscle group from the fixed list', () => {
    const result = validateExercise({ name: '', muscleGroup: 'Neck', equipment: '', cue: '' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.name).toBeDefined();
      expect(result.errors.muscleGroup).toBeDefined();
    }
  });

  it('caps equipment and cue lengths', () => {
    expect(validateExercise({ name: 'X', muscleGroup: 'Core', equipment: 'a'.repeat(81), cue: '' }).ok).toBe(false);
    expect(validateExercise({ name: 'X', muscleGroup: 'Core', equipment: '', cue: 'a'.repeat(141) }).ok).toBe(false);
    expect(validateExercise({ name: 'X', muscleGroup: 'Core', equipment: '', cue: 'a'.repeat(140) }).ok).toBe(true);
  });
});
