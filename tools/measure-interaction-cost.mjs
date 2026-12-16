#!/usr/bin/env node
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { extname, resolve, sep } from "node:path";
import { chromium } from "../test/node_modules/playwright/index.mjs";
import { seedDurableState } from "../test/lib/seed-state.mjs";
import { seedProgram, seedProgramMeta } from "../test/fixtures/seed-program.mjs";
import { definitionSlot, isWeightRepsSlot, metricLogRow } from "../test/fixtures/history-metric-rows.mjs";

const root = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2), runsIndex = args.indexOf("--runs");
const runs = runsIndex < 0 ? 3 : Number(args[runsIndex + 1]);
if (!Number.isInteger(runs) || runs < 1 || args.some((arg, i) => arg !== "--json" && arg !== "--runs" && !(runsIndex >= 0 && i === runsIndex + 1)) || args.filter((a) => a === "--runs").length > 1) throw new Error("Usage: node tools/measure-interaction-cost.mjs [--runs N] [--json]");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".webp": "image/webp" };
const server = createServer(async (req, res) => {
  try {
    const path = resolve(root, `.${decodeURIComponent(new URL(req.url, "http://localhost").pathname)}`);
    if (path !== root && !path.startsWith(root + sep)) throw new Error("outside root");
    const file = path === root ? resolve(root, "index.html") : path;
    const data = await readFile(file);
    res.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(data);
  } catch { if (!res.headersSent) res.writeHead(404); res.end(); }
});
await new Promise((yes, no) => server.once("error", no).listen(0, "127.0.0.1", yes));
const base = `http://127.0.0.1:${server.address().port}/`;
const program = seedProgram(), programMeta = seedProgramMeta();
const weighted = program.filter((row) => isWeightRepsSlot(definitionSlot(programMeta, row)));
const history = [];
for (let session = 0; session < 80; session++) {
  const date = new Date(Date.UTC(2025, 0, 1 + session * 4)).toISOString().slice(0, 10);
  for (const row of weighted.slice(0, 3)) for (let set = 1; set <= 3; set++) history.push(metricLogRow(programMeta, row, { session: `baseline-${session}`, date, set, load: 40 + session % 20, reps: 8 }));
}
const paths = ["log-set", "progress", "picker"];
let browser;
const samples = [];
try {
  browser = await chromium.launch({ headless: true });
  for (const rate of [4, 6]) for (const path of paths) for (let run = 1; run <= runs; run++) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", locale: "en-US", reducedMotion: "reduce" });
    try {
      const page = await context.newPage();
      await page.goto(base, { waitUntil: "load", timeout: 60000 });
      await page.waitForFunction(() => window.__repforgeBooted === true && typeof window.__repforgeStorage?.flush === "function", null, { timeout: 60000 });
      const state = await page.evaluate(() => JSON.parse(localStorage.getItem("repforge_v1") || "{}"));
      await seedDurableState(page, { ...state, program, programMeta, log: path === "progress" ? history : [] });
      await page.evaluate(() => localStorage.setItem("repforge_ui_v1", JSON.stringify({ tourDone: true })));
      await page.reload({ waitUntil: "load", timeout: 60000 });
      await page.waitForFunction(() => window.__repforgeBooted === true && !document.getElementById("bootSplash"), null, { timeout: 60000 });
      await page.evaluate(() => { window.closeFirstRun?.(); window.closeTour?.(); });
      if (path !== "progress") {
        await page.evaluate((day) => window.__repforgeEnterWorkout({ day }), program[0].day);
        await page.waitForSelector("#workout.is-focus .exercise.is-current .saveset", { timeout: 30000 });
        if (path === "picker") {
          await page.locator("#workout [data-ex-actions]").click();
          await page.waitForSelector("#exActionsSheet.is-open");
        } else {
          await page.evaluate(() => {
            const card = document.querySelector("#workout .exercise.is-current");
            card.querySelectorAll("input").forEach((el) => {
              const key = el.dataset.k || "";
              if (key.endsWith("_load") || el.dataset.metricId === "2555c6f170d8805cafa6d16d3fdddbaa") el.value = "60";
              else if (key.endsWith("_reps") || el.dataset.metricId === "2555c6f170d88072bbf6d9ad3f16ea86") el.value = "8";
              else if (key.endsWith("_rir")) el.value = "1";
              el.dispatchEvent(new Event("input", { bubbles: true }));
            });
          });
        }
      }
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate });
      const selector = path === "log-set" ? "#workout .exercise.is-current .saveset" : path === "progress" ? 'nav button[data-view="stats"]' : "#exActionSubstBtn";
      await page.evaluate(({ selector, path }) => {
        const completed = () => Object.values(window.__repforgeWorkoutDraft.current()?.exercises || {}).flatMap((ex) => Object.values(ex.sets || {})).filter((set) => set.completion && typeof set.completion === "object").length;
        const before = completed();
        const ready = () => path === "log-set" ? completed() > before : path === "progress" ? !!document.querySelector("#stats.view.active #segOverview") : !!document.querySelector("#exPickSheet.is-open #exPickList .pickrow");
        window.__interactionMeasurement = null;
        document.querySelector(selector).addEventListener("click", () => {
          const start = performance.now(), frames = [], tasks = [];
          let previous = start, changes = 0, lastChange = 0, readyAt = null, stable = 0;
          const mutations = new MutationObserver(() => { changes++; });
          mutations.observe(document.querySelector(path === "log-set" ? "#workout" : path === "progress" ? "#stats" : "#exPickSheet"), { subtree: true, childList: true, characterData: true });
          const observer = new PerformanceObserver((list) => tasks.push(...list.getEntries().map(({ startTime, duration }) => ({ startTime, duration }))));
          observer.observe({ type: "longtask" });
          const tick = (timestamp) => {
            if (previous !== null) frames.push(timestamp - previous);
            previous = timestamp;
            if (ready()) {
              if (readyAt === null) readyAt = performance.now();
              stable = changes === lastChange ? stable + 1 : 0;
              if (stable >= 3) {
                const end = performance.now();
                mutations.disconnect(); observer.disconnect();
                window.__interactionMeasurement = { start, end, readyAt, frames, tasks };
                return;
              }
            }
            lastChange = changes;
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }, { once: true, capture: true });
      }, { selector, path });
      await page.locator(selector).click({ timeout: 30000 });
      await page.waitForFunction(() => window.__interactionMeasurement !== null, null, { timeout: 60000 });
      const data = await page.evaluate(() => window.__interactionMeasurement);
      const sorted = data.frames.toSorted((a, b) => a - b);
      const tasks = data.tasks.filter((t) => t.startTime + t.duration > data.start && t.startTime < data.end).map((t) => Math.min(t.startTime + t.duration, data.end) - Math.max(t.startTime, data.start));
      samples.push({ rate, path, run, nextPaintMs: data.readyAt - data.start, settledMs: data.end - data.start, frameMaxMs: Math.max(0, ...sorted), frameP95Ms: sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] || 0, longTasks: { count: tasks.length, totalMs: tasks.reduce((a, b) => a + b, 0), maxMs: Math.max(0, ...tasks), blockingMs: tasks.reduce((a, b) => a + Math.max(0, b - 50), 0) } });
      process.stderr.write(`Measured ${rate}x ${path} ${run}/${runs}\n`);
    } finally { await context.close(); }
  }
  const result = { baseCommit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), browser: browser.version(), runs, fixture: { sessions: 80, rows: history.length, exercises: weighted.slice(0, 3).length }, samples };
  if (args.includes("--json")) console.log(JSON.stringify(result, null, 2));
  else {
    const fmt = (values) => { const a = values.toSorted((x, y) => x - y); const mid = a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2; return `${mid.toFixed(1)} (${a[0].toFixed(1)}–${a.at(-1).toFixed(1)})`; };
    console.log("| CPU | Path | Render ms | Settled ms | Frame max ms | Frame p95 ms | Long tasks | Task total ms | Task max ms | Blocking ms |\n| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
    for (const rate of [4, 6]) for (const path of paths) {
      const group = samples.filter((s) => s.rate === rate && s.path === path);
      console.log(`| ${rate}x | ${path} | ${["nextPaintMs", "settledMs", "frameMaxMs", "frameP95Ms"].map((key) => fmt(group.map((s) => s[key]))).join(" | ")} | ${["count", "totalMs", "maxMs", "blockingMs"].map((key) => fmt(group.map((s) => s.longTasks[key]))).join(" | ")} |`);
    }
  }
} finally { if (browser) await browser.close(); await new Promise((yes) => server.close(yes)); }
