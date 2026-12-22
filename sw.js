// Service worker: makes the app work offline.
// App shell and card file: cached on install, served cache-first.
// Card images (Scryfall CDN): cached the first time they load, so they work offline afterwards.
// Bump CACHE when the app files change so old caches are dropped.
const CACHE = "swipe-v37";
const SHELL = ["./", "./index.html", "./model.js", "./commanders.html", "./better-scryfall.html", "./commander_data.json", "./cards-0.json", "./cards-1.json", "./cards-2.json", "./cards-3.json", "./cards-4.json", "./cards-5.json", "./cards-6.json", "./cards-7.json", "./cards-8.json", "./cards-9.json", "./cards-10.json", "./cards-11.json", "./vocab.json", "./start.json", "./manifest.webmanifest",
  "./favicon-16.png", "./favicon-32.png", "./favicon-128.png", "./icon-192.png", "./icon-512.png"];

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

  // Card list and card images change rarely: serve from cache, fetch once on a miss.
  const cacheFirst = isCard || /\/(cards-\d|vocab|start)\.json$/.test(url.pathname);

  event.respondWith(
    caches.open(CACHE).then(async cache => {
      if (cacheFirst) {
        const hit = await cache.match(req);
        if (hit) return hit;
      }
      try {
        // Everything else (page, scripts, manifest): network first, so updates show on the next load.
        const res = await fetch(req);
        if (res && (res.ok || res.type === "opaque")) cache.put(req, res.clone());
        return res;
      } catch (e) {
        const cached = await cache.match(req);
        if (cached) return cached;
        if (req.mode === "navigate") return cache.match("./index.html");
        throw e;
      }
    })
  );
});
