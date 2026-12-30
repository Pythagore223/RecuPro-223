const CACHE_NAME = 'recupro223-v8';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './qr-wave.jpg',
  './qr-sarali.jpg',
  './privacy.html',
  './verify.html'
];

// Bibliothèques externes essentielles pour un démarrage 100% hors ligne
const EXTERNAL_ASSETS = [
  'https://cdn.tailwindcss.com/3.4.17',
  'https://unpkg.com/lucide@0.460.0/dist/umd/lucide.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js'
];

// Modules ES Firebase : MUST be CORS (non-opaque), sinon le navigateur bloque le démarrage hors ligne !
const FIREBASE_MODULES = [
  'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js',
  'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js',
  'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js'
];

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

function isFirebaseModule(url) {
  return url.includes('gstatic.com/firebasejs/');
}

function isStaticLibrary(url) {
  return (
    url.includes('cdn.tailwindcss.com') ||
    url.includes('unpkg.com/') ||
    url.includes('cdn.jsdelivr.net/') ||
    url.includes('cdnjs.cloudflare.com/') ||
    url.includes('fonts.googleapis.com/') ||
    url.includes('fonts.gstatic.com/')
  );
}

function fetchWithTimeout(request, ms = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('network-timeout')), ms);
    fetch(request)
      .then((res) => { clearTimeout(timer); resolve(res); })
      .catch((err) => { clearTimeout(timer); reject(err); });
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(APP_SHELL.map((u) => cache.add(u)));
      // Firebase ESM modules : strictement CORS (jamais opaque !)
      await Promise.allSettled(
        FIREBASE_MODULES.map(async (u) => {
          try {
            const res = await fetch(u, { mode: 'cors' });
            if (res && res.ok && res.type !== 'opaque') {
              await cache.put(u, res);
            }
          } catch (_) {}
        })
      );
      await Promise.allSettled(
        EXTERNAL_ASSETS.map(async (u) => {
          try {
            const res = await fetch(u, { mode: 'cors' });
            if (res && res.ok) {
              await cache.put(u, res);
              return;
            }
          } catch (_) {}
          try {
            const opaque = await fetch(u, { mode: 'no-cors' });
            if (opaque) await cache.put(u, opaque);
          } catch (_) {}
        })
      );
    })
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

  // Modules Firebase ES : Cache-First strict (ne jamais stocker ni servir une réponse opaque)
  if (isFirebaseModule(url)) {
    event.respondWith(
      caches.match(req, { ignoreSearch: false }).then((cached) => {
        if (cached && cached.type !== 'opaque') {
          fetch(req, { mode: 'cors' }).then((res) => {
            if (res && res.ok && res.type !== 'opaque') {
              caches.open(CACHE_NAME).then((c) => c.put(req, res)).catch(() => {});
            }
          }).catch(() => {});
          return cached;
        }
        return fetchWithTimeout(new Request(req.url, { mode: 'cors' }), 5000).then((res) => {
          if (res && res.ok && res.type !== 'opaque') {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
          }
          return res;
        }).catch(() => cached || Response.error());
      })
    );
    return;
  }

  // Bibliothèques CDN & polices : Cache-First + rafraîchissement discret
  if (isStaticLibrary(url)) {
    event.respondWith(
      caches.match(req, { ignoreSearch: false }).then((cached) => {
        if (cached) {
          fetch(req).then((res) => {
            if (res && (res.ok || res.type === 'opaque')) {
              caches.open(CACHE_NAME).then((c) => c.put(req, res)).catch(() => {});
            }
          }).catch(() => {});
          return cached;
        }
        return fetchWithTimeout(req, 5000).then((res) => {
          if (res && (res.ok || res.type === 'opaque')) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
          }
          return res;
        }).catch(() => caches.match(req, { ignoreSearch: true }));
      })
    );
    return;
  }

  // App shell (index.html, images QR, manifest) : Stale-While-Revalidate
  // -> Ouverture INSTANTANÉE même sur réseau très faible ou hors ligne, mise à jour silencieuse ensuite !
  event.respondWith(
    caches.match(req).then((cached) => {
      const networkFetch = fetchWithTimeout(req, 4000)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
          }
          return res;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(networkFetch);
        return cached;
      }
      return networkFetch.then((res) => res || caches.match('./index.html'));
    })
  );
});
