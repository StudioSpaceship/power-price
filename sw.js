// Keeps the app opening without a connection. Prices themselves are never cached here.
// Raise the number in CACHE with every release: open apps then switch to the new version by themselves.
const CACHE = "power-price-3";
const FILES = ["./", "style.css", "app.js", "archivo.woff2", "manifest.webmanifest", "icon-192.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" }))))); self.skipWaiting(); });
self.addEventListener("activate", e => e.waitUntil((async () => {
  const old = (await caches.keys()).filter(k => k.startsWith("power-price-") && k !== CACHE);
  await Promise.all(old.map(k => caches.delete(k)));
  await clients.claim();
  // Not awaited: the reload itself waits for this worker to finish activating.
  if (old.length) for (const c of await clients.matchAll({ type: "window" })) c.navigate(c.url).catch(() => {});
})()));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  // "no-cache": always ask the server, because GitHub Pages lets browsers reuse files for 10 minutes.
  e.respondWith(fetch(e.request.url, { cache: "no-cache" }).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
