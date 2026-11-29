/* Trainer site service worker (Plan 086 slice 5; studio/README.md "Service worker"). Published at /sw.js.
 *
 *   - its own cache, `taurifer-studio-v<REVISION>`; it never opens or deletes the app's caches;
 *   - it precaches exactly the inventory in studio-assets.js, read with importScripts; it keeps no list of its own;
 *   - navigation is network-first, with the installed page as the offline fallback; every other file of the site
 *     is served from the installed revision's cache, so a release is one consistent set;
 *   - only successful responses are stored, and only at install;
 *   - the relay and every other origin are never intercepted or cached. It never logs.
 */
/* global importScripts, TauriferStudioAssets */
importScripts("studio/studio-assets.js");

const ASSETS = TauriferStudioAssets;
const CACHE = ASSETS.CACHE_PREFIX + ASSETS.REVISION;
const PAGE = "index.html";
const FILES = [...ASSETS.root.filter((name) => name !== "sw.js"), ...ASSETS.own, ...ASSETS.shared, ...(ASSETS.lazy || [])];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // addAll stores nothing unless every response is ok, so an install is all of the inventory or none of it.
    await cache.addAll(FILES.map((name) => new Request(name, { cache: "reload" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith(ASSETS.CACHE_PREFIX) && name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        return await fetch(request);
      } catch {
        const cache = await caches.open(CACHE);
        return (await cache.match(PAGE)) || Response.error();
      }
    })());
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // The catalogue is fetched with a version query; the inventory names the file.
    const hit = (await cache.match(request)) || (await cache.match(request, { ignoreSearch: true }));
    return hit || fetch(request);
  })());
});
