// Service worker: keeps the app's own files so it opens and runs study sessions with no connection.
// The build replaces the version marker, so each build gets its own cache.
// It only ever deletes caches whose names start with "rara-avis-", because other projects share this origin.
const VERSION = '__V__';
const SHELL = `rara-avis-shell-${VERSION}`;
const RUNTIME = 'rara-avis-pictures-v2';
// The place game's pictures: kept after the first view, so the place shows offline. Each address carries
// a hash of its file (?v=), so a redrawn picture is a new address.
const PLACE = 'rara-avis-place-v2'; // v2: the front-view pictures; the old isometric ones are dropped
// Pictures and font files kept; the oldest go first. Tiles load 330-pixel copies (about 10 to 60 KB), so a library
// of several hundred words fits.
const MAX_KEPT = 800;
// The build writes the list of code chunks here. Their names carry a hash, so they need no version.
const CHUNKS = /*__CHUNKS__*/[];
const FILES = [
  './', 'index.html', `app.css?v=${VERSION}`, `app.js?v=${VERSION}`, `interaction-kit.js?v=${VERSION}`,
  'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', ...CHUNKS,
];

self.addEventListener('install', (event) => {
  // 'reload' skips the browser's own HTTP cache, so a new version never stores an old page.
  const fresh = FILES.map((file) => new Request(file, { cache: 'reload' }));
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(fresh)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => (key.startsWith('rara-avis-shell-') && key !== SHELL) || (key.startsWith('rara-avis-pictures-') && key !== RUNTIME)
          || (key.startsWith('rara-avis-place-') && key !== PLACE))
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // The app's own files: from the cache first, so it opens offline.
  if (url.origin === self.location.origin) {
    if (!url.pathname.startsWith(new URL('./', self.registration.scope).pathname)) return;
    if (url.pathname.startsWith(new URL('./place/', self.registration.scope).pathname)) {
      event.respondWith(
        caches.open(PLACE).then(async (cache) => {
          const hit = await cache.match(request);
          if (hit) return hit;
          const response = await fetch(request);
          if (response.ok) await cache.put(request, response.clone());
          return response;
        }),
      );
      return;
    }
    // Only a page load falls back to the stored page. Any other failed request fails honestly.
    event.respondWith(
      caches.match(request, { ignoreSearch: request.mode === 'navigate' }).then((hit) => hit || fetch(request).catch((error) => {
        if (request.mode === 'navigate') return caches.match('index.html');
        throw error;
      })),
    );
    return;
  }

  // Pictures and the typeface: kept after the first view. Dictionary lookups and Wordnik always go to
  // the network and are never stored here.
  const isPicture = /(^|\.)wikimedia\.org$/.test(url.hostname) && request.destination === 'image';
  const isFont = /(^|\.)(gstatic\.com|googleapis\.com)$/.test(url.hostname) && ['font', 'style'].includes(request.destination);
  if (isPicture || isFont) {
    event.respondWith(
      caches.open(RUNTIME).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        const response = await fetch(request);
        // Pictures are requested with CORS, so they arrive as ordinary responses. A browser counts an
        // unreadable ("opaque") response as several megabytes, so only the one font stylesheet may be opaque.
        // The page gets the picture at once; it is stored afterward, so storing never holds it back.
        if (response.ok || (isFont && response.type === 'opaque')) event.waitUntil(keep(cache, request, response.clone()));
        return response;
      }),
    );
  }
});

// Store a picture, and every 25 pictures drop the oldest beyond MAX_KEPT. Listing the cache is slow, so it is
// not done for each picture.
let keptSince = 0;
async function keep(cache, request, response) {
  await cache.put(request, response);
  keptSince += 1;
  if (keptSince < 25) return;
  keptSince = 0;
  const keys = await cache.keys();
  if (keys.length > MAX_KEPT) await Promise.all(keys.slice(0, keys.length - MAX_KEPT).map((key) => cache.delete(key)));
}
