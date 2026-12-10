// The site's cache revision moves with its bytes: a release is one consistent set, so a change to any file the
// service worker precaches must come with a new REVISION (studio/README.md "Service worker"). The fingerprint of
// the inventory is recorded here for the current revision; change a file, and this test names the two lines to move.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import vm from "node:vm";
import { studioFiles } from "../../scripts/build-studio-dist.mjs";
import { ROOT } from "./fixtures.mjs";

const Assets = createRequire(import.meta.url)(join(ROOT, "studio/studio-assets.js"));
const RECORDED = { revision: 21, sha256: "49d614a74dff44114f3a7e17fa021f7e47fb5fc3d61c14b5bd30d9863371f63e" };

function fingerprint() {
  const hash = createHash("sha256");
  for (const [from, to] of studioFiles(Assets).sort(([, a], [, b]) => a.localeCompare(b))) {
    // The inventory file carries the revision itself; everything else it lists is fingerprinted.
    if (from === "studio/studio-assets.js") continue;
    hash.update(to).update("\0").update(readFileSync(join(ROOT, from))).update("\0");
  }
  return hash.digest("hex");
}

test("REVISION moves whenever a precached file's bytes change", () => {
  const now = fingerprint();
  assert.equal(Assets.REVISION, RECORDED.revision,
    `REVISION is ${Assets.REVISION}; record it here with the fingerprint ${now}`);
  assert.equal(now, RECORDED.sha256,
    `the site's files changed: move REVISION in studio/studio-assets.js to ${RECORDED.revision + 1} and record { revision: ${RECORDED.revision + 1}, sha256: "${now}" } in studio/test/sw.test.mjs`);
});

function loadStudioWorker({ origin = "https://studio.taurifer.com", networkFetch }) {
  const store = new Map();
  const listeners = new Map();
  const cacheObj = (name) => {
    if (!store.has(name)) store.set(name, new Map());
    const entries = store.get(name);
    const keyOf = (req) => {
      const raw = typeof req === "string" ? req : req.url;
      return new URL(raw, origin).href;
    };
    return {
      async put(req, res) {
        entries.set(keyOf(req), res);
      },
      async match(req, { ignoreSearch = false } = {}) {
        const url = new URL(typeof req === "string" ? req : req.url, origin);
        if (entries.has(url.href)) return entries.get(url.href);
        if (!ignoreSearch) return undefined;
        const base = url.origin + url.pathname;
        for (const [k, v] of entries.entries()) {
          const entryUrl = new URL(k);
          if (entryUrl.origin + entryUrl.pathname === base) return v;
        }
        return undefined;
      },
    };
  };
  const caches = {
    async open(name) { return cacheObj(name); },
    async keys() { return [...store.keys()]; },
    async delete(name) { return store.delete(name); },
  };
  const self = {
    location: new URL("/sw.js", origin),
    addEventListener(type, fn) { listeners.set(type, fn); },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  const scope = {
    self,
    caches,
    URL,
    Request: function WorkerRequest(input, init) {
      return new Request(typeof input === "string" ? new URL(input, origin).href : input, init);
    },
    Response,
    fetch: networkFetch,
    importScripts(path) {
      if (path === "studio/studio-assets.js") scope.TauriferStudioAssets = Assets;
    },
    addEventListener: self.addEventListener.bind(self),
    skipWaiting: self.skipWaiting,
    clients: self.clients,
  };
  const code = readFileSync(join(ROOT, "studio/sw.js"), "utf8");
  vm.runInNewContext(code, scope);
  return {
    store,
    async dispatchInstall() {
      const waits = [];
      listeners.get("install")({ waitUntil: (p) => waits.push(p) });
      await Promise.all(waits);
    },
    async dispatchFetch(request) {
      let responded;
      listeners.get("fetch")({
        request,
        respondWith(p) { responded = p; },
      });
      return responded;
    },
  };
}

function makeRedirectedResponse(body, headers = { "content-type": "text/html; charset=utf-8" }) {
  const response = new Response(body, { status: 200, statusText: "OK", headers });
  Object.defineProperty(response, "redirected", { value: true });
  return response;
}

test("install strips redirect flags from precached index.html and offline navigation serves non-redirected HTML (Finding #12A)", async () => {
  const origin = "https://studio.taurifer.com";
  const worker = loadStudioWorker({
    origin,
    networkFetch: async (req) => {
      const url = new URL(typeof req === "string" ? req : req.url, origin);
      if (url.pathname === "/index.html") return makeRedirectedResponse("<!doctype html><title>v19</title>");
      return new Response("ok", { status: 200 });
    },
  });
  await worker.dispatchInstall();

  const cachedIndex = worker.store.get(Assets.CACHE_PREFIX + Assets.REVISION).get(origin + "/index.html");
  assert.ok(cachedIndex, "index.html is stored in the revision cache");
  assert.equal(cachedIndex.redirected, false, "precached index.html must not carry redirected: true");

  // Simulate offline navigation to / (fails if network were used).
  const navReq = { method: "GET", url: origin + "/", mode: "navigate" };
  const served = await worker.dispatchFetch(navReq);
  assert.equal(served.redirected, false, "navigation response must not have redirected: true");
  assert.equal(await served.text(), "<!doctype html><title>v19</title>");
});

test("navigation serves consistently from active SW cache without mixing new HTML and old cached scripts (Finding #12B)", async () => {
  const origin = "https://studio.taurifer.com";
  let deployedVersion = "old";
  const worker = loadStudioWorker({
    origin,
    networkFetch: async (req) => {
      const url = new URL(typeof req === "string" ? req : req.url, origin);
      if (url.pathname === "/index.html" || url.pathname === "/") {
        return new Response(`<!doctype html><title>${deployedVersion}</title>`, { status: 200 });
      }
      if (url.pathname === "/studio/studio-model.js") {
        return new Response(`/* model ${deployedVersion} */`, { status: 200 });
      }
      if (url.pathname === "/assets/exercise-catalog.json") {
        return new Response(`{"version":"${deployedVersion}"}`, { status: 200 });
      }
      return new Response("ok", { status: 200 });
    },
  });
  await worker.dispatchInstall();

  // A new deploy lands on the origin while the old SW is still active.
  deployedVersion = "new";
  const navServed = await worker.dispatchFetch({ method: "GET", url: origin + "/", mode: "navigate" });
  const scriptServed = await worker.dispatchFetch({ method: "GET", url: origin + "/studio/studio-model.js", mode: "same-origin" });
  assert.equal(await navServed.text(), "<!doctype html><title>old</title>", "navigation must serve cached HTML matching cached scripts");
  assert.equal(await scriptServed.text(), "/* model old */");

  // Version-queried non-catalog scripts must NOT hit unversioned cached scripts via ignoreSearch.
  const queriedScript = await worker.dispatchFetch({ method: "GET", url: origin + "/studio/studio-model.js?v=999", mode: "same-origin" });
  assert.equal(await queriedScript.text(), "/* model new */", "ignoreSearch must not serve stale scripts for query-versioned script URLs");

  // The exercise catalog fetched with ?v=067 still resolves against the precached catalog entry.
  const catalogServed = await worker.dispatchFetch({ method: "GET", url: origin + "/assets/exercise-catalog.json?v=067", mode: "same-origin" });
  assert.equal(await catalogServed.text(), '{"version":"old"}');
});
