#!/usr/bin/env node
/**
 * The production install-transfer Worker is routed at the app's own origin
 * (`taurifer.com/v1/*`). The service worker must leave every `/v1/` request to
 * the network: no cached copy, no navigation shell, and no offline fallback
 * may answer a transfer endpoint. Runs the real sw.js listeners in a VM,
 * including cold launch on a stalled connection and release precaching.
 */
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { loadRootScripts } from "./lib/load-root.mjs";
import { parseIndexHtml } from "../tools/release-inventory.mjs";
import { readFileSync } from "node:fs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
// The contract's ENDPOINTS also names the `/envelope` validation mode, which is not a URL.
const ENDPOINTS = Object.values(createRequire(import.meta.url)(join(ROOT, "install-transfer-contract.js")).ENDPOINTS)
  .filter((path) => path.startsWith("/v1/"));
assert.equal(ENDPOINTS.length, 4, "the four transfer endpoints live under /v1/");

function loadWorker(scope, overrides = {}) {
  const listeners = new Map();
  const self = {
    registration: { scope },
    location: new URL("sw.js", scope),
    addEventListener(type, listener) { listeners.set(type, listener); },
    clients: { claim: async () => {} },
    skipWaiting: async () => {},
  };
  loadRootScripts(["sw.js"], { globals: {
    self, URL, Response, Request, Headers, console, AbortController, setTimeout, clearTimeout,
    caches: {}, fetch: async () => { throw new Error("network not used in this proof"); }, ...overrides,
  } });
  const fetchListener = listeners.get("fetch");
  assert.equal(typeof fetchListener, "function", "sw.js registers a fetch listener");
  return fetchListener;
}

function dispatch(listener, url, { method = "GET", mode = "cors" } = {}) {
  let responded = false;
  // A handled request starts cache work this proof does not model; only the respondWith decision matters.
  listener({ request: { url, method, mode }, respondWith(promise) { responded = true; Promise.resolve(promise).catch(() => {}); } });
  return responded;
}

function workerResponse(listener, url, mode = "cors") {
  let response;
  listener({ request: { url, method: "GET", mode }, respondWith(result) { response = result; } });
  assert.ok(response, `${url} is handled by the worker`);
  return response;
}

const cases = [];
for (const scope of ["https://taurifer.com/", "https://preview.taurifer.pages.dev/"]) {
  const listener = loadWorker(scope);
  const origin = new URL(scope).origin;
  for (const path of [...ENDPOINTS, "/v1/", "/v1/unknown"]) {
    for (const request of [{ method: "POST" }, { method: "OPTIONS" }, { method: "GET" }, { method: "GET", mode: "navigate" }]) {
      const url = origin + path;
      cases.push(url);
      assert.equal(dispatch(listener, url, request), false, `${request.method} ${request.mode || "cors"} ${url} must go to the network`);
    }
  }
  // Crawl-control and error host files always go straight to the network (never answered by app-shell fallback).
  for (const hostPath of ["/robots.txt", "/sitemap.xml", "/404.html"]) {
    assert.equal(dispatch(listener, origin + hostPath, { mode: "cors" }), false, `${hostPath} must go to the network`);
    assert.equal(dispatch(listener, origin + hostPath, { mode: "navigate" }), false, `navigate ${hostPath} must go to the network`);
  }
  // The bypass is scoped to the transfer prefix: the shell and assets are still served by the worker.
  assert.equal(dispatch(listener, origin + "/", { mode: "navigate" }), true, "the app shell navigation is still handled");
  assert.equal(dispatch(listener, origin + "/v1.css"), true, "a non-/v1/ path is still handled");
  assert.equal(dispatch(listener, origin + "/icons/icon.svg"), true, "release assets are still handled");
}

// An installed browser must see the host's online 404 even when its offline shell is cached.
{
  const scope = "https://taurifer.com/";
  const cache = { match: async () => new Response("cached app shell") };
  const listener = loadWorker(scope, {
    caches: { open: async () => cache, match: cache.match },
    fetch: async () => new Response("host 404 page", { status: 404 }),
  });
  for (const path of ["missing-page", "missing-file.js"]) {
    const page = await workerResponse(listener, new URL(path, scope).href, "navigate");
    assert.equal(page.status, 404, `${path} retains the host's 404 status`);
    assert.equal(await page.text(), "host 404 page", `${path} retains the host's 404 page`);
  }
}

// An already-installed release starts instantly from cache (shell, versioned code,
// unversioned code, and optional aliases) without waiting on a stalled origin;
// an uncached or non-shell navigation still aborts a stalled origin at the 1500ms deadline.
{
  const scope = "https://taurifer.com/";
  const index = parseIndexHtml(readFileSync(join(ROOT, "index.html"), "utf8"));
  const app = index.scripts.find(script => script.path === "/app.js" && script.revision !== null);
  const versioned = new URL(app.src, scope).href;
  const unversioned = new URL("schedule.js", scope).href;
  const publicCss = new URL("landing/public.css", scope).href;
  const posthogAlias = new URL("posthog-config.js?v=pages-sha", scope).href;
  const code = (text, type = "text/javascript") => new Response(text, { headers: { "content-type": type } });
  const stored = new Map([
    [scope, new Response("cached shell", { headers: { "content-type": "text/html" } })],
    [new URL("index.html", scope).href, new Response("cached index", { headers: { "content-type": "text/html" } })],
    [versioned, code("precached versioned code")],
    [unversioned, code("precached unversioned code")],
    [publicCss, code("body{}", "text/css")],
    [new URL("posthog-config.js", scope).href, code("window.__POSTHOG_CONFIG__={};")],
  ]);
  const cache = {
    match: async (req, opts) => {
      const key = typeof req === "string" ? new URL(req, scope).href : req.url;
      if (stored.has(key)) return stored.get(key).clone();
      if (opts?.ignoreSearch) {
        const stripped = key.split("?", 1)[0];
        if (stored.has(stripped)) return stored.get(stripped).clone();
      }
      return null;
    },
  };
  let networkCalls = 0, timeout, fetchSignal, rejectFetch;
  const listener = loadWorker(scope, {
    caches: { open: async () => cache, match: cache.match },
    fetch: async (request, options) => {
      networkCalls++;
      fetchSignal = options?.signal;
      return new Promise((_resolve, reject) => { rejectFetch = reject; });
    },
    setTimeout: (callback, ms) => {
      assert.equal(ms, 1500);
      timeout = callback;
    },
    clearTimeout: () => {},
  });
  assert.equal(await (await workerResponse(listener, scope, "navigate")).text(), "cached shell", "installed shell root answers immediately from cache");
  assert.equal(await (await workerResponse(listener, new URL("index.html?goto=log", scope).href, "navigate")).text(), "cached shell", "installed shell with query answers immediately from cache");
  assert.equal(await (await workerResponse(listener, versioned)).text(), "precached versioned code");
  assert.equal(await (await workerResponse(listener, unversioned)).text(), "precached unversioned code");
  assert.equal(await (await workerResponse(listener, publicCss)).text(), "body{}");
  assert.equal(await (await workerResponse(listener, posthogAlias)).text(), "window.__POSTHOG_CONFIG__={};");
  assert.equal(networkCalls, 0, "installed shell and all precached code assets serve with zero network waits");

  // A non-shell navigation still hits the network with a 1500ms deadline and falls back to the cached shell.
  const stalled = workerResponse(listener, new URL("deep-link", scope).href, "navigate");
  assert.equal(typeof timeout, "function", "a stalled non-shell navigation has a deadline");
  timeout();
  assert.equal(await (await stalled).text(), "cached shell");
  assert.equal(fetchSignal.aborted, true, "the worker cancels the stalled fetch");
  rejectFetch(new Error("network failed after the cached response was served"));
}

// Cross-release upgrade reuses exact-URL versioned and immutable assets from the previous
// release cache, preserves the persistent media cache on activate, and warms only exercise media.
{
  const scope = "https://taurifer.com/";
  const listeners = new Map();
  const fetched = [];
  const cacheStores = new Map();
  const makeCache = (name) => {
    let map = cacheStores.get(name);
    if (!map) { map = new Map(); cacheStores.set(name, map); }
    return {
      async put(key, response) { map.set(typeof key === "string" ? key : key.url, response); },
      async match(key) {
        const hit = map.get(typeof key === "string" ? key : key.url);
        return hit ? hit.clone() : undefined;
      },
    };
  };
  const catalogHref = new URL("assets/exercise-catalog.json?v=067", scope).href;
  const motionHref = new URL("vendor/motion/motion.js", scope).href;
  const prevCache = makeCache("repforge-v100");
  await prevCache.put(catalogHref, new Response('{"cached":true}', { status: 200, headers: { "content-type": "application/json" } }));
  await prevCache.put(motionHref, new Response("/*motion*/", { status: 200, headers: { "content-type": "application/javascript" } }));
  const mediaCache = makeCache("repforge-media-v1");
  await mediaCache.put(new URL("assets/exercise-stills/0002.webp", scope).href, new Response("webp", { status: 200, headers: { "content-type": "image/webp" } }));
  makeCache("sibling-app-offline");

  const deleted = [];
  const self = {
    registration: { scope },
    location: new URL("sw.js", scope),
    addEventListener(type, listener) { listeners.set(type, listener); },
    clients: { claim: async () => {} },
    skipWaiting: async () => {},
  };
  const contentTypeFor = (pathname) => {
    if (pathname.endsWith(".css")) return "text/css";
    if (pathname.endsWith(".js")) return "application/javascript";
    if (pathname.endsWith(".json")) return "application/json";
    if (pathname.endsWith(".webmanifest")) return "application/manifest+json";
    if (pathname.endsWith(".svg")) return "image/svg+xml";
    if (pathname.endsWith(".png")) return "image/png";
    if (pathname.endsWith(".webp")) return "image/webp";
    if (pathname.endsWith(".woff2")) return "font/woff2";
    return "text/html";
  };
  loadRootScripts(["sw.js"], {
    globals: {
      self, URL, Response, Request, Headers, console,
      caches: {
        open: async (name) => makeCache(name),
        keys: async () => [...cacheStores.keys()],
        delete: async (name) => { deleted.push(name); return cacheStores.delete(name); },
      },
      fetch: async (url) => {
        fetched.push(url);
        const parsed = new URL(url);
        return new Response("fresh", { status: 200, headers: { "content-type": contentTypeFor(parsed.pathname) } });
      },
    },
  });
  let installDone;
  listeners.get("install")({ waitUntil(p) { installDone = p; } });
  await installDone;
  assert.equal(fetched.includes(catalogHref), false, "unchanged versioned exercise-catalog.json is reused from previous release cache");
  assert.equal(fetched.includes(motionHref), false, "immutable motion.js is reused from previous release cache");
  assert.equal(fetched.includes(new URL("index.html", scope).href) || fetched.includes(scope), true, "unversioned shell is still fetched fresh on release upgrade");

  let activateDone;
  listeners.get("activate")({ waitUntil(p) { activateDone = p; } });
  await activateDone;
  assert.deepEqual(deleted, ["repforge-v100"], "activate deletes only obsolete release caches and keeps media and sibling caches");
  assert.ok(cacheStores.has("repforge-media-v1"), "persistent media cache survives release activation");
  assert.ok(cacheStores.has("sibling-app-offline"), "unrelated sibling cache survives release activation");

  let warmDone;
  const fetchedBeforeWarm = fetched.length;
  listeners.get("message")({
    data: {
      type: "taurifer:warm-media",
      urls: [
        "assets/exercise-stills/0002.webp",
        "assets/exercise-stills/0047.webp",
        "https://evil.example/assets/exercise-stills/9999.webp",
        "app.js",
      ],
    },
    waitUntil(p) { warmDone = p; },
  });
  await warmDone;
  assert.deepEqual(fetched.slice(fetchedBeforeWarm), [new URL("assets/exercise-stills/0047.webp", scope).href],
    "warm-media fetches only uncached same-origin exercise media");
  assert.ok(cacheStores.get("repforge-media-v1").has(new URL("assets/exercise-stills/0047.webp", scope).href),
    "warmed exercise still is stored in the persistent media cache");
}

// Install precaching fetches each unique asset path at most once (deduplicating versioned + unversioned pairs)
// while storing every declared URL in the release cache for offline lookup.
{
  const scope = "https://taurifer.com/";
  const listeners = new Map();
  const fetched = [];
  const stored = new Map();
  let pending = 0, peakPending = 0;
  const cache = {
    async put(key, response) { stored.set(key, response); },
    async match(key) { return stored.get(typeof key === "string" ? key : key.url); },
  };
  const self = {
    registration: { scope },
    location: new URL("sw.js", scope),
    addEventListener(type, listener) { listeners.set(type, listener); },
    clients: { claim: async () => {} },
    skipWaiting: async () => {},
  };
  const contentTypeFor = (pathname) => {
    if (pathname.endsWith(".css")) return "text/css";
    if (pathname.endsWith(".js")) return "application/javascript";
    if (pathname.endsWith(".json")) return "application/json";
    if (pathname.endsWith(".webmanifest")) return "application/manifest+json";
    if (pathname.endsWith(".svg")) return "image/svg+xml";
    if (pathname.endsWith(".png")) return "image/png";
    if (pathname.endsWith(".webp")) return "image/webp";
    if (pathname.endsWith(".woff2")) return "font/woff2";
    return "text/html";
  };
  loadRootScripts(["sw.js"], {
    globals: {
      self, URL, Response, Request, Headers, console,
      caches: { open: async () => cache, delete: async () => true },
      fetch: async (url) => {
        fetched.push(url);
        peakPending = Math.max(peakPending, ++pending);
        await Promise.resolve();
        pending--;
        const parsed = new URL(url);
        return new Response("ok", { status: 200, headers: { "content-type": contentTypeFor(parsed.pathname) } });
      },
    },
  });
  let installDone;
  listeners.get("install")({ waitUntil(p) { installDone = p; } });
  await installDone;
  const fetchedPaths = fetched.map((u) => new URL(u).pathname);
  const uniquePaths = new Set(fetchedPaths);
  assert(peakPending <= 8, `install fetched ${peakPending} release assets at once`);
  assert.equal(fetched.length, uniquePaths.size,
    `install should fetch each unique path once, got ${fetched.length} fetches for ${uniquePaths.size} unique paths`);
  assert.ok(stored.has("https://taurifer.com/app.js"), "unversioned app.js alias stays cached offline");
  assert.ok([...stored.keys()].some((k) => /^https:\/\/taurifer\.com\/app\.js\?v=\d+$/.test(k)), "versioned app.js stays cached offline");
}

// Install lifecycle: a fresh install (no active worker) calls skipWaiting immediately;
// an upgrade with an active worker waits until a client posts taurifer:skip-waiting.
{
  const scope = "https://taurifer.com/";
  const contentTypeFor = (pathname) => {
    if (pathname.endsWith(".css")) return "text/css";
    if (pathname.endsWith(".js")) return "application/javascript";
    if (pathname.endsWith(".json")) return "application/json";
    if (pathname.endsWith(".webmanifest")) return "application/manifest+json";
    if (pathname.endsWith(".svg")) return "image/svg+xml";
    if (pathname.endsWith(".png")) return "image/png";
    if (pathname.endsWith(".webp")) return "image/webp";
    if (pathname.endsWith(".woff2")) return "font/woff2";
    return "text/html";
  };
  async function runInstall({ active }) {
    const listeners = new Map();
    const stored = new Map();
    let skipWaitingCalls = 0;
    const cache = {
      async put(key, response) { stored.set(key, response); },
      async match(key) { return stored.get(typeof key === "string" ? key : key.url); },
    };
    const self = {
      registration: active ? { scope, active } : { scope },
      location: new URL("sw.js", scope),
      addEventListener(type, listener) { listeners.set(type, listener); },
      clients: { claim: async () => {} },
      skipWaiting: async () => { skipWaitingCalls++; },
    };
    loadRootScripts(["sw.js"], {
      globals: {
        self, URL, Response, Request, Headers, console,
        caches: { open: async () => cache, delete: async () => true },
        fetch: async (url) => new Response("ok", { status: 200, headers: { "content-type": contentTypeFor(new URL(url).pathname) } }),
      },
    });
    let installDone;
    listeners.get("install")({ waitUntil(p) { installDone = p; } });
    await installDone;
    return { listeners, skipWaitingCalls: () => skipWaitingCalls };
  }

  const fresh = await runInstall({ active: null });
  assert.equal(fresh.skipWaitingCalls(), 1, "fresh install activates immediately via skipWaiting");

  const upgrade = await runInstall({ active: { state: "activated" } });
  assert.equal(upgrade.skipWaitingCalls(), 0, "upgrade with an active worker stays waiting instead of calling skipWaiting");
  upgrade.listeners.get("message")({ data: { type: "taurifer:unrelated" } });
  assert.equal(upgrade.skipWaitingCalls(), 0, "unrelated messages do not trigger skipWaiting");
  let skipDone;
  upgrade.listeners.get("message")({ data: { type: "taurifer:skip-waiting" }, waitUntil(p) { skipDone = p; } });
  await skipDone;
  assert.equal(upgrade.skipWaitingCalls(), 1, "taurifer:skip-waiting message triggers skipWaiting on the waiting worker");
}

console.log(`sw transfer passthrough: ${cases.length} /v1/ requests left to the network`);
