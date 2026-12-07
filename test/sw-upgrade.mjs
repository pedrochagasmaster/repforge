#!/usr/bin/env node
/**
 * Install the released worker first, then serve the current worker from the
 * same URL and prove that the real update lifecycle removes the old cache.
 * The switchable server keeps this regression independent of an installed
 * worker in the developer's profile.
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { activateWaitingWorker, launchChromium, traceWorkerLifecycle, waitForAppBoot, waitForAsyncCondition, waitForWorkerTakeover } from "./browser.mjs";
import { parseCacheDeclaration } from "../tools/release-inventory.mjs";
import { startStaticServer } from "./lib/static-server.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
// Exact bytes from released starting-main e7b6d162 (the v120 worker). Keeping
// this fixture immutable makes the regression independent of shallow checkouts
// and mutable remote refs.
const oldWorker = readFileSync(join(ROOT, "test/fixtures/sw-v120.js"), "utf8");
assert.equal(createHash("sha256").update(oldWorker).digest("hex"), "02639be4f2c4ae0a25cc969eb2986c5fcf85d7f64f3018404737bf502b769a81", "v120 fixture provenance hash");
const currentWorker = readFileSync(join(ROOT, "sw.js"), "utf8");
const cacheName = (worker) => parseCacheDeclaration(worker).cacheName ?? undefined;
const oldCache = cacheName(oldWorker);
const currentCache = cacheName(currentWorker);
assert(oldCache && currentCache && oldCache !== currentCache, `worker cache versions differ (${oldCache}, ${currentCache})`);

let mode = "old";
let requiredCodeRequested = false;
let releaseOldFetch;
const oldFetchRelease = new Promise(resolve => { releaseOldFetch = resolve; });
let markOldFetchStarted;
const oldFetchStarted = new Promise(resolve => { markOldFetchStarted = resolve; });
// Static files carry no cache policy here (the helper's default no-store is switched off); the answers below that
// matter to the worker set their own.
const host = await startStaticServer({
  headers: {},
  intercept: ({ response, pathname, send }) => {
    if (pathname === "/__old-worker-fetch__") {
      markOldFetchStarted();
      oldFetchRelease.then(() => {
        response.writeHead(200, { "content-type": "text/plain", "cache-control": "no-store" });
        response.end("released");
      });
      return true;
    }
    if (pathname === "/sw.js") {
      response.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-store" });
      response.end(mode === "old" ? oldWorker : currentWorker);
      return true;
    }
    if (pathname === "/__sw-test__") return send(200, "text/html", "<!doctype html><title>Service worker contract test</title>");
    if (mode === "required-html" && pathname === "/app.js") {
      requiredCodeRequested = true;
      return send(200, "text/html", "<!doctype html><title>Fallback document</title>");
    }
    if (mode === "optional-html" && [
      "/vendor/motion/motion.js",
      "/vendor/dnd-kit/dnd-kit.js",
      "/vendor/dnd-kit/dnd-kit.runtime.js",
      "/posthog-config.js",
    ].includes(pathname)) return send(200, "text/html", "<!doctype html><title>Fallback document</title>");
    if (mode === "optional-html" && ["/", "/index.html"].includes(pathname)) {
      return send(200, "text/html", readFileSync(join(ROOT, "index.html"), "utf8").replace(
        '  <script src="posthog-init.js"></script>',
        '  <script src="posthog-config.js?v=sw-contract" data-optional-runtime="RepForgeTelemetry"></script>\n  <script src="posthog-init.js"></script>',
      ));
    }
    return false;
  },
});
const base = host.base;
const browser = await launchChromium();
const context = await browser.newContext();
const page = await context.newPage();
try {
  // Own the worker lifecycle on a quiet client. The app's boot marker does not acknowledge its deferred fetches;
  // v120 must finish every fetch event before skipWaiting can hand control to its successor.
  await page.goto(`${base}__sw-test__`);
  await page.evaluate(() => navigator.serviceWorker.register("./sw.js"));
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    await registration.update();
  });
  await waitForWorkerTakeover(page, { cache: oldCache, timeout: 10000 });
  await page.reload({ waitUntil: "domcontentloaded" });
  // Keep release-skew coverage: the current app must boot through the released worker, before its successor installs.
  const releasedWorker = context.serviceWorkers().find(worker => worker.url() === `${base}sw.js`);
  assert(releasedWorker, "the released worker is observable for the fetch drain");
  await releasedWorker.evaluate(() => {
    const pending = self.__upgradeFetches = new Map(), completed = self.__upgradeCompletedFetches = [];
    const respondWith = FetchEvent.prototype.respondWith;
    let sequence = 0;
    FetchEvent.prototype.respondWith = function(response) {
      const id = ++sequence, record = { url: this.request.url, clientId: this.clientId, started: performance.now() };
      pending.set(id, record);
      // v120 resolves respondWith only after its network response and awaited cache.put finish.
      // Observe that real promise, without adding a message handler or changing its cache/fetch policy.
      const finish = () => {
        pending.delete(id);
        completed.push({ ...record, durationMs: Math.round(performance.now() - record.started) });
      };
      return respondWith.call(this, Promise.resolve(response).then(value => { finish(); return value; },
        error => { finish(); throw error; }));
    };
  });
  const bootPage = await context.newPage();
  let bootClientId;
  try {
    await bootPage.goto(base);
    await waitForAppBoot(bootPage, { base });
    await bootPage.waitForFunction(() => !!navigator.serviceWorker.controller, { timeout: 10000 });
    assert.equal(await bootPage.evaluate(() => navigator.serviceWorker.controller?.scriptURL.endsWith("/sw.js")), true, "released worker controls the first launch");
    assert.equal(await bootPage.evaluate((cache) => caches.has(cache), oldCache), true, `released cache ${oldCache} is installed`);
    bootClientId = await releasedWorker.evaluate(async url => {
      const clients = await self.clients.matchAll({ type: "window" });
      return clients.find(client => client.url === url)?.id;
    }, base);
    assert(bootClientId, "the real-app client belongs to the released worker");
    const pending = await releasedWorker.evaluate(() => [...self.__upgradeFetches.values()]
      .map(record => ({ url: record.url, elapsedMs: Math.round(performance.now() - record.started) })));
    console.log(`released-app fetches pending at close: ${JSON.stringify(pending)}`);
  } finally {
    await bootPage.close();
  }
  await waitForAsyncCondition(releasedWorker, async clientId =>
    !self.__upgradeFetches.size && !(await self.clients.get(clientId)), bootClientId, { timeout: 20000 }).catch(async error => {
      const pending = await releasedWorker.evaluate(() => [...self.__upgradeFetches.values()]
        .map(record => ({ url: record.url, elapsedMs: Math.round(performance.now() - record.started) })))
        .catch(reason => ({ unavailable: String(reason) }));
      error.message += `\nreleased-app fetches still pending after close: ${JSON.stringify(pending)}`;
      throw error;
    });
  const completed = await releasedWorker.evaluate(() => self.__upgradeCompletedFetches);
  const durations = completed.map(({ url, durationMs }) => ({ url, durationMs }));
  console.log(`released-app fetch drain acknowledged: ${JSON.stringify({ completed: completed.length,
    longest: durations.sort((a, b) => b.durationMs - a.durationMs)[0], slow: durations.filter(record => record.durationMs >= 20000) })}`);
  assert(completed.length > 0, "the released worker served the real app before the fetch drain");

  await page.evaluate(() => {
    window.__oldWorkerFetch = fetch("./__old-worker-fetch__").then(response => response.text());
  });
  await oldFetchStarted;
  mode = "current";
  await traceWorkerLifecycle(page);
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    await registration.update();
  });
  // Installed is not takeover: even skipWaiting must wait for the old worker's pending event to finish.
  // Keep the response held until this exact state is acknowledged, without elapsed-time guesses.
  const held = await waitForAsyncCondition(page, async ({ oldCache, currentCache }) => {
    const registration = await navigator.serviceWorker.getRegistration();
    const names = await caches.keys();
    if (registration?.waiting?.state !== "installed" || registration.installing) return false;
    return { controllerIsOld: navigator.serviceWorker.controller === registration.active,
      active: registration.active?.state, caches: names, lifecycle: window.__workerLifecycle };
  }, { oldCache, currentCache }, { timeout: 20000 });
  assert.equal(held.controllerIsOld, true, "the released worker controls the client while its fetch is held");
  assert.equal(held.active, "activated", "the released worker stays active until its fetch finishes");
  assert(held.caches.includes(oldCache) && held.caches.includes(currentCache), "both release caches exist at the held hand-off");
  console.log(`held worker hand-off: ${JSON.stringify(held)}`);
  releaseOldFetch();
  assert.equal(await page.evaluate(() => window.__oldWorkerFetch), "released", "the old worker's held fetch is acknowledged");
  // Safe upgrade lifecycle: after the old fetch finishes, the new worker stays waiting
  // with both caches intact until the client explicitly posts taurifer:skip-waiting.
  const waitingBeforeSignal = await page.evaluate(async ({ oldCache, currentCache }) => {
    const registration = await navigator.serviceWorker.getRegistration();
    const names = await caches.keys();
    return {
      waiting: registration?.waiting?.state || null,
      controllerIsOld: navigator.serviceWorker.controller === registration?.active,
      hasOld: names.includes(oldCache),
      hasCurrent: names.includes(currentCache),
    };
  }, { oldCache, currentCache });
  assert.deepEqual(waitingBeforeSignal, { waiting: "installed", controllerIsOld: true, hasOld: true, hasCurrent: true },
    "upgraded worker stays waiting until the client explicitly signals taurifer:skip-waiting");
  assert.equal(await activateWaitingWorker(page, { cache: currentCache, replaced: oldCache, timeout: 20000 }), "signalled",
    "posting taurifer:skip-waiting signals the waiting upgrade worker");
  await waitForWorkerTakeover(page, { cache: currentCache, replaced: oldCache, timeout: 20000 });
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await waitForAppBoot(page, { base });
  assert.equal(await page.locator("#dayTabs").count(), 1, "updated worker boots the entry shell");
  assert.equal(await page.evaluate(() => !!window.RepForgeProgramEntry), true, "updated shell includes program entry code");
  // Settings' Version row names the build the phone is running: the digits of the CACHE the controlling worker
  // installed, read from it, equal to the revision in the deployed sw.js (owner, 2026-10-23).
  const release = currentCache.replace(/^\D+/, "");
  const shown = await page.waitForFunction(() => document.querySelector("#settingsRelease")?.textContent || null, undefined, { timeout: 10000 })
    .then((handle) => handle.jsonValue(), () => "");
  assert.equal(shown, ` (${release})`, "Settings shows the running build's release: Version 1.0 (" + release + ")");

  // A controlled page must still load third-party scripts, such as the Turnstile widget managed import uses
  // (#707). A classic cross-origin <script> is a no-cors fetch whose response is opaque, which the worker's
  // code-response checks reject; the worker must leave cross-origin requests to the network entirely.
  const thirdParty = createServer((request, response) => {
    response.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-store" });
    response.end("window.__thirdPartyScriptRan = (window.__thirdPartyScriptRan || 0) + 1;");
  });
  await new Promise((resolve) => thirdParty.listen(0, "127.0.0.1", resolve));
  try {
    // localhost and 127.0.0.1 are different origins for the same server.
    const thirdPartyUrl = `http://localhost:${thirdParty.address().port}/widget/v0/api.js`;
    const loaded = await page.evaluate((src) => new Promise((resolve) => {
      if (!navigator.serviceWorker.controller) { resolve({ uncontrolled: true }); return; }
      const script = document.createElement("script");
      script.src = src;
      script.onload = () => resolve({ event: "load", ran: window.__thirdPartyScriptRan || 0 });
      script.onerror = () => resolve({ event: "error", ran: window.__thirdPartyScriptRan || 0 });
      document.head.append(script);
    }), thirdPartyUrl);
    assert.deepEqual(loaded, { event: "load", ran: 1 }, "a cross-origin script loads and runs under the controlling worker");
    const cachedThirdParty = await page.evaluate(async (src) => !!(await caches.match(src)), thirdPartyUrl);
    assert.equal(cachedThirdParty, false, "the worker caches nothing cross-origin");
  } finally {
    await new Promise((resolve) => thirdParty.close(resolve));
  }

  await context.setOffline(true);
  try {
    const offlineNavigation = await page.reload({ waitUntil: "domcontentloaded" });
    assert.equal(offlineNavigation?.fromServiceWorker(), true, "cached offline navigation is served by the updated worker");
    await waitForAppBoot(page, { base });
    assert.equal(await page.evaluate(() => !navigator.onLine && !!navigator.serviceWorker.controller), true,
      "the installed shell remains controlled while offline");
    assert.equal(await page.evaluate(() => window.__repforgeBooted === true && !!window.RepForgeProgramEntry), true,
      "the cached offline shell loads required code and cold-boots the entry application");
  } finally {
    await context.setOffline(false);
  }

  const requiredContext = await browser.newContext();
  try {
    mode = "required-html";
    requiredCodeRequested = false;
    const requiredPage = await requiredContext.newPage();
    await requiredPage.goto(`${base}__sw-test__`);
    const requiredInstall = await requiredPage.evaluate(async () => {
      try {
        const registration = await navigator.serviceWorker.register("./sw.js");
        const worker = registration.installing;
        if (!worker) return { state: registration.active ? "active" : "no-installing-worker" };
        return await new Promise(resolve => {
          const finish = () => {
            if (worker.state === "redundant" || worker.state === "activated") resolve({ state: worker.state });
          };
          worker.addEventListener("statechange", finish);
          finish();
          setTimeout(() => resolve({ state: worker.state, timedOut: true }), 12000);
        });
      } catch (error) {
        return { state: "registration-rejected", message: String(error) };
      }
    });
    const requiredCachePresent = await requiredPage.evaluate(cache => caches.has(cache), currentCache);
    assert.equal(requiredCodeRequested, true, "required-code failure fixture was requested during install");
    assert.equal(requiredCachePresent, false, "required JavaScript served as HTML rejects install and removes its partial cache");
    assert.notEqual(requiredInstall.state, "activated", `required-code failure did not activate (${JSON.stringify(requiredInstall)})`);
  } finally {
    await requiredContext.close();
  }

  const optionalContext = await browser.newContext();
  try {
    mode = "optional-html";
    const optionalPage = await optionalContext.newPage();
    await optionalPage.goto(base, { waitUntil: "domcontentloaded" });
    await waitForAppBoot(optionalPage, { base });
    await optionalPage.evaluate(() => navigator.serviceWorker.register("./sw.js"));
    await optionalPage.waitForFunction(() => !!navigator.serviceWorker.controller, { timeout: 15000 });
    await optionalPage.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(optionalPage, { base });
    const optionalBoot = await optionalPage.evaluate(() => ({
      appBooted: window.__repforgeBooted === true,
      motionLayer: !!window.RepForgeMotion,
      dndRuntime: !!window.RepForgeDndRuntime,
      telemetryBoundary: !!window.RepForgeTelemetry?.boot,
    }));
    assert.equal(optionalBoot.appBooted, true, "app cold-boots with unavailable optional runtimes and analytics config");
    assert.equal(optionalBoot.motionLayer, true, "Motion's guarded integration layer remains available");
    assert.equal(optionalBoot.dndRuntime, false, "unavailable dnd runtime leaves the editor's local Move controls as fallback");
    assert.equal(optionalBoot.telemetryBoundary, true, "telemetry boundary remains available without generated config");
    const optionalResponses = await optionalPage.evaluate(async () => Promise.all([
      "/vendor/motion/motion.js",
      "/vendor/dnd-kit/dnd-kit.js",
      "/posthog-config.js?v=sw-contract",
    ].map(async path => {
      const response = await fetch(path);
      return { path, status: response.status, type: response.headers.get("content-type") || "" };
    })));
    assert(optionalResponses.every(item => item.status === 503 && !/^text\/html\b/i.test(item.type)),
      "unavailable optional JavaScript receives a non-HTML failure response through the worker", JSON.stringify(optionalResponses));
  } finally {
    await optionalContext.close();
  }
  // Activation must delete only obsolete repforge- caches and leave unrelated same-origin caches intact.
  const siblingContext = await browser.newContext();
  try {
    mode = "current";
    const siblingPage = await siblingContext.newPage();
    await siblingPage.goto(`${base}__sw-test__`);
    await siblingPage.evaluate(async () => {
      await caches.open("sibling-app-offline");
      await caches.open("repforge-v1");
    });
    await siblingPage.goto(base, { waitUntil: "domcontentloaded" });
    await waitForAppBoot(siblingPage, { base });
    await siblingPage.evaluate(() => navigator.serviceWorker.register("./sw.js"));
    await siblingPage.waitForFunction(() => !!navigator.serviceWorker.controller, { timeout: 15000 });
    const cacheCheck = await siblingPage.evaluate(async (cur) => ({
      siblingSurvived: await caches.has("sibling-app-offline"),
      obsoleteDeleted: !(await caches.has("repforge-v1")),
      currentInstalled: await caches.has(cur),
    }), currentCache);
    assert.deepEqual(cacheCheck, { siblingSurvived: true, obsoleteDeleted: true, currentInstalled: true },
      "activation deletes obsolete repforge-* caches while preserving unrelated same-origin caches");

    // A failed cache.put (e.g. QuotaExceededError) must not discard a healthy HTTP 200 network response.
    const sw = siblingContext.serviceWorkers()[0];
    await sw.evaluate(() => {
      Cache.prototype.put = async () => { throw new DOMException("simulated full cache", "QuotaExceededError"); };
    });
    const quotaResult = await siblingPage.evaluate(async () => {
      const [asset, code, shell] = await Promise.all([
        fetch("icons/README.md?quota-check"),
        fetch("app.js?quota-check"),
        fetch("./?quota-check"),
      ]);
      return { asset: asset.status, code: code.status, shell: shell.status };
    });
    assert.deepEqual(quotaResult, { asset: 200, code: 200, shell: 200 },
      "QuotaExceededError during cache.put still returns HTTP 200 network responses across asset, code, and shell routes");
  } finally {
    await siblingContext.close();
  }

  console.log(`service-worker upgrade: ${oldCache} controls first, ${currentCache} activates, old cache is deleted, cached offline entry shell boots`);
} finally {
  releaseOldFetch();
  await context.close();
  await browser.close();
  await host.close();
}
