/* Service worker BARDANG: menyimpan tampilan pembuka & ikon agar aplikasi bisa dibuka walau offline.
   Data gudang tidak disimpan di perangkat — selalu dibaca langsung dari server (Google Apps Script). */
const CACHE = 'bardang-v11'; // naikkan setiap index.html diubah
const FILES = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png',
  './icons/apple-touch-icon.png', './icons/favicon.png', './icons/logo-baznas.png',
  './icons/icon-maskable-512.png', './icons/ilustrasi-gudang.svg'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // aplikasi Google: selalu langsung ke internet
  // Utamakan versi terbaru dari internet; bila offline pakai simpanan
  e.respondWith(fetch(e.request).then(res => {
    const copy = res.clone();
    caches.open(CACHE).then(c => c.put(e.request, copy));
    return res;
  }).catch(() => caches.match(e.request).then(r => r || caches.match('./index.html'))));
});
