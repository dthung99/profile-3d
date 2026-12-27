// Offline cache, so returning visitors load almost instantly (GitHub Pages only lets browsers cache 10 min).
// - The page: network first (always the newest deploy), the cached copy when offline.
// - Code, physics and models: cache first. Each deploy writes a new VERSION here (vite.config.ts),
//   so a new deploy installs a fresh cache and the old one is deleted: code and models never mix versions.
const VERSION = '__VERSION__';
const CACHE = `portfolio-city-${VERSION}`;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('portfolio-city-') && key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

// The first visit loads before this worker runs: the page sends what it fetched, to cache it now
// (straight from the browser's HTTP cache, so no new download).
self.addEventListener('message', (event) => {
  const urls = event.data?.cache;
  if (!Array.isArray(urls)) return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      for (const url of urls) {
        if (typeof url !== 'string' || new URL(url).origin !== self.location.origin) continue;
        if (await cache.match(url)) continue;
        try {
          const res = await fetch(url);
          if (res.ok) await cache.put(url, res);
        } catch {
          /* offline: try next visit */
        }
      }
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(req.mode === 'navigate' ? networkFirst(req) : cacheFirst(req));
});

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) await cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await cache.put(req, res.clone());
  return res;
}
