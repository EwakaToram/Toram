
const CACHE_NAME = 'toram-tools-v2';

const STATIC_URLS = [
  '/',
  '/index.html',
  '/manifest.json'
];

const EXCLUDED_PATHS = [
  '/api/',
  '/functions/',
  '/rest/',
  '/auth/',
  '/admin/'
];

// Jangan cache request yang bukan GET.
function isGetRequest(request) {
  return request.method === 'GET';
}

// Hindari menyimpan data API, autentikasi, dan panel admin.
function isExcluded(url) {
  return EXCLUDED_PATHS.some(path =>
    url.pathname.toLowerCase().includes(path)
  );
}

function isCacheableResponse(response) {
  return response &&
    (response.status === 200 || response.type === 'opaque');
}

// Simpan salinan response tanpa mengganggu response utama.
async function saveToCache(cache, request, response) {
  if (!isCacheableResponse(response)) return;

  try {
    await cache.put(request, response.clone());
  } catch (error) {
    console.warn('[SW] Gagal menyimpan cache:', error);
  }
}

self.addEventListener('install', event => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);

      // Satu aset gagal tidak menggagalkan seluruh proses install.
      await Promise.allSettled(
        STATIC_URLS.map(url => cache.add(url))
      );

      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys();

      // Hapus hanya cache versi lama milik aplikasi ini.
      await Promise.all(
        cacheNames
          .filter(name =>
            name.startsWith('toram-tools-') &&
            name !== CACHE_NAME
          )
          .map(name => caches.delete(name))
      );

      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);

  // Lewati POST, PUT, PATCH, DELETE, dan metode lainnya.
  if (!isGetRequest(request)) return;

  // Jangan cache request autentikasi, API, dan admin.
  if (isExcluded(url)) {
    event.respondWith(fetch(request));
    return;
  }

  // JSON publik: network-first, cache sebagai fallback offline.
  if (
    url.origin === self.location.origin &&
    url.pathname.endsWith('.json')
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);

        try {
          const response = await fetch(request);

          await saveToCache(cache, request, response);

          return response;
        } catch (error) {
          const cached = await cache.match(request);

          if (cached) return cached;

          throw error;
        }
      })()
    );

    return;
  }

  // Aset statis: cache-first.
  const isStaticAsset =
    STATIC_URLS.includes(url.pathname) ||
    ['style', 'script', 'font', 'image'].includes(
      request.destination
    );

  if (isStaticAsset) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request);

        if (cached) {
          return cached;
        }

        const response = await fetch(request);

        await saveToCache(cache, request, response);

        return response;
      })()
    );

    return;
  }

  // Halaman navigasi: gunakan jaringan, fallback ke index.html.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          return await fetch(request);
        } catch (error) {
          const cached = await caches.match('/index.html');

          if (cached) return cached;

          throw error;
        }
      })()
    );

    return;
  }

  // Request lainnya langsung ke jaringan.
  event.respondWith(fetch(request));
});
