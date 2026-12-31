'use client';

import { useSyncExternalStore } from 'react';
import { useT } from '#language';

// Shows a timestamp in the viewer's own time zone. The server sends the ISO text, and the browser swaps in local time.
function formatLocal(iso: string, locale: string | undefined): string {
  return new Date(iso).toLocaleString(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const subscribeToNothing = () => () => {};

export function LocalTime({ iso }: { iso: string }) {
  const t = useT();
  const text = useSyncExternalStore(subscribeToNothing, () => formatLocal(iso, t.deviceLocale), () => iso);
  return <time dateTime={iso}>{text}</time>;
}
