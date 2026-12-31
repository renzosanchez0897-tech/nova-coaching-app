import { describe, expect, it } from 'vitest';
import { hasPurposeConsent, purposeConsentState } from '@/lib/consent';

// A withdrawn AI consent stops an AI call on the server. The latest row for the purpose decides it.

function reader(rows: { action: 'granted' | 'withdrawn'; created_at: string }[], error: { message: string } | null = null) {
  const query = {
    select: () => query,
    eq: () => query,
    order: () => query,
    limit: async () => ({ data: rows.slice(0, 1), error }),
  };
  return { from: () => query } as never;
}

describe('purposeConsentState', () => {
  it('reports no decision when no row exists', async () => {
    expect(await purposeConsentState(reader([]), 'client-1', 'ai')).toEqual({ state: 'none', changedAt: null });
  });

  it('reports the latest decision', async () => {
    const latest = { action: 'withdrawn' as const, created_at: '2026-11-23T10:00:00Z' };
    expect(await purposeConsentState(reader([latest]), 'client-1', 'ai')).toEqual({ state: 'withdrawn', changedAt: latest.created_at });
  });

  it('passes a read error on rather than hiding it', async () => {
    await expect(purposeConsentState(reader([], { message: 'boom' }), 'client-1', 'ai')).rejects.toEqual({ message: 'boom' });
  });
});

describe('hasPurposeConsent', () => {
  it('is true only while the latest decision is a grant', async () => {
    expect(await hasPurposeConsent(reader([{ action: 'granted', created_at: '2026-11-23T10:00:00Z' }]), 'client-1', 'ai')).toBe(true);
  });

  it('is false after a withdrawal, so an AI call is refused', async () => {
    expect(await hasPurposeConsent(reader([{ action: 'withdrawn', created_at: '2026-11-23T10:00:00Z' }]), 'client-1', 'ai')).toBe(false);
  });

  it('is false when the client never granted the purpose', async () => {
    expect(await hasPurposeConsent(reader([]), 'client-1', 'marketing')).toBe(false);
  });
});
