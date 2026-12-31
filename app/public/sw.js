// Minimal service worker. It exists so Android Chrome offers the install prompt.
// It has no offline cache: everything comes from the network, and nothing is stored.
//
// Only page loads pass through it, and they use the request the browser starts while the worker wakes up (navigation
// preload), so the worker never adds its start-up time to a page. Scripts, page data, images and videos are not touched:
// the browser fetches them as if there were no worker (before, every one of them waited for the worker and was
// fetched again by it, which slowed the app and broke seeking in some videos).
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(
    (async () => {
      try {
        const preloaded = await event.preloadResponse;
        if (preloaded) return preloaded;
      } catch {
        // The early request failed; try once more below.
      }
      return fetch(event.request);
    })(),
  );
});
