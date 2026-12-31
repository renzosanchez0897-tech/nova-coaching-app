'use client';

import Link from 'next/link';
import { useState } from 'react';
import { deleteWorkout } from '@/app/_actions/workouts';
import { LocalTime } from '@/components/local-time';
import { linkClass, secondaryButtonClass } from '@/components/styles';
import { useT } from '#language';

// One single workout on the Workouts tab. Delete asks first; clients keep the copies already given.
export function SingleWorkoutRow({ id, name, updatedAt }: { id: string; name: string; updatedAt: string }) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
      <Link href={`/coach/workouts/${id}`} className={`${linkClass} font-medium`}>
        {name}
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        {confirming ? (
          <form action={deleteWorkout} className="flex flex-wrap items-center gap-2 text-sm">
            <input type="hidden" name="id" value={id} />
            <span className="text-neutral-900">{t('Delete {0}? Clients keep the copies already given.', name)}</span>
            <button type="submit" className="inline-flex min-h-11 items-center rounded-md bg-red-700 px-4 font-medium text-white">
              {t('Yes, delete')}
            </button>
            <button type="button" onClick={() => setConfirming(false)} className={secondaryButtonClass}>
              {t('Keep it')}
            </button>
          </form>
        ) : (
          <>
            <span className="text-sm text-neutral-700">
              {t('Updated')} <LocalTime iso={updatedAt} />
            </span>
            <button type="button" onClick={() => setConfirming(true)} className={`${secondaryButtonClass} text-red-700`}>
              {t('Delete')}
            </button>
          </>
        )}
      </div>
    </li>
  );
}
