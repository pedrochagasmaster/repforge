// Style/layout/paint tracing helpers for the `style-*` probes.
import { OUT } from "./lib.mjs";
import { writeFileSync, mkdirSync } from "node:fs"; import { join } from "node:path"; import { gzipSync } from "node:zlib";
export const CATS = ["devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-devtools.timeline.stack", "blink", "blink.user_timing", "loading", "__metadata", "toplevel"];
export const SELECTOR_CATS = ["devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-blink.debug", "__metadata"];
export const INVALIDATION_CATS = ["devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-devtools.timeline.invalidationTracking", "disabled-by-default-devtools.timeline.stack", "__metadata"];
const TRACKED = new Set(["UpdateLayoutTree", "Layout", "PrePaint", "Paint", "Layerize", "Commit", "UpdateLayer", "HitTest", "ParseAuthorStyleSheet", "ParseHTML", "EvaluateScript", "FunctionCall", "MinorGC", "MajorGC", "v8.compile", "IntersectionObserverController::computeIntersections", "Animation"]);
const SCRIPT = new Set(["FunctionCall", "EvaluateScript", "FireAnimationFrame", "TimerFire", "EventDispatch", "RunMicrotasks", "v8.callFunction", "FireIdleCallback"]);
const where = (e) => { const s = e.args?.beginData?.stackTrace || e.args?.data?.stackTrace || []; const f = (x) => x ? `${x.functionName || "(anon)"} ${(x.url || "").split("/").pop().split("?")[0]}:${x.lineNumber}` : ""; return s.length ? s.slice(0, 3).map(f).join(" < ") : "(no stack)"; };
export function analyse(buffer) {
  const events = JSON.parse(buffer.toString()).traceEvents, mains = new Set(events.filter((e) => e.name === "thread_name" && e.args.name === "CrRendererMain").map((e) => `${e.pid}:${e.tid}`)), by = new Map();
  for (const e of events) { const k = `${e.pid}:${e.tid}`; if (e.ph === "X" && mains.has(k)) (by.get(k) || by.set(k, []).get(k)).push(e); }
  const weight = (list) => list.reduce((a, e) => a + (e.name === "UpdateLayoutTree" || e.name === "FunctionCall" || e.name === "EvaluateScript" ? e.dur || 0 : 0), 0);
  const list = [...by.values()].sort((a, b) => weight(b) - weight(a))[0] || [];
  list.sort((a, b) => a.ts - b.ts || (b.dur || 0) - (a.dur || 0));
  const out = { recalc: { ms: 0, n: 0, els: 0, max: 0, maxEls: 0 }, layout: { ms: 0, n: 0, dirty: 0, total: 0, max: 0 }, forced: { ms: 0, n: 0 }, self: {}, count: {}, longestTask: 0, tasks50: 0, blocking: 0, forcedBy: {}, bigRecalcs: [], bigLayouts: [], seq: [] };
  const stack = [], selfOf = new Map();
  for (const e of list) {
    while (stack.length && stack[stack.length - 1].ts + (stack[stack.length - 1].dur || 0) <= e.ts) stack.pop();
    if (TRACKED.has(e.name)) {
      const parent = [...stack].reverse().find((p) => TRACKED.has(p.name)); selfOf.set(e, (selfOf.get(e) || 0) + (e.dur || 0)); if (parent) selfOf.set(parent, (selfOf.get(parent) || 0) - (e.dur || 0));
      const inScript = stack.some((p) => SCRIPT.has(p.name));
      if (inScript && (e.name === "UpdateLayoutTree" || e.name === "Layout")) { const w = `${e.name === "Layout" ? "L" : "R"} ${where(e)}`, f = out.forcedBy[w] ||= { ms: 0, n: 0, els: 0 }; f.ms += (e.dur || 0) / 1000; f.n++; f.els += e.args?.elementCount || 0; out.forced.ms += (e.dur || 0) / 1000; out.forced.n++; }
      e.__forced = inScript;
    }
    if (e.name === "RunTask" || e.name === "ThreadControllerImpl::RunTask") { if (!stack.some((p) => p.name === "RunTask" || p.name === "ThreadControllerImpl::RunTask")) { const d = (e.dur || 0) / 1000; out.longestTask = Math.max(out.longestTask, d); if (d > 50) { out.tasks50++; out.blocking += d - 50; } } }
    stack.push(e);
  }
  for (const [e, t] of selfOf) {
    const ms = t / 1000; out.self[e.name] = (out.self[e.name] || 0) + ms; out.count[e.name] = (out.count[e.name] || 0) + 1;
    if (e.name === "UpdateLayoutTree") { const n = e.args?.elementCount || 0; out.recalc.ms += ms; out.recalc.n++; out.recalc.els += n; if (ms > out.recalc.max) { out.recalc.max = ms; out.recalc.maxEls = n; } out.bigRecalcs.push({ ms, els: n, forced: e.__forced, at: where(e) }); if (n > 100 || ms > 4) out.seq.push(`${ms.toFixed(1)}ms/${n}el${e.__forced ? "/F" : ""} ${where(e).split(" < ").slice(0, 2).join(" < ")}`); }
    if (e.name === "Layout") { const b = e.args?.beginData || {}; out.layout.ms += ms; out.layout.n++; out.layout.dirty += b.dirtyObjects || 0; out.layout.total = Math.max(out.layout.total, b.totalObjects || 0); out.layout.max = Math.max(out.layout.max, ms); out.bigLayouts.push({ ms, dirty: b.dirtyObjects, total: b.totalObjects, forced: e.__forced, at: where(e) }); }
  }
  out.bigRecalcs.sort((a, b) => b.ms - a.ms); out.bigRecalcs.length = Math.min(5, out.bigRecalcs.length); out.bigLayouts.sort((a, b) => b.ms - a.ms); out.bigLayouts.length = Math.min(4, out.bigLayouts.length);
  out.forcedBy = Object.entries(out.forcedBy).sort((a, b) => b[1].ms - a[1].ms).slice(0, 8).map(([at, v]) => ({ at, ...v }));
  out.events = list.length;
  return out;
}
export function selectorStats(buffer) {
  const by = new Map(); let total = 0, passes = 0;
  for (const e of JSON.parse(buffer.toString()).traceEvents) if (e.name === "SelectorStats") { passes++; for (const s of e.args?.selector_stats?.selector_timings || []) { const r = by.get(s.selector) || by.set(s.selector, { us: 0, attempts: 0, matches: 0, reject: 0, inval: 0 }).get(s.selector), us = s["elapsed (us)"] || 0; r.us += us; total += us; r.attempts += s.match_attempts || 0; r.matches += s.match_count || 0; r.reject += s.fast_reject_count || 0; r.inval += s.invalidation_count || 0; } }
  return { total, passes, rows: [...by].map(([selector, r]) => ({ selector, ...r })).sort((a, b) => b.us - a.us) };
}
/** Trace `work`, then keep tracing for `settle` ms. Frames and long animation frames are recorded in the page. */
export async function traced(browser, page, work, { settle = 500, cats = CATS, frames = true, save = null } = {}) {
  if (frames) await page.evaluate(() => { const f = window.__f = { t: [], on: true, loaf: [] }; try { f.po = new PerformanceObserver((l) => f.loaf.push(...l.getEntries().map((e) => ({ d: e.duration, b: e.blockingDuration, r: e.renderStart ? e.startTime + e.duration - e.renderStart : 0, s: e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0, fsl: e.scripts.reduce((a, s) => a + s.forcedStyleAndLayoutDuration, 0) })))); f.po.observe({ type: "long-animation-frame" }); } catch {} const tick = (n) => { f.t.push(n); if (f.on) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  await browser.startTracing(page, { categories: cats });
  let buffer, wall;
  try { const t = Date.now(); await work(); wall = Date.now() - t; await page.waitForTimeout(settle); } finally { buffer = await browser.stopTracing(); }
  let fr = {};
  if (frames) fr = await page.evaluate(() => { const f = window.__f; if (!f) return {}; f.on = false; f.po?.disconnect(); const g = f.t.slice(1).map((x, i) => x - f.t[i]); return { frames: g.length, maxGap: Math.max(0, ...g), dropped: g.reduce((a, x) => a + Math.max(0, Math.round(x / 16.667) - 1), 0), loaf: f.loaf.length, loafMax: Math.max(0, ...f.loaf.map((x) => x.d)), loafBlock: f.loaf.reduce((a, x) => a + x.b, 0) }; }).catch(() => ({}));
  if (save) { mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, `${save}.trace.json.gz`), gzipSync(buffer)); }
  return { buffer, wall, ...fr };
}
export const center = (page, selector) => page.evaluate((s) => { const el = [...document.querySelectorAll(s)].find((x) => x.getClientRects().length); if (!el) throw new Error(`not visible: ${s}`); let r = el.getBoundingClientRect(); if (r.top < 60 || r.bottom > innerHeight - 90) { if (getComputedStyle(el).position !== "fixed" && !el.closest("nav,.sheet")) el.scrollIntoView({ block: "center", behavior: "instant" }); r = el.getBoundingClientRect(); } return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; }, selector);
export const row = (r) => `R ${r.recalc.ms.toFixed(1)}ms/${r.recalc.n}x/${r.recalc.els}el (max ${r.recalc.max.toFixed(1)}/${r.recalc.maxEls}el) | L ${r.layout.ms.toFixed(1)}ms/${r.layout.n}x/dirty ${r.layout.dirty} of ${r.layout.total} | forced ${r.forced.ms.toFixed(1)}ms/${r.forced.n}x | PP ${(r.self.PrePaint || 0).toFixed(1)} P ${(r.self.Paint || 0).toFixed(1)} Lz ${(r.self.Layerize || 0).toFixed(1)} C ${(r.self.Commit || 0).toFixed(1)} | JS ${((r.self.FunctionCall || 0) + (r.self.EvaluateScript || 0)).toFixed(1)} | task max ${r.longestTask.toFixed(0)} >50:${r.tasks50}`;
