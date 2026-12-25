// Baseline map: how each main path scales with account size.
import { serve, launch, openSeeded, booted, clickTimed, profile, throttle, SIZES, BASE, fmt, OUT } from "./lib.mjs";
import { writeFileSync } from "node:fs"; import { join } from "node:path";
const server = await serve(BASE), browser = await launch(), rows = [];
const rec = (size, path, m) => { rows.push({ size, path, ...m }); console.log(size, path, JSON.stringify(m)); };
for (const [size, sessions] of Object.entries(SIZES).filter(([k])=>k==="five")) for (let run = 0; run < 1; run++) {
  const { context, page, fits } = await openSeeded(browser, server.url, sessions);
  try {
    // boot of an account that already exists
    const boot = async () => { await page.goto("about:blank"); const t = Date.now(); await page.goto(server.url, { waitUntil: "commit", timeout: 180000 }); await booted(page); return page.evaluate(() => performance.now()); };
    const b = run === 0 ? (await profile(page, `boot-${size}`, boot)).value : await boot();
    rec(size, "boot", { ms: b, fits });
    await page.evaluate(() => { window.closeFirstRun?.(); window.closeTour?.(); });
    const step = async (name, selector, ready) => { try { const go = () => clickTimed(page, selector, ready); const m = run === 0 ? (await profile(page, `${name}-${size}`, go)).value : await go(); rec(size, name, m); } catch (e) { console.log(size, name, "FAILED", String(e).split("\n")[0]); } };
    await step("progress", 'nav button[data-view="stats"]', 'return !!document.querySelector("#stats.view.active #segOverview")');
    await step("history", 'nav button[data-view="history"]', 'return !!document.querySelector("#history.view.active")');
    await step("program", 'nav button[data-view="program"]', 'return !!document.querySelector("#program.view.active")');
    await step("today", 'nav button[data-view="log"]', 'return !!document.querySelector("#log.view.active")');
    const enter = () => page.evaluate(async () => { const day = JSON.parse(JSON.stringify(window.__repforgeBlockPlace().rows))[0].day; const t = performance.now(); await window.__repforgeEnterWorkout({ day }); await new Promise((r) => { const f = () => document.querySelector("#workout.is-focus .exercise.is-current .saveset") ? requestAnimationFrame(() => setTimeout(r, 0)) : requestAnimationFrame(f); f(); }); return performance.now() - t; });
    rec(size, "enter-workout", { ms: run === 0 ? (await profile(page, `enter-${size}`, enter)).value : await enter() });
    await page.evaluate(() => { const card = document.querySelector("#workout .exercise.is-current"); card.querySelectorAll("input").forEach((el) => { const k = el.dataset.k || ""; if (k.endsWith("_load") || el.dataset.metricId === "2555c6f170d8805cafa6d16d3fdddbaa") el.value = "60"; else if (k.endsWith("_reps") || el.dataset.metricId === "2555c6f170d88072bbf6d9ad3f16ea86") el.value = "8"; else if (k.endsWith("_rir")) el.value = "1"; el.dispatchEvent(new Event("input", { bubbles: true })); }); });
    await page.waitForTimeout(400);
    await step("log-set", "#workout .exercise.is-current .saveset", 'return Object.values(window.__repforgeWorkoutDraft.current()?.exercises||{}).flatMap(x=>Object.values(x.sets||{})).some(s=>s.completion&&typeof s.completion==="object")');
  } catch (e) { console.log(size, "FAILED", String(e).split("\n").slice(0, 3).join(" | ")); } finally { await context.close(); }
}
console.log("\n| path | " + Object.keys(SIZES).join(" | ") + " |\n| --- |" + Object.keys(SIZES).map(() => " ---: |").join(""));
for (const path of [...new Set(rows.map((r) => r.path))]) console.log(`| ${path} | ` + Object.keys(SIZES).map((s) => { const v = rows.filter((r) => r.path === path && r.size === s).map((r) => r.paintedMs ?? r.ms); return v.length ? fmt(v) : "-"; }).join(" | ") + " |");
writeFileSync(join(OUT, "map.json"), JSON.stringify(rows, null, 1));
await browser.close(); await server.close();
