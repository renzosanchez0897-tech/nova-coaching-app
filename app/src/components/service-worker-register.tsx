'use client';

import { useEffect } from 'react';

// Registers the minimal service worker (public/sw.js). It has no offline cache, so the app always loads from the network.
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Installation still works without a service worker on most browsers. Nothing to show.
    });
  }, []);
  return null;
}
