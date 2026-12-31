'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { notificationPulse } from '@/app/app/_actions/notifications';

const EVERY_MS = 60000;

// Looks for new notifications while the app is open, so a message from the coach shows as a pop-up without a reload.
// Once a minute it asks for three small counts; the page is rebuilt only when they changed. (It used to rebuild the
// whole page every minute, with all of its reads, even when nothing was new.)
export function NotificationRefresh({ signature }: { signature: string }) {
  const router = useRouter();
  const shown = useRef(signature);

  useEffect(() => {
    shown.current = signature;
  }, [signature]);

  useEffect(() => {
    let busy = false;
    const timer = setInterval(async () => {
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      try {
        const latest = await notificationPulse();
        if (latest !== null && latest !== shown.current) {
          shown.current = latest;
          router.refresh();
        }
      } catch {
        // Offline or signed out: try again at the next minute.
      } finally {
        busy = false;
      }
    }, EVERY_MS);
    return () => clearInterval(timer);
  }, [router]);

  return null;
}
