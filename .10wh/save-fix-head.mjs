// NEEDS_WEBKIT. Issue #859: which sizes save and which do not, in Chromium and WebKit, with and without one ’ in the data, and what a save costs.
import { serve, buildState, booted, seedDurableState, BASE, HEAD, OUT, fmt } from "./lib.mjs";
import { patched, NO_RENDER, OPS, FINISH, fillWorkout } from "./store-lib.mjs";
import { execFileSync } from "node:child_process"; import { readFileSync, writeFileSync } from "node:fs"; import { join, dirname } from "node:path"; import { pathToFileURL } from "node:url";
const pw = await import(pathToFileURL(join(BASE, "test/node_modules/playwright/index.mjs")).href);
const dirs = [["main", patched("main", NO_RENDER)]];
if (HEAD) { const dir = join(dirname(BASE), "v-fix"); execFileSync("rm", ["-rf", dir]); execFileSync("cp", ["-a", HEAD, dir]); const f = join(dir, "app.js"), [, a, b] = NO_RENDER[0], s = readFileSync(f, "utf8"); if (s.split(a).length !== 2) throw Error("render patch"); writeFileSync(f, s.replace(a, () => b)); dirs.push(["fix", dir]); }
const out = [];
async function open(browser, url, n, { wide = false, pad = 0 } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", locale: "en-US", reducedMotion: "reduce" });
  await context.addInitScript(() => { window.__noRender = true; window.__filler = 0; const si = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (this === localStorage && String(k).startsWith("repforge_pending_v1:") && !String(v).startsWith("{")) window.__filler++; return si.call(this, k, v); }; });
  const page = await context.newPage(); page.on("dialog", (d) => d.accept());
  await page.goto(url, { waitUntil: "load", timeout: 120000 }); await booted(page);
  const live = await page.evaluate(() => JSON.parse(localStorage.getItem("repforge_v1") || "{}")), built = buildState(n);
  if (built.log[0]) { if (wide) built.log[0].notes = "didn’t stop"; if (pad) built.log[1].notes = "x".repeat(pad); }
  const next = { ...live, ...built }; next.settings = { ...next.settings, rirMode: "numeric" };
  await seedDurableState(page, next, { replicas: "both" });
  await page.evaluate(() => localStorage.setItem("repforge_ui_v1", JSON.stringify({ tourDone: true })));
  await page.reload({ waitUntil: "load", timeout: 240000 }); await booted(page);
  await page.evaluate(() => { window.closeFirstRun?.(); window.closeTour?.(); return DurableState.flushStorage(); });
  return { context, page, chars: await page.evaluate(() => localStorage.getItem("repforge_v1")?.length) };
}
const run = (page, fn) => page.evaluate(async (src) => { window.__filler = 0; const f = (0, eval)(`(${src})`), t = performance.now(), r = await f(); return { ms: performance.now() - t, filler: window.__filler, r: r && { committed: r.committed, settled: r.settled, code: r.code, kind: r.kind } }; }, fn.toString());
const word = (m) => m.r?.committed && m.r?.settled ? "saved" : `REFUSED ${m.r?.kind}/${m.r?.code}`;
async function one(browser, name, label, url, n, opts = {}, repeats = 1) {
  const settings = [], finishes = []; let last = null, chars = 0;
  try {
    for (let i = 0; i < repeats; i++) {
      const { context, page, chars: c } = await open(browser, url, n, opts); chars = c;
      const s = await run(page, OPS.setting); settings.push(s.ms);
      await fillWorkout(page); const f = await run(page, FINISH); finishes.push(f.ms);
      const after = await page.evaluate(() => ({ sessions: new Set(state.log.map((x) => x.session)).size, draft: !!localStorage.getItem("repforge_draft_v1"), toast: document.querySelector("#toast")?.textContent || "" }));
      await page.reload({ waitUntil: "load", timeout: 240000 }); await booted(page);
      const again = await page.evaluate(() => new Set(state.log.map((x) => x.session)).size);
      last = { s: word(s), f: word(f), fillerS: s.filler, fillerF: f.filler, after, again }; await context.close();
    }
    const row = { browser: name, code: label, n, ...opts, chars, setting: last.s, finish: last.f, historyAfterReload: last.again - n, draftLeft: last.after.draft, filler: `${last.fillerS}/${last.fillerF}`, toast: last.after.toast.slice(0, 60), settingMs: fmt(settings), finishMs: fmt(finishes) };
    out.push(row); console.log(`${name} ${label} ${n}${opts.wide ? " with ’" : ""}${opts.pad ? ` +${opts.pad}` : ""} | ${chars} chars | setting ${last.s} | finish ${last.f} | in history after reload ${last.again - n} | open workout left ${last.after.draft} | filler writes ${row.filler} | setting ${row.settingMs} ms, finish ${row.finishMs} ms | toast ${row.toast}`);
    return row;
  } catch (e) { console.log(`${name} ${label} ${n} ${JSON.stringify(opts)} FAILED`, String(e).split("\n").slice(0, 3).join(" | ")); return null; }
}
// A restore onto a nearly empty device: the journal fits, the state does not fit beside it.
async function restore(browser, label, url, n) {
  try {
    const { context, page } = await open(browser, url, 1), incoming = buildState(n);
    const r = await page.evaluate(async (incoming) => {
      const seen = []; DurableState.addStorageHealthListener((h) => seen.push((h.localOk ? "L" : "-") + (h.idbOk ? "I" : "-")));
      const base = structuredClone(state), next = { ...base, ...incoming }; delete next._storageRevision;
      const o = await DurableState.enqueueStateChange(base, next, DurableState.storageIO, { liveBase: base, replace: true }); await DurableState.flushStorage();
      return { kind: o.kind, localOk: o.localOk, idbOk: o.idbOk, seen: seen.join(), toast: document.querySelector("#toast")?.textContent || "", chars: localStorage.getItem("repforge_v1").length };
    }, incoming);
    console.log(`restore ${label} ${n} | ${JSON.stringify(r)}`); await context.close();
  } catch (e) { console.log("restore", label, n, "FAILED", String(e).split("\n").slice(0, 3).join(" | ")); }
}
for (const name of ["chromium", "webkit"]) {
  const browser = await pw[name].launch({ headless: true }); console.log(`\n## ${name} ${browser.version()}`);
  for (const [label, dir] of dirs) {
    const server = await serve(dir), go = (n, o, k) => one(browser, name, label, server.url, n, o, k);
    if (label === "main") { if (name === "chromium") { for (const n of [13, 50]) await go(n, {}, 5); for (const n of [120, 200]) await restore(browser, label, server.url, n); } await server.close(); continue; }
    if (name === "chromium") for (const n of [13, 50, 60, 130]) await go(n, {}, 5);
    for (const n of [50, 52, 54, 60, 100, 130, 200]) await go(n);
    for (const n of [20, 24, 26, 28, 32, 60, 90, 100]) await go(n, { wide: true });
    if (name === "chromium") {
      for (const n of [120, 200]) await restore(browser, label, server.url, n);
      const bad = [], sizes = []; for (let pad = 30000; pad < 48000; pad += 3000) { const r = await go(38, { pad: pad + 1 }); if (r) { sizes.push(r.chars); if (!/^saved/.test(r.finish)) bad.push(r.chars); } }
      const at = (n) => JSON.stringify(buildState(n)).length; let n = 90; while (at(n + 1) < 2585000) n++; const gap = 2585000 - at(n);
      for (let pad = gap; pad < gap + 45000; pad += 3000) { const r = await go(n, { pad }); if (r) { sizes.push(r.chars); if (!/^saved/.test(r.finish)) bad.push(r.chars); } }
      console.log(`trap scan, ${label}: ${sizes.length} sizes from ${Math.min(...sizes)} to ${Math.max(...sizes)}; finish refused at ${bad.join(", ") || "no size"}`);
    }
    await server.close();
  }
  await browser.close();
}
writeFileSync(join(OUT, "save-fix.json"), JSON.stringify(out, null, 1));
