import { describe, expect, it } from 'vitest';
import { isCardioIntensity, isCardioKind, parseMinutes } from '@/lib/cardio';

describe('cardio helpers', () => {
  it('accepts the seven kinds and the three intensities, and nothing else', () => {
    expect(isCardioKind('run')).toBe(true);
    expect(isCardioKind('rowing')).toBe(false);
    expect(isCardioIntensity('hard')).toBe(true);
    expect(isCardioIntensity('max')).toBe(false);
  });

  it('reads minutes from 1 to 600 and refuses anything else', () => {
    expect(parseMinutes('1')).toBe(1);
    expect(parseMinutes('600')).toBe(600);
    expect(parseMinutes('0')).toBeNull();
    expect(parseMinutes('601')).toBeNull();
    expect(parseMinutes('30.5')).toBeNull();
    expect(parseMinutes('')).toBeNull();
  });
});
