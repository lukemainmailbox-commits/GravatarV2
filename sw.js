const CACHE_PREFIX = "shaders-pwa-";
const CACHE_VERSION = "3a13deb5aa07";
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;

const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./docs.html",
  "./privacy.html",
  "./styles/site.css",
  "./manifest.webmanifest",
  "./src/audio-analysis.js",
  "./src/audio-capture.js",
  "./src/audio-gpu.js",
  "./src/camera-capture.js",
  "./src/camera-gpu.js",
  "./src/avatar-engine.js",
  "./src/avatar-settings.js",
  "./src/custom-shader-panel.js",
  "./src/shaders/avatar-shaders.js",
  "./src/shaders/custom-shader-validator.js",
  "./src/llm/shader-prompt.js",
  "./src/llm/shader-llm-client.js",
  "./src/pwa-register.js",
  "./src/site-config.js",
  "./src/site-ui.js",
  "./src/docs-search.js",
  "./icons/icon-32.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-192.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon-180.png",
];

function getScopeUrl() {
  const url = new URL(self.registration?.scope || "./", self.location.href);
  if (!url.pathname.endsWith("/")) {
    url.pathname = `${url.pathname}/`;
  }
  return url;
}

function isCacheableResponse(response) {
  return Boolean(response && response.ok && response.type === "basic" && !response.redirected);
}

self.addEventListener("install", (event) => {
  const scopeUrl = getScopeUrl();
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const requests = PRECACHE_ASSETS.map(
        (asset) => new Request(new URL(asset, scopeUrl).href, { cache: "reload" }),
      );
      await cache.addAll(requests);
      if (!self.registration?.active) {
        await self.skipWaiting();
      }
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      // Only remove this app's caches so unrelated apps on shared origins stay intact.
      await Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    const promise = self.skipWaiting();
    if (typeof event.waitUntil === "function" && promise) {
      event.waitUntil(promise);
    }
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (!request || request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  const scopeUrl = getScopeUrl();
  if (url.origin !== scopeUrl.origin || !url.pathname.startsWith(scopeUrl.pathname)) {
    return;
  }

  if (request.mode === "navigate") {
    const indexUrl = new URL("./index.html", scopeUrl).href;
    const normalizedUrl = new URL(url.pathname, scopeUrl).href;
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const exactCached = await cache.match(request, { ignoreSearch: true });
        if (exactCached) return exactCached;

        try {
          const response = await fetch(request);
          if (isCacheableResponse(response)) {
            await cache.put(normalizedUrl, response.clone());
          }
          return response;
        } catch {
          return (
            (await cache.match(indexUrl)) ||
            new Response("Offline", { status: 503, statusText: "Service Unavailable" })
          );
        }
      })(),
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;

      const response = await fetch(request);
      if (isCacheableResponse(response)) {
        await cache.put(request, response.clone());
      }
      return response;
    })(),
  );
});
