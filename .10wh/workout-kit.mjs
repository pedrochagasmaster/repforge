// Page-side timing kit for the workout probes. Imported by workout-*.mjs (pass it as an extra file).
import { openSeeded, throttle } from "./lib.mjs";
/** Never let a probe hang a runner: print what there is and leave. */
export const watchdog = (seconds, save) => setTimeout(() => { console.log("WATCHDOG after", seconds, "s"); try { save(); } catch {} process.exit(1); }, seconds * 1000).unref();
export const within = (promise, ms, what) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error(`${what} took over ${ms} ms`)), ms).unref())]);
export const HOT = ["recommendation","progressionHistoryFor","enginePerformedRow","last","lastExerciseNote","workoutDraftProjection","draftCommittedSetKeys","preludeView","setFieldVals","renderWorkout","bindWorkout","sizeFocusDeck","syncFocusFloor","sizeFocusCard","fitFocusLedger","rootTextScaled"];
/** Start `fireSrc`, poll `readySrc` each frame, then report ms to that paint, long tasks, and (via CDP) busy time until quiet. */
export async function timed(page, cdp, fireSrc, readySrc, { cap = +(process.env.WK_CAP || 15000), quiet = 250 } = {}) {
  const metrics = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
  const before = await metrics();
  const result = await page.evaluate(async ({ fireSrc, readySrc, cap, quiet }) => {
    const fire = (0, eval)(`(()=>{${fireSrc}})`), ready = (0, eval)(`(()=>{${readySrc}})`);
    const tasks = [], po = new PerformanceObserver((l) => tasks.push(...l.getEntries().map((e) => ({ s: e.startTime, d: e.duration })))); po.observe({ type: "longtask" });
    const start = performance.now(); let at = null, frames = 0;
    fire(); const sync = performance.now() - start;
    while (performance.now() - start < cap) { await new Promise((r) => requestAnimationFrame(r)); frames++; let ok = false; try { ok = ready(); } catch {} if (ok) { at = performance.now(); break; } }
    if (at === null) { po.disconnect(); return { failed: true, waited: performance.now() - start }; }
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    const painted = performance.now() - start;
    let end = performance.now();
    while (performance.now() - start < cap + 5000) { await new Promise((r) => setTimeout(r, 40)); const last = Math.max(end, ...tasks.map((t) => t.s + t.d)); if (performance.now() - last > quiet) break; }
    po.disconnect(); const mine = tasks.filter((t) => t.s + t.d > start);
    return { painted, sync, frames, longest: Math.max(0, ...mine.map((t) => t.d)), long: mine.reduce((a, t) => a + t.d, 0), nLong: mine.length };
  }, { fireSrc, readySrc, cap, quiet });
  const after = await metrics(), d = (k) => after[k] - before[k];
  return { ...result, busy: d("TaskDuration") * 1000, script: d("ScriptDuration") * 1000, layout: d("LayoutDuration") * 1000, style: d("RecalcStyleDuration") * 1000, layouts: d("LayoutCount"), styles: d("RecalcStyleCount") };
}
/** One context on `sessions` of history with a page-side helper set. */
export async function openWorkoutPage(browser, url, sessions, options = {}) {
  const { context, page, fits } = await openSeeded(browser, url, sessions, options);
  page.on("pageerror", (e) => console.log("PAGEERROR", String(e).split("\n")[0]));
  const cdp = await context.newCDPSession(page); await cdp.send("Performance.enable");
  await page.evaluate(() => {
    window.__k = {
      card: () => document.querySelector("#workout .exercise.is-current"),
      button: () => window.__k.card().querySelector(".saveset"),
      sig: () => { const b = window.__k.button(); return b ? JSON.stringify([b.dataset, b.textContent]) : "none"; },
      async clear() { for (let i = 0; i < 6 && activeModal; i++) { const el = activeModal.el; activeModal.onEscape?.(); await new Promise((r) => setTimeout(r, 450)); if (activeModal?.el === el && activeModal.state === "open") await closeModal(el); } hideTip(); },
      async calm() { await WorkoutSession.flush(); await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 60))); },
      fill() { window.__k.card().querySelectorAll("input.shelf__input").forEach((el) => { if (el.value || !el.dataset.metricId) return; el.value = el.dataset.metricId === "2555c6f170d8805cafa6d16d3fdddbaa" ? "60" : "8"; el.dispatchEvent(new Event("input", { bubbles: true })); }); },
    };
    function hideTip() { try { document.querySelectorAll("[data-tipdismiss]").forEach((b) => b.click()); } catch {} }
  });
  return { context, page, cdp, fits };
}
export const cpu = (cdp, rate) => cdp.send("Emulation.setCPUThrottlingRate", { rate });
export const show = (m) => m.failed ? `FAILED after ${m.waited.toFixed(0)}` : `paint ${m.painted.toFixed(0)} sync ${m.sync.toFixed(0)} longest ${m.longest.toFixed(0)} long ${m.long.toFixed(0)} busy ${m.busy.toFixed(0)} script ${m.script.toFixed(0)} layout ${m.layout.toFixed(0)} style ${m.style.toFixed(0)} layouts ${m.layouts} styles ${m.styles}`;

const K = "const k=window.__k;";
export const START = [K + `k.old=k.card();document.querySelector("#startWorkout").click()`, K + `return workoutActive&&k.card()&&k.card()!==k.old&&!!k.button()&&!document.querySelector("#workoutShell").classList.contains("hidden")`];
export const LOG = [K + `k.s=k.sig();k.button().click()`, K + `return k.sig()!==k.s`];
/** Log whatever the current card offers. Returns metrics + warmup flag, or null when the card has nothing to log. */
export async function logOne(page, cdp) {
  const warmup = await page.evaluate(async () => { const k = window.__k; if (!k.button()) return null; k.fill(); await k.calm(); return !!k.button().dataset.wuLog; });
  if (warmup === null) return null;
  return { ...(await timed(page, cdp, ...LOG)), warmup };
}
