const CACHE_PREFIX = "stockflow-static-";
const CACHE_NAME = "stockflow-static-v2";

const PRECACHE_URLS = [
  "/offline",
  "/manifest.webmanifest",
  "/favicon.ico",
  "/brand/stockflow-mark.png",
  "/brand/stockflow-logo.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
];

function isCacheableStaticRequest(requestUrl, request) {
  if (requestUrl.origin !== self.location.origin) {
    return false;
  }
  if (requestUrl.searchParams.has("_rsc") || request.headers.get("RSC")) {
    return false;
  }
  const path = requestUrl.pathname;
  if (
    path.startsWith("/api/") ||
    path.startsWith("/_next/data/") ||
    path.startsWith("/_next/webpack-hmr")
  ) {
    return false;
  }
  if (path === "/manifest.webmanifest" || path === "/favicon.ico") {
    return true;
  }
  return (
    path.startsWith("/_next/static/") ||
    path.startsWith("/icons/") ||
    path.startsWith("/brand/")
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          PRECACHE_URLS.map((url) =>
            cache.add(new Request(url, { cache: "reload" })).catch(() => undefined),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((obsoleteKey) => caches.delete(obsoleteKey)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Never intercept or queue state-changing HTTP methods or cross-origin traffic.
  if (request.method !== "GET") {
    return;
  }

  const requestUrl = new URL(request.url);
  if (requestUrl.origin !== self.location.origin) {
    return;
  }

  // Strictly bypass API routes and RSC payloads so authenticated/financial records are never cached.
  if (
    requestUrl.pathname.startsWith("/api/") ||
    requestUrl.searchParams.has("_rsc") ||
    request.headers.get("RSC")
  ) {
    return;
  }

  // Navigations always hit the live network and never write authenticated HTML to CacheStorage.
  if (request.mode === "navigate" || request.destination === "document") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        const offlineResponse = await cache.match("/offline");
        if (offlineResponse) {
          return offlineResponse;
        }
        return new Response("Offline - StockFlow server connection unavailable.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      }),
    );
    return;
  }

  // Only immutable build bundles, icons, brand marks, and manifest are served via cache-first.
  if (isCacheableStaticRequest(requestUrl, request)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) {
          return cached;
        }
        const networkResponse = await fetch(request);
        if (networkResponse.ok && networkResponse.type === "basic") {
          cache.put(request, networkResponse.clone());
        }
        return networkResponse;
      }),
    );
  }
});
