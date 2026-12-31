'use client';

import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { useAppRouter } from '@/components/client-view/client-view-context';
import { localIsoDate } from '@/lib/dates';
import { useT } from '#language';

// Today is the device's date. The server cannot know it, so this sends the browser to the same page with ?date=.
// The fallback is what shows while it does (the default is a short line of text).
export function LocalDateRedirect({ path, fallback }: { path: string; fallback?: ReactNode }) {
  const t = useT();
  const router = useAppRouter();

  useEffect(() => {
    router.replace(`${path}?date=${localIsoDate()}`);
  }, [path, router]);

  return (
    fallback ?? (
      <p role="status" className="p-4 text-neutral-700">
        {t('Loading today...')}
      </p>
    )
  );
}
