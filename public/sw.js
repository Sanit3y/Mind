// Mind service worker: lets the app install and open offline.
// Pages are fetched fresh when online (so updates show up right away) and
// fall back to the saved copy when offline. Anything on another site,
// including the AI and sign-in servers, is never touched or saved.
const CACHE = "mind-v4.0";
const SHELL = ["./", "manifest.json", "icons/icon.svg", "icons/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;

  const save = (res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  };

  // Pages: network first, saved copy if offline.
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).then(save).catch(() => caches.match(req).then((r) => r || caches.match("./"))));
    return;
  }
  // Files with a fingerprint in the name (assets/…) never change: saved copy first.
  if (url.pathname.includes("/assets/")) {
    event.respondWith(caches.match(req).then((r) => r || fetch(req).then(save)));
    return;
  }
  // Everything else: network first.
  event.respondWith(fetch(req).then(save).catch(() => caches.match(req)));
});
