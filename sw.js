// Keeps a copy of the app so it opens without internet. Always prefers the newest version when online.
const CACHE = 'stickers-v11';
const FILES = ['./', 'style.css', 'fonts/titan-one.woff2', 'manifest.webmanifest', 'icons/icon-192.png', ...['config', 'render', 'detect', 'outline', 'coin', 'worker', 'plu', 'read', 'zip', 'store', 'stats', 'drive', 'print', 'collection', 'party', 'app'].map(f => `js/${f}.js`)];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // The model files are big and never change, so download them once and keep them.
  if (e.request.url.includes('/model/')) return e.respondWith(caches.open('model-1').then(async c => {
    const old = await c.match(e.request); if (old) return old;
    const r = await fetch(e.request); if (r.ok) e.waitUntil(c.put(e.request, r.clone()).catch(() => { })); return r;
  }));
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
