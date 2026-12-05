const CACHE = "repforge-v837";
const ASSETS = [
  "./", "./index.html", "./landing/entry.js?v=831", "./landing/public.css", "./styles.css", "./styles.css?v=837", "./motion-polish.css", "./motion-polish.css?v=837", "./manifest.webmanifest",
  { url: "./vendor/motion/motion.js", owner: "RepForgeMotion", required: false, immutable: true },
  { url: "./vendor/dnd-kit/dnd-kit.js", owner: "RepForgeDndRuntime", required: false },
  { url: "./vendor/dnd-kit/dnd-kit.runtime.js", owner: "RepForgeDndRuntime", required: false, immutable: true },
  "./motion-layer.js", "./motion-layer.js?v=837",
  "./telemetry.js", "./telemetry.js?v=820", "./unsupported-workout-grammar.js", { url: "./posthog-config.js", owner: "RepForgeTelemetry", required: false }, "./posthog-init.js", "./schedule.js", "./notify.js", "./i18n.js", "./i18n.js?v=837", "./exercises.js", "./exercises.js?v=797", "./exercise-catalog.js?v=816", "./assets/exercise-catalog.json?v=067", "./exercise-metrics.js?v=825", "./install-transfer-contract.js", "./install-transfer-contract.js?v=772", "./install-transfer.js", "./install-transfer.js?v=825",
  "./generation-identity.js", "./generation-identity.js?v=825", "./generation-candidates.js", "./generation-candidates.js?v=466", "./generation-layout.js", "./engine-policy.js", "./engine-policy.js?v=825", "./generation-layout.js?v=560",
  "./progression-engine.js", "./progression-engine.js?v=816", "./progress-model.js", "./progress-model.js?v=834", "./program-compiler.js", "./program-compiler.js?v=825", "./program-entry.js", "./program-entry.js?v=825", "./program-entry-adapter.js", "./program-entry-adapter.js?v=825", "./program-editor.js", "./program-editor.js?v=837", "./program-review.js", "./program-review.js?v=837",
  "./shared-setup.js", "./shared-setup.js?v=825", "./trainer-relay-contract.js", "./trainer-relay-contract.js?v=825", "./trainer-relay.js", "./trainer-relay.js?v=837", "./trainer-documents.js", "./trainer-documents.js?v=816", "./qr-code.js", "./qr-code.js?v=801", "./starting-loads.js?v=818", "./workout-draft.js", "./workout-draft.js?v=837", "./effort-calibration.js", "./effort-calibration.js?v=818", "./calibration-gauge.js", "./calibration-gauge.js?v=818", "./program-transition.js", "./program-transition.js?v=825", "./program-engine.js?v=669", "./install-policy.js", "./install-policy.js?v=307", "./rest-timer.js", "./rest-timer.js?v=825", "./guide-registry.js", "./guide-registry.js?v=816", "./state-schema.js", "./state-schema.js?v=829", "./durable-state.js", "./durable-state.js?v=837", "./history-ui.js", "./history-ui.js?v=837", "./share-cards.js", "./share-cards.js?v=810", "./warmup-suggestions.js", "./warmup-suggestions.js?v=816", "./program-import.js", "./program-import.js?v=833", "./app.js", "./app.js?v=837",
  "./icons/icon.svg", "./icons/favicon-32.png", "./icons/icon-192.png",
  "./icons/icon-512.png", "./icons/icon-1024.png",
  "./icons/icon-maskable-512.png", "./icons/apple-touch-icon.png",
  "./assets/brand/mark.png",
  "./assets/brand/paste-review-en-light.webp", "./assets/brand/paste-review-en-dark.webp", "./assets/brand/paste-review-pt-light.webp",
  "./assets/brand/paste-review-pt-dark.webp",
  "./assets/exercises/ab_cb.webp", "./assets/exercises/ab_mc.webp", "./assets/exercises/abc_mc.webp", "./assets/exercises/abdb_bw.webp",
  "./assets/exercises/ablr_bw.webp", "./assets/exercises/abr_bw.webp", "./assets/exercises/abrt_bw.webp", "./assets/exercises/ad_mc.webp",
  "./assets/exercises/arn_db.webp", "./assets/exercises/be_mc.webp", "./assets/exercises/cd_bw.webp", "./assets/exercises/cf_db.webp",
  "./assets/exercises/chn_bw.webp", "./assets/exercises/ci_cb.webp", "./assets/exercises/ci_mc.webp", "./assets/exercises/cu_bb.webp",
  "./assets/exercises/cu_cb.webp", "./assets/exercises/cu_db.webp", "./assets/exercises/cu_ez.webp", "./assets/exercises/cu_mc.webp",
  "./assets/exercises/cuh_db.webp", "./assets/exercises/cup_bb.webp", "./assets/exercises/cv_mc.webp", "./assets/exercises/cvl_mc.webp",
  "./assets/exercises/cvs_mc.webp", "./assets/exercises/cx_cb.webp", "./assets/exercises/dl_bb.webp", "./assets/exercises/dl_cb.webp",
  "./assets/exercises/dlt_bb.webp", "./assets/exercises/fp_cb.webp", "./assets/exercises/ghr_bw.webp", "./assets/exercises/hg_bb.webp",
  "./assets/exercises/hg_db.webp", "./assets/exercises/hg_mc.webp", "./assets/exercises/hg_sm.webp", "./assets/exercises/hr_mc.webp",
  "./assets/exercises/ht_bb.webp", "./assets/exercises/ht_mc.webp", "./assets/exercises/hx_bw.webp", "./assets/exercises/ilc_bw.webp",
  "./assets/exercises/ip_bb.webp", "./assets/exercises/ip_db.webp", "./assets/exercises/ip_mc.webp", "./assets/exercises/ip_sm.webp",
  "./assets/exercises/lc_mc.webp", "./assets/exercises/lcl_mc.webp", "./assets/exercises/le_mc.webp", "./assets/exercises/lg_bb.webp",
  "./assets/exercises/lg_db.webp", "./assets/exercises/lp1_mc.webp", "./assets/exercises/lph_mc.webp", "./assets/exercises/lr_db.webp",
  "./assets/exercises/lr_mc.webp", "./assets/exercises/pd_bw.webp", "./assets/exercises/pd_mc.webp", "./assets/exercises/pl_cb.webp",
  "./assets/exercises/pl_mc.webp", "./assets/exercises/pr_bb.webp", "./assets/exercises/pr_db.webp", "./assets/exercises/pr_mc.webp",
  "./assets/exercises/pr_sm.webp", "./assets/exercises/pu_bw.webp", "./assets/exercises/pup_bw.webp", "./assets/exercises/pupn_bw.webp",
  "./assets/exercises/pupw_wt.webp", "./assets/exercises/pv_db.webp", "./assets/exercises/rd_db.webp", "./assets/exercises/rd_mc.webp",
  "./assets/exercises/rw1_db.webp", "./assets/exercises/rw_bb.webp", "./assets/exercises/rw_cb.webp", "./assets/exercises/rw_db.webp",
  "./assets/exercises/rw_mc.webp", "./assets/exercises/sh_bb.webp", "./assets/exercises/sh_db.webp", "./assets/exercises/sp_bb.webp",
  "./assets/exercises/sp_db.webp", "./assets/exercises/sp_mc.webp", "./assets/exercises/sps_db.webp", "./assets/exercises/sq_bb.webp",
  "./assets/exercises/sq_db.webp", "./assets/exercises/sq_lp.webp", "./assets/exercises/sq_sm.webp", "./assets/exercises/sqf_bb.webp",
  "./assets/exercises/sqk_mc.webp", "./assets/exercises/ss_bw.webp", "./assets/exercises/ss_db.webp", "./assets/exercises/su_db.webp",
  "./assets/exercises/tb_mc.webp", "./assets/exercises/tr_cb.webp", "./assets/exercises/tr_mc.webp", "./assets/exercises/trd_bw.webp",
  "./assets/exercises/tro_cb.webp", "./assets/exercises/trr_cb.webp", "./assets/exercises/trs_db.webp", "./assets/exercises/wc_bb.webp",
  "./fonts/plexsans.woff2",
  "./fonts/plexmono-400.woff2", "./fonts/plexmono-500.woff2", "./fonts/plexmono-600.woff2"
];

const SCOPE_PATH = new URL(self.registration.scope).pathname.replace(/\/$/, "");
function shellPathname(pathname) {
  if (!SCOPE_PATH) return pathname;
  return pathname === SCOPE_PATH ? "/" :
    pathname.startsWith(`${SCOPE_PATH}/`) ? pathname.slice(SCOPE_PATH.length) : pathname;
}

// ASSETS is the release inventory. Versioned code and immutable runtimes
// use their precached release bytes first.
const RELEASE_ASSETS = ASSETS.map(entry => {
  const asset = typeof entry === "string" ? { url: entry } : entry;
  const resolved = new URL(asset.url, self.registration.scope);
  return {
    ...asset,
    required: asset.required !== false,
    immutable: asset.immutable === true,
    resolved,
    path: shellPathname(resolved.pathname),
    search: resolved.search,
  };
});
const APP_SHELL_PATHS = new Set(RELEASE_ASSETS
  .filter(asset => asset.path === "/" || /\.(?:html?|css|m?js|webmanifest)$/i.test(asset.path))
  .map(asset => asset.path));

function releaseAssetForRequest(url) {
  const path = shellPathname(url.pathname);
  const exact = RELEASE_ASSETS.find(asset => asset.path === path && asset.search === url.search);
  if (exact) return exact;
  return RELEASE_ASSETS.find(asset => asset.path === path && !asset.search && asset.required === false) || null;
}

function expectedCodeType(path) {
  if (/\.css$/i.test(path)) return ["text/css"];
  if (/\.(?:m?js)$/i.test(path)) return ["application/javascript", "text/javascript", "application/ecmascript", "text/ecmascript", "application/x-javascript"];
  return null;
}

function validCodeResponse(path, response) {
  if (!response?.ok || response.type === "opaque") return false;
  const acceptedTypes = expectedCodeType(path);
  if (!acceptedTypes) return false;
  const type = (response.headers.get("content-type") || "").split(";", 1)[0].trim().toLowerCase();
  return acceptedTypes.includes(type);
}

function unavailableCodeResponse() {
  return new Response("Code asset unavailable", {
    status: 503,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}

/* A host may answer a release URL with a redirect: the production domain sends `/index.html` to `/` (#304). The
   precache fetch follows it, and the stored copy keeps the `redirected` flag, which Chrome refuses as the answer to a
   navigation (its redirect mode is `manual`), so serving it turned an installed launch into ERR_FAILED. Store and serve
   the same bytes without the flag. */
async function withoutRedirect(response) {
  if (!response?.redirected) return response;
  return new Response(await response.blob(), { status: response.status, statusText: response.statusText, headers: response.headers });
}

async function installReleaseAssets() {
  const cache = await caches.open(CACHE);
  // Deduplicate network fetches when ASSETS declares both a versioned (?v=) and an unversioned URL for the same path.
  const groups = new Map();
  for (const asset of RELEASE_ASSETS) {
    let list = groups.get(asset.path);
    if (!list) { list = []; groups.set(asset.path, list); }
    list.push(asset);
  }
  const pending = groups.values();
  let failure;
  async function precache() {
    for (const group of pending) {
      const primary = group.find(asset => asset.search) || group[0];
      try {
        const response = await fetch(primary.resolved.href, { cache: "reload" });
        if (!response.ok || response.type === "opaque" ||
            (expectedCodeType(primary.path) && !validCodeResponse(primary.path, response))) {
          throw new Error(`Invalid release asset response: ${primary.url}`);
        }
        const clean = await withoutRedirect(response);
        for (let i = 0; i < group.length; i++) {
          const entry = i === group.length - 1 ? clean : clean.clone();
          await cache.put(group[i].resolved.href, entry);
        }
      } catch (error) {
        if (group.some(asset => asset.required)) failure ??= error;
      }
    }
  }
  await Promise.all(Array.from({ length: 8 }, precache));
  if (failure) {
    await caches.delete(CACHE);
    throw failure;
  }
}

self.addEventListener("install", event => {
  event.waitUntil(installReleaseAssets().then(() => self.skipWaiting()));
});

const CACHE_PREFIX = "repforge-";

async function openReleaseCache() {
  try { return await caches.open(CACHE); } catch { return null; }
}

async function storeInCache(cache, request, response) {
  try {
    const target = cache || await openReleaseCache();
    if (target) await target.put(request, response);
  } catch {}
}

async function fetchShell(request, path, isNavigation) {
  const controller = isNavigation ? new AbortController() : null;
  async function fromNetwork() {
    const response = await fetch(request, controller ? { signal: controller.signal } : undefined);
    if (controller?.signal.aborted) return null;
    // Let the browser follow a navigation redirect and ask the worker for the destination.
    if (response.type === "opaqueredirect") return response;
    if (isNavigation && response.status === 404 && !APP_SHELL_PATHS.has(path)) return response;
    if (!response.ok) return null;
    try {
      await storeInCache(null, request, await withoutRedirect(response.clone()));
    } catch {}
    return response;
  }
  if (!controller) return fromNetwork();
  let timeout;
  const deadline = new Promise(resolve => {
    timeout = setTimeout(() => {
      resolve(null);
      controller.abort();
    }, 1500);
  });
  try {
    return await Promise.race([fromNetwork(), deadline]);
  } finally {
    clearTimeout(timeout);
  }
}

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.map(key =>
        key !== CACHE && key.startsWith(CACHE_PREFIX) ? caches.delete(key) : null)))
      .then(() => self.clients.claim())
  );
});

// The install-transfer Worker answers the origin-root `/v1/` endpoints on the app's own host; no cached copy,
// shell, or offline fallback may stand in for it.
const TRANSFER_ORIGIN = new URL(self.registration.scope).origin;

// The running build's release, for Settings' Version row (owner, 2026-10-23): the digits of the CACHE this worker
// installs and serves under, so a phone can show which build it is running.
self.addEventListener("message", event => {
  if (event.data?.type !== "taurifer:release") return;
  event.ports?.[0]?.postMessage({ release: CACHE.replace(/^\D+/, "") });
});

// Crawl-control and error host documents always go to the network, never answered by the app-shell fallback.
const HOST_PASSTHROUGH_PATHS = new Set(["/robots.txt", "/sitemap.xml", "/404.html", "/en", "/en/", "/en/index.html"]);

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  // Cross-origin requests (the Turnstile widget, analytics) go straight to the network. A classic cross-origin
  // script comes back opaque, which the code-response checks below would turn into a 503, and nothing from
  // another origin belongs in this release's cache.
  if (url.origin !== self.location.origin) return;
  // Managed import availability and replies are network-only, never cached as app shell.
  if (url.origin === self.location.origin && url.pathname.startsWith("/api/program-import")) return;
  if (url.origin === TRANSFER_ORIGIN && url.pathname.startsWith("/v1/")) return;
  const path = shellPathname(url.pathname);
  if (HOST_PASSTHROUGH_PATHS.has(path)) return;
  const codeTypes = expectedCodeType(path);
  const isNavigation = event.request.mode === "navigate";

  if (codeTypes) {
    event.respondWith((async () => {
      const cache = await openReleaseCache();
      const asset = releaseAssetForRequest(url);
      const cachedResponse = async (allowAlias = true) => {
        if (!cache) return null;
        try {
          let cached = await cache.match(event.request);
          if (!cached && allowAlias && asset?.required === false) {
            cached = await cache.match(event.request, { ignoreSearch: true });
          }
          return validCodeResponse(path, cached) ? cached : null;
        } catch {
          return null;
        }
      };

      if (asset?.search || asset?.immutable) {
        const cached = await cachedResponse(false);
        if (cached) return cached;
      }
      try {
        const response = await fetch(event.request);
        if (isNavigation && response.status === 404 && !APP_SHELL_PATHS.has(path)) return response;
        if (validCodeResponse(path, response)) {
          if (asset) await storeInCache(cache, event.request, response.clone());
          return response;
        }
      } catch {}
      return (await cachedResponse()) || unavailableCodeResponse();
    })());
    return;
  }

  const isShell = isNavigation || APP_SHELL_PATHS.has(path);
  if (isShell) {
    event.respondWith((async () => {
      try {
        const response = await fetchShell(event.request, path, isNavigation);
        if (response) return response;
      } catch {}
      try {
        const cached = (await caches.match(event.request)) || (await caches.match("./")) || (await caches.match("./index.html"));
        if (cached) return await withoutRedirect(cached);
      } catch {}
      return new Response("Document unavailable", { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } });
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await openReleaseCache();
    if (cache) {
      try {
        const cached = await cache.match(event.request);
        if (cached) return cached;
      } catch {}
    }
    try {
      const response = await fetch(event.request);
      // The host answers a file it does not have with the app shell (200 text/html). Stored under an image's URL
      // that fallback would outlive the deploy that adds the file, so a document is never kept for a non-shell path.
      const isDocument = /^text\/html\b/i.test(response.headers.get("content-type") || "");
      if (response.ok && !isDocument) await storeInCache(cache, event.request, response.clone());
      return response;
    } catch {
      return new Response("Asset unavailable", { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } });
    }
  })());
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "./";
  event.waitUntil((async () => {
    const all = await clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) {
      if ("focus" in c) {
        await c.focus();
        if ("navigate" in c) { try { await c.navigate(url); return; } catch {} }
        break;
      }
    }
    await clients.openWindow(url);
  })());
});
