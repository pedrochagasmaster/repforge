// Storage-area helpers: patched copies, an app opened without screens (storage cost only), byte/pass counters, ops.
import { serve, buildState, seedDurableState, booted, BASE, OUT } from "./lib.mjs";
import { execFileSync } from "node:child_process"; import { readFileSync, writeFileSync, mkdirSync } from "node:fs"; import { join, dirname } from "node:path";

/** Copy of BASE with exact replacements [file, from, to]; fails loudly unless each matches exactly once. */
export function patched(name, edits) {
  const dir = join(dirname(BASE), `v-${name}`);
  execFileSync("rm", ["-rf", dir]); execFileSync("cp", ["-a", BASE, dir]);
  for (const [file, from, to] of edits) {
    const path = join(dir, file), src = readFileSync(path, "utf8"), n = src.split(from).length - 1;
    if (n !== 1) throw new Error(`${name}: ${n} matches in ${file} for ${from.slice(0, 80)}`);
    writeFileSync(path, src.replace(from, () => to));
  }
  return dir;
}
/** Screens off while window.__noRender is true, so a five-year account measures storage and not Track A/B's renders. */
export const NO_RENDER = [["app.js", "function render(){applyI18n();", "function render(){if(window.__noRender)return;applyI18n();"]];

/** Page-side counters: big JSON.stringify/parse, structuredClone, validations, setItem/getItem, IDB, locks. */
export const COUNTERS = () => {
  const C = (window.__C = { rows: [], on: false }), big = 50000;
  const who = () => (new Error().stack || "").split("\n").slice(3, 7).map((l) => (l.match(/at (?:async )?([\w.$<> ]+?) \(/) || l.match(/at ()/) || [, "?"])[1].replace(/^Object\./, "")).filter((x) => x && x !== "?").slice(0, 3).join("<");
  const add = (op, chars, extra) => { if (C.on) C.rows.push({ op, chars, who: who(), ...extra }); };
  const js = JSON.stringify, jp = JSON.parse;
  JSON.stringify = function (...a) { const s = js.apply(JSON, a); if (C.on && s && s.length > big) add("stringify", s.length); return s; };
  JSON.parse = function (...a) { if (C.on && typeof a[0] === "string" && a[0].length > big) add("parse", a[0].length); return jp.apply(JSON, a); };
  const rowsIn = (v) => (v?.log?.length || 0) + (v?.base?.log?.length || 0) + (v?.liveBase?.log?.length || 0) + (v?.proposal?.log?.length || 0) + (v?._storageDraftTransaction?.previous?.log?.length || 0);
  const sc = window.structuredClone; window.structuredClone = function (v, o) { if (C.on && rowsIn(v) > 40) add("structuredClone", 0, { logRows: rowsIn(v) }); return sc.call(window, v, o); };
  const P = Storage.prototype, si = P.setItem, gi = P.getItem;
  P.setItem = function (k, v) { let ok = true; try { return si.call(this, k, v); } catch (e) { ok = false; throw e; } finally { if (C.on && this === localStorage) add("setItem", String(v).length, { key: k.replace(/[0-9a-f-]{36}/, "<id>"), ok }); } };
  P.getItem = function (k) { const v = gi.call(this, k); if (C.on && v && v.length > big) add("getItem", v.length, { key: k.replace(/[0-9a-f-]{36}/, "<id>") }); return v; };
  const O = IDBObjectStore.prototype, put = O.put, get = O.get, tx = IDBDatabase.prototype.transaction;
  O.put = function (...a) { add("idb.put", 0, { logRows: rowsIn(a[0]) }); return put.apply(this, a); };
  O.get = function (...a) { add("idb.get", 0); return get.apply(this, a); };
  IDBDatabase.prototype.transaction = function (...a) { add("idb.tx", 0, { mode: a[1] || "readonly" }); return tx.apply(this, a); };
  const L = LockManager.prototype, rq = L.request;
  L.request = function (name, a, b) { const cb = b || a, t = performance.now(); const wrap = async (l) => { const g = performance.now(); try { return await cb(l); } finally { add("lock", 0, { name, waitMs: g - t, heldMs: performance.now() - g }); } }; return b ? rq.call(this, name, a, wrap) : rq.call(this, name, wrap); };
  let schema; Object.defineProperty(window, "RepForgeStateSchema", { configurable: true, get: () => schema, set(v) { for (const f of ["isValidStateShape"]) { const o = v[f]; v[f] = (s, ...r) => { if ((s?.log?.length || 0) > 40) add(f, 0, { logRows: s.log.length }); return o(s, ...r); }; } schema = v; } });
};
export const summarize = (rows) => {
  const by = {}; for (const r of rows) { const k = r.op + (r.key ? ` ${r.key}` : "") + (r.ok === false ? " FAILED" : "") + (r.mode ? ` ${r.mode}` : "") + (r.name ? ` ${r.name}` : ""); const e = (by[k] ||= { n: 0, chars: 0, logRows: 0, waitMs: 0, heldMs: 0 }); e.n++; for (const f of ["chars", "logRows", "waitMs", "heldMs"]) e[f] += r[f] || 0; }
  return by;
};

/** Open the app on a seeded account. Same seeding as lib.openSeeded, plus init scripts and the no-screen switch. */
export async function openStore(browser, url, sessions, { noRender = true, counters = false, stale = null, extra = {} } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: "block", locale: "en-US", reducedMotion: "reduce" });
  await context.addInitScript((v) => { window.__noRender = v; }, noRender);
  if (counters) await context.addInitScript(COUNTERS);
  const page = await context.newPage(); page.on("dialog", (d) => d.accept());
  await page.goto(url, { waitUntil: "load", timeout: 120000 }); await booted(page);
  const live = await page.evaluate(() => JSON.parse(localStorage.getItem("repforge_v1") || "{}"));
  const next = { ...live, ...buildState(sessions), ...extra }; next.settings = { ...next.settings, rirMode: "numeric" }; const chars = JSON.stringify(next).length, fits = chars < 5_000_000;
  if (!fits) {
    // As on a phone that outgrew localStorage: the local copy stopped at the last state that fitted.
    if (stale) { const old = { ...live, ...buildState(sessions), ...extra }; old.log = old.log.slice(0, stale); old._storageRevision = (next._storageRevision || 1); next._storageRevision = old._storageRevision + 50; await seedDurableState(page, old, { replicas: "local" }); }
    else await page.evaluate(() => localStorage.removeItem("repforge_v1"));
  }
  await seedDurableState(page, next, { replicas: fits ? "both" : "idb" });
  await page.evaluate(() => localStorage.setItem("repforge_ui_v1", JSON.stringify({ tourDone: true })));
  await page.reload({ waitUntil: "load", timeout: 240000 }); await booted(page);
  await page.evaluate(() => { window.closeFirstRun?.(); window.closeTour?.(); return DurableState.flushStorage(); });
  return { context, page, chars, fits };
}
export const OPS = {
  setting: () => { const p = cloneSnapshot(state); p.settings.restSec = p.settings.restSec === 120 ? 90 : 120; return commitProposedState(p); },
  rename: () => persistProgramMeta({ name: "Block " + Math.random().toString(36).slice(2, 8) }),
  deleteSession: async () => { const s = window.__repforgeHistory.selection(); return window.__repforgeHistory.deleteSession(s.sessionId, { originalFingerprint: s.originalFingerprint, operationId: s.operationId }); },
};
/** One CDP session per page, never detached: detaching ANY session drops the CPU throttle of the page. */
export async function session(page) { if (!page.__cdp) { page.__cdp = await page.context().newCDPSession(page); await page.__cdp.send("Performance.enable"); } return page.__cdp; }
export const cpuRate = async (page, rate) => (await session(page)).send("Emulation.setCPUThrottlingRate", { rate });
/** Time one op: wall, main-thread task time, longest task, and the outcome. */
export async function timeOp(page, fn) {
  const cdp = await session(page);
  const task = async () => (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === "TaskDuration").value * 1000;
  const before = await task();
  const out = await page.evaluate(async (src) => {
    const f = (0, eval)(`(${src})`), tasks = [], po = new PerformanceObserver((l) => tasks.push(...l.getEntries().map((e) => e.duration))); po.observe({ type: "longtask" });
    if (window.__C) { window.__C.rows = []; window.__C.on = true; }
    const t = performance.now(), r = await f(), ms = performance.now() - t; if (window.__C) window.__C.on = false;
    await new Promise((x) => setTimeout(x, 60)); po.disconnect();
    return { ms, longest: Math.max(0, ...tasks), r: r && { committed: r.committed, settled: r.settled, kind: r.kind, code: r.code, localOk: r.localOk, idbOk: r.idbOk, status: r.status }, counts: window.__C?.rows };
  }, fn.toString());
  const busy = (await task()) - before; return { ...out, busy };
}
/** Enter today's workout and complete every set through the draft commands (no taps). */
export async function fillWorkout(page) {
  return page.evaluate(async () => {
    await window.__repforgeEnterWorkout({ day: window.__repforgeBlockPlace().rows[0].day });
    const W = window.__repforgeWorkoutDraft; await W.flush(); const d = W.current(); if (!d) throw new Error("no draft");
    const times = []; let sets = 0;
    for (const ex of d.exerciseOrder) for (const setId of d.exercises[ex].setOrder) {
      for (const m of d.exercises[ex].sets[setId].programmed.metrics || []) { const t = performance.now(); const r = await W.dispatch("editMetricValue", { exerciseInstanceId: ex, setId, metricId: m.id, value: m.semantic === "loadKg" ? "42.5" : "8" }); times.push(performance.now() - t); if (r.status !== "applied") throw new Error(JSON.stringify(r).slice(0, 300)); }
      await W.dispatch("editSetField", { exerciseInstanceId: ex, setId, field: "rir", value: "2" });
      const c = await W.dispatch("completeSet", { exerciseInstanceId: ex, setId, completedAt: new Date().toISOString() }); if (c.status !== "applied") throw new Error("completeSet " + JSON.stringify(c).slice(0, 300)); sets++;
    }
    await W.flush(); return { times, sets, draftChars: W.raw().length };
  });
}
/** Finish the filled workout. `commitMs` is the storage part alone (between the app's own before/after commit hooks). */
export const FINISH = async () => {
  let a = 0, b = 0; window.__repforgeDraftBeforeSaveCommit = async () => { a = performance.now(); }; window.__repforgeDraftAfterSaveCommit = async () => { b = performance.now(); if (window.__C) window.__C.on = false; };
  const r = await window.__repforgeSaveWorkout(); window.__commitMs = (b || performance.now()) - a; window.__finishOk = !!b; return r;
};
export const table = (head, rows) => console.log(`\n| ${head.join(" | ")} |\n| ${head.map((_, i) => (i ? "---:" : "---")).join(" | ")} |\n${rows.map((r) => `| ${r.join(" | ")} |`).join("\n")}`);
export { serve, OUT };
export const save = (name, value) => { mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, name), typeof value === "string" ? value : JSON.stringify(value, null, 1)); };
