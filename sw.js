// Service worker: makes the app work offline.
// App shell and card file: cached on install, served cache-first.
// Card images (Scryfall CDN): cached the first time they load, so they work offline afterwards.
// Bump CACHE when the app files change so old caches are dropped.
const CACHE = "swipe-v1";
const SHELL = ["./", "./index.html", "./model.js", "./deck.json", "./manifest.webmanifest",
  "./icon-192.png", "./icon-512.png"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const isCard = url.hostname === "cards.scryfall.io";
  const isSelf = url.origin === self.location.origin;
  if (!isCard && !isSelf) return;

  event.respondWith(
    caches.open(CACHE).then(async cache => {
      const hit = await cache.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        // Cache card images (opaque cross-origin responses are fine for <img>) and same-origin files.
        if (res && (res.ok || res.type === "opaque")) cache.put(req, res.clone());
        return res;
      } catch (e) {
        if (req.mode === "navigate") return cache.match("./index.html");
        throw e;
      }
    })
  );
});
