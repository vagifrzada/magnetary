// The service worker: keeps the app's own files on the device, so it opens while the server (the laptop) is off.
// scripts/service-worker.mjs fills in the two constants after a build. The data is not its business: /api always goes to
// the network, and what offline mode keeps of it is in src/offline.
const VERSION = '__VERSION__';
const FILES = __FILES__;

const PREFIX = 'magnetary-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // Past the browser's own cache, or an old page could be kept under the new version.
      .then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

// The version before this one stays: a page that is still open may ask for its files. The next version clears it.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) => {
      const old = names.filter((name) => name.startsWith(PREFIX) && name !== CACHE);
      return Promise.all(old.slice(0, -1).map((name) => caches.delete(name)));
    }),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(request.mode === 'navigate' ? page(request) : file(request));
});

/** Every address is the same page. */
async function page(request) {
  const kept = await (await caches.open(CACHE)).match('/index.html');
  return kept ?? fetch(request);
}

async function file(request) {
  return (await caches.match(request)) ?? fetch(request);
}
