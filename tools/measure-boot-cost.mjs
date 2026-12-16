#!/usr/bin/env node
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { chromium } from "../test/node_modules/playwright/index.mjs";

const root = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const runsIndex = args.indexOf("--runs");
const runs = runsIndex < 0 ? 3 : Number(args[runsIndex + 1]);
if (!Number.isInteger(runs) || runs < 1 || args.some((arg, i) => arg !== "--json" && arg !== "--runs" && !(runsIndex >= 0 && i === runsIndex + 1))) {
  throw new Error("Usage: node tools/measure-boot-cost.mjs [--runs N] [--json]");
}
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".webp": "image/webp" };
const server = createServer(async (req, res) => {
  try {
    const path = resolve(root, `.${decodeURIComponent(new URL(req.url, "http://localhost").pathname)}`);
    if (path !== root && !path.startsWith(root + sep)) throw new Error("outside root");
    const file = path === root ? resolve(root, "index.html") : path;
    const data = await readFile(file);
    res.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((yes, no) => server.once("error", no).listen(0, "127.0.0.1", yes));
const base = `http://127.0.0.1:${server.address().port}/`;
let browser;
const samples = [];
try {
  browser = await chromium.launch({ headless: true });
  for (const rate of [4, 6]) for (const mode of ["cold", "service-worker"]) for (let run = 1; run <= runs; run++) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: mode === "cold" ? "block" : "allow" });
    try {
      const page = await context.newPage();
      if (mode === "service-worker") {
        await page.goto(base);
        await page.waitForFunction(() => window.__repforgeBooted === true && !document.getElementById("bootSplash"));
        await page.evaluate(() => navigator.serviceWorker.ready);
        await context.setOffline(true);
      }
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate });
      await page.addInitScript(() => {
        window.__bootMeasurement = { tasks: [], surface: null };
        new PerformanceObserver((list) => window.__bootMeasurement.tasks.push(...list.getEntries().map(({ startTime, duration }) => ({ startTime, duration })))).observe({ type: "longtask", buffered: true });
        function check() {
          const landing = document.getElementById("firstRun");
          const view = document.querySelector(".view.active");
          const visible = (el) => el && !el.classList.contains("hidden") && el.getBoundingClientRect().width > 0 && getComputedStyle(el).visibility !== "hidden" && getComputedStyle(el).display !== "none";
          if (document.readyState === "complete" && typeof window.__repforgeStorage?.flush === "function" && window.__repforgeBooted === true && !document.getElementById("bootSplash") && (visible(landing) || visible(view))) {
            window.__bootMeasurement.surface = performance.now();
            console.timeStamp("boot-cost-surface");
          } else requestAnimationFrame(check);
        }
        requestAnimationFrame(check);
      });
      const events = [];
      cdp.on("Tracing.dataCollected", ({ value }) => events.push(...value));
      const finished = new Promise((yes) => cdp.once("Tracing.tracingComplete", yes));
      await cdp.send("Tracing.start", { categories: "devtools.timeline,v8,blink.user_timing", options: "record-as-much-as-possible" });
      const responses = [];
      page.on("response", (response) => responses.push({ url: response.url(), fromServiceWorker: response.fromServiceWorker() }));
      await page.goto(base, { waitUntil: "load", timeout: 60000 });
      await page.waitForFunction(() => window.__bootMeasurement?.surface !== null, undefined, { timeout: 60000 });
      const data = await page.evaluate(() => ({ ...window.__bootMeasurement, controlled: !!navigator.serviceWorker.controller, assets: performance.getEntriesByType("resource").map(({ name, initiatorType, transferSize, encodedBodySize, decodedBodySize, startTime }) => ({ name, initiatorType, transferSize, encodedBodySize, decodedBodySize, startTime })) }));
      await cdp.send("Tracing.end");
      await finished;
      if (mode === "service-worker" && (!data.controlled || !responses.some((r) => r.url === base && r.fromServiceWorker))) throw new Error("Warm navigation was not served by the service worker");
      const marker = events.find((e) => e.name === "TimeStamp" && e.args?.data?.message === "boot-cost-surface");
      if (!marker) throw new Error("Missing surface trace marker");
      const scripts = {};
      for (const e of events) {
        if (e.ph !== "X" || !e.dur || e.ts > marker.ts || !["EvaluateScript", "v8.compile"].includes(e.name)) continue;
        const url = e.args?.data?.url || e.args?.beginData?.url;
        if (!url || !url.startsWith(base)) continue;
        const name = new URL(url).pathname.slice(1) || "(inline document)";
        scripts[name] ||= { compileMs: 0, evaluateMs: 0 };
        scripts[name][e.name === "v8.compile" ? "compileMs" : "evaluateMs"] += Math.min(e.dur, marker.ts - e.ts) / 1000;
      }
      const tasks = data.tasks.filter((t) => t.startTime < data.surface).map((t) => ({ ...t, duration: Math.min(t.duration, data.surface - t.startTime) }));
      const assets = data.assets.filter((a) => a.startTime <= data.surface && /^(script|link|css|img|image)$/.test(a.initiatorType)).map((a) => ({ ...a, name: a.name.startsWith(base) ? a.name.slice(base.length) : a.name }));
      samples.push({ rate, mode, run, surfaceMs: data.surface, longTasks: { count: tasks.length, totalMs: tasks.reduce((n, t) => n + t.duration, 0), maxMs: Math.max(0, ...tasks.map((t) => t.duration)), blockingMs: tasks.reduce((n, t) => n + Math.max(0, t.duration - 50), 0) }, assets, scripts, controlled: data.controlled });
      process.stderr.write(`Measured ${rate}x ${mode} ${run}/${runs}\n`);
    } finally { await context.close(); }
  }
  const result = { baseCommit: (await import("node:child_process")).execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), browser: browser.version(), runs, samples };
  if (args.includes("--json")) console.log(JSON.stringify(result, null, 2));
  else {
    const fmt = (values) => { const a = values.toSorted((x, y) => x - y); const mid = a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2; return `${mid.toFixed(1)} (${a[0].toFixed(1)}–${a.at(-1).toFixed(1)})`; };
    console.log("| CPU | Load | Surface ms | Long tasks | Long task ms | Max task ms | Blocking ms |\n| --- | --- | ---: | ---: | ---: | ---: | ---: |");
    for (const rate of [4, 6]) for (const mode of ["cold", "service-worker"]) {
      const group = samples.filter((s) => s.rate === rate && s.mode === mode);
      console.log(`| ${rate}x | ${mode} | ${fmt(group.map((s) => s.surfaceMs))} | ${fmt(group.map((s) => s.longTasks.count))} | ${fmt(group.map((s) => s.longTasks.totalMs))} | ${fmt(group.map((s) => s.longTasks.maxMs))} | ${fmt(group.map((s) => s.longTasks.blockingMs))} |`);
      const assetNames = [...new Set(group.flatMap((s) => s.assets.map((a) => a.name)))];
      console.log(`\n${rate}x ${mode} assets (median and range, bytes)\n\n| Asset | Transfer | Encoded | Decoded |\n| --- | ---: | ---: | ---: |`);
      for (const name of assetNames) { const a = group.map((s) => s.assets.find((x) => x.name === name)).filter(Boolean); console.log(`| ${name} | ${fmt(a.map((x) => x.transferSize))} | ${fmt(a.map((x) => x.encodedBodySize))} | ${fmt(a.map((x) => x.decodedBodySize))} |`); }
      const scriptNames = [...new Set(group.flatMap((s) => Object.keys(s.scripts)))];
      console.log(`\n${rate}x ${mode} scripts (median and range, ms; nested trace events can overlap)\n\n| Script | Compile | Evaluate |\n| --- | ---: | ---: |`);
      for (const name of scriptNames) console.log(`| ${name} | ${fmt(group.map((s) => s.scripts[name]?.compileMs || 0))} | ${fmt(group.map((s) => s.scripts[name]?.evaluateMs || 0))} |`);
      console.log();
    }
  }
} finally { if (browser) await browser.close(); await new Promise((yes) => server.close(yes)); }
