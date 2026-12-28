// Hält die App auf dem Gerät vor, damit sie ohne Internet startet.
const VERSION = 'kastl-c065260295', FILES = ["./","app.css","app.js","config.js","familjen-ext.woff2","familjen.woff2","icon-180.png","icon-192.png","icon-512.png","manifest.webmanifest","sql-wasm.wasm"];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.endsWith('/config.js')) { // Schlüssel sollen auch ohne neue Version ankommen
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(async r => { if (r.ok) (await caches.open(VERSION)).put(e.request, r.clone()); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
    return;
  }
  e.respondWith(caches.open(VERSION).then(async c => (await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })) || fetch(e.request)));
});
