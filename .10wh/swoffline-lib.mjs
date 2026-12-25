// Shared by swoffline probes: the production (Cloudflare Pages) build, a production-like host whose behaviour can be
// switched while it runs, real on-disk profiles, and one instrumented start.
import { createServer } from "node:http";
import { execFileSync, execSync, spawn } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, mkdtempSync, readdirSync, statSync } from "node:fs";
import { brotliCompressSync, constants } from "node:zlib";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { BASE, chromium, seedDurableState, buildState, booted } from "./lib.mjs";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const tmp = (name) => mkdtempSync(join(tmpdir(), `${name}-`));

/** cp -r the checkout, patch it, run the exact Pages build. Returns the dist directory. */
export function makeDist(name, patch, env = {}) {
  const work = join(tmp(name), "src"); execFileSync("cp", ["-r", BASE, work]); patch?.(work);
  execSync("node scripts/generate-posthog-config.mjs && node scripts/build-pages-dist.mjs", { cwd: work, stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, CF_PAGES_BRANCH: "bench", CF_PAGES_COMMIT_SHA: "bench0000001", ...env } });
  return join(work, "dist");
}
export function edit(root, file, pairs) {
  let s = readFileSync(join(root, file), "utf8");
  for (const [from, to, all] of pairs) { const n = s.split(from).length - 1; if (!n || (!all && n !== 1)) throw new Error(`patch: ${file} has ${n} of ${JSON.stringify(from).slice(0, 80)}`); s = s.split(from).join(to); }
  writeFileSync(join(root, file), s);
}
const types = { ".html": "text/html; charset=utf-8", ".js": "application/javascript", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif", ".webmanifest": "application/manifest+json", ".txt": "text/plain" };
const compressible = new Set([".html", ".js", ".css", ".json", ".svg", ".webmanifest"]);
const files = new Map();
function load(file) {
  const key = `${file}:${statSync(file).mtimeMs}`; let hit = files.get(key);
  if (!hit) { const raw = readFileSync(file), ext = extname(file), br = compressible.has(ext); const body = br ? brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }) : raw;
    hit = { body, raw: raw.length, headers: { "content-type": types[ext] || "application/octet-stream", vary: "accept-encoding", "cache-control": /\.(js|css)$/.test(file) && !/sw\.js$|vendor/.test(file) ? "public, max-age=14400, must-revalidate" : "public, max-age=0, must-revalidate", etag: `W/"${raw.length}-${body.length}-${require32(raw)}"`, ...(br ? { "content-encoding": "br" } : {}) } }; files.set(key, hit); }
  return hit;
}
function require32(buf) { let h = 2166136261; for (let i = 0; i < buf.length; i += 1) h = Math.imul(h ^ buf[i], 16777619); return (h >>> 0).toString(36); }
/** host.root and host.mode(req, path, fromWorker) -> "ok" | "hang" | "drop" | 500 can change at any time.
 *  host.bps / host.rtt shape everything, the worker's own fetches included. log rows: { url, sw, status, bytes, at }. */
export async function host(root) {
  const h = { root, mode: () => "ok", bps: 0, rtt: 0, log: [], hung: [], linkFree: 0 };
  const chunkOut = async (res, body) => {
    if (!h.bps) { res.end(body); return body.length; }
    let sent = 0;
    for (let at = 0; at < body.length; at += 8192) {
      const part = body.subarray(at, at + 8192), now = Date.now(); h.linkFree = Math.max(now, h.linkFree) + part.length / h.bps * 1000;
      if (h.linkFree > now + 1) await sleep(h.linkFree - now); if (res.destroyed || h.mode(res.req, res.req.url, false) === "drop") { res.destroy(); return sent; }
      res.write(part); sent += part.length;
    }
    res.end(); return sent;
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x"), sw = /\/sw\.js/.test(req.headers.referer || ""), row = { url: req.url, sw, status: 0, bytes: 0, at: Date.now(), cc: req.headers["cache-control"] || "" };
    h.log.push(row); const mode = h.mode(req, req.url, sw); row.mode = mode;
    if (mode === "hang") { h.hung.push(res); return; }
    if (mode === "drop") { req.socket.destroy(); return; }
    if (h.rtt) await sleep(h.rtt);
    if (typeof mode === "number") { row.status = mode; res.writeHead(mode, { "content-type": "text/html" }); res.end("<!doctype html><title>error</title>"); return; }
    if (url.pathname === "/index.html") { row.status = 308; res.writeHead(308, { location: `/${url.search}` }); res.end(); return; }
    let file = resolve(h.root, `.${decodeURIComponent(url.pathname)}`); if (url.pathname.endsWith("/")) file = join(file, "index.html");
    if (!(file === h.root || file.startsWith(h.root + sep)) || !existsSync(file) || statSync(file).isDirectory()) { row.status = 404; res.writeHead(404, { "content-type": "text/html" }); res.end("<!doctype html><title>404</title>"); return; }
    const hit = load(file);
    if (req.headers["if-none-match"] === hit.headers.etag) { row.status = 304; res.writeHead(304, hit.headers); res.end(); return; }
    row.status = 200; res.writeHead(200, { ...hit.headers, "content-length": hit.body.length }); row.bytes = await chunkOut(res, hit.body);
  });
  server.keepAliveTimeout = 60000; await new Promise((y, n) => server.once("error", n).listen(0, "127.0.0.1", y));
  h.url = `http://localhost:${server.address().port}/`;
  h.release = () => { for (const r of h.hung.splice(0)) r.destroy(); };
  h.close = () => new Promise((y) => { server.close(y); server.closeAllConnections(); setTimeout(y, 500); });
  h.sum = (filter = () => true) => { const rows = h.log.filter(filter); return { requests: rows.length, full: rows.filter((r) => r.status === 200).length, notModified: rows.filter((r) => r.status === 304).length, kB: Math.round(rows.reduce((a, r) => a + r.bytes, 0) / 1000) }; };
  return h;
}

/** A real on-disk profile, as an installed app has. Closing it ends the browser process and the worker. */
export async function open(dir, { sw = true, cpu = 1, standalone = true, init = true, args = [] } = {}) {
  const context = await chromium.launchPersistentContext(dir, { headless: true, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: sw ? "allow" : "block", locale: "en-US", reducedMotion: "reduce", args });
  const page = context.pages()[0] || await context.newPage(), cdp = await context.newCDPSession(page);
  if (standalone) await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "display-mode", value: "standalone" }, { name: "prefers-reduced-motion", value: "reduce" }] });
  if (cpu !== 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
  if (init) await page.addInitScript(startClock);
  return { context, page, cdp };
}
export function startClock() {
  if (window !== top) return;
  const t = window.__t = { tasks: [] };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) t.tasks.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: "longtask", buffered: true }); } catch {}
  let api; Object.defineProperty(window, "RepForgeExerciseCatalog", { configurable: true, get: () => api, set(v) { api = v; const load = v.load; v.load = () => { t.catalogAsked ??= performance.now(); const p = load(); p.then(() => { t.catalogReady ??= performance.now(); }, () => {}); return p; }; } });
  const tick = () => { const now = performance.now(), splash = document.getElementById("bootSplash"); if (splash) t.splash ??= now;
    if (document.documentElement.classList.contains("is-boot-failed")) t.failed ??= now;
    if (window.__repforgeBooted === true && !splash) { t.usable = now; requestAnimationFrame(() => setTimeout(() => { t.painted = performance.now(); }, 0)); return; } requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}
/** Navigate and return where the time went (ms from navigation start). */
export async function start(page, url, { timeout = 90000 } = {}) {
  await page.goto(url, { waitUntil: "commit", timeout });
  await page.waitForFunction(() => window.__t?.painted, null, { timeout, polling: 50 });
  return page.evaluate(() => {
    const n = performance.getEntriesByType("navigation")[0], res = performance.getEntriesByType("resource"), t = window.__t, js = res.filter((r) => /\.js(\?|$)/.test(r.name)), css = res.filter((r) => /\.css(\?|$)/.test(r.name)), cat = res.filter((r) => /exercise-catalog\.json/.test(r.name)), app = js.find((r) => /\/app\.js/.test(r.name));
    const max = (a, k) => Math.max(0, ...a.map((r) => r[k])), min = (a, k) => Math.min(...a.map((r) => r[k]));
    return { workerBoot: n.workerStart ? n.fetchStart - n.workerStart : 0, htmlDone: n.responseEnd, splash: t.splash, jsFirst: min(js, "startTime"), jsLast: max(js, "responseEnd"), appJs: app?.responseEnd, cssLast: max(css, "responseEnd"), catalogAsked: t.catalogAsked, catalogBytes: max(cat, "responseEnd"), catalogReady: t.catalogReady, usable: t.usable, painted: t.painted, longTasks: t.tasks.reduce((a, x) => a + x[1], 0), requests: res.length, catalogRequests: cat.length, controlled: !!navigator.serviceWorker?.controller, surface: document.documentElement.dataset.bootSurface };
  });
}
/** First visit of a new device, a program and `sessions` of history, and a finished install. */
export async function prepare(dir, h, sessions, { sw = true } = {}) {
  const { context, page } = await open(dir, { sw });
  await page.goto(`${h.url}?start=build&lang=en`, { waitUntil: "load" }); await booted(page);
  if (sw) await installed(page);
  const live = await page.evaluate(() => JSON.parse(localStorage.getItem("repforge_v1") || "{}"));
  await seedDurableState(page, { ...live, ...buildState(sessions) });
  await page.evaluate(() => localStorage.setItem("repforge_ui_v1", JSON.stringify({ tourDone: true })));
  await page.goto(h.url, { waitUntil: "load" }); await booted(page);
  const at = await page.evaluate(() => document.documentElement.dataset.bootSurface); if (at !== "app") throw new Error(`prepared profile opens on ${at}`);
  await sleep(500); await context.close();
}
// waitForFunction does not await an async predicate, so poll from here.
export async function until(page, predicate, timeout, what) { const end = Date.now() + timeout; while (!(await page.evaluate(predicate))) { if (Date.now() > end) throw new Error(`timed out: ${what}`); await sleep(50); } }
export const installed = (page, timeout = 120000) => until(page, async () => { const r = await navigator.serviceWorker.getRegistration(); return !!(r?.active && r.active.state === "activated" && navigator.serviceWorker.controller); }, timeout, "worker active");
export const updateWaiting = (page, timeout = 60000) => until(page, async () => !!(await navigator.serviceWorker.getRegistration())?.waiting, timeout, "new worker waiting");

/** CPU seconds and resident MB of every browser process on this runner. */
export function procs() {
  let cpu = 0, rss = 0, n = 0;
  for (const pid of readdirSync("/proc")) { if (!/^\d+$/.test(pid)) continue; try { if (!/headless|chrome/i.test(readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0")[0])) continue; const f = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" "); cpu += (Number(f[11]) + Number(f[12])) / 100; rss += Number(f[21]) * 4096 / 1e6; n++; } catch {} }
  return { cpu, rss, n };
}
export async function traced(cdp, work, categories = "devtools.timeline,v8,disabled-by-default-v8.compile,disabled-by-default-devtools.timeline,ServiceWorker,CacheStorage,loading,toplevel") {
  const events = []; const on = ({ value }) => events.push(...value); cdp.on("Tracing.dataCollected", on);
  await cdp.send("Tracing.start", { transferMode: "ReportEvents", traceConfig: { includedCategories: categories.split(","), recordMode: "recordAsMuchAsPossible" } });
  const value = await work(); const done = new Promise((y) => cdp.once("Tracing.tracingComplete", y)); await cdp.send("Tracing.end"); await done; cdp.off("Tracing.dataCollected", on);
  return { value, events };
}
/** Per-thread busy time and event totals. */
export function summarize(events, { top = 14 } = {}) {
  const names = new Map(); for (const e of events) if (e.name === "thread_name") names.set(`${e.pid}:${e.tid}`, e.args.name);
  const threads = new Map();
  for (const e of events) { if (e.ph !== "X" || !e.dur) continue; const k = `${names.get(`${e.pid}:${e.tid}`) || "?"} ${e.pid}:${e.tid}`; let t = threads.get(k); if (!t) threads.set(k, t = { run: 0, by: new Map() }); if (/RunTask$/.test(e.name)) t.run += e.dur / 1000; const b = t.by.get(e.name) || { n: 0, ms: 0 }; b.n++; b.ms += e.dur / 1000; t.by.set(e.name, b); }
  for (const [k, t] of [...threads].sort((a, b) => b[1].run - a[1].run).slice(0, 8)) console.log(`${k}: tasks ${t.run.toFixed(0)} ms | ` + [...t.by].sort((a, b) => b[1].ms - a[1].ms).slice(0, top).map(([n, b]) => `${n} ${b.ms.toFixed(0)}ms/${b.n}`).join(", "));
  const compile = events.filter((e) => /^v8\.(compile|compileModule|produceCache|produceModuleCache)$/.test(e.name) && e.ph === "X"), rows = compile.map((e) => ({ name: e.name, ms: e.dur / 1000, file: String(e.args?.data?.url || e.args?.fileName || "").split("/").pop(), used: e.args?.data?.consumedCacheSize, rejected: e.args?.data?.cacheRejected, kind: e.args?.data?.cacheKind, produced: e.args?.data?.producedCacheSize, streamed: e.args?.data?.streamed }));
  const used = rows.filter((r) => r.used); console.log(`compile: ${rows.length} events ${rows.reduce((a, r) => a + r.ms, 0).toFixed(0)} ms; ${used.length} used a code cache (${Math.round(used.reduce((a, r) => a + r.used, 0) / 1000)} kB), ${rows.filter((r) => r.rejected).length} rejected`);
  for (const r of rows.sort((a, b) => b.ms - a.ms).slice(0, 6)) console.log("  ", JSON.stringify(r));
  return rows;
}

/** A copy of a built dist whose files can be patched. */
export function copyDist(dist, name, patch) { const out = join(tmp(name), "dist"); execFileSync("cp", ["-r", dist, out]); patch?.(out); return out; }
/** The next release: `names` (scripts/styles) change and get a new ?v=, and the worker's CACHE moves, as a real release does. */
export function release(dist, names, by = 1) {
  let html = readFileSync(join(dist, "index.html"), "utf8"), sw = readFileSync(join(dist, "sw.js"), "utf8");
  const cache = /const CACHE = "repforge-v(\d+)";/.exec(sw), next = Number(cache[1]) + by; sw = sw.replace(cache[0], `const CACHE = "repforge-v${next}";`);
  for (const name of names) { const re = new RegExp(`${name.replace(/\./g, "\\.")}\\?v=\\d+`, "g"); if (!html.match(re) || !sw.match(re)) throw new Error(`release: ${name}`); html = html.replace(re, `${name}?v=${next}`); sw = sw.replace(re, `${name}?v=${next}`); writeFileSync(join(dist, name), `${readFileSync(join(dist, name), "utf8")}\n/* release ${next} */\n`); }
  writeFileSync(join(dist, "index.html"), html.replace("</body>", `<!-- ${next} --></body>`)); writeFileSync(join(dist, "sw.js"), sw); return next;
}
// Crude worker patches: they only have to show how much is there.
export const swPatches = {
  // ask the server whether the copy the browser already has is still current, instead of downloading it again
  revalidate: (d) => edit(d, "sw.js", [['fetch(primary.resolved.href, { cache: "reload" })', 'fetch(primary.resolved.href, { cache: "no-cache" })']]),
  // the same through the validator stored with the previous release's cached copy (does not depend on the HTTP cache)
  carry: (d) => edit(d, "sw.js", [['          const response = await fetch(primary.resolved.href, { cache: "reload" });', `          let old = null; for (const prev of previousCaches) { old = await prev.match(primary.resolved.href); if (old) break; }
          const tag = old && !old.redirected && old.headers.get("etag");
          let response = await fetch(primary.resolved.href, tag ? { cache: "no-store", headers: { "if-none-match": tag } } : { cache: "reload" });
          if (response.status === 304) response = old;`]]),
  // keep what a broken install already stored and start from it next time
  resume: (d) => edit(d, "sw.js", [["    await caches.delete(CACHE);\n    throw failure;", "    throw failure;"], ["keys.filter(key => key !== CACHE && key !== MEDIA_CACHE && key.startsWith(CACHE_PREFIX))", "keys.filter(key => key !== MEDIA_CACHE && key.startsWith(CACHE_PREFIX)).sort((a, b) => (b === CACHE) - (a === CACHE))"]]),
  // store each file once (every script is stored under ./x.js and ./x.js?v=n, and each copy is compiled and kept)
  single: (d) => edit(d, "sw.js", [["for (let i = 0; i < group.length; i++) {", "for (let i = group.indexOf(primary); i === group.indexOf(primary); i = -2) {"], ["const entry = i === group.length - 1 ? clean : clean.clone();", "const entry = clean;"]]),
};
/** A TCP port that accepts and never answers. */
export async function blackhole() { const { createServer: net } = await import("node:net"); const socks = new Set(), s = net((c) => { socks.add(c); c.on("error", () => {}); }); await new Promise((y) => s.listen(0, "127.0.0.1", y)); return { port: s.address().port, count: () => socks.size, close: () => { for (const c of socks) c.destroy(); s.close(); } }; }

/** Slow the whole browser n times (see swoffline-slow.c). Returns a function that ends it. */
export function slowDevice(n) {
  if (n <= 1) return async () => {};
  const bin = join(tmpdir(), "swoffline-slow"); if (!existsSync(bin)) execFileSync("gcc", ["-O2", "-o", bin, new URL("./swoffline-slow.c", import.meta.url).pathname]);
  const p = spawn(bin, [String(n)], { stdio: "ignore" }); const gone = new Promise((y) => p.once("exit", y)); return async () => { p.kill("SIGTERM"); await gone; };
}
Object.assign(swPatches, {
  // open the release cache once per worker instead of once per request
  oneHandle: (d) => edit(d, "sw.js", [["async function openReleaseCache() {\n  try { return await caches.open(CACHE); } catch { return null; }\n}", "let releaseCache = null;\nfunction openReleaseCache() { return releaseCache ??= caches.open(CACHE).catch(() => null); }"]]),
  // let the browser answer precached files itself, without waking the worker (ServiceWorker static routing)
  routes: (d) => edit(d, "sw.js", [['self.addEventListener("install", event => {', `self.addEventListener("install", event => {
  if (event.addRoutes) event.waitUntil(event.addRoutes([{ pathname: "/", search: "" }, { pathname: "/*.js" }, { pathname: "/*.css" }, { pathname: "/*.woff2" }, { pathname: "/assets/exercise-catalog.json" }].map((p) => ({ condition: { requestMethod: "GET", urlPattern: new URLPattern({ ...p, baseURL: self.location.origin }) }, source: { cacheName: CACHE } }))));`]]),
});
/** Launches of the installed app open the app's own page, not the public landing page that carries the app in a <template>. */
export const plainPage = (dist) => (d) => execFileSync("cp", [join(dist, "..", "index.html"), join(d, "index.html")]);
