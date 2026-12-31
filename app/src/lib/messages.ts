// Messaging rules. The database repeats them in send_message, edit_message and delete_message, which are the authority.
import type { ThreadMessage } from '@/components/message-item';
import { threadVideo, type ThreadVideo } from '@/lib/message-video';

export const MESSAGE_BODY_MAX = 5000;
export const EDIT_WINDOW_MS = 15 * 60 * 1000;

// Length in characters (code points), the same count Postgres char_length uses.
export function messageLength(body: string): number {
  return Array.from(body).length;
}

// Returns the message to show, or null when the body is acceptable. The body is trimmed first.
export function validateMessageBody(body: string): string | null {
  const trimmed = body.trim();
  if (trimmed === '') return 'Write a message first.';
  if (messageLength(trimmed) > MESSAGE_BODY_MAX) return `Keep the message to ${MESSAGE_BODY_MAX} characters.`;
  return null;
}

// True while now is no more than 15 minutes after createdAt. Exactly 15 minutes is still inside the window.
export function isWithinEditWindow(createdAt: string | Date, now: Date = new Date()): boolean {
  const created = typeof createdAt === 'string' ? new Date(createdAt) : createdAt;
  return now.getTime() - created.getTime() <= EDIT_WINDOW_MS;
}

// Up to two initials for the round avatar next to a name: "Ana Lopez" gives "AL", "maria" gives "M".
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter((part) => part !== '');
  if (parts.length === 0) return '?';
  const first = Array.from(parts[0])[0] ?? '?';
  const last = parts.length > 1 ? Array.from(parts[parts.length - 1])[0] ?? '' : '';
  return (first + last).toUpperCase();
}

const NO_URLS: ReadonlyMap<string, string> = new Map();

export type { ThreadVideo };

export type ThreadRow = {
  id: string;
  sender_id: string;
  body: string | null;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  video_path?: string | null;
  video_seconds?: number | null;
};

// The chat rows of one thread, in the order given. The viewer's own messages say "You", the client's say the client's name,
// and anyone else's say "Coach". Only the sender may edit, and only inside the window.
export function toThreadItems(
  rows: readonly ThreadRow[],
  options: { viewerId: string; clientUserId: string | null; clientName: string; now?: Date; videoUrls?: ReadonlyMap<string, string> },
): ThreadMessage[] {
  const now = options.now ?? new Date();
  return rows.map((row) => {
    const own = row.sender_id === options.viewerId;
    return {
      id: row.id,
      label: own ? 'You' : row.sender_id === options.clientUserId ? options.clientName : 'Coach',
      own,
      body: row.body,
      createdAt: row.created_at,
      editedAt: row.edited_at,
      deletedAt: row.deleted_at,
      video: threadVideo(row, options.videoUrls ?? NO_URLS, now),
      editable: own && row.deleted_at === null && isWithinEditWindow(row.created_at, now),
    };
  });
}

// The messages whose text contains the query, ignoring case and spaces at the ends. An empty query keeps every message.
// A deleted message has no text left, so it never matches.
export function filterThread<T extends { body: string | null; deletedAt: string | null }>(items: readonly T[], query: string): T[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [...items];
  return items.filter((item) => item.deletedAt === null && (item.body ?? '').toLowerCase().includes(needle));
}

const DAY_MS = 24 * 60 * 60 * 1000;

export type ThreadEntry<T> = { kind: 'divider'; key: string; label: string } | { kind: 'message'; item: T };

// The calendar day of an ISO time, as YYYY-MM-DD in the given time zone (the viewer's own when none is given).
export function dayKey(iso: string, timeZone?: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(
    new Date(iso),
  );
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

// "Today", "Yesterday", or the day written out, such as "Tue, 8 Dec 2026". The day is written in UTC, so the text is the
// calendar day itself whatever the viewer's zone is.
export function dayLabel(key: string, todayKey: string, yesterdayKey: string, locale?: string): string {
  if (key === todayKey) return 'Today';
  if (key === yesterdayKey) return 'Yesterday';
  const [year, month, day] = key.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(
    new Date(Date.UTC(year, month - 1, day, 12)),
  );
}

// The messages in order, with a divider in front of the first message of each day. "Now" and the zone decide what Today and
// Yesterday mean; both default to the viewer's own clock and zone.
export function groupThreadByDay<T extends { createdAt: string }>(
  items: readonly T[],
  now: Date = new Date(),
  timeZone?: string,
  locale?: string,
): ThreadEntry<T>[] {
  const todayKey = dayKey(now.toISOString(), timeZone);
  const yesterdayKey = dayKey(new Date(now.getTime() - DAY_MS).toISOString(), timeZone);
  const entries: ThreadEntry<T>[] = [];
  let previous: string | null = null;
  for (const item of items) {
    const key = dayKey(item.createdAt, timeZone);
    if (key !== previous) {
      entries.push({ kind: 'divider', key, label: dayLabel(key, todayKey, yesterdayKey, locale) });
      previous = key;
    }
    entries.push({ kind: 'message', item });
  }
  return entries;
}
