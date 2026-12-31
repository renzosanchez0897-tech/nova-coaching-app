import { describe, expect, it } from 'vitest';
import { describeAnswer } from '@/lib/forms';

const none = { value_number: null, value_text: null, value_json: null };

describe('describing a saved answer for a coach', () => {
  it('shows a number with its unit, from the answer or the stored unit', () => {
    expect(describeAnswer({ ...none, value_number: 80.5, value_json: { unit: 'kg' } })).toBe('80.5 kg');
    expect(describeAnswer({ ...none, value_number: '4' })).toBe('4');
  });

  it('shows a pair, a number with its note, a yes or no, and a list', () => {
    expect(describeAnswer({ ...none, value_number: 120, value_json: { first: 120, second: 80 } })).toBe('120 / 80');
    expect(describeAnswer({ ...none, value_number: 7, value_json: { number: 7, note: 'slept well' } })).toBe('7 · slept well');
    expect(describeAnswer({ ...none, value_json: false })).toBe('No');
    expect(describeAnswer({ ...none, value_json: ['Fatigue', 'Bloating'] })).toBe('Fatigue, Bloating');
  });

  it('shows text as it was written', () => {
    expect(describeAnswer({ ...none, value_text: 'Felt good' })).toBe('Felt good');
  });
});
