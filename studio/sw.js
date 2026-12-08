/* Trainer site service worker (Plan 086 slice 5; studio/README.md "Service worker"). Published at /sw.js.
 *
 *   - its own cache, `taurifer-studio-v<REVISION>`; it never opens or deletes the app's caches;
 *   - it precaches exactly the inventory in studio-assets.js, read with importScripts; it keeps no list of its own;
 *   - navigation and every other file of the site are served from the installed revision's cache (stripped of any
 *     redirect flag), so a release is one consistent set and offline launch never hits ERR_FAILED on redirected HTML;
 *   - only successful responses are stored, and only at install;
 *   - the relay and every other origin are never intercepted or cached. It never logs.
 */
/* global importScripts, TauriferStudioAssets */
importScripts("studio/studio-assets.js");

const ASSETS = TauriferStudioAssets;
const CACHE = ASSETS.CACHE_PREFIX + ASSETS.REVISION;
const PAGE = "index.html";
const FILES = [...ASSETS.root.filter((name) => name !== "sw.js"), ...ASSETS.own, ...ASSETS.shared, ...(ASSETS.lazy || [])];
const SCOPE_PATH = new URL("./", self.location.href).pathname;
const CATALOG_ENTRY = FILES.find((name) => name.startsWith("assets/"));
const CATALOG_PATH = CATALOG_ENTRY ? new URL(CATALOG_ENTRY, self.location.href).pathname : null;

async function withoutRedirect(response) {
  if (!response?.redirected) return response;
  return new Response(await response.blob(), { status: response.status, statusText: response.statusText, headers: response.headers });
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      await Promise.all(FILES.map(async (name) => {
        const response = await fetch(new Request(name, { cache: "reload" }));
        if (!response.ok || response.type === "opaque") throw new Error("Release asset unavailable: " + name);
        await cache.put(name, await withoutRedirect(response));
      }));
    } catch (error) {
      await caches.delete(CACHE);
      throw error;
    }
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
      const cache = await caches.open(CACHE);
      if (url.pathname === SCOPE_PATH || url.pathname === SCOPE_PATH + PAGE) {
        const hit = (await cache.match(request)) || (await cache.match(PAGE));
        if (hit) return await withoutRedirect(hit);
      }
      try {
        return await fetch(request);
      } catch {
        const hit = await cache.match(PAGE);
        return hit ? await withoutRedirect(hit) : Response.error();
      }
    })());
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // The catalogue is fetched with a version query; the inventory names the file.
    const hit = (await cache.match(request)) || (CATALOG_PATH && url.pathname === CATALOG_PATH ? await cache.match(request, { ignoreSearch: true }) : null);
    return hit || fetch(request);
  })());
});
