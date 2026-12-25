// Warm starts of the installed app (production build, on-disk profile): worker vs no worker, cold process vs hot, CPU 1/4/8.
import { SIZES, fmt, OUT } from "./lib.mjs";
import { makeDist, host, open, start, prepare, installed, tmp, sleep, procs, traced, summarize } from "./swoffline-lib.mjs";
import { writeFileSync, mkdirSync } from "node:fs"; import { join } from "node:path"; import { gzipSync } from "node:zlib";
mkdirSync(OUT, { recursive: true });
const began = Date.now(), left = () => 7.3 * 60000 - (Date.now() - began);
const dist = makeDist("dist"), h = await host(dist), rows = [];
// 1. first visit: what the page and then the worker download, and what the install costs
for (const sw of [true, false, true, false]) {
  h.log.length = 0; const dir = tmp("first"), { context, page } = await open(dir, { sw, standalone: false });
  await page.goto(`${h.url}?start=build&lang=en`, { waitUntil: "load" }); await page.waitForFunction(() => window.__t?.painted, null, { timeout: 60000 }); const t0 = Date.now(); let ready = 0, peak = 0;
  if (sw) { const done = installed(page).then(() => { ready = Date.now() - t0; }); while (!ready) { peak = Math.max(peak, procs().rss); await Promise.race([done, sleep(50)]); } }
  while (Date.now() - t0 < 6000) { peak = Math.max(peak, procs().rss); await sleep(100); }
  const p = procs(); console.log(`first visit sw=${sw}: page ${JSON.stringify(h.sum((r) => !r.sw))} worker ${JSON.stringify(h.sum((r) => r.sw))} | active ${ready} ms after usable | all processes: cpu ${p.cpu.toFixed(2)} s, peak ${peak.toFixed(0)} MB`);
  if (sw && !rows.length) { const usage = await page.evaluate(() => navigator.storage.estimate()); console.log("storage after install", JSON.stringify(usage)); }
  await context.close();
}
// 2. warm starts
const dirs = {}; for (const size of ["new", "month"]) for (const sw of [true, false]) { const dir = dirs[`${size}-${sw}`] = tmp(`p-${size}-${sw}`); await prepare(dir, h, SIZES[size], { sw }); }
console.log("prepared", Math.round((Date.now() - began) / 1000), "s");
for (let run = 0; run < 5; run++) for (const size of ["new", "month"]) for (const cpu of [1, 4, 8]) for (const sw of run % 2 ? [false, true] : [true, false]) {
  if (left() < 60000) continue;
  h.log.length = 0; const { context, page } = await open(dirs[`${size}-${sw}`], { sw, cpu });
  try {
    await sleep(300);
    const cold = await start(page, h.url); rows.push({ size, cpu, sw, state: "cold", ...cold, net: h.log.length });
    await sleep(800); await page.goto("about:blank"); await sleep(200);
    const hot = await start(page, h.url); rows.push({ size, cpu, sw, state: "hot", ...hot });
  } catch (e) { console.log("FAILED", size, cpu, sw, String(e).split("\n")[0]); } finally { await context.close(); }
}
const keys = ["workerBoot", "htmlDone", "splash", "jsLast", "catalogAsked", "catalogReady", "painted", "longTasks"];
console.log(`\n| account | cpu | state | from | ${keys.join(" | ")} |\n|${" --- |".repeat(keys.length + 4)}`);
for (const size of ["new", "month"]) for (const cpu of [1, 4, 8]) for (const state of ["cold", "hot"]) for (const sw of [true, false]) { const v = rows.filter((r) => r.size === size && r.cpu === cpu && r.state === state && r.sw === sw); if (v.length) console.log(`| ${size} | ${cpu}x | ${state} | ${sw ? "worker" : "network"} | ${keys.map((k) => fmt(v.map((r) => r[k]))).join(" | ")} |`); }
console.log("controlled", JSON.stringify([...new Set(rows.map((r) => `${r.sw}:${r.controlled}:${r.surface}:cat${r.catalogRequests}:req${r.requests}`))]));
writeFileSync(join(OUT, "warm.json"), JSON.stringify(rows, null, 1));
// requests that reached the host on a warm start with the worker
{ h.log.length = 0; const { context, page } = await open(dirs["month-true"], {}); await start(page, h.url); await sleep(3000); console.log("network on a warm start:", JSON.stringify(h.log.map((r) => [r.url, r.status, r.sw]))); await context.close(); }
// 3. where the time goes
for (const sw of [true, false]) for (const cpu of [1, 4]) { if (left() < 20000) break; const { context, page, cdp } = await open(dirs[`new-${sw}`], { sw, cpu }); await sleep(300); const { value, events } = await traced(cdp, () => start(page, h.url)); console.log(`\n## trace new sw=${sw} cpu=${cpu} painted ${value.painted.toFixed(0)}`); summarize(events); if (cpu === 1) writeFileSync(join(OUT, `trace-${sw ? "sw" : "nosw"}.json.gz`), gzipSync(JSON.stringify(events))); await context.close(); }
await h.close(); process.exit(0);
