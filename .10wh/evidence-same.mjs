// Same output on base and head over randomized logs, plus "reopened after an update" and offline.
import { serve, launch, booted, buildState, seedProgram, seedProgramMeta, metricLogRow, seedDurableState, BASE, HEAD, OUT, variants } from "./lib.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { join, extname } from "node:path";

const CASES = +(process.env.CASES || 600);
const program = seedProgram(), programMeta = seedProgramMeta();
const slots = program.filter((row) => { try { metricLogRow(programMeta, row, { session: "x", date: "2026-01-01", set: 1, load: 1, reps: 1 }); return true; } catch { return false; } });
const rng = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const day = (ago) => new Date(Date.now() - ago * 864e5).toISOString().slice(0, 10);

function randomCase(n) {
  const r = rng(n + 1), pick = (a) => a[Math.floor(r() * a.length)], chance = (p) => r() < p;
  const lifts = slots.slice(0, 1 + Math.floor(r() * Math.min(9, slots.length)));
  const sessions = Math.floor(r() * (n % 10 === 0 ? 70 : 22)), log = [];
  const span = pick([14, 40, 90, 500]), blocks = chance(0.4) ? ["b1", "b2", undefined] : [undefined];
  for (let s = 0; s < sessions; s++) {
    const date = day(chance(0.7) ? Math.round(span * (1 - s / sessions)) : Math.floor(r() * span));
    const sid = chance(0.05) ? "s-0" : `s-${s}`, blockId = pick(blocks);
    for (const lift of lifts.filter(() => chance(0.5))) {
      const kind = r(), sets = 1 + Math.floor(r() * 4);
      for (let set = 1; set <= sets; set++) {
        const load = chance(0.04) ? 0 : pick([20, 40, 40, 42.5, 45, 60]), reps = chance(0.03) ? 0 : 4 + Math.floor(r() * 8), rir = Math.floor(r() * 5);
        const row = metricLogRow(programMeta, lift, { session: sid, date, set, load, reps, rir, created: chance(0.15) ? "" : `${date}T${String(10 + Math.floor(r() * 8)).padStart(2, "0")}:00:00.000Z` });
        if (chance(0.12)) { row.warmup = true; row.origin = "suggested-warmup"; row.warmupOrdinal = set; }
        if (chance(0.12)) row.rir = pick([null, ""]);
        if (chance(0.05)) row.rirMeasured = false;
        if (chance(0.12)) { row.partialReps = 1 + Math.floor(r() * 3); if (chance(0.7)) row.rir = 0; }
        if (blockId) row.blockId = blockId;
        if (chance(0.2)) row.bodyweight = 60 + Math.floor(r() * 40);
        if (chance(0.04)) { row.effortSource = "failure"; row.calibration = { predictedReps: reps + Math.floor(r() * 3) - 1 }; }
        if (kind < 0.08) { const other = pick(slots); row.performedLibraryId = other.libraryId; row.performedName = other.name; }
        else if (kind < 0.12) { delete row.performedLibraryId; }
        else if (kind < 0.16) { delete row.performedLibraryId; row.performedMovementId = "movement:abc"; }
        if (kind > 0.9) { delete row.metricDefinitions; delete row.metricIds; delete row.metricValues; if (chance(0.5)) delete row.loadingContext; }
        else if (kind > 0.72) {
          // per-side equipment and per-side reps, with each captured multiplier and execution mode
          if (kind > 0.81) row.metricDefinitions[0].semantic = pick(["loadPerSideKg", "persistentLoadPerSideKg"]);
          if (kind < 0.84) row.metricDefinitions[1].semantic = "repsPerSide";
          const m = pick([0, 1, 2, undefined]); if (m === undefined) delete row.loadingContext.externalLoadMultiplier; else row.loadingContext.externalLoadMultiplier = m;
          const mode = pick(["unilateral", "bilateral", undefined]); if (mode) row.loadingContext.executionMode = mode;
        }
        log.push(row);
      }
    }
  }
  if (chance(0.25)) log.sort(() => r() - 0.5);
  return {
    log,
    meta: { started: pick([null, day(10), day(35), day(35), day(300)]), mesocycleLengthWeeks: pick([4, 6, 12]), blockId: blocks.length > 1 ? pick(["b1", "b2"]) : null },
    settings: { lang: n % 3 ? "en" : "pt", unit: n % 4 ? "kg" : "lb", hardRir: pick([1, 3, 4]) },
  };
}

async function capture(page, payload) {
  return page.evaluate(({ log, meta, settings }) => {
    state.log = log; Object.assign(state.programMeta, meta); if (meta.blockId === null) delete state.programMeta.blockId;
    Object.assign(state.settings, settings);
    const out = {};
    const dump = (v) => JSON.stringify(v, (k, x) => (x instanceof Map || x instanceof Set ? [...x] : x));
    const take = (name, fn) => { try { out[name] = dump(fn()) ?? "undefined"; } catch (e) { out[name] = "threw " + e.message; } };
    const html = (...ids) => ids.map((id) => document.getElementById(id)?.innerHTML ?? "");
    const nav = window.__repforgeStatsNav;
    for (const scope of ["current-block", "all-history"]) {
      take(`records ${scope}`, () => strengthEvidenceRecords(scope));
      take(`projection ${scope}`, () => strengthProjection(scope));
    }
    take("prs", () => detectPRs(state.log));
    for (const ago of [0, 7, 14]) take(`week ${ago}`, () => weekReviewFacts(shiftDate(today(), -ago)));
    take("render", () => { render(); return html("stats", "history", "log", "program"); });
    take("render again", () => { render(); return html("stats", "history", "log", "program"); });
    take("strength page", () => { nav.setEvidenceView("strength"); renderEvidenceView(); return html("strengthDash"); });
    take("records page", () => { nav.setEvidenceView("prs"); renderEvidenceView(); return html("prTimeline"); });
    take("review page", () => { nav.setStatsSeg("review"); render(); return html("reviewPanel"); });
    nav.setStatsSeg("overview");
    take("lift page", () => {
      const keys = [...new Set(state.log.filter((row) => !row.warmup).map((row) => liftKey(row)))].slice(0, 2), pages = [];
      for (const key of keys) for (const scope of ["current-block", "all-history"]) {
        openExerciseView(key, "stats"); chartView.scope = scope; renderExerciseView(); pages.push(html("exDetail")[0]); closeExerciseView();
      }
      return pages;
    });
    return out;
  }, payload);
}

const browser = await launch(), servers = {}, pages = {}, errors = { base: [], head: [] };
for (const [variant, dir] of variants) {
  servers[variant] = await serve(dir);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", locale: "en-US", reducedMotion: "reduce" });
  const page = pages[variant] = await context.newPage();
  page.on("pageerror", (e) => errors[variant].push(String(e)));
  await page.goto(servers[variant].url, { waitUntil: "load" }); await booted(page);
  const built = buildState(0), live = await page.evaluate(() => JSON.parse(localStorage.getItem("repforge_v1") || "{}"));
  await seedDurableState(page, { ...live, ...built }, { replicas: "both" });
  await page.evaluate(() => localStorage.setItem("repforge_ui_v1", JSON.stringify({ tourDone: true })));
  await page.reload({ waitUntil: "load" }); await booted(page); await page.evaluate(() => { window.closeFirstRun?.(); window.closeTour?.(); });
}
let compared = 0, mismatches = 0, rowsTotal = 0; const threw = {}, coverage = { sufficient: 0, outcomes: {}, prs: 0, perSide: 0, weekOutcomes: 0 };
const started = Date.now(); let cases = 0;
for (let n = 0; n < CASES && Date.now() - started < 330000; n++, cases++) {
  const payload = randomCase(n); rowsTotal += payload.log.length;
  const [a, b] = [await capture(pages.base, payload), await capture(pages.head, payload)];
  for (const key of Object.keys(a)) {
    compared++;
    if (a[key].startsWith("threw")) threw[`${key}: ${a[key]}`] = (threw[`${key}: ${a[key]}`] || 0) + 1;
    if (a[key] !== b[key]) {
      mismatches++;
      if (mismatches <= 8) { let i = 0; while (a[key][i] === b[key][i]) i++; console.log("MISMATCH case", n, key, "\n base:", a[key].slice(i - 80, i + 160), "\n head:", b[key].slice(i - 80, i + 160)); }
    }
  }
  try {
    for (const record of JSON.parse(a["records all-history"])) if (record.outcome) { coverage.sufficient++; coverage.outcomes[record.outcome] = (coverage.outcomes[record.outcome] || 0) + 1; }
    coverage.prs += JSON.parse(a.prs).length;
    coverage.perSide += (a.prs.match(/"perSideLoad":true/g) || []).length;
    for (const ago of [0, 7, 14]) coverage.weekOutcomes += JSON.parse(a[`week ${ago}`]).outcomes.length;
  } catch {}
}
console.log(`\nsameness: ${cases} random logs (${rowsTotal} rows), ${compared} outputs compared, ${mismatches} mismatches`);
console.log("coverage", JSON.stringify(coverage));
console.log("outputs that threw on base", JSON.stringify(threw));
console.log("page errors base", errors.base.slice(0, 3), "head", errors.head.slice(0, 3));
for (const s of Object.values(servers)) await s.close();

// Reopened after an update: the same origin and service worker, base then head; then the connection drops.
if (HEAD) {
  let root = BASE, down = false;
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".webmanifest": "application/manifest+json" };
  const server = createServer((req, res) => {
    if (down) return void req.socket.destroy();
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname), file = join(root, path.endsWith("/") ? path + "index.html" : path);
    if (!existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream", "cache-control": "public, max-age=0, must-revalidate" }); res.end(readFileSync(file));
  });
  await new Promise((yes) => server.listen(0, "127.0.0.1", yes));
  const url = `http://localhost:${server.address().port}/`;
  const context = await browser.newContext({ serviceWorkers: "allow", locale: "en-US", reducedMotion: "reduce" }), page = await context.newPage(), errs = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  await page.goto(url, { waitUntil: "load" }); await booted(page);
  const live = await page.evaluate(() => JSON.parse(localStorage.getItem("repforge_v1") || "{}"));
  await seedDurableState(page, { ...live, ...buildState(30) }, { replicas: "both" });
  await page.evaluate(() => localStorage.setItem("repforge_ui_v1", JSON.stringify({ tourDone: true })));
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload({ waitUntil: "load" }); await booted(page);
  const version = () => page.evaluate(() => ({ app: [...document.scripts].map((s) => s.src).find((s) => /\/app\.js/.test(s))?.split("/").pop(), pass: typeof window.RepForgeProgressModel?.createReadPass, controlled: !!navigator.serviceWorker.controller }));
  console.log("\nupdate: before", JSON.stringify(await version()));
  root = HEAD;
  for (let i = 0; i < 4; i++) {
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update().catch(() => {}); });
    await page.reload({ waitUntil: "load" }); await booted(page);
    const v = await version(); console.log("update: reload", i + 1, JSON.stringify(v));
    if (v.pass === "function") break;
  }
  const tap = () => page.evaluate(() => { document.querySelector('nav button[data-view="stats"]').click(); return document.querySelector("#progressHero").textContent.slice(0, 80); });
  console.log("update: progress after update", JSON.stringify(await tap()));
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  down = true;
  await page.reload({ waitUntil: "load" }); await booted(page);
  console.log("offline: reopened", JSON.stringify(await version()), JSON.stringify(await tap()));
  console.log("update/offline page errors", errs);
  server.closeAllConnections(); server.close();
}
mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, "same.json"), JSON.stringify({ cases, compared, mismatches, coverage, threw, errors }));
await browser.close();
if (mismatches) process.exit(1);
