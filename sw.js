// Offline-Betrieb: App-Dateien werden beim Installieren zwischengespeichert. Bei jedem Aufruf kommt
// die gespeicherte Fassung sofort, im Hintergrund wird die aktuelle Fassung geholt (ab dem nächsten Start aktiv).
// Die Bilder liegen nicht hier, sondern in der IndexedDB des Browsers.
const CACHE = 'zeutrie-v1';
const FILES = [
  './', 'index.html', 'css/style.css', 'js/db.js', 'js/reveal.js', 'js/audio.js', 'js/app.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  'icons/icon-maskable-192.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async cache => {
    const key = req.mode === 'navigate' ? 'index.html' : req;
    const cached = await cache.match(key, { ignoreSearch: req.mode === 'navigate' });
    const fresh = fetch(req).then(res => {
      if (res.ok) cache.put(key, res.clone());
      return res;
    });
    if (cached) { fresh.catch(() => {}); e.waitUntil(fresh.catch(() => {})); return cached; }
    return fresh;
  }));
});
