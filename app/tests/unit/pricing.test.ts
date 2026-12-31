import { describe, expect, it } from 'vitest';
import { formatUsd, monthlyPriceCents } from '@/lib/pricing';

describe('monthlyPriceCents', () => {
  it('charges $90 for one coach', () => {
    expect(monthlyPriceCents(1)).toBe(9000);
  });

  it('adds $10 for each extra coach', () => {
    expect(monthlyPriceCents(2)).toBe(10000);
    expect(monthlyPriceCents(3)).toBe(11000);
    expect(monthlyPriceCents(10)).toBe(18000);
  });

  it('rejects counts below one or non-integers', () => {
    expect(() => monthlyPriceCents(0)).toThrow(RangeError);
    expect(() => monthlyPriceCents(-1)).toThrow(RangeError);
    expect(() => monthlyPriceCents(1.5)).toThrow(RangeError);
  });
});

describe('formatUsd', () => {
  it('shows whole dollars', () => {
    expect(formatUsd(9000)).toBe('$90');
    expect(formatUsd(11000)).toBe('$110');
  });
});
