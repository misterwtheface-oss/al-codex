/* Lapidary Codex service worker (D-067; house design: skill_vault/build-calc-planner/references/cache-and-pwa.md).
   Page loads are network-first (fresh online, cached copy offline); every other same-origin file is cache-first,
   safe because index.html and data.js name each file by ?v=<content hash>. After the first visit the page asks
   for precache-list.json (every asset URL the app can show), so the whole codex works offline.
   BUILD is stamped by tools/app/stamp_cache.py; a new BUILD drops the old shell cache on activate. */
const BUILD = "8354e3a0";
const SHELL = `alc-shell-${BUILD}`;
const ASSETS = "alc-assets"; // art survives code deploys; its URLs carry their own hash
const KEEP = new Set([SHELL, ASSETS]);
const LIST_MARKER = "__list_version__";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    await Promise.all((await caches.keys()).filter((n) => !KEEP.has(n)).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

const isNavigation = (req) => req.mode === "navigate";
const isAsset = (url) => url.pathname.includes("/assets/");

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const fresh = await fetch(request);
  if (fresh.ok) cache.put(request, fresh.clone());
  return fresh;
}

self.addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith("/precache-list.json")) return; // always the network copy

  if (isNavigation(request)) {
    e.respondWith((async () => {
      const shell = await caches.open(SHELL);
      try {
        const fresh = await fetch(request);
        if (fresh.ok) shell.put("./", fresh.clone());
        return fresh;
      } catch {
        return (await shell.match("./")) || Response.error();
      }
    })());
    return;
  }
  e.respondWith(cacheFirst(request, isAsset(url) ? ASSETS : SHELL));
});

// Background-precache every asset URL once per list version (the page posts {type: "precache"} when ready).
async function precacheAssets() {
  let list;
  try {
    const r = await fetch("precache-list.json", { cache: "no-cache" });
    if (!r.ok) return;
    list = await r.json();
  } catch { return; }
  const cache = await caches.open(ASSETS);
  const marker = await cache.match(LIST_MARKER);
  if (marker && (await marker.text()) === list.v) return;
  const urls = list.urls || [];
  for (let i = 0; i < urls.length; i += 40) {
    await Promise.all(urls.slice(i, i + 40).map(async (u) => {
      try {
        if (!(await cache.match(u))) {
          const res = await fetch(u);
          if (res.ok) await cache.put(u, res);
        }
      } catch { /* one missing file must not stop the rest */ }
    }));
  }
  // drop art no longer named by the list (an old ?v= after the art changed)
  const want = new Set(urls.map((u) => new URL(u, self.registration.scope).href));
  for (const req of await cache.keys()) if (!want.has(req.url) && !req.url.endsWith(LIST_MARKER)) await cache.delete(req);
  await cache.put(LIST_MARKER, new Response(list.v));
}

self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "precache") e.waitUntil(precacheAssets());
});
