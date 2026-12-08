const CITY_PREFIX = 'cy'; // 佈署新縣市時請改為專屬代號，如 tn / cy / kh / tc / tpnt
const CORE_CACHE = `${CITY_PREFIX}-core-v1`;
const DATA_CACHE = `${CITY_PREFIX}-data-v1`;
const ADDR_CACHE = `${CITY_PREFIX}-addr-v1`;
const TILE_CACHE = `${CITY_PREFIX}-tiles-v1`;
const ALLOWED_CACHES = new Set([CORE_CACHE, DATA_CACHE, ADDR_CACHE, TILE_CACHE]);

const CORE_ASSETS = [
  './',
  './index.html',
  './config.json',
  './manifest.json',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/apple-touch-icon.png',
  './assets/unit-logo.png'
];

const PRECACHE_DATA = [
  './data/hydrants.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.all([
      caches.open(CORE_CACHE).then((cache) =>
        Promise.allSettled(CORE_ASSETS.map((url) => cache.add(url)))
      ),
      caches.open(DATA_CACHE).then((cache) =>
        Promise.allSettled(PRECACHE_DATA.map((url) => cache.add(url)))
      )
    ]).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => !ALLOWED_CACHES.has(k))
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

async function fetchWithTimeout(request, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { cache: 'no-store', signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function networkFirstWithFallback(request, cacheName, timeoutMs) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetchWithTimeout(request, timeoutMs);
    if (res && res.status === 200) {
      cache.put(request, res.clone()).catch(() => {});
      return res;
    }
    throw new Error(`HTTP ${res ? res.status : 'ERR'}`);
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw err;
  }
}

function isMapTileRequest(url) {
  return (
    url.hostname.includes('tile.openstreetmap.org') ||
    url.hostname.includes('wmts.nlsc.gov.tw')
  );
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);

  if (isMapTileRequest(url)) {
    event.respondWith(
      caches.open(TILE_CACHE).then(async (cache) => {
        const cached = await cache.match(event.request);
        if (cached) return cached;
        const res = await fetch(event.request);
        if (res && (res.status === 200 || res.type === 'opaque')) {
          cache.put(event.request, res.clone()).catch(() => {});
        }
        return res;
      })
    );
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  // 41 區門牌檔：快取優先（查過即存，離線秒開）
  if (url.pathname.includes('/data/addr/')) {
    event.respondWith(
      caches.open(ADDR_CACHE).then(async (cache) => {
        const cached = await cache.match(event.request);
        if (cached) return cached;
        const res = await fetch(event.request);
        if (res && res.status === 200) cache.put(event.request, res.clone()).catch(() => {});
        return res;
      })
    );
    return;
  }

  // 消防栓主檔與設定檔：5 秒逾時 Network-First，弱網不卡死
  if (url.pathname.endsWith('/hydrants.json') || url.pathname.endsWith('/config.json')) {
    event.respondWith(networkFirstWithFallback(event.request, DATA_CACHE, 5000));
    return;
  }

  if (event.request.mode === 'navigate' || url.pathname.endsWith('.html')) {
    event.respondWith(networkFirstWithFallback(event.request, CORE_CACHE, 3500));
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CORE_CACHE).then((cache) => cache.put(event.request, copy));
        }
        return res;
      });
    })
  );
});
