// Installs, updates and bad connections of the installed app (production build, real profiles).
import { SIZES, fmt, OUT, booted, enterWorkout, logSet, stats } from "./lib.mjs";
import { makeDist, copyDist, release, swPatches, host, open, start, prepare, installed, updateWaiting, tmp, sleep, procs, blackhole } from "./swoffline-lib.mjs";
import { writeFileSync, mkdirSync } from "node:fs"; import { execFileSync } from "node:child_process"; import { join } from "node:path";
mkdirSync(OUT, { recursive: true });
const began = Date.now(), secs = () => Math.round((Date.now() - began) / 1000), results = {};
const section = async (name, budget, fn) => { if (secs() > 470) { console.log(`SKIPPED ${name}`); return; } console.log(`\n## ${name} (at ${secs()} s)`); try { results[name] = await Promise.race([fn(), sleep(budget * 1000).then(() => { throw new Error("section budget"); })]); } catch (e) { console.log("FAILED", name, String(e.stack || e).split("\n").slice(0, 3).join(" | ")); } };
const hole = await blackhole();
const dist = makeDist("dist", null, { CF_PAGES_BRANCH: "main", POSTHOG_PROJECT_TOKEN: "phc_bench", POSTHOG_HOST: `https://localhost:${hole.port}` });
const h = await host(dist), SLOW = { bps: 200000, rtt: 150 }, shape = (s) => { h.bps = s?.bps || 0; h.rtt = s?.rtt || 0; h.linkFree = 0; };
const quiet = async (ms = 500) => { let n = -1; while (n !== h.log.length) { n = h.log.length; await sleep(ms); } };

await section("first visit on slow 4G: page, then install", 170, async () => {
  const out = {};
  for (const [name, patch] of [["as shipped", null], ["revalidate", swPatches.revalidate]]) { const d = patch ? copyDist(dist, "fv", patch) : dist, runs = [];
    for (let i = 0; i < 2; i++) { h.root = d; shape(SLOW); h.log.length = 0; const { context, page } = await open(tmp("fv"), { standalone: false }); const t0 = Date.now();
      await page.goto(`${h.url}?start=build&lang=en`, { waitUntil: "commit" }); await page.waitForFunction(() => window.__t?.painted, null, { timeout: 60000 }); const usable = Date.now() - t0; await installed(page); const ready = Date.now() - t0;
      runs.push({ usable, ready, install: ready - usable, page: h.sum((r) => !r.sw), worker: h.sum((r) => r.sw) }); await context.close(); }
    out[name] = runs; console.log(name, JSON.stringify(runs)); }
  shape(); h.root = dist; return out;
});

await section("update when only app.js changed, slow 4G", 150, async () => {
  const out = {}; const next = copyDist(dist, "next", (d) => release(d, ["app.js"]));
  for (const [name, patches] of [["as shipped", []], ["revalidate", ["revalidate"]], ["carry", ["carry"]]]) { const d = patches.length ? copyDist(next, "next", (x) => patches.forEach((p) => swPatches[p](x))) : next, runs = [];
    for (let i = 0; i < 2; i++) { h.root = dist; shape(); const dir = tmp("up"); await prepare(dir, h, 0); const { context, page } = await open(dir); await start(page, h.url); await quiet(); h.root = d; shape(SLOW); h.log.length = 0; const t0 = Date.now();
      await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update())); await updateWaiting(page); const ms = Date.now() - t0;
      const banner = await page.evaluate(() => !!document.querySelector(".review-toast--sw")); runs.push({ ms, banner, ...h.sum() }); if (!i && !patches.length) console.log("downloaded again:", JSON.stringify(h.log.filter((r) => r.bytes).sort((a, b) => b.bytes - a.bytes).map((r) => [r.url, Math.round(r.bytes / 100) / 10])));
      shape(); h.root = dist; await context.close(); }
    out[name] = runs; console.log(name, JSON.stringify(runs)); }
  return out;
});

await section("connection breaks during the first install", 100, async () => {
  const out = {};
  for (const [name, patches] of [["as shipped", []], ["resume+revalidate", ["resume", "revalidate"]]]) for (const kind of ["drop", "one file answers 500", "hangs, app closed and opened"]) {
    h.root = patches.length ? copyDist(dist, "br", (x) => patches.forEach((p) => swPatches[p](x))) : dist; shape(); h.log.length = 0; h.mode = () => "ok"; let served = 0;
    if (kind === "drop") h.mode = (q, u, sw) => sw && ++served > 70 ? "drop" : "ok"; else if (kind.startsWith("one")) h.mode = (q, u, sw) => sw && /icon-1024/.test(u) ? 500 : "ok"; else h.mode = (q, u, sw) => sw && ++served > 70 ? "hang" : "ok";
    const dir = tmp("br"); let o = await open(dir, { standalone: false }); await o.page.goto(`${h.url}?start=build&lang=en`, { waitUntil: "load" }); await o.page.waitForFunction(() => window.__t?.painted, null, { timeout: 60000 }); await sleep(3000); await quiet();
    const first = h.sum((r) => r.sw), left = await o.page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); const names = await caches.keys(); return { registered: !!r, state: (r?.installing || r?.waiting || r?.active)?.state, stored: (await Promise.all(names.map(async (n) => (await (await caches.open(n)).keys()).length))) }; });
    await o.context.close(); h.release(); h.mode = () => "ok"; h.log.length = 0; o = await open(dir, { standalone: false }); await start(o.page, h.url); let ok = true; await installed(o.page, 30000).catch(() => { ok = false; }); await quiet();
    out[`${name}: ${kind}`] = { first, left, second: h.sum((r) => r.sw), installedOnSecond: ok }; console.log(name, "|", kind, JSON.stringify(out[`${name}: ${kind}`])); await o.context.close(); }
  h.root = dist; return out;
});

await section("start and train without a working connection", 170, async () => {
  const out = {}, seed = tmp("lf"); h.root = dist; shape(); await prepare(seed, h, SIZES.month);
  const conditions = { online: () => "ok", offline: () => "drop", "accepts, never answers": () => "hang", "every answer is 500": () => 500 };
  for (let run = 0; run < 3; run++) for (const [name, mode] of Object.entries(conditions)) { h.mode = mode; h.log.length = 0; const tcp = hole.count(), dir = join(tmp("lfc"), "p"); execFileSync("cp", ["-r", seed, dir]); const { context, page } = await open(dir); const row = {};
    try { const s = await start(page, h.url, { timeout: 30000 }); row.start = s.painted; await page.evaluate(() => { window.closeFirstRun?.(); window.closeTour?.(); });
      const t = async (key, fn) => { const at = Date.now(); await fn(); row[key] = Date.now() - at; };
      await t("enter", () => Promise.race([enterWorkout(page), sleep(12000).then(() => { throw new Error("workout did not open in 12 s"); })])); const l = await logSet(page); row.log = l.paintedMs; const l2 = await logSet(page); row.log2 = l2.paintedMs;
      await page.evaluate(() => window.__repforgeLeaveWorkout()); for (const v of ["stats", "history", "program", "log"]) await t(v, () => page.evaluate(async (v) => { document.querySelector(`nav button[data-view="${v}"]`).click(); while (!document.querySelector(`#${v}.view.active`)) await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); }, v));
      await t("library", () => page.evaluate(async () => { window.openLibrary(); while (!document.body.classList.contains("is-library")) await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); })); await sleep(300); await page.evaluate(() => document.querySelector("#libBack").click());
      await page.evaluate(() => window.__repforgeShowSettings()); await sleep(1200); row.net = [...new Set(h.log.map((r) => r.url.split("?")[0]))]; row.telemetrySockets = hole.count() - tcp;
    } catch (e) { row.error = String(e).split("\n")[0]; } finally { h.mode = () => "ok"; h.release(); await context.close(); }
    (out[name] ||= []).push(row); if (!run || row.error) console.log(name, JSON.stringify(row)); }
  for (const [name, rows] of Object.entries(out)) console.log(name, ["start", "enter", "log", "log2", "stats", "history", "program", "log", "library"].map((k) => { const v = rows.map((r) => r[k]).filter(Number.isFinite); return v.length ? `${k} ${fmt(v)}` : `${k} -`; }).join(" | "));
  return out;
});

await section("an update arrives during a workout", 110, async () => {
  const out = []; const next = copyDist(dist, "wk", (d) => release(d, ["app.js", "styles.css", "i18n.js"])), single = copyDist(next, "wk1", swPatches.single);
  for (const cpu of [1, 4]) for (const [name, root] of [["no update", dist], ["update", next], ["update, one copy of each file", single]]) { h.root = dist; h.mode = () => "ok"; const dir = tmp("wk"); await prepare(dir, h, SIZES.month); const { context, page } = await open(dir, { cpu }); await start(page, h.url); await page.evaluate(() => { window.closeFirstRun?.(); window.closeTour?.(); }); await enterWorkout(page); await sleep(1500); h.root = root; const before = procs(); let peak = before.rss;
    await page.evaluate(() => { const g = window.__g = { gaps: [], long: [], at: performance.now() }; let last = g.at; const f = () => { const n = performance.now(); if (n - last > 34) g.gaps.push(Math.round(n - last)); last = n; if (!g.stop) requestAnimationFrame(f); }; requestAnimationFrame(f); new PerformanceObserver((l) => g.long.push(...l.getEntries().map((e) => Math.round(e.duration)))).observe({ type: "longtask" }); navigator.serviceWorker.getRegistration().then((r) => r.update()); });
    const t0 = Date.now(); let waiting = 0; while (Date.now() - t0 < 5000) { peak = Math.max(peak, procs().rss); if (!waiting && await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting)) waiting = Date.now() - t0; await sleep(50); }
    const after = procs(), g = await page.evaluate(() => { window.__g.stop = 1; return { gaps: window.__g.gaps, long: window.__g.long, banner: !!document.querySelector(".review-toast--sw"), focus: !!document.querySelector("#workout.is-focus .exercise.is-current"), quota: 0 }; }); const usage = await page.evaluate(() => navigator.storage.estimate().then((e) => Math.round(e.usage / 1e6)));
    const l = await logSet(page); const row = { name, cpu, waiting, cpuSeconds: +(after.cpu - before.cpu).toFixed(2), rssBefore: Math.round(before.rss), rssPeak: Math.round(peak), storageMB: usage, worstFrame: Math.max(0, ...g.gaps), slowFrames: g.gaps.length, longTasks: g.long.length, banner: g.banner, stillInFocus: g.focus, logSetAfter: Math.round(l.paintedMs) }; out.push(row); console.log(JSON.stringify(row)); h.root = dist; await context.close(); }
  return out;
});
writeFileSync(join(OUT, "net.json"), JSON.stringify(results, null, 1)); console.log("done at", secs(), "s"); process.exit(0);
