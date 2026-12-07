const CITY_PREFIX = "cy";
const LEGACY_PREFIX = "chiayi-hydrant-pwa-";

const CORE_CACHE = `${CITY_PREFIX}-core-v1`;
const DATA_CACHE = `${CITY_PREFIX}-data-v1`;
const ADDR_CACHE = `${CITY_PREFIX}-addr-v1`;
const ALLOWED_CACHES = new Set([CORE_CACHE, DATA_CACHE, ADDR_CACHE]);

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./config.json",
  "./manifest.json",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/apple-touch-icon.png",
  "./assets/unit-logo.png"
];

const PRECACHE_DATA = [
  "./data/hydrants.json"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    Promise.all([
      caches.open(CORE_CACHE).then((cache) => cache.addAll(CORE_ASSETS)),
      caches.open(DATA_CACHE).then((cache) => cache.addAll(PRECACHE_DATA))
    ])
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  // 只清除嘉義舊版快取（cy-* 舊版與 chiayi-hydrant-pwa-*），避免誤刪同網域他縣市快取
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) =>
            (k.startsWith(`${CITY_PREFIX}-`) && !ALLOWED_CACHES.has(k)) ||
            k.startsWith(LEGACY_PREFIX)
          )
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

async function fetchWithTimeout(request, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, {
      cache: "no-store",
      signal: controller.signal
    });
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
    throw new Error(`HTTP ${res ? res.status : "ERR"}`);
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw err;
  }
}

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // sw.js 交由瀏覽器原生機制檢查更新，不經由 SW 快取
  if (url.pathname.endsWith("/sw.js")) return;

  // 1. 門牌檔：Network-First (no-store) + 離線回退
  if (url.pathname.includes("/data/addr/")) {
    event.respondWith(networkFirstWithFallback(event.request, ADDR_CACHE, 5000));
    return;
  }

  // 2. 消防栓與設定檔：Network-First (no-store) + 離線回退
  if (url.pathname.endsWith("/hydrants.json") || url.pathname.endsWith("/config.json")) {
    event.respondWith(networkFirstWithFallback(event.request, DATA_CACHE, 5000));
    return;
  }

  // 3. 頁面與 HTML：Network-First (no-store) + 離線回退
  if (event.request.mode === "navigate" || url.pathname.endsWith(".html")) {
    event.respondWith(networkFirstWithFallback(event.request, CORE_CACHE, 3500));
    return;
  }

  // 4. 靜態圖示與 manifest：Cache-First（秒開省流量）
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
