// Tab taps and the two Progress drill-ins, base vs head, by account size, block start and CPU throttle.
import { serve, launch, openSeeded, clickTimed, seedProgramMeta, variants, OUT, stats, fmt } from "./lib.mjs";
import { writeFileSync, mkdirSync } from "node:fs"; import { join } from "node:path";

const PLAN = [["five", 780, "nostart"], ["five", 780, "block"]];


const five = PLAN[0][0] === "five", ROUNDS = 5, rows = [];
const servers = {}; for (const [v, dir] of variants) servers[v] = await serve(dir);
const browser = await launch(), deadline = Date.now() + 22 * 60000;
const view = (name) => `return !!document.querySelector("#${name}.view.active")`;
const TABS = { progress: ['nav button[data-view="stats"]', view("stats")], history: ['nav button[data-view="history"]', view("history")], program: ['nav button[data-view="program"]', view("program")], today: ['nav button[data-view="log"]', view("log")] };

for (const [size, sessions, block] of PLAN) for (const [variant] of variants) {
  const meta = seedProgramMeta(block === "block" ? { started: new Date(Date.now() - 35 * 864e5).toISOString().slice(0, 10) } : {});
  const { context, page, fits } = await openSeeded(browser, servers[variant].url, sessions, { state: { programMeta: meta } });
  const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
  const cdp = await context.newCDPSession(page);
  const started = await page.evaluate(() => state.programMeta.started);
  console.log(size, block, variant, "rows", await page.evaluate(() => state.log.length), "started", started, "localStorage holds it", fits);
  const rec = (cpu, path, m) => rows.push({ size, block, variant, cpu, path, ms: m.paintedMs, task: m.longestTask });
  const tap = async (cpu, path, selector, ready) => { try { rec(cpu, path, await clickTimed(page, selector, ready, { timeout: 150000 })); } catch (e) { console.log(size, block, variant, cpu, path, "FAILED", String(e).split("\n")[0]); } };
  for (const cpu of five ? [1, 4, 8] : [1, 4]) {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
    const tabs = !five || cpu === 1 ? ["progress", "history", "program", "today"] : cpu === 4 ? ["progress", "today"] : ["progress", "today"];
    for (let round = 0; round < ROUNDS && Date.now() < deadline; round++) for (const name of tabs) await tap(cpu, name, ...TABS[name]);
    if (sessions && cpu === 1) for (let round = 0; round < ROUNDS && Date.now() < deadline; round++) {
      await tap(cpu, "progress", ...TABS.progress);
      await tap(cpu, "open strength page", '#overviewStrength [data-open-page="strength"]', 'return !!document.querySelector("#segStrength.active #strengthDash .liftrow")');
      await page.evaluate(() => document.querySelector("#statsBack").click());
      await tap(cpu, "open lift page", "#overviewStrength button[data-ovkey]", 'return !!document.querySelector("#exercise.active")');
      await page.evaluate(() => closeExerciseView());
    }
  }
  if (errors.length) console.log("page errors", variant, errors.slice(0, 3));
  await context.close();
}

mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, "taps.json"), JSON.stringify(rows, null, 1));
console.log("\n| account | block | cpu | tap | base ms | head ms | base/head |\n| --- | --- | ---: | --- | ---: | ---: | ---: |");
for (const key of [...new Set(rows.map((r) => [r.size, r.block, r.cpu, r.path].join("|")))]) {
  const [size, block, cpu, path] = key.split("|");
  const of = (v) => rows.filter((r) => r.variant === v && [r.size, r.block, r.cpu, r.path].join("|") === key).map((r) => r.ms);
  const b = of("base"), h = of("head");
  console.log(`| ${size} | ${block} | ${cpu}x | ${path} | ${b.length ? fmt(b) : "-"} | ${h.length ? fmt(h) : "-"} | ${b.length && h.length ? (stats(b).median / stats(h).median).toFixed(2) + "x" : "-"} |`);
}
await browser.close(); for (const s of Object.values(servers)) await s.close();
