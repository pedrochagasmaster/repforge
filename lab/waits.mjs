/** Loaded with --import: clocks every top-level Playwright call by call site, and every timer a suite sleeps on. */
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
const root = process.env.LAB_ROOT, out = process.env.LAB_OUT, entry = process.argv[1] || "";
if (root && out && /[\\/](test|tools|studio)[\\/]/.test(entry) && !/run-tests\.mjs$/.test(entry)) {
  const sites = new Map(), timers = new Map(), started = performance.now();
  const frames = () => {
    const limit = Error.stackTraceLimit; Error.stackTraceLimit = 40; const lines = new Error().stack.split("\n").slice(3); Error.stackTraceLimit = limit;
    let api = "", user = [];
    for (const l of lines) {
      if (l.includes("node_modules")) { if (!user.length) api = (l.match(/at (?:async )?(?:_?)([\w$.]+)/) || [])[1] || api; continue; }
      const m = l.match(/((?:test|tools|studio)\/[\w./-]+\.m?js:\d+)/); if (m && !l.includes("/lab/")) user.push(m[1]);
      if (user.length === 3) break;
    }
    return { api, user };
  };
  const add = (map, key, ms, extra) => { const t = map.get(key) || { n: 0, ms: 0, max: 0, timeouts: 0, timeoutMs: 0 }; t.n++; t.ms += ms; t.max = Math.max(t.max, ms); if (extra) { t.timeouts++; t.timeoutMs += ms; } map.set(key, t); };
  let pw = null; try { pw = createRequire(join(root, "test/package.json"))("playwright"); } catch {}
  let proto = pw?.chromium; while (proto && !Object.hasOwn(proto, "_wrapApiCall")) proto = Object.getPrototypeOf(proto);
  if (proto) {
    const original = proto._wrapApiCall;
    proto._wrapApiCall = function (func, options) {
      if (this._platform.zones.current().data()) return original.call(this, func, options);
      const { api, user } = frames(), t = performance.now(); let timedOut = false;
      return original.call(this, func, options).catch((e) => { timedOut = /Timeout/.test(e.name + e.message); throw e; })
        .finally(() => add(sites, `${api}|${user.join(" < ")}`, performance.now() - t, timedOut));
    };
  }
  const realTimeout = globalThis.setTimeout;
  globalThis.setTimeout = Object.assign(function (fn, ms, ...args) {
    if (!(ms >= 100)) return realTimeout(fn, ms, ...args);
    const { user } = frames(); if (!user.length) return realTimeout(fn, ms, ...args);
    return realTimeout(function (...a) { add(timers, user.join(" < "), ms); return fn.apply(this, a); }, ms, ...args);
  }, realTimeout);
  process.on("exit", (code) => { if (!sites.size && !timers.size) return;
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, `${basename(entry)}-${process.pid}.json`), JSON.stringify({ entry: entry.replace(root + "/", ""), args: process.argv.slice(2), code, wall: performance.now() - started, sites: [...sites], timers: [...timers] })); });
}
