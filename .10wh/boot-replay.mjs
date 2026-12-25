// Boot cost of the history replay (profile + findings), seed (manual) and generated (RIR target) programs, and a
// base/head differential of every profile surface. Cells come from boot-replay-config.json.
import { serve, launch, throttle, booted, buildState, profile, variants, SIZES, BASE, fmt, stats, OUT, seedDurableState } from "./lib.mjs";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const config = JSON.parse(readFileSync(new URL("./boot-replay-config.json", import.meta.url), "utf8"));
const { installGeneratedProgram, definitionSlot, isWeightRepsSlot, metricLogRow } =
  await import(pathToFileURL(join(BASE, "test/fixtures/history-metric-rows.mjs")).href);
mkdirSync(OUT, { recursive: true });
const NOW = Date.now();
const servers = Object.fromEntries(await Promise.all(variants.map(async ([name, dir]) => [name, await serve(dir)])));
const browser = await launch();
const newContext = () => browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: "block", locale: "en-US", reducedMotion: "reduce" });
const open = async (url) => { const context = await newContext(); const page = await context.newPage(); page.setDefaultTimeout(400000); await page.goto(url, { waitUntil: "load", timeout: 400000 }); await booted(page); return { context, page }; };

let generated = null;
async function generatedProgram() {
  if (generated) return generated;
  const { context, page } = await open(servers.base.url);
  const state = await installGeneratedProgram(page);
  await context.close();
  return (generated = state);
}
/** Six exercises x 3 sets per session, mixed effort, max sets with calibration and bodyweight on some rows. */
function decorate(log) {
  return log.map((row, i) => {
    const session = Number(row.session.slice(2)), last = row.set === 3, exercise = Math.floor((i % 18) / 3);
    const next = { ...row };
    if (session % 4 === 0) next.bodyweight = 78 + (session % 5);
    if (last && exercise === 1 && session % 9 === 3) Object.assign(next, { rir: 0, effortSource: "failure", calibration: { v: 1, predictedReps: Math.min(30, Math.max(1, row.reps + (session % 3))), predictionEdited: false, prefillBasis: "reps_rir" } });
    else if (session % 3 === 0) next.effortSource = "rir";
    return next;
  });
}
async function account(kind, size) {
  const sessions = SIZES[size];
  if (kind === "seed") { const built = buildState(sessions, { now: NOW }); return { ...built, log: decorate(built.log) }; }
  const base = await generatedProgram();
  const { program, programMeta } = base;
  const days = [...new Set(program.map((row) => row.day))], log = [];
  const byDay = Object.fromEntries(days.map((day) => [day, program.filter((row) => row.day === day && isWeightRepsSlot(definitionSlot(programMeta, row))).slice(0, 6)]));
  for (let s = 0; s < sessions; s++) {
    const at = new Date(NOW - 864e5 - Math.round((sessions - 1 - s) * 2.33 * 864e5)), date = at.toISOString().slice(0, 10);
    for (const [e, row] of byDay[days[s % days.length]].entries()) for (let set = 1; set <= 3; set++)
      log.push(metricLogRow(programMeta, row, { session: `s-${s}`, date, set, load: 40 + e * 5 + Math.floor(s / 12) * 2.5, reps: 6 + ((s + set) % 5), rir: (s + set) % 4, created: at.toISOString() }));
  }
  return { ...base, log: decorate(log) };
}
async function seeded(url, built) {
  const { context, page } = await open(url);
  const live = await page.evaluate(() => JSON.parse(localStorage.getItem("repforge_v1") || "{}"));
  const next = { ...live, ...built };
  const fits = JSON.stringify(next).length < 5_000_000;
  if (!fits) await page.evaluate(() => localStorage.removeItem("repforge_v1"));
  await seedDurableState(page, next, { replicas: fits ? "both" : "idb" });
  await page.evaluate(() => localStorage.setItem("repforge_ui_v1", JSON.stringify({ tourDone: true })));
  return { context, page };
}
const boot = async (page, url, cpu) => { await page.goto("about:blank"); await throttle(page, { cpu }); await page.goto(url, { waitUntil: "commit", timeout: 400000 }); await booted(page); return page.evaluate(() => performance.now()); };
const inclusive = (result, name) => result.inclusive.find(([label]) => label.startsWith(name + " "))?.[1] ?? 0;

async function surfaces(page) {
  await page.evaluate(() => { window.closeFirstRun?.(); window.closeTour?.(); });
  const out = await page.evaluate(() => ({ need: document.querySelector("#todayProfileNeed")?.textContent,
    fill: document.querySelector("#todayProfile [data-profile-fill]")?.getAttribute("data-profile-fill"),
    info: document.querySelector("#todayEstimateInfo")?.textContent || null }));
  if (!out.fill) return out;
  await page.evaluate(() => document.querySelector("#todayProfile").click());
  await page.waitForSelector("#overviewProfile .profile-reading");
  out.overview = await page.evaluate(() => document.querySelector("#overviewProfile").innerHTML);
  const keys = await page.evaluate(() => [...document.querySelectorAll("#overviewProfile [data-profile-lift]")].map((b) => b.dataset.profileLift));
  out.pages = [];
  for (const key of keys) {
    await page.evaluate((key) => document.querySelector(`#overviewProfile [data-profile-lift="${CSS.escape(key)}"]`).click(), key);
    out.pages.push(await page.evaluate(() => document.querySelector("#profilePageContent").innerHTML));
    await page.evaluate(() => document.querySelector("#profilePageBack").click());
  }
  return out;
}

const report = { cells: [], verify: [] };
for (const [kind, size] of config.verify || []) {
  const built = await account(kind, size), seen = {};
  for (const [name] of variants) {
    const { context, page } = await seeded(servers[name].url, built);
    await boot(page, servers[name].url, 1);
    seen[name] = await surfaces(page);
    await context.close();
  }
  const same = JSON.stringify(seen.base) === JSON.stringify(seen.head);
  const size_ = JSON.stringify(seen.base).length;
  const findings = (seen.base.overview || "").match(/data-finding="[a-z_]+"/g)?.join(" ") || "";
  console.log(`verify ${kind}/${size}: ${same ? "SAME" : "DIFFERENT"} (${size_} chars, ${seen.base.pages?.length || 0} lift pages) ${findings}`);
  writeFileSync(join(OUT, `surfaces-${kind}-${size}.json`), JSON.stringify(seen));
  report.verify.push({ kind, size, same });
  if (!same && variants.length > 1) { for (const key of Object.keys(seen.base)) if (JSON.stringify(seen.base[key]) !== JSON.stringify(seen.head[key])) console.log("  differs:", key, JSON.stringify(seen.base[key]).slice(0, 300), "|", JSON.stringify(seen.head[key]).slice(0, 300)); process.exitCode = 1; }
}

for (const cell of config.cells || []) {
  const { kind, size, cpu = 1, runs = 5, taps = false, profiled = true } = cell;
  const only = cell.only ? variants.filter(([name]) => name === cell.only) : variants;
  const built = await account(kind, size), pages = {}, samples = {}, prof = {}, tap = {};
  for (const [name] of only) { pages[name] = await seeded(servers[name].url, built); samples[name] = []; tap[name] = []; await boot(pages[name].page, servers[name].url, cpu); }
  for (let run = 0; run < runs; run++) for (const [name] of run % 2 ? [...only].reverse() : only) {
    const { page } = pages[name];
    samples[name].push(await boot(page, servers[name].url, cpu));
    if (taps) {
      await page.evaluate(() => { window.closeFirstRun?.(); window.closeTour?.(); });
      await page.evaluate(() => document.querySelector('nav button[data-view="history"]').click());
      const work = () => page.evaluate(() => new Promise((resolve) => { const t = performance.now(); document.querySelector('nav button[data-view="log"]').click(); requestAnimationFrame(() => setTimeout(() => resolve(performance.now() - t), 0)); }));
      tap[name].push(await work());
    }
  }
  if (profiled) for (const [name] of only) {
    const { page } = pages[name];
    const boots = await profile(page, `boot-${kind}-${size}-${cpu}-${name}`, () => boot(page, servers[name].url, cpu), { top: 200, print: false });
    await page.evaluate(() => { window.closeFirstRun?.(); window.closeTour?.(); });
    await page.evaluate(() => document.querySelector('nav button[data-view="history"]').click());
    const tapped = await profile(page, `tap-${kind}-${size}-${cpu}-${name}`, () => page.evaluate(() => new Promise((resolve) => { document.querySelector('nav button[data-view="log"]').click(); requestAnimationFrame(() => setTimeout(resolve, 0)); })), { top: 200, print: false });
    prof[name] = { bootToday: inclusive(boots, "renderTodayProfile"), bootSaved: inclusive(boots, "savedProfile"), bootFindings: inclusive(boots, "profileFindings"), tapToday: inclusive(tapped, "renderTodayProfile") };
    console.log(`profile ${kind}/${size} cpu${cpu} ${name} ms: ${JSON.stringify(Object.fromEntries(Object.entries(prof[name]).map(([k, v]) => [k, Math.round(v)])))}`);
    console.log(`  self: ${boots.self.slice(0, 8).map(([l, t]) => `${l} ${Math.round(t)}`).join("; ")}`);
  }
  for (const [name] of only) await pages[name].context.close();
  const row = { kind, size, cpu, rows: built.log.length, samples, tap, prof };
  report.cells.push(row);
  console.log(`cell ${kind}/${size} cpu${cpu} rows=${built.log.length} boot ms ` + only.map(([name]) => `${name} ${fmt(samples[name])}`).join(" | ") +
    (taps ? "  tapToday " + only.map(([name]) => `${name} ${fmt(tap[name])}`).join(" | ") : "") +
    (only.length > 1 ? `  ratio ${(stats(samples.base).median / stats(samples.head).median).toFixed(2)}x` : ""));
  writeFileSync(join(OUT, "boot-replay.json"), JSON.stringify(report, null, 1));
}
writeFileSync(join(OUT, "boot-replay.json"), JSON.stringify(report, null, 1));
await browser.close(); await Promise.all(Object.values(servers).map((server) => server.close()));
