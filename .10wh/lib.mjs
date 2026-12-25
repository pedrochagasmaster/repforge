// Shared helpers for 10WH probes. Runs on a CI runner; BASE_DIR / HEAD_DIR are full checkouts (docs/ left out).
import { createServer } from "node:http";
import { createSecureServer } from "node:http2";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, mkdirSync, writeFileSync, mkdtempSync } from "node:fs";
import { brotliCompressSync, constants } from "node:zlib";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

export const BASE = process.env.BASE_DIR, HEAD = process.env.HEAD_DIR || null, OUT = process.env.OUT_DIR || "out";
export const variants = [["base", BASE], ...(HEAD ? [["head", HEAD]] : [])];
const load = (path) => import(pathToFileURL(join(BASE, path)).href);
const { chromium } = await load("test/node_modules/playwright/index.mjs");
const { seedDurableState } = await load("test/lib/seed-state.mjs");
const { seedProgram, seedProgramMeta } = await load("test/fixtures/seed-program.mjs");
const { definitionSlot, isWeightRepsSlot, metricLogRow } = await load("test/fixtures/history-metric-rows.mjs");
export { chromium, seedDurableState, seedProgram, seedProgramMeta, metricLogRow };

const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif", ".webmanifest": "application/manifest+json" };
const compressible = new Set([".html", ".js", ".css", ".json", ".svg", ".webmanifest"]);

/** Static server like production: brotli (Cloudflare's dynamic level 4), max-age=0 revalidation with ETag/304.
 *  h2:true serves HTTP/2 over TLS (launch the browser through `launch({ insecure: true })`), as production does.
 *  `log` collects {url, bytes, status}. `down.value = true` drops every connection. */
export async function serve(root, { h2 = false, delayMs = 0 } = {}) {
  const cache = new Map(), log = [], down = { value: false };
  const handler = async (req, res) => {
    if (down.value) { (req.stream || req.socket).destroy(); return; }
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    let file = resolve(root, `.${path}`);
    if (path.endsWith("/")) file = join(file, "index.html");
    if (!file.startsWith(root + sep) || !existsSync(file)) { log.push({ url: req.url, status: 404, bytes: 0 }); res.writeHead(404); res.end(); return; }
    let hit = cache.get(file);
    if (!hit) {
      const raw = readFileSync(file), ext = extname(file), br = compressible.has(ext);
      const body = br ? brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }) : raw;
      hit = { body, headers: { "content-type": types[ext] || "application/octet-stream", "cache-control": "public, max-age=0, must-revalidate", etag: `"${raw.length}-${body.length}"`, ...(br ? { "content-encoding": "br" } : {}) } };
      cache.set(file, hit);
    }
    if (req.headers["if-none-match"] === hit.headers.etag) { log.push({ url: req.url, status: 304, bytes: 0 }); res.writeHead(304, hit.headers); res.end(); return; }
    log.push({ url: req.url, status: 200, bytes: hit.body.length });
    res.writeHead(200, { ...hit.headers, "content-length": hit.body.length }); res.end(hit.body);
  };
  let server;
  if (h2) {
    const dir = mkdtempSync(join(tmpdir(), "tls-"));
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(dir, "k"), "-out", join(dir, "c"), "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1"], { stdio: "ignore" });
    server = createSecureServer({ key: readFileSync(join(dir, "k")), cert: readFileSync(join(dir, "c")), allowHTTP1: true }, handler);
  } else server = createServer(handler);
  await new Promise((yes, no) => server.once("error", no).listen(0, "127.0.0.1", yes));
  return { url: `${h2 ? "https" : "http"}://localhost:${server.address().port}/`, log, down, close: () => new Promise((yes) => { server.close(yes); server.closeAllConnections?.(); setTimeout(yes, 500); }) };
}

export const launch = ({ insecure = false, args = [] } = {}) => chromium.launch({ headless: true, args: [...(insecure ? ["--ignore-certificate-errors"] : []), ...args] });

/** Phone presets. cpu = Chromium CPU throttle on a ~4x-faster-than-midrange CI core. */
export const DEVICES = { desktop: 1, midrange: 4, old: 8 };
/** Network presets for `throttle` (bytes/s and ms RTT). */
export const NETWORKS = { fast: null, "4g": { down: 1.1e6, up: 4e5, rtt: 60 }, slow4g: { down: 2e5, up: 9.4e4, rtt: 150 }, "3g": { down: 5e4, up: 5e4, rtt: 400 } };
/** Applies to page traffic only; a service worker's own fetches are a separate CDP target. */
export async function throttle(page, { cpu = 1, network = null } = {}) {
  const cdp = await page.context().newCDPSession(page);
  if (cpu !== 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
  const n = typeof network === "string" ? NETWORKS[network] : network;
  if (n) { await cdp.send("Network.enable"); await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: n.rtt, downloadThroughput: n.down, uploadThroughput: n.up }); }
  return cdp;
}

/** Account sizes: sessions of 6 exercises x 3 sets on a 3-day program, one session every 2.33 days ending yesterday.
 *  A row is ~1.3 kB of JSON, so localStorage (about 5M characters) overflows near 4,000 rows / 220 sessions. */
export const SIZES = { new: 0, month: 13, year: 156, five: 780, ten: 1560 };
export function buildState(sessions, { now = Date.now() } = {}) {
  const program = seedProgram(), programMeta = seedProgramMeta();
  const days = [...new Set(program.map((row) => row.day))], log = [];
  const rowsFor = (day) => program.filter((row) => row.day === day && isWeightRepsSlot(definitionSlot(programMeta, row)));
  const byDay = Object.fromEntries(days.map((day) => [day, rowsFor(day)]));
  for (let s = 0; s < sessions; s++) {
    const at = new Date(now - 864e5 - Math.round((sessions - 1 - s) * 2.33 * 864e5)), date = at.toISOString().slice(0, 10);
    for (const [e, row] of byDay[days[s % days.length]].entries()) for (let set = 1; set <= 3; set++)
      log.push(metricLogRow(programMeta, row, { session: `s-${s}`, date, set, load: 40 + e * 5 + Math.floor(s / 12) * 2.5, reps: 6 + ((s + set) % 5), rir: (s + set) % 4, created: at.toISOString() }));
  }
  return { program, programMeta, log };
}

/** Boot the app on `sessions` of history, dismissed tour, on Today. Returns { context, page }. */
export async function openSeeded(browser, url, sessions, { serviceWorkers = "block", state = {}, contextOptions = {}, settle = true } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers, locale: "en-US", reducedMotion: "reduce", ...contextOptions });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: "load", timeout: 120000 });
  await booted(page);
  const built = buildState(sessions);
  const live = await page.evaluate(() => JSON.parse(localStorage.getItem("repforge_v1") || "{}"));
  const next = { ...live, ...built, ...state };
  // Past ~4,000 rows localStorage refuses the state, exactly as on a phone; IndexedDB alone then holds the account.
  const fits = JSON.stringify(next).length < 5_000_000;
  if (!fits) await page.evaluate(() => localStorage.removeItem("repforge_v1"));
  await seedDurableState(page, next, { replicas: fits ? "both" : "idb" });
  await page.evaluate(() => localStorage.setItem("repforge_ui_v1", JSON.stringify({ tourDone: true })));
  if (settle) { await page.reload({ waitUntil: "load", timeout: 120000 }); await booted(page); await page.evaluate(() => { window.closeFirstRun?.(); window.closeTour?.(); }); }
  return { context, page, fits };
}
export const booted = (page) => page.waitForFunction(() => window.__repforgeBooted === true && typeof window.__repforgeStorage?.flush === "function" && !document.getElementById("bootSplash"), null, { timeout: 120000 });

/** Click -> first frame where `ready` (page-side function body returning boolean) holds -> next paint. Also long tasks. */
export async function clickTimed(page, selector, ready, { timeout = 45000 } = {}) {
  await page.evaluate(({ selector, ready }) => {
    const isReady = new Function(ready); window.__m = null;
    const target = document.querySelector(selector); if (!target) throw new Error(`no ${selector}`);
    target.addEventListener("click", () => {
      const start = performance.now(), tasks = [];
      const po = new PerformanceObserver((l) => tasks.push(...l.getEntries().map((e) => ({ s: e.startTime, d: e.duration })))); po.observe({ type: "longtask" });
      const tick = () => { if (isReady()) { const at = performance.now(); requestAnimationFrame(() => setTimeout(() => { po.disconnect(); window.__m = { ms: at - start, paintedMs: performance.now() - start, longestTask: Math.max(0, ...tasks.map((t) => t.d)), taskMs: tasks.reduce((a, t) => a + t.d, 0) }; }, 0)); } else requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    }, { once: true, capture: true });
  }, { selector, ready });
  await page.evaluate((selector) => document.querySelector(selector).click(), selector);
  await page.waitForFunction(() => window.__m !== null, null, { timeout });
  return page.evaluate(() => window.__m);
}

/** CPU profile of `work`. Prints the heaviest functions by self and by inclusive time; saves the .cpuprofile. */
export async function profile(page, name, work, { top = 25, print = true } = {}) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 200 }); await cdp.send("Profiler.start");
  const value = await work();
  const { profile: p } = await cdp.send("Profiler.stop"); await cdp.detach();
  mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, `${name}.cpuprofile`), JSON.stringify(p));
  const nodes = new Map(p.nodes.map((n) => [n.id, n])), self = new Map();
  p.samples.forEach((id, i) => self.set(id, (self.get(id) || 0) + p.timeDeltas[i] / 1000));
  const label = (n) => `${n.callFrame.functionName || "(anon)"} ${n.callFrame.url.split("/").pop().split("?")[0]}:${n.callFrame.lineNumber + 1}`;
  const selfBy = new Map(), inclBy = new Map();
  const walk = (id, stack) => { const n = nodes.get(id), l = label(n), first = !stack.has(l); if (first) stack.add(l); let t = self.get(id) || 0; selfBy.set(l, (selfBy.get(l) || 0) + t); for (const c of n.children || []) t += walk(c, stack); if (first) { stack.delete(l); inclBy.set(l, (inclBy.get(l) || 0) + t); } return t; };
  walk(p.nodes[0].id, new Set());
  const rank = (m) => [...m].filter(([l]) => !/^\((root|idle|program)\)/.test(l)).sort((a, b) => b[1] - a[1]).slice(0, top);
  if (print) { console.log(`\n## profile ${name}\nself ms`); for (const [l, t] of rank(selfBy)) console.log(t.toFixed(1).padStart(9), l); console.log("inclusive ms"); for (const [l, t] of rank(inclBy)) console.log(t.toFixed(1).padStart(9), l); }
  return { value, self: rank(selfBy), inclusive: rank(inclBy) };
}

export const stats = (values) => { const a = [...values].sort((x, y) => x - y), n = a.length; return { n, median: n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2, min: a[0], max: a[n - 1] }; };
export const fmt = (values) => { const s = stats(values); return `${s.median.toFixed(1)} (${s.min.toFixed(1)}-${s.max.toFixed(1)}, n=${s.n})`; };

/** Interleaved base/head comparison: fn(variantName, rootDir, runIndex) -> { metric: number }. Order flips every run.
 *  Prints one row per metric and writes OUT/<name>.json with every sample. */
export async function compare(name, runs, fn) {
  const samples = { base: [], head: [] };
  for (let run = 0; run < runs; run++) for (const [variant, dir] of run % 2 ? [...variants].reverse() : variants) samples[variant].push(await fn(variant, dir, run));
  mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, `${name}.json`), JSON.stringify(samples, null, 1));
  console.log(`\n### ${name}\n| metric | base | head | base/head |\n| --- | ---: | ---: | ---: |`);
  for (const metric of Object.keys(samples.base[0])) {
    const b = samples.base.map((s) => s[metric]), h = samples.head.map((s) => s[metric]);
    console.log(`| ${metric} | ${fmt(b)} | ${h.length ? fmt(h) : "-"} | ${h.length ? (stats(b).median / Math.max(stats(h).median, 1e-9)).toFixed(2) + "x" : "-"} |`);
  }
  return samples;
}

/** Enter today's workout in Focus and wait for the first loggable set. */
export async function enterWorkout(page) {
  await page.evaluate(() => window.__repforgeEnterWorkout({ day: window.__repforgeBlockPlace().rows[0].day }));
  await page.waitForSelector("#workout.is-focus .exercise.is-current .saveset", { timeout: 60000 });
}
/** Log whatever the current card offers (an account with history is offered warm-ups first) and time it to the next
 *  paint in which the button moved on. Returns clickTimed's metrics plus { warmup }. */
export async function logSet(page) {
  const warmup = await page.evaluate(() => {
    const card = document.querySelector("#workout .exercise.is-current");
    card.querySelectorAll("input").forEach((el) => {
      if (el.value) return;
      const m = el.dataset.metricId; if (!m) return;
      el.value = m === "2555c6f170d8805cafa6d16d3fdddbaa" ? "60" : "8"; el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const button = card.querySelector(".saveset"); window.__logSig = JSON.stringify([button.dataset, button.textContent]); return !!button.dataset.wuLog;
  });
  await page.waitForTimeout(400);
  const m = await clickTimed(page, "#workout .exercise.is-current .saveset", 'const b=document.querySelector("#workout .exercise.is-current .saveset");return !b||JSON.stringify([b.dataset,b.textContent])!==window.__logSig');
  return { ...m, warmup };
}
