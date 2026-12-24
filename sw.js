 const CACHE_NAME = 'recupro223-v2';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './privacy.html',
  './verify.html'
];

// Live backend/auth APIs that must NEVER be cached
function isLiveApi(url) {
  return (
    url.includes('firestore.googleapis.com') ||
    url.includes('firebaseio.com') ||
    url.includes('identitytoolkit') ||
    url.includes('securetoken') ||
    url.includes('accounts.google.com') ||
    url.includes('oauth2.googleapis.com') ||
    url.includes('/__/auth/')
  );
}

// Static CDN libraries (Firebase SDK, Tailwind, Lucide, QRCode, html2canvas) — cache for true offline startup
function isStaticLibrary(url) {
  return (
    url.includes('gstatic.com/firebasejs/') ||
    url.includes('cdn.tailwindcss.com') ||
    url.includes('unpkg.com/') ||
    url.includes('cdn.jsdelivr.net/') ||
    url.includes('cdnjs.cloudflare.com/') ||
    url.includes('fonts.googleapis.com/') ||
    url.includes('fonts.gstatic.com/')
  );
}

function fetchWithTimeout(request, ms = 3500) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('network-timeout')), ms);
    fetch(request)
      .then((res) => { clearTimeout(timer); resolve(res); })
      .catch((err) => { clearTimeout(timer); reject(err); });
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(APP_SHELL.map((u) => cache.add(u)))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = req.url || '';
  if (!url.startsWith('http') || isLiveApi(url)) return;

  // Static CDN libraries: Cache-First so the app boots instantly offline & on slow 3G
  if (isStaticLibrary(url)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) {
          fetch(req).then((res) => {
            if (res && (res.ok || res.type === 'opaque')) {
              caches.open(CACHE_NAME).then((c) => c.put(req, res)).catch(() => {});
            }
          }).catch(() => {});
          return cached;
        }
        return fetch(req).then((res) => {
          if (res && (res.ok || res.type === 'opaque')) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  // App pages & local assets: Network-First with fast timeout -> Cache fallback
  event.respondWith(
    fetchWithTimeout(req, 3500)
      .then((res) => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((cached) => cached || caches.match('./index.html'))
      )
  );
});

