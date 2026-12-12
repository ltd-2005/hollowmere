/* Hollowmere service worker: pictures only.
   GitHub Pages tells browsers to check every file again after 10 minutes, which costs one round trip per photo on
   a far-away link. This worker answers picture requests (the hero pictures and everything in assets/photos,
   assets/pills and assets/stand) from its own cache at once, and refreshes a copy in the background once it is a
   day old. It never touches the page, scripts or styles, so a deploy still shows straight away.
   A photo replaced under the same name can show its old copy for up to a day: give the new one a new name, or
   bump CACHE below. */
const CACHE = "hm-pictures-v1", DAY = 864e5;
const PICTURE = /\/assets\/(?:photos\/|pills\/|stand\/)?[\w-]+\.(?:avif|webp|jpe?g|png)$/;
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || !PICTURE.test(url.pathname) || req.headers.has("range")) return;
  e.respondWith(caches.open(CACHE).then(async cache => {
    const hit = await cache.match(req, { ignoreSearch: true, ignoreVary: true });
    const refresh = () => fetch(req).then(res => { if (res.ok && res.status === 200) cache.put(req, res.clone()); return res; });
    if (!hit) return refresh();
    if (!(Date.now() - Date.parse(hit.headers.get("date") || "") < DAY)) e.waitUntil(refresh().catch(() => {}));
    return hit;
  }));
});
