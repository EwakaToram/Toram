
const CACHE_NAME = 'toram-tools-v2';

const STATIC_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  'https://fonts.googleapis.com/css2?family=Cinzel:wght@600;700;900&display=swap',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css'
];

const EXCLUDED_PATHS = [
  '/api/',
  '/functions/',
  '/rest/',
  '/auth/',
  '/admin/'
];

function isExcluded(url) {
  return EXCLUDED_PATHS.some(path =>
    url.pathname.toLowerCase().includes(path)
  );
}

async function cacheResponse(cache, request, response) {
  if (
    !response ||
    (response.status !== 200 && response.type !== 'opaque')
  ) return;

  try {
    await cache.put(request, response.clone());
  } catch (error) {
    console.warn('[SW] Cache write failed:', error);
  }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);

    await Promise.allSettled(
      STATIC_URLS.map(url => cache.add(url))
    );

    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();

    await Promise.all(
      names
        .filter(name =>
          name.startsWith('toram-tools-') &&
          name !== CACHE_NAME
        )
        .map(name => caches.delete(name))
    );

    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Jangan cache API, autentikasi, dan admin.
  if (isExcluded(url)) {
    event.respondWith(fetch(request));
    return;
  }

  // JSON publik: network-first, cache sebagai fallback.
  if (
    url.origin === self.location.origin &&
    url.pathname.endsWith('.json')
  ) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);

      try {
        const response = await fetch(request);

        await cacheResponse(cache, request, response);

        return response;
      } catch (error) {
        const cached = await cache.match(request);

        if (cached) return cached;

        throw error;
      }
    })());

    return;
  }

  // Aset statis: cache-first.
  const isStatic =
    STATIC_URLS.includes(url.href) ||
    ['style', 'script', 'font', 'image'].includes(
      request.destination
    );

  if (isStatic) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);

      if (cached) return cached;

      const response = await fetch(request);

      await cacheResponse(cache, request, response);

      return response;
    })());

    return;
  }

  // Halaman: jaringan terlebih dahulu.
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        return await fetch(request);
      } catch (error) {
        const cache = await caches.open(CACHE_NAME);
        const fallback = await cache.match('/index.html');

        if (fallback) return fallback;

        throw error;
      }
    })());

    return;
  }

  // Request lainnya langsung ke jaringan.
  event.respondWith(fetch(request));
});
