'use client';

import { useSyncExternalStore } from 'react';
import { MessageItem, type ThreadMessage } from '@/components/message-item';
import { filterThread, groupThreadByDay } from '@/lib/messages';
import { useT } from '#language';

const subscribeToNothing = () => () => {};

// The messages of one thread, oldest first, with a divider at the start of each day. Days are worked out in the viewer's own
// time zone after the page loads, so the first render (on the server and in the browser) matches and the dividers follow.
export function ThreadList({ items, query = '', onChanged }: { items: ThreadMessage[]; query?: string; onChanged?: () => void }) {
  const t = useT();
  const ready = useSyncExternalStore(subscribeToNothing, () => true, () => false);
  const visible = filterThread(items, query);

  if (!ready) {
    return (
      <ul className="flex flex-col py-3">
        {visible.map((item) => (
          <MessageItem key={item.id} message={item} onChanged={onChanged} />
        ))}
      </ul>
    );
  }

  return (
    <ul className="flex flex-col py-3">
      {groupThreadByDay(visible, undefined, undefined, t.deviceLocale).map((entry) =>
        entry.kind === 'divider' ? (
          <li key={`day-${entry.key}`} className="flex justify-center py-2">
            <span className="rounded-full border border-line bg-surface px-3 py-0.5 text-xs font-medium text-muted">{t(entry.label)}</span>
          </li>
        ) : (
          <MessageItem key={entry.item.id} message={entry.item} onChanged={onChanged} />
        ),
      )}
    </ul>
  );
}
