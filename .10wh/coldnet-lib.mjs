// coldnet helpers: the production artifact (dist/), a server with the live site's headers and sizes, and a network
// shaped under the whole browser (page AND service worker), which CDP throttling cannot do.
import net from "node:net";
import { createSecureServer } from "node:http2";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { brotliCompressSync, constants } from "node:zlib";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { chromium, BASE } from "./lib.mjs";

const types = { ".html": "text/html; charset=utf-8", ".js": "application/javascript", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif", ".webmanifest": "application/manifest+json", ".xml": "application/xml", ".txt": "text/plain" };
const compressible = new Set([".html", ".js", ".css", ".json", ".svg", ".webmanifest"]);
export const br = (raw, q = 4) => brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: q } });

/** dist/ of a checkout, built by the repo's own deploy script. */
export function buildDist(src = BASE) {
  const work = mkdtempSync(join(tmpdir(), "cn-src-"));
  cpSync(src, work, { recursive: true, verbatimSymlinks: true, filter: (p) => !/(^|\/)(\.git|node_modules|docs)$/.test(p) });
  execFileSync(process.execPath, ["scripts/build-pages-dist.mjs"], { cwd: work, stdio: "inherit" });
  return join(work, "dist");
}
/** Hard-linked copy of `dist` with exact string edits: edits = { file: [[find, replace], ...] | (text) => text }. */
export function patchDist(dist, name, edits) {
  const out = `${dist}-${name}`; rmSync(out, { recursive: true, force: true });
  execFileSync("cp", ["-al", dist, out]);
  for (const [file, edit] of Object.entries(edits)) {
    const path = join(out, file); let text = existsSync(path) ? readFileSync(path, "utf8") : "";
    if (typeof edit === "function") { const next = edit(text); if (next === text) throw new Error(`${name}: ${file} unchanged`); text = next; }
    else for (const [find, replace] of edit) { const n = text.split(find).length - 1; if (n !== 1) throw new Error(`${name}: ${file} has ${n} matches of ${JSON.stringify(find.slice(0, 80))}`); text = text.replace(find, () => replace); }
    rmSync(path, { force: true }); mkdirSync(join(path, ".."), { recursive: true }); writeFileSync(path, text);
  }
  return out;
}

let tls;
function certs() {
  if (tls) return tls;
  const dir = mkdtempSync(join(tmpdir(), "tls-"));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(dir, "k"), "-out", join(dir, "c"), "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1"], { stdio: "ignore" });
  return (tls = { key: readFileSync(join(dir, "k")), cert: readFileSync(join(dir, "c")) });
}

/** The live site (taurifer.com, 2026-12-25): h2, brotli; html has no ETag and max-age=0; json max-age=0 + ETag; every
 *  other asset max-age=14400 (the zone's browser TTL replaces _headers' max-age=0). `thinkMs`: edge-to-Pages time.
 *  `cacheControl(path, ext)` overrides. Shaped by `network` { down, up, rtt } (bytes/s, ms) or null. */
export async function liveServe(root, { network = null, thinkMs = 50, cacheControl = null, quality = null } = {}) {
  const cache = new Map(), log = [];
  const read = (file) => {
    let hit = cache.get(file); if (hit) return hit;
    const raw = readFileSync(file), ext = extname(file), c = compressible.has(ext), path = file.slice(root.length);
    // Live sends 409 kB for the catalog (quality 1 is 388 kB, 4 is 238 kB); app.js and styles.css match quality 4.
    const body = c ? br(raw, quality ?? (path.endsWith("exercise-catalog.json") ? 1 : 4)) : raw;
    const cc = cacheControl?.(path, ext) ?? (ext === ".html" || ext === ".json" ? "public, max-age=0, must-revalidate" : "public, max-age=14400, must-revalidate");
    hit = { body, etag: `"${raw.length}-${body.length}"`, headers: { "content-type": types[ext] || "application/octet-stream", "cache-control": cc, vary: "accept-encoding", ...(ext === ".html" ? {} : { etag: `"${raw.length}-${body.length}"` }), ...(c ? { "content-encoding": "br" } : {}) } };
    cache.set(file, hit); return hit;
  };
  for (const f of ["index.html", "en/index.html", "sw.js"]) if (existsSync(join(root, f))) read(join(root, f));
  for (const f of readdirSync(root)) if (statSync(join(root, f)).isFile() && extname(f)) read(join(root, f));
  if (existsSync(join(root, "assets/exercise-catalog.json"))) read(join(root, "assets/exercise-catalog.json"));
  const server = createSecureServer({ ...certs(), allowHTTP1: true }, async (req, res) => {
    const at = Date.now(), path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const entry = { at, url: req.url, sw: req.headers["cache-control"] === "no-cache", dest: req.headers["sec-fetch-dest"] || "" }; log.push(entry);
    if (thinkMs) await new Promise((r) => setTimeout(r, thinkMs));
    let file = resolve(root, `.${path}`); if (path.endsWith("/")) file = join(file, "index.html");
    if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) { Object.assign(entry, { status: 404, bytes: 0 }); try { res.writeHead(404); res.end(); } catch {} return; }
    const hit = read(file), same = req.headers["if-none-match"] === hit.headers.etag && hit.headers.etag;
    Object.assign(entry, { status: same ? 304 : 200, bytes: same ? 0 : hit.body.length });
    res.on?.("close", () => { entry.end = Date.now(); });
    try { if (same) { res.writeHead(304, hit.headers); res.end(); } else { res.writeHead(200, { ...hit.headers, "content-length": hit.body.length }); res.end(hit.body); } } catch {}
  });
  server.on("sessionError", () => {}); server.on("error", () => {});
  await new Promise((yes, no) => server.once("error", no).listen(0, "127.0.0.1", yes));
  const inner = server.address().port, wire = { down: 0, up: 0 };
  let proxy = null, port = inner;
  if (network) {
    const lane = (rate, count) => { let free = 0; return (n) => { const now = performance.now(); free = Math.max(now, free) + n / rate * 1000; wire[count] += n; return free; }; };
    const downLane = lane(network.down, "down"), upLane = lane(network.up, "up");
    const half = network.rtt / 2, bdp = Math.max(32768, 2 * network.down * network.rtt / 1000);
    const pump = (from, to, take, openAt) => {
      let queued = 0; const q = []; let timer = null;
      const drain = () => { timer = null; const now = performance.now(); while (q.length && q[0].due <= now) { const { chunk } = q.shift(); queued -= chunk.length; if (chunk.length) to.write(chunk); else to.end(); } if (queued < bdp && from.isPaused()) from.resume(); if (q.length) timer = setTimeout(drain, Math.max(1, q[0].due - performance.now())); };
      const push = (chunk) => { const due = Math.max(take(chunk.length), openAt) + half; q.push({ chunk, due }); queued += chunk.length; if (!timer) timer = setTimeout(drain, Math.max(1, q[0].due - performance.now())); };
      from.on("data", (data) => { for (let i = 0; i < data.length; i += 4096) push(data.subarray(i, i + 4096)); if (queued >= bdp) from.pause(); });
      from.on("end", () => { q.push({ chunk: Buffer.alloc(0), due: (q.at(-1)?.due ?? performance.now()) }); if (!timer) timer = setTimeout(drain, 1); });
      from.on("error", () => to.destroy()); from.on("close", () => { if (!q.length) to.destroy(); });
    };
    proxy = net.createServer({ noDelay: true }, (client) => { const up = net.connect({ port: inner, host: "127.0.0.1", noDelay: true, highWaterMark: 16384 }); const openAt = performance.now() + network.rtt; pump(client, up, upLane, openAt); pump(up, client, downLane, openAt); });
    await new Promise((yes, no) => proxy.once("error", no).listen(0, "127.0.0.1", yes)); port = proxy.address().port;
  }
  return { url: `https://localhost:${port}/`, log, wire, close: async () => { proxy?.close(); server.close(); await new Promise((r) => setTimeout(r, 50)); } };
}
export const NETS = { fast: { down: 6e6, up: 2e6, rtt: 20 }, "4g": { down: 1.1e6, up: 4e5, rtt: 60 }, slow4g: { down: 2e5, up: 9.4e4, rtt: 150 }, "3g": { down: 5e4, up: 5e4, rtt: 400 } };

export const launchCold = () => chromium.launch({ headless: true, args: ["--ignore-certificate-errors"] });
const recorder = () => {
  if (window !== top) return;
  const m = window.__cn = { marks: {}, fcp: null, lcp: null, tbt: 0, blocked: 0 };
  const mark = (k) => { if (!(k in m.marks)) m.marks[k] = performance.timeOrigin + performance.now(); };
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === "first-contentful-paint") m.fcp = e.startTime; }).observe({ type: "paint", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) m.lcp = { t: e.startTime, tag: e.element?.tagName || "", url: (e.url || "").split("/").pop() }; }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) { m.tbt += Math.max(0, e.duration - 50); m.blocked += e.duration; } }).observe({ type: "longtask", buffered: true });
  } catch {}
  const shown = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top < innerHeight && r.bottom > 0; };
  const tick = () => {
    const d = document, b = d.body;
    if (b) {
      const splash = d.querySelector("body > #bootSplash"), publicPage = b.classList.contains("public-landing");
      if (publicPage && shown(d.querySelector("h1"))) mark("landing");
      if (splash) mark("splash");
      if (d.documentElement.classList.contains("is-boot-failed")) mark("failPanel");
      if (window.__repforgeBooted === true) mark("booted");
      if (!splash && !publicPage) {
        if (d.querySelector("#onboarding.active") && shown(d.querySelector("#onbBody > *"))) mark("entry");
        if (d.querySelector("#firstRun:not(.hidden)") && shown(d.querySelector("#firstRunCreate"))) mark("firstRun");
        if (window.__repforgeBooted === true && d.querySelector("#log.view.active")) mark("today");
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  addEventListener("load", () => mark("load"));
};
export async function phone(browser, { cpu = 4, serviceWorkers = "allow", ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "pt-BR", ignoreHTTPSErrors: true, serviceWorkers, ...options });
  await context.addInitScript(recorder);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  if (cpu !== 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
  return { context, page };
}
export const marks = (page) => page.evaluate(() => ({ ...window.__cn, origin: performance.timeOrigin, now: performance.timeOrigin + performance.now(), resources: performance.getEntriesByType("resource").length }));
export const waitMark = (page, key, timeout) => page.waitForFunction((k) => k in (window.__cn?.marks || {}), key, { timeout, polling: 50 }).then(() => true, () => false);
export const sum = (log, from = 0, to = Infinity, filter = () => true) => { const l = log.filter((e) => e.at >= from && e.at < to && filter(e)); return { n: l.length, kb: Math.round(l.reduce((a, e) => a + (e.bytes || 0), 0) / 1000), n304: l.filter((e) => e.status === 304).length }; };
export const med = (values) => { const a = values.filter((v) => v != null && Number.isFinite(v)).sort((x, y) => x - y); if (!a.length) return "-"; const n = a.length, m = n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2; return `${Math.round(m)} (${Math.round(a[0])}-${Math.round(a[n - 1])}, n=${n}${n < values.length ? ` of ${values.length}` : ""})`; };
export function table(title, rows, columns) { console.log(`\n### ${title}\n| | ${columns.join(" | ")} |\n| --- |${columns.map(() => " ---: |").join("")}`); for (const [name, samples] of rows) console.log(`| ${name} | ${columns.map((c) => med(samples.map((s) => s[c]))).join(" | ")} |`); }
