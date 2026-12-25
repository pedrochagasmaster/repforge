// Shared by the membg probes: per-process CPU, idle windows, trace counts, memory by process, heap snapshot summary.
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync } from "node:fs";
import { join } from "node:path";
import { BASE, OUT } from "./lib.mjs";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function procs(browser) {
  const cdp = await browser.newBrowserCDPSession(); const { processInfo } = await cdp.send("SystemInfo.getProcessInfo"); await cdp.detach(); return processInfo;
}
const HZ = 100;
const cpuOf = (pid) => { try { const s = readFileSync(`/proc/${pid}/stat`, "utf8"); const f = s.slice(s.lastIndexOf(")") + 2).split(" "); return (Number(f[11]) + Number(f[12])) * 1000 / HZ; } catch { return 0; } };
export async function cpuMark(browser) { const by = {}; for (const p of await procs(browser)) { const k = /GPU/i.test(p.type) ? "gpu" : p.type; by[k] = (by[k] || 0) + cpuOf(p.id); } return by; }
export const metrics = async (cdp) => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
/** One idle window: per-minute main-thread ms, layouts, style recalcs, script, and CPU by process. */
export async function idle(browser, page, cdp, ms = 8000) {
  const a = await metrics(cdp), ca = await cpuMark(browser), ra = await page.evaluate(() => ({ ...window.__cnt }));
  const t0 = Date.now(); await sleep(ms); const dt = (Date.now() - t0) / 1000;
  const b = await metrics(cdp), cb = await cpuMark(browser), rb = await page.evaluate(() => ({ ...window.__cnt }));
  const per = (x) => +(x * 60 / dt).toFixed(0), d = (k) => b[k] - a[k];
  return { taskMsPerMin: per(d("TaskDuration") * 1000), scriptMsPerMin: per(d("ScriptDuration") * 1000), styleMsPerMin: per(d("RecalcStyleDuration") * 1000), layoutMsPerMin: per(d("LayoutDuration") * 1000),
    stylePerSec: +(d("RecalcStyleCount") / dt).toFixed(1), layoutPerSec: +(d("LayoutCount") / dt).toFixed(1), rafPerSec: +((rb.raf - ra.raf) / dt).toFixed(1), timersPerSec: +((rb.timer - ra.timer) / dt).toFixed(1), mutPerSec: +((rb.mut - ra.mut) / dt).toFixed(1), lsWritesPerSec: +((rb.ls - ra.ls) / dt).toFixed(2),
    cpuMsPerMin: Object.fromEntries(Object.keys(cb).map((k) => [k, per(cb[k] - (ca[k] || 0))])), heapMB: +(b.JSHeapUsedSize / 1e6).toFixed(1) };
}
/** Trace a window: counts per second and ms per second for named events, across threads. */
export async function traced(browser, page, ms = 3000) {
  await browser.startTracing(page, { categories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "cc", "viz", "toplevel"] });
  await sleep(ms); const buf = await browser.stopTracing(); const { traceEvents } = JSON.parse(buf.toString()), by = {};
  for (const e of traceEvents) if (e.ph === "X" && e.dur != null) { const b = by[e.name] ||= { n: 0, us: 0 }; b.n++; b.us += e.dur; }
  const pick = ["Paint", "PrePaint", "Layerize", "Commit", "UpdateLayoutTree", "Layout", "RasterTask", "ImageDecodeTask", "FireAnimationFrame", "TimerFire", "RunTask", "DisplayItemList::Raster", "Display::DrawAndSwap", "ProxyMain::BeginMainFrame", "SoftwareRenderer::DoDrawQuad"];
  return Object.fromEntries(pick.filter((k) => by[k]).map((k) => [k, `${(by[k].n * 1000 / ms).toFixed(1)}/s ${(by[k].us / ms).toFixed(1)}ms/s`]));
}
/** Counts rAF callbacks, timer fires, DOM mutations and localStorage writes. */
export const counters = () => {
  const c = window.__cnt = { raf: 0, timer: 0, mut: 0, ls: 0 };
  const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => raf((t) => { c.raf++; f(t); });
  const si = window.setInterval.bind(window); window.setInterval = (f, ms, ...a) => si(() => { c.timer++; typeof f === "function" && f(...a); }, ms);
  const st = window.setTimeout.bind(window); window.setTimeout = (f, ms, ...a) => st(() => { c.timer++; typeof f === "function" && f(...a); }, ms);
  const set = Storage.prototype.setItem; Storage.prototype.setItem = function (...a) { c.ls++; return set.apply(this, a); };
  document.addEventListener("DOMContentLoaded", () => new MutationObserver((l) => { c.mut += l.length; }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }));
};
/** A patched copy of BASE. edits: [file, find, replace][]; each find must match exactly once. */
export function patched(name, edits) {
  const dir = join(OUT, "..", `patched-${name}`); if (existsSync(dir)) return dir;
  cpSync(BASE, dir, { recursive: true, filter: (src) => !/node_modules|\.git($|\/)/.test(src.slice(BASE.length)) });
  for (const [file, find, replace] of edits) { const p = join(dir, file), s = readFileSync(p, "utf8"), n = s.split(find).length - 1; if (n !== 1) throw new Error(`${name}: ${file} matched ${n} times: ${find.slice(0, 60)}`); writeFileSync(p, s.replace(find, () => replace)); }
  return dir;
}
const status = (pid) => { try { const s = readFileSync(`/proc/${pid}/status`, "utf8"); const g = (k) => Math.round(Number((s.match(new RegExp(`${k}:\\s+(\\d+)`)) || [0, 0])[1]) / 1024); return { rss: g("VmRSS"), hwm: g("VmHWM") }; } catch { return { rss: 0, hwm: 0 }; } };
export async function rendererPid(browser) { const list = (await procs(browser)).filter((p) => p.type === "renderer").map((p) => ({ id: p.id, ...status(p.id) })); return list.sort((a, b) => b.rss - a.rss)[0]?.id; }
export const resetPeak = (pid) => { try { writeFileSync(`/proc/${pid}/clear_refs`, "5"); return true; } catch { return false; } };
export { status };
/** Heap after two forced collections: used MB, DOM counters. */
export async function settledHeap(cdp) {
  await cdp.send("HeapProfiler.collectGarbage"); await sleep(150); await cdp.send("HeapProfiler.collectGarbage");
  const h = await cdp.send("Runtime.getHeapUsage"), d = await cdp.send("Memory.getDOMCounters");
  return { heapMB: +(h.usedSize / 1e6).toFixed(2), totalMB: +(h.totalSize / 1e6).toFixed(1), nodes: d.nodes, listeners: d.jsEventListeners, docs: d.documents };
}
/** Snapshot summary: bytes by constructor/type, detached DOM, and the biggest strings with who holds them. */
export async function snapshot(cdp, { top = 14, bigString = 100000 } = {}) {
  const chunks = []; const on = ({ chunk }) => chunks.push(chunk); cdp.on("HeapProfiler.addHeapSnapshotChunk", on);
  await cdp.send("HeapProfiler.takeHeapSnapshot", { reportProgress: false, captureNumericValue: false }); cdp.off("HeapProfiler.addHeapSnapshotChunk", on);
  const s = JSON.parse(chunks.join("")), F = s.snapshot.meta.node_fields, E = s.snapshot.meta.edge_fields, nf = F.length, ef = E.length, types = s.snapshot.meta.node_types[0], et = s.snapshot.meta.edge_types[0];
  const T = F.indexOf("type"), N = F.indexOf("name"), S = F.indexOf("self_size"), C = F.indexOf("edge_count"), D = F.indexOf("detachedness"), { nodes, edges, strings } = s, count = nodes.length / nf;
  const by = new Map(); let total = 0, detached = 0; const detachedBy = new Map(), parent = new Int32Array(count).fill(-1), pEdge = new Int32Array(count).fill(-1);
  const label = (i) => { const t = types[nodes[i * nf + T]], n = strings[nodes[i * nf + N]]; return t === "string" || t === "concatenated string" || t === "sliced string" ? "(string)" : t === "object" ? n : t === "native" ? `native ${n.slice(0, 40)}` : `(${t})`; };
  let e = 0; for (let i = 0; i < count; i++) {
    const o = i * nf, size = nodes[o + S], k = label(i), b = by.get(k) || { n: 0, bytes: 0 }; b.n++; b.bytes += size; by.set(k, b); total += size;
    if (D >= 0 && nodes[o + D] === 2) { detached++; const l = strings[nodes[o + N]].slice(0, 60); detachedBy.set(l, (detachedBy.get(l) || 0) + 1); }
    for (let c = 0; c < nodes[o + C]; c++, e++) { const to = edges[e * ef + 2] / nf, type = et[edges[e * ef]]; if (type === "weak") continue; if (parent[to] < 0 || (/^(shortcut|internal)$/.test(et[edges[pEdge[to] * ef]]) && !/^(shortcut|internal)$/.test(type))) { parent[to] = i; pEdge[to] = e; } }
  }
  const edgeName = (x) => { const t = et[edges[x * ef]], v = edges[x * ef + 1]; return t === "element" || t === "hidden" ? `[${v}]` : strings[v]; };
  const chain = (i) => { const out = []; for (let k = 0, j = i; k < 6 && parent[j] >= 0; k++) { out.push(`${edgeName(pEdge[j])} of ${strings[nodes[parent[j] * nf + N]].slice(0, 40)}`); j = parent[j]; } return out.join(" <- "); };
  const big = []; for (let i = 0; i < count; i++) if (nodes[i * nf + S] >= bigString) big.push([nodes[i * nf + S], i]);
  return { totalMB: +(total / 1e6).toFixed(2), detached, detachedBy: [...detachedBy].sort((a, b) => b[1] - a[1]).slice(0, 10),
    by: [...by].sort((a, b) => b[1].bytes - a[1].bytes).slice(0, top).map(([k, v]) => `${k} ${(v.bytes / 1e6).toFixed(2)}MB x${v.n}`), counts: by,
    big: big.sort((a, b) => b[0] - a[0]).slice(0, 14).map(([b, i]) => `${(b / 1e6).toFixed(2)}MB ${types[nodes[i * nf + T]]} "${String(strings[nodes[i * nf + N]]).slice(0, 40).replace(/\n/g, " ")}" ${chain(i)}`) };
}
export const save = (name, value) => { mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, name), JSON.stringify(value, null, 1)); };
