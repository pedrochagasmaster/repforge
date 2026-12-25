// Shared helpers of the compute-* probes.
import { booted, throttle } from "./lib.mjs";
export async function fresh(browser, url, { cpu = 1, init } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: "block", locale: "en-US", reducedMotion: "reduce", acceptDownloads: true });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("PAGEERROR", String(e).slice(0, 300)));
  if (init) await page.addInitScript(init);
  await page.goto(url, { waitUntil: "load", timeout: 120000 }); await booted(page);
  if (cpu !== 1) await throttle(page, { cpu });
  return { context, page };
}
/** Runs `act` (page function body), waits for `ready` (page function body) + paint, then for 500 ms without a long task.
 *  ms: action start -> paint with ready; syncMs: length of the act itself; busyMs: all long-task time; quietMs: end of the last long task. */
export async function timed(page, act, ready, { timeout = 60000, quiet = 500 } = {}) {
  await page.evaluate(({ act, ready, quiet }) => {
    window.__m = null; const isReady = new Function(ready), run = new Function(act), tasks = [];
    const po = new PerformanceObserver((l) => tasks.push(...l.getEntries().map((e) => ({ s: e.startTime, d: e.duration })))); po.observe({ type: "longtask" });
    setTimeout(() => {
      const start = performance.now(); let shown = 0, syncMs = 0;
      try { run(); } catch (e) { window.__m = { error: String(e) }; return; }
      syncMs = performance.now() - start;
      const settle = () => { const now = performance.now(), last = tasks.length ? Math.max(...tasks.map((t) => t.s + t.d)) : start;
        if (now - Math.max(last, start + shown) < quiet) return setTimeout(settle, 100);
        po.disconnect(); const mine = tasks.filter((t) => t.s + t.d > start);
        window.__m = { ms: shown, syncMs, busyMs: mine.reduce((a, t) => a + t.d, 0), longest: Math.max(0, ...mine.map((t) => t.d)), quietMs: Math.max(0, last - start) }; };
      const tick = () => { if (isReady()) requestAnimationFrame(() => setTimeout(() => { shown = performance.now() - start; settle(); }, 0)); else requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    }, 0);
  }, { act, ready, quiet });
  await page.waitForFunction(() => window.__m !== null, null, { timeout, polling: 200 });
  const m = await page.evaluate(() => window.__m); if (m.error) throw new Error(m.error); return m;
}
export const click = (selector) => `const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw new Error("no "+${JSON.stringify(selector)});el.click()`;
export const show = (m) => Object.entries(m).map(([k, v]) => `${k}=${typeof v === "number" ? v.toFixed(0) : v}`).join(" ");
export async function section(name, fn) { const t = Date.now(); console.log(`\n=== ${name}`); try { await fn(); } catch (e) { console.log(`FAILED ${name}:`, String(e?.stack || e).split("\n").slice(0, 4).join(" | ")); } console.log(`(${((Date.now() - t) / 1000).toFixed(0)} s)`); }
/** Onboarding by its own controls. onStep(step, metrics). answers as in test/browser.mjs answerRecommend. */
export async function onboard(page, { days = 5, minutes = 90, environment = "commercial_gym", lifting = "over_24m", goal = "muscle_growth", sex = "male", cardio = "none", split = null } = {}, onStep = () => {}) {
  const heading = "document.querySelector('#onbBody > .entry-motion-page:not([aria-hidden=\"true\"]) #entryHeading, #onbBody #entryHeading')";
  const step = () => page.evaluate(() => window.__repforgeEntryState?.()?.step);
  const changed = async () => { await page.evaluate((h) => { window.__h0 = new Function("return " + h)()?.textContent || ""; }, heading); return `const h=${heading};return !!h&&h.textContent!==window.__h0`; };
  const go = async (name, sel) => { const ready = await changed(); onStep(name, await timed(page, click(sel), ready)); };
  const pick = (k, v) => `[data-entry-pick="${k}"][data-entry-val="${v}"]`;
  if (await page.evaluate(() => !!document.querySelector('[data-entry-hub="recommend"]'))) await go("hub>recommend", '[data-entry-hub="recommend"]');
  for (let guard = 0; guard < 26; guard++) {
    const s = await step();
    if (s === "result") return;
    const single = { sex: ["basicsSex", sex], background: ["structuredExperience", lifting], cardio_experience: ["basicsCardio", cardio], environment: ["environment", environment], desired_result: ["desiredResult", goal], days_per_week: ["daysPerWeek", days], session_length: ["sessionMinutes", minutes] }[s];
    if (s === "building") { await page.waitForFunction(() => document.querySelector("#entryReview [data-review-slot]"), null, { timeout: 60000 }); continue; }
    if (s === "split" && split) onStep("pick split", await timed(page, click(pick("splitPreference", split)), "return true"));
    if (single) { onStep(s + " (tap)", await timed(page, click(pick(...single)), "return true")); if (await step() !== s) continue; }
    if (s === "abilities" || (await page.evaluate(() => document.querySelector("#onbNext")?.classList.contains("hidden")))) {
      const m = await timed(page, click("#onbNext"), 'return !!document.querySelector("#entryReview [data-review-slot]")||!!document.querySelector("#entryBuilding")===false&&false'); onStep(s + " > result", m); continue; }
    await go(s + " >", "#onbNext");
  }
  throw new Error("onboarding did not reach the result");
}
