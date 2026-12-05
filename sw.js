const CORE_CACHE = 'chiayi-hydrant-map-core-v11';
const ADDR_CACHE = 'chiayi-hydrant-addr-v2';

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './config.json',
  './data/hydrants.json',
  './assets/unit-logo.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CORE_CACHE).then((cache) =>
      Promise.allSettled(CORE_ASSETS.map((url) => cache.add(url)))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CORE_CACHE && k !== ADDR_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // 行政區門牌 JSON：快取優先（查過即存，離線可用）
  if (url.pathname.includes('/data/addr/')) {
    event.respondWith(
      caches.open(ADDR_CACHE).then(async (cache) => {
        const cached = await cache.match(event.request);
        if (cached) return cached;
        const response = await fetch(event.request);
        if (response && response.ok) cache.put(event.request, response.clone());
        return response;
      })
    );
    return;
  }

  // 核心檔案與消防栓資料：網路優先（抓到新版順便更新快取，離線/失敗退回快取）
  event.respondWith(
    caches.open(CORE_CACHE).then(async (cache) => {
      try {
        const response = await fetch(event.request);
        if (response && response.ok) {
          cache.put(event.request, response.clone());
        }
        return response;
      } catch (err) {
        const cached = await cache.match(event.request);
        if (cached) return cached;
        if (event.request.mode === 'navigate') return cache.match('./index.html');
        throw err;
      }
    })
  );
});
