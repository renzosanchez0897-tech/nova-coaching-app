'use client';

import { useSyncExternalStore } from 'react';
import { formatSteps } from '@/lib/steps';
import { useT } from '#language';

const subscribeToNothing = () => () => {};

// After 18:00 on the device, and only while the streak is alive and today's goal is not reached yet.
export function EveningNudge({ stepsLeft, streakDays }: { stepsLeft: number; streakDays: number }) {
  const t = useT();
  const evening = useSyncExternalStore(
    subscribeToNothing,
    () => new Date().getHours() >= 18,
    () => false,
  );
  if (!evening || streakDays <= 0 || stepsLeft <= 0) return null;
  return (
    <p role="status" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
      {t('Only {0} steps left to keep your {1}-day streak!', formatSteps(stepsLeft, t.locale), streakDays)}
    </p>
  );
}
