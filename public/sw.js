// Keeps the app itself available offline. Model files and audio have their own caches.
const CACHE = 'app-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const hashed = url.pathname.includes('/assets/'); // file names change with content
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = () => cache.match(e.request, { ignoreSearch: true });
    if (hashed) { const cached = await hit(); if (cached) return cached; }
    try {
      const res = await fetch(e.request);
      if (res.status === 200) e.waitUntil(cache.put(e.request, res.clone()).catch(() => {}));
      return res;
    } catch (err) {
      const cached = await hit();
      if (cached) return cached;
      throw err;
    }
  })());
});
