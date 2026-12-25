// Production runs PostHog session replay (posthog-init.js). localhost does not. A stub PostHog host serves the pinned SDK from npm and counts what the app uploads.
import { execFileSync } from "node:child_process"; import { createServer } from "node:http"; import { readFileSync, existsSync, mkdtempSync, readdirSync } from "node:fs"; import { join } from "node:path"; import { tmpdir } from "node:os"; import { gzipSync } from "node:zlib";
import { serve, launch, openSeeded, enterWorkout, logSet, clickTimed, throttle, SIZES, BASE, fmt } from "./lib.mjs";
import { idle, counters, sleep, save, patched } from "./membg-util.mjs"; import { STEP, TICK } from "./membg-restpatch.mjs";
const dir = mkdtempSync(join(tmpdir(), "ph-")); execFileSync("npm", ["pack", "posthog-js@1.400.0", "--silent"], { cwd: dir }); execFileSync("tar", ["xzf", readdirSync(dir).find((f) => f.endsWith(".tgz")), "package/dist"], { cwd: dir });
const dist = join(dir, "package/dist"), posts = [], gets = [];
const remote = { supportedCompression: ["gzip", "gzip-js"], hasFeatureFlags: false, capturePerformance: false, autocapture_opt_out: false, heatmaps: false, surveys: false, siteApps: [], sessionRecording: { endpoint: "/s/", consoleLogRecordingEnabled: false, recorderVersion: "v2", sampleRate: null, minimumDurationMilliseconds: null, linkedFlag: null, networkPayloadCapture: null, masking: { maskAllInputs: true }, urlTriggers: [], urlBlocklist: [], eventTriggers: [] } };
const ph = createServer((req, res) => {
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
  if (req.method === "OPTIONS") { res.writeHead(204, cors); res.end(); return; }
  if (req.method === "POST") { let n = 0; req.on("data", (c) => { n += c.length; }); req.on("end", () => { posts.push({ at: Date.now(), bytes: n, path: req.url.split("?")[0] }); res.writeHead(200, { ...cors, "content-type": "application/json" }); res.end('{"status":1}'); }); return; }
  const path = req.url.split("?")[0]; let body = null, type = "text/javascript";
  if (/\/array\/[^/]+\/config\.js$/.test(path)) body = `(function(){window._POSTHOG_REMOTE_CONFIG=window._POSTHOG_REMOTE_CONFIG||{};window._POSTHOG_REMOTE_CONFIG["phc_bench"]={config:${JSON.stringify({ token: "phc_bench", ...remote })},siteApps:[]}})();`;
  else if (/\/config$/.test(path)) { body = JSON.stringify(remote); type = "application/json"; }
  else { const f = join(dist, path.split("/").pop()); if (existsSync(f)) body = readFileSync(f); }
  gets.push({ path, bytes: body ? gzipSync(body).length : 0, status: body ? 200 : 404 }); res.writeHead(body ? 200 : 404, { ...cors, "content-type": type }); res.end(body || "");
});
await new Promise((r) => ph.listen(0, "127.0.0.1", r)); const phHost = `http://localhost:${ph.address().port}`;
const browser = await launch(), UA = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Mobile Safari/537.36";
const servers = { base: await serve(BASE), patched: await serve(patched("rest", [...STEP, ...TICK])) }, rows = [];
async function open(variant, replay, sessions) {
  const r = await openSeeded(browser, servers[variant].url, sessions, { settle: false, contextOptions: { reducedMotion: "no-preference", userAgent: UA } }); await r.page.addInitScript(counters);
  if (replay) await r.page.addInitScript((host) => { Object.defineProperty(navigator, "webdriver", { get: () => false }); Object.defineProperty(navigator, "userAgentData", { get: () => undefined }); window.__POSTHOG_CONFIG__ = { projectToken: "phc_bench", host, sdkVersion: "1.400.0", appVersion: "bench", releaseChannel: "production" }; }, phHost);
  const cdp = await r.page.context().newCDPSession(r.page); await cdp.send("Performance.enable"); return { ...r, cdp };
}
const boot = async (page) => { await page.goto("about:blank"); await page.goto(page.__url, { waitUntil: "commit" }); await page.waitForFunction(() => window.__repforgeBooted === true && !document.getElementById("bootSplash"), null, { timeout: 120000 }); const ms = await page.evaluate(() => performance.now()); await page.evaluate(() => { window.closeFirstRun?.(); window.closeTour?.(); }); return ms; };
const up = (from) => { const p = posts.slice(from); return { posts: p.length, kB: +(p.reduce((a, x) => a + x.bytes, 0) / 1000).toFixed(1) }; };
for (const [variant, replay] of [["base", false], ["base", true], ["patched", false], ["patched", true]]) { const name = `${variant}${replay ? "+replay" : ""}`;
  try {
    const { context, page, cdp } = await open(variant, replay, SIZES.month); page.__url = servers[variant].url; const p0 = posts.length; const ms = await boot(page); await sleep(6000);
    console.log(`\n${name} boot ${ms.toFixed(0)} ms, uploads in 6 s ${JSON.stringify(up(p0))}, recording ${await page.evaluate(() => window.posthog?.sessionRecordingStarted?.() ?? null)}`);
    const quiet = posts.length; const q = await idle(browser, page, cdp, 8000); console.log(`${name} today idle`, JSON.stringify({ task: q.taskMsPerMin, cpu: q.cpuMsPerMin.renderer, up: up(quiet) }));
    await enterWorkout(page); for (let i = 0; i < 4 && !(await page.evaluate(() => window.__repforgeRest.state().active)); i++) { await logSet(page); await sleep(700); }
    await page.evaluate(() => window.__repforgeRest.setLeft(175000, { lengthSec: 180 })); await sleep(12000);
    for (let i = 0; i < 3; i++) { const p1 = posts.length, m = await idle(browser, page, cdp, 12000); rows.push({ name, at: "rest", ...m, up: up(p1) }); console.log(`${name} rest`, JSON.stringify({ task: m.taskMsPerMin, script: m.scriptMsPerMin, raf: m.rafPerSec, mut: m.mutPerSec, cpu: m.cpuMsPerMin.renderer, gpu: m.cpuMsPerMin.gpu, heap: m.heapMB, up: up(p1) })); }
    await context.close();
  } catch (e) { console.log(name, "FAILED", String(e).split("\n").slice(0, 3).join(" | ")); }
}
console.log("sdk gets", JSON.stringify([...new Map(gets.map((g) => [g.path, g])).values()]));
// What replay adds to boot and to a tap, 4x CPU, interleaved.
for (const size of ["month", "year"]) { const res = {}; for (let run = 0; run < (size === "month" ? 4 : 2); run++) for (const replay of run % 2 ? [true, false] : [false, true]) { const k = replay ? "replay" : "none"; try {
  const { context, page } = await open("base", replay, SIZES[size]); page.__url = servers.base.url; if (size === "month") await throttle(page, { cpu: 4 }); const p0 = posts.length; const add = (m, v) => (res[m] ||= { none: [], replay: [] })[k].push(v);
  add("boot ms", await boot(page)); await sleep(4000); add("boot upload kB", up(p0).kB);
  for (const [n, v, ready] of [["progress", "stats", 'return !!document.querySelector("#stats.view.active")'], ["history", "history", 'return !!document.querySelector("#history.view.active")'], ["today", "log", 'return !!document.querySelector("#log.view.active")']]) { const p1 = posts.length, m = await clickTimed(page, `nav button[data-view="${v}"]`, ready); await sleep(3500); add(`${n} painted ms`, m.paintedMs); add(`${n} long-task ms`, m.taskMs); add(`${n} upload kB`, up(p1).kB); }
  await context.close(); } catch (e) { console.log(size, k, "FAILED", String(e).split("\n")[0]); } }
  console.log(`\n${size} (${size === "month" ? "4x" : "1x"} CPU) | no replay | replay`); for (const [m, v] of Object.entries(res)) console.log(`${m} | ${v.none.length ? fmt(v.none) : "-"} | ${v.replay.length ? fmt(v.replay) : "-"}`); rows.push({ size, res }); }
save("replay.json", rows); await browser.close(); process.exit(0);
