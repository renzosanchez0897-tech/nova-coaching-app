'use client';

import { useSyncExternalStore } from 'react';
import { dateLabel, greetingFor } from '@/lib/today';
import { useT } from '#language';

const subscribeToNothing = () => () => {};

// "Good morning, Renzo!" from the device's own hour, and the day and date under it. The server does not know the client's
// time, so the greeting is filled in after the page loads.
export function TodayHeader({ firstName, date }: { firstName: string | null; date: string }) {
  const t = useT();
  const greeting = useSyncExternalStore(
    subscribeToNothing,
    () => greetingFor(new Date().getHours()),
    () => 'Hello',
  );
  return (
    <header className="space-y-1">
      <h1 className="text-2xl font-semibold text-neutral-900">
        {t(greeting)}
        {firstName ? `, ${firstName}` : ''}!
      </h1>
      <p className="text-neutral-700">{t(dateLabel(date))}</p>
    </header>
  );
}
