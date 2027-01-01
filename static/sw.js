const APP_CACHE = "english-radio-shell-v15";
const OFFLINE_AUDIO_CACHE = "english-radio-offline-audio-v1";
const CACHE_PREFIX = "english-radio-";

const SHELL_ASSETS = [
  "/",
  "/manifest.json",
  "/static/styles.css",
  "/static/app.js",
  "/static/modules/diagnostics.js",
  "/static/modules/api.js",
  "/static/modules/player.js",
  "/static/modules/voice.js",
  "/static/modules/offline.js",
  "/static/icon.svg",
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
          .filter((k) => k.startsWith(CACHE_PREFIX) && k !== APP_CACHE && k !== OFFLINE_AUDIO_CACHE)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

/**
 * RFC-7233 Range-aware responder for cached audio so iPhone/iPad Safari scrubbing & resuming works offline!
 */
async function serveCachedAudioWithRange(request, cachedResponse) {
  const rangeHeader = request.headers.get("range");
  if (!rangeHeader) {
    return cachedResponse;
  }
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) {
    return cachedResponse;
  }

  const buf = await cachedResponse.arrayBuffer();
  const total = buf.byteLength;
  let start = match[1] === "" ? 0 : parseInt(match[1], 10);
  let end = match[2] === "" ? total - 1 : parseInt(match[2], 10);
  if (match[1] === "" && match[2] !== "") {
    // Suffix range: bytes=-500
    const suffixLen = parseInt(match[2], 10);
    start = Math.max(0, total - suffixLen);
    end = total - 1;
  }
  if (isNaN(start) || isNaN(end) || start < 0 || start >= total || start > end) {
    return new Response(null, {
      status: 416,
      statusText: "Range Not Satisfiable",
      headers: {
        "Content-Range": `bytes */${total}`,
      },
    });
  }
  end = Math.min(end, total - 1);
  const sliced = buf.slice(start, end + 1);
  const ct = cachedResponse.headers.get("Content-Type") || "audio/mpeg";
  return new Response(sliced, {
    status: 206,
    statusText: "Partial Content",
    headers: {
      "Content-Type": ct,
      "Content-Length": String(sliced.byteLength),
      "Content-Range": `bytes ${start}-${end}/${total}`,
      "Accept-Ranges": "bytes",
    },
  });
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Serve cached offline audio first with full RFC-7233 Range (206) support for iOS Safari!
  if (
    url.pathname.startsWith("/offline-audio/") ||
    url.pathname.startsWith("/api/proxy-audio")
  ) {
    event.respondWith(
      caches.open(OFFLINE_AUDIO_CACHE).then(async (cache) => {
        // Match by URL ignoring headers so Range requests hit the stored 200 audio entry cleanly
        const cached = await cache.match(event.request.url, { ignoreVary: true });
        if (cached) {
          return serveCachedAudioWithRange(event.request, cached);
        }
        return fetch(event.request);
      })
    );
    return;
  }

  // Network-first for shell assets with proper event.waitUntil cache updates
  if (
    event.request.method === "GET" &&
    url.origin === self.location.origin &&
    !url.pathname.startsWith("/api/")
  ) {
    event.respondWith(
      fetch(event.request)
        .then((resp) => {
          if (resp && resp.ok) {
            const copy = resp.clone();
            event.waitUntil(
              caches.open(APP_CACHE).then((c) => c.put(event.request, copy)).catch(() => {})
            );
          }
          return resp;
        })
        .catch(() => caches.match(event.request))
    );
  }
});
