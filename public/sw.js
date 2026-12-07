const CACHE = 'imposter-v24';
const ASSETS = ['./', 'index.html', 'styles.css', 'app.js', 'qrcode.js', 'categories.json', 'images.json', 'manifest.webmanifest', 'logo.webp', 'avatars/0.webp', 'avatars/1.webp', 'avatars/2.webp', 'avatars/3.webp', 'avatars/4.webp', 'avatars/5.webp', 'avatars/6.webp', 'avatars/7.webp', 'avatars/8.webp', 'avatars/9.webp', 'avatars/10.webp', 'avatars/11.webp', 'avatars/12.webp', 'avatars/13.webp', 'avatars/14.webp', 'avatars/15.webp', 'avatars/16.webp',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {  // network-first so updates show up; cache is the offline fallback
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(res => {
    const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return res;
  }).catch(() => caches.match(e.request).then(hit => hit || caches.match('index.html'))));
});
