// Helpers for the long-list probes: patched copies, trace breakdown, in-page timing of an action.
import { BASE, OUT } from "./lib.mjs";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path"; import { tmpdir } from "node:os";

/** A copy of the base checkout with exact replacements: [file, from, to]; from === null appends. Throws unless `from` matches once. */
export function patched(name, edits) {
  const dir = join(mkdtempSync(join(tmpdir(), `p-${name}-`)), "app");
  execFileSync("cp", ["-r", BASE, dir]);
  for (const [file, from, to] of edits) {
    const path = join(dir, file), src = readFileSync(path, "utf8");
    if (from === null) { writeFileSync(path, src + to); continue; }
    const n = src.split(from).length - 1; if (n !== 1) throw new Error(`patch ${name}: ${file} matched ${n} times: ${from.slice(0, 80)}`);
    writeFileSync(path, src.replace(from, () => to));
  }
  return dir;
}

const GROUP = { UpdateLayoutTree: "style", Layout: "layout", PrePaint: "prepaint", Paint: "paint", Layerize: "paint", UpdateLayer: "paint", Commit: "paint", CompositeLayers: "paint", ParseHTML: "parse", MinorGC: "gc", MajorGC: "gc", "V8.GCScavenger": "gc", FunctionCall: "script", EvaluateScript: "script", FireAnimationFrame: "script", TimerFire: "script", EventDispatch: "script", RunMicrotasks: "script", "v8.callFunction": "script", "v8.run": "script" };
/** Trace `work`, then self time per event on the busiest renderer main thread. */
export async function trace(browser, page, name, work, { selectors = false } = {}) {
  await browser.startTracing(page, { categories: ["-*", "toplevel", "blink", "v8", "devtools.timeline", "disabled-by-default-devtools.timeline", ...(selectors ? ["disabled-by-default-blink.debug"] : [])] });
  let value, buf; try { value = await work(); } finally { buf = await browser.stopTracing(); }
  const ev = JSON.parse(buf.toString()).traceEvents, threads = new Map();
  for (const e of ev) if (e.name === "thread_name" && e.args?.name === "CrRendererMain") threads.set(`${e.pid}:${e.tid}`, 0);
  for (const e of ev) { const k = `${e.pid}:${e.tid}`; if (threads.has(k) && e.ph === "X" && e.name === "UpdateLayoutTree") threads.set(k, threads.get(k) + e.dur); }
  const main = [...threads].sort((a, b) => b[1] - a[1])[0]?.[0], list = ev.filter((e) => `${e.pid}:${e.tid}` === main && e.ph === "X" && e.dur >= 0).sort((a, b) => a.ts - b.ts || b.dur - a.dur);
  const self = new Map(), count = new Map(), stack = []; let elements = 0;
  for (const e of list) {
    while (stack.length && e.ts >= stack.at(-1).end - 0.01) stack.pop();
    if (stack.length) self.set(stack.at(-1).name, (self.get(stack.at(-1).name) || 0) - e.dur);
    self.set(e.name, (self.get(e.name) || 0) + e.dur); count.set(e.name, (count.get(e.name) || 0) + 1);
    if (e.name === "UpdateLayoutTree") elements += e.args?.elementCount || 0;
    stack.push({ name: e.name, end: e.ts + e.dur });
  }
  const groups = {}; for (const [n, t] of self) { const g = GROUP[n] || (/^V8\.GC|GC/.test(n) ? "gc" : "other"); groups[g] = (groups[g] || 0) + t / 1000; }
  const top = [...self].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([n, t]) => `${n} ${(t / 1000).toFixed(1)}/${count.get(n)}`);
  console.log(`\n## trace ${name}  styled elements ${elements}\n` + Object.entries(groups).sort((a, b) => b[1] - a[1]).map(([g, t]) => `${g} ${t.toFixed(0)}`).join(" | ") + `\n   ${top.join(", ")}`);
  if (selectors) {
    const sel = new Map(); let total = 0, tries = 0;
    for (const e of ev) if (e.name === "SelectorStats") for (const s of e.args?.selector_stats?.selector_timings || []) { const v = sel.get(s.selector) || { us: 0, tries: 0, hits: 0, slow: 0 }; v.us += s["elapsed (us)"] || 0; v.tries += s.match_attempts || 0; v.hits += s.match_count || 0; v.slow += (s.match_attempts || 0) - (s.fast_reject_count || 0); sel.set(s.selector, v); total += s["elapsed (us)"] || 0; tries += s.match_attempts || 0; }
    console.log(`selectors: ${sel.size} distinct, ${tries} attempts, ${(total / 1000).toFixed(0)} ms; top:`); for (const [s, v] of [...sel].sort((a, b) => b[1].us - a[1].us).slice(0, 18)) console.log(`  ${(v.us / 1000).toFixed(1)} ms tries ${v.tries} slow ${v.slow} hits ${v.hits}  ${s.slice(0, 150)}`);
  }
  return { value, groups, elements };
}

/** Installs window.__act / __type / __scroll in the page. */
export const install = (page) => page.evaluate(() => {
  const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  window.__act = async (start, first, settled = first, limit = 60000) => {
    const go = new Function(start), a = new Function(first), b = new Function(settled), tasks = [];
    const po = new PerformanceObserver((l) => tasks.push(...l.getEntries().map((e) => e.duration))); po.observe({ type: "longtask" });
    const t = performance.now(); go(); const handler = performance.now() - t; let one = 0;
    for (;;) { await frame(); const now = performance.now() - t; if (!one && a()) one = now; if (one && b()) { await new Promise((r) => setTimeout(r, 60)); po.disconnect(); return { handler, first: one, settled: now, longest: Math.max(0, ...tasks), blocked: tasks.reduce((x, y) => x + y, 0), tasks: tasks.length }; } if (now > limit) throw new Error(`timeout ${first} / ${settled}`); }
  };
  window.__type = async (sel, text, gap) => {
    const el = document.querySelector(sel), out = [], t0 = performance.now(); let v = "";
    for (let i = 0; i < text.length; i++) { const due = t0 + i * gap; await new Promise((r) => setTimeout(r, Math.max(0, due - performance.now()))); v += text[i]; const s = performance.now(); el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); const h = performance.now(); out.push(frame().then(() => ({ handler: h - s, latency: performance.now() - due }))); }
    const all = await Promise.all(out); const lat = all.map((x) => x.latency).sort((a, b) => a - b), han = all.map((x) => x.handler).sort((a, b) => a - b);
    return { keyMedian: lat[lat.length >> 1], keyWorst: lat.at(-1), handlerWorst: han.at(-1) };
  };
  window.__scroll = async (sel, px, frames) => {
    const el = sel ? document.querySelector(sel) : document.scrollingElement, d = []; let last = performance.now();
    for (let i = 0; i < frames; i++) { el.scrollTop += px; await new Promise((r) => requestAnimationFrame(r)); const now = performance.now(); d.push(now - last); last = now; }
    d.sort((a, b) => a - b); return { frameP50: d[d.length >> 1], frameP95: d[Math.floor(d.length * .95)], frameMax: d.at(-1), over50: d.filter((x) => x > 50).length };
  };
  window.__nodes = (sel) => { const root = sel ? document.querySelector(sel) : document; let n = 0; const w = document.createTreeWalker(root, NodeFilter.SHOW_ALL); while (w.nextNode()) n++; return n; };
});

const med = (v) => { const a = [...v].sort((x, y) => x - y), n = a.length; return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2; };
/** rows: { step, variant, <metric>: number }. One line per step, metrics side by side for each variant. */
export function table(title, rows, variants) {
  console.log(`\n### ${title}\n| step | metric | ${variants.join(" | ")} |\n| --- | --- |${variants.map(() => " ---: |").join("")}`);
  for (const step of [...new Set(rows.map((r) => r.step))]) {
    const of = rows.filter((r) => r.step === step), metrics = Object.keys(of[0]).filter((k) => !["step", "variant"].includes(k));
    for (const m of metrics) console.log(`| ${step} | ${m} | ` + variants.map((v) => { const s = of.filter((r) => r.variant === v).map((r) => r[m]).filter((x) => typeof x === "number"); return s.length ? `${med(s).toFixed(0)} (${Math.min(...s).toFixed(0)}-${Math.max(...s).toFixed(0)}, n=${s.length})` : "-"; }).join(" | ") + " |");
  }
  writeFileSync(join(OUT, `${title.replace(/\W+/g, "-")}.json`), JSON.stringify(rows));
}

/** The three `:has()` rules whose subject has no class or id. They put "every descendant" into Blink's shared `:has` invalidation
 *  set, so with any `body:has(...)` rule present every node inserted anywhere restyles the whole page. Same subjects, named. */
export const HAS_FIX = [
  ["styles.css", "body:has(.exercise--focus.is-text-scaled) #log > :not(#workoutShell){margin-bottom:0}", "body:has(.exercise--focus.is-text-scaled) #log > :is(#logTopbar,#todayDash,#sessionBanner,#draftRecovery,#unfinishedBanner){margin-bottom:0}"],
  ["styles.css", ".exercise--focus .ledgerline:has(.ledgerline__prevset--long) .ledgerline__prev > span{display:inline}", ".exercise--focus .ledgerline:has(.ledgerline__prevset--long) .ledgerline__prev > span:where(.ledgerline__prevset,.ledgerline__prevsep){display:inline}"],
  ["styles.css", ".settings-identity:has(#storageBackupNow:not([hidden])) > div:last-child{display:contents}", ".settings-identity:has(#storageBackupNow:not([hidden])) > div.settings-identity__body{display:contents}"],
  ["index.html", '<div>\n          <div class="settings-identity__name">', '<div class="settings-identity__body">\n          <div class="settings-identity__name">'],
];
