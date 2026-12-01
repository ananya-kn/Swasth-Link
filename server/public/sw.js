// Offline shell: network first (so updates arrive), cache fallback (so the app opens with no signal). API calls are never cached.
const CACHE = 'swasthlink-v3';
const ASSETS = ['/login.html', '/worker.html', '/patient.html', '/triage.js', '/css/app.css', '/css/mobile.css', '/js/core.js', '/js/i18n.js', '/logo.svg', '/manifest.json', '/fonts/Poppins-Medium.ttf', '/fonts/Poppins-SemiBold.ttf', '/icon-192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
