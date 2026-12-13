// Quiz Video Studio — Offline-Ready Service Worker (PWA)
const CACHE_NAME = "quiz-video-studio-v4";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./manifest.webmanifest",
  "./fonts/cairo-local.css",
  "./fonts/cairo-arabic-400-normal.woff2",
  "./fonts/cairo-arabic-600-normal.woff2",
  "./fonts/cairo-arabic-700-normal.woff2",
  "./fonts/cairo-arabic-800-normal.woff2",
  "./fonts/cairo-arabic-900-normal.woff2",
  "./fonts/cairo-latin-400-normal.woff2",
  "./fonts/cairo-latin-600-normal.woff2",
  "./fonts/cairo-latin-700-normal.woff2",
  "./fonts/cairo-latin-800-normal.woff2",
  "./fonts/cairo-latin-900-normal.woff2",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./js/app.js",
  "./js/parser.js",
  "./js/renderer.js",
  "./js/audio.js",
  "./js/tts.js",
  "./js/exporter.js",
  "./js/samples.js",
  "./vendor/mp4-muxer.mjs"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes("/api/")) return;

  // Network-first for HTML/JS/CSS so updates land immediately, falling back to cache offline
  event.respondWith(
    fetch(req)
      .then((resp) => {
        if (resp && resp.ok && resp.type === "basic") {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return resp;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match("./index.html")))
  );
});
