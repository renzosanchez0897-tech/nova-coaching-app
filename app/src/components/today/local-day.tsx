'use client';

import { useSyncExternalStore } from 'react';
import { shortDateLabel } from '@/lib/today';
import { useT } from '#language';

const subscribeToNothing = () => () => {};

// A timestamp shown as its day in the viewer's own time zone, such as "Tuesday, 1 December".
export function LocalDay({ iso }: { iso: string }) {
  const t = useT();
  const text = useSyncExternalStore(
    subscribeToNothing,
    () =>
      new Date(iso).toLocaleDateString(t.deviceLocale, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }),
    () => t(shortDateLabel(iso.slice(0, 10))),
  );
  return <time dateTime={iso}>{text}</time>;
}
