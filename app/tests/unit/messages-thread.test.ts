import { describe, expect, it } from 'vitest';
import { dayKey, dayLabel, filterThread, groupThreadByDay, toThreadItems, type ThreadRow } from '@/lib/messages';

const NOW = new Date('2026-12-08T10:00:00Z');

function row(overrides: Partial<ThreadRow> & { id: string }): ThreadRow {
  return {
    sender_id: 'coach',
    body: 'Hello there',
    created_at: '2026-12-08T09:45:00Z',
    edited_at: null,
    deleted_at: null,
    ...overrides,
  };
}

describe('toThreadItems', () => {
  it('labels the viewer as You, the client by name, and anyone else as Coach', () => {
    const items = toThreadItems(
      [row({ id: 'a', sender_id: 'coach' }), row({ id: 'b', sender_id: 'client' }), row({ id: 'c', sender_id: 'other-coach' })],
      { viewerId: 'coach', clientUserId: 'client', clientName: 'Ana Ruiz', now: NOW },
    );
    expect(items.map((item) => item.label)).toEqual(['You', 'Ana Ruiz', 'Coach']);
    expect(items.map((item) => item.own)).toEqual([true, false, false]);
  });

  it('lets only the sender edit, and only inside the 15-minute window', () => {
    const items = toThreadItems(
      [
        row({ id: 'recent', sender_id: 'coach', created_at: '2026-12-08T09:50:00Z' }),
        row({ id: 'old', sender_id: 'coach', created_at: '2026-12-08T09:30:00Z' }),
        row({ id: 'theirs', sender_id: 'client', created_at: '2026-12-08T09:55:00Z' }),
        row({ id: 'gone', sender_id: 'coach', created_at: '2026-12-08T09:55:00Z', deleted_at: '2026-12-08T09:56:00Z' }),
      ],
      { viewerId: 'coach', clientUserId: 'client', clientName: 'Ana Ruiz', now: NOW },
    );
    expect(items.map((item) => [item.id, item.editable])).toEqual([
      ['recent', true],
      ['old', false],
      ['theirs', false],
      ['gone', false],
    ]);
  });

  it('calls a client message Coach when the client has no linked account yet', () => {
    const [item] = toThreadItems([row({ id: 'x', sender_id: 'someone' })], {
      viewerId: 'coach',
      clientUserId: null,
      clientName: 'Ana Ruiz',
      now: NOW,
    });
    expect(item.label).toBe('Coach');
  });
});

describe('filterThread', () => {
  const items = [
    { id: '1', body: 'Water intake was low', deletedAt: null },
    { id: '2', body: 'Great session today', deletedAt: null },
    { id: '3', body: 'water again', deletedAt: '2026-12-08T09:56:00Z' },
    { id: '4', body: null, deletedAt: null },
  ];

  it('keeps every message for a blank query', () => {
    expect(filterThread(items, '   ')).toHaveLength(4);
  });

  it('matches text ignoring case and the spaces at the ends, and never matches a deleted message', () => {
    expect(filterThread(items, '  WATER ').map((item) => item.id)).toEqual(['1']);
  });

  it('returns nothing when no text matches', () => {
    expect(filterThread(items, 'nutrition')).toEqual([]);
  });
});

describe('dayKey', () => {
  it('gives the calendar day in the zone asked for', () => {
    expect(dayKey('2026-12-09T03:00:00Z', 'UTC')).toBe('2026-12-09');
    expect(dayKey('2026-12-09T03:00:00Z', 'America/Lima')).toBe('2026-12-08');
  });
});

describe('dayLabel', () => {
  it('says Today and Yesterday for the two days before', () => {
    expect(dayLabel('2026-12-08', '2026-12-08', '2026-12-07')).toBe('Today');
    expect(dayLabel('2026-12-07', '2026-12-08', '2026-12-07')).toBe('Yesterday');
  });

  it('writes any other day out, with its year', () => {
    expect(dayLabel('2026-12-01', '2026-12-08', '2026-12-07')).toContain('2026');
  });
});

describe('groupThreadByDay', () => {
  it('puts a divider before the first message of each day, labelled Today and Yesterday', () => {
    const entries = groupThreadByDay(
      [
        { id: 'a', createdAt: '2026-12-06T18:00:00Z' },
        { id: 'b', createdAt: '2026-12-07T08:00:00Z' },
        { id: 'c', createdAt: '2026-12-07T09:00:00Z' },
        { id: 'd', createdAt: '2026-12-08T09:45:00Z' },
      ],
      NOW,
      'UTC',
    );
    const dividers = entries.flatMap((entry) => (entry.kind === 'divider' ? [entry.label] : []));
    const messages = entries.flatMap((entry) => (entry.kind === 'message' ? [entry.item.id] : []));
    expect(messages).toEqual(['a', 'b', 'c', 'd']);
    expect(dividers).toHaveLength(3);
    expect(dividers[0]).toContain('2026');
    expect(dividers.slice(1)).toEqual(['Yesterday', 'Today']);
    expect(entries[0].kind).toBe('divider');
    expect(entries[1]).toMatchObject({ kind: 'message', item: { id: 'a' } });
  });

  it('decides the day in the viewer zone, so a late-evening message stays on its local day', () => {
    const entries = groupThreadByDay([{ id: 'late', createdAt: '2026-12-09T03:00:00Z' }], NOW, 'America/Lima');
    expect(entries[0]).toEqual({ kind: 'divider', key: '2026-12-08', label: 'Today' });
  });

  it('gives no dividers for an empty thread', () => {
    expect(groupThreadByDay([], NOW, 'UTC')).toEqual([]);
  });
});
