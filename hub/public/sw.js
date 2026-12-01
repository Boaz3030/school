// Service worker: maakt de Hub installeerbaar als app. Hij bewaart alleen de pagina zelf (nooit /api),
// zodat de app ook opent als de server even weg is; vers van de server als dat kan.
'use strict';
const NAAM = 'hub-v1';
const PAGINA = ['/', '/index.html', '/app.js', '/paneel.js', '/style.css', '/manifest.webmanifest', '/iconen/hub-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(NAAM).then(c => c.addAll(PAGINA)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(namen => Promise.all(namen.filter(n => n !== NAAM).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // Eerst de server; lukt dat niet, dan de bewaarde versie
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const kopie = r.clone(); caches.open(NAAM).then(c => c.put(e.request, kopie)); }
    return r;
  }).catch(() => caches.match(e.request).then(r => r || caches.match('/index.html'))));
});
