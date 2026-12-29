const APP_CACHE = "english-radio-shell-v14";
const OFFLINE_AUDIO_CACHE = "english-radio-offline-audio-v1";
const SHELL_ASSETS = [
  "/",
  "/manifest.json",
  "/static/styles.css",
  "/static/app.js",
  "/static/icon.svg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(APP_CACHE).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== APP_CACHE && k !== OFFLINE_AUDIO_CACHE)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Serve cached offline audio first (crucial for airplane/airport offline mode!)
  if (
    url.pathname.startsWith("/offline-audio/") ||
    url.pathname.startsWith("/api/tts/file/") ||
    url.pathname.startsWith("/api/proxy-audio")
  ) {
    event.respondWith(
      caches.open(OFFLINE_AUDIO_CACHE).then(async (cache) => {
        const cached = await cache.match(event.request, { ignoreVary: true });
        if (cached) return cached;
        return fetch(event.request);
      })
    );
    return;
  }

  // Network-first for shell assets, fallback to cache when offline
  if (url.origin === self.location.origin && !url.pathname.startsWith("/api/")) {
    event.respondWith(
      fetch(event.request)
        .then((resp) => {
          if (resp && resp.status === 200) {
            const copy = resp.clone();
            caches.open(APP_CACHE).then((cache) => cache.put(event.request, copy));
          }
          return resp;
        })
        .catch(() => caches.match(event.request))
    );
  }
});
