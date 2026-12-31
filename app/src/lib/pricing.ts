// Price for one account: $90 for the first coach, plus $10 for each extra coach. Clients are not counted.
// The price is computed, not stored. Billing is not active yet.
export const BASE_PRICE_CENTS = 9000;
export const EXTRA_COACH_PRICE_CENTS = 1000;

export function monthlyPriceCents(coachCount: number): number {
  if (!Number.isInteger(coachCount) || coachCount < 1) {
    throw new RangeError('coachCount must be a whole number, 1 or more');
  }
  return BASE_PRICE_CENTS + EXTRA_COACH_PRICE_CENTS * (coachCount - 1);
}

export function formatUsd(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(cents / 100);
}
