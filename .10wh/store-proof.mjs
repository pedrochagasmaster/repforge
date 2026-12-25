// Proof: today vs a journal that keeps only changed sessions (sparse) vs that plus cheap internal copies/compares (fast).
import { serve, launch, fmt, stats } from "./lib.mjs";
import { patched, NO_RENDER, openStore, timeOp, cpuRate, fillWorkout, OPS, FINISH, COUNTERS, summarize, table, save } from "./store-lib.mjs";
import { SPARSE, FAST } from "./store-patches.mjs";
const V = { base: await serve(patched("base", NO_RENDER)), sparse: await serve(patched("sparse", [...NO_RENDER, ...SPARSE])), fast: await serve(patched("fast", [...NO_RENDER, ...FAST])) };
const browser = await launch(), T0 = Date.now(), left = (min) => Date.now() - T0 < min * 60000;
const guard = async (label, fn) => { try { return await fn(); } catch (e) { console.log(label, "FAILED", String(e).split("\n").slice(0, 4).join(" | ")); return null; } };
const beginDelete = (page) => page.evaluate(async () => { const ids = [...new Set(state.log.map((r) => r.session))]; await window.__repforgeHistory.beginDelete(ids[Math.floor(ids.length / 2)]); });
const replicas = (page) => page.evaluate(async () => { await DurableState.flushStorage(); const l = await DurableState.readLocalStatus(), i = await DurableState.readIdbStatus(); return { local: l.parsed, idb: i.parsed, keys: Object.keys(localStorage).filter((k) => /pending|closing/.test(k)), draft: localStorage.getItem("repforge_draft_v1") !== null }; });
const canon = (v) => v === null || typeof v !== "object" ? v : Array.isArray(v) ? v.map(canon) : Object.fromEntries(Object.keys(v).sort().map((k) => [k.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "<id>"), canon(v[k])]));
const norm = (v) => JSON.stringify(canon(v)).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "<id>").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<t>").replace(/"durationSeconds":\d+/g, '"durationSeconds":0');
const ses = (s) => new Set((s?.log || []).map((r) => r.session)).size;
const out = {};

// A. Same final data? Same ops on each version; then crash-and-replay at two points.
console.log("## same data"); const ref = {};
const same = (label, name, r) => { const n = norm(r.local), m = norm(r.idb); ref[label] ||= n; console.log(label, name, "sessions", ses(r.local), "rev", r.local?._storageRevision, "| replicas equal", n === m, "| equals today's", n === ref[label], "| leftovers", r.keys.length, "draft", r.draft); if (n !== ref[label]) { let i = 0; while (n[i] === ref[label][i]) i++; console.log("   first difference:", ref[label].slice(i - 80, i + 80), "<<>>", n.slice(i - 80, i + 80)); } };
for (const name of Object.keys(V)) {
  await guard(`ops ${name}`, async () => { const { context, page } = await openStore(browser, V[name].url, 40); await timeOp(page, OPS.setting); await timeOp(page, () => persistProgramMeta({ name: "Block A" })); await beginDelete(page); await timeOp(page, OPS.deleteSession); await fillWorkout(page); const f = await timeOp(page, FINISH); await timeOp(page, OPS.setting); if (!f.r.committed) console.log(name, "finish", JSON.stringify(f.r)); same("after five saves", name, await replicas(page)); await page.reload(); await page.waitForFunction(() => window.__repforgeBooted === true); same("after reload", name, await replicas(page)); await context.close(); });
  // Crash 1: the journal is written, nothing else is (another tab holds the lock), then the page dies.
  for (const [what, start] of [["setting", async (page) => page.evaluate(() => { const p = cloneSnapshot(state); p.settings.restSec = 75; void commitProposedState(p); })], ["finish", async (page) => { await fillWorkout(page); await hold(page); await page.evaluate(() => { void window.__repforgeSaveWorkout(); }); }]])
    await guard(`crash ${what} ${name}`, async () => { const { context, page } = await openStore(browser, V[name].url, 40); if (what === "setting") await hold(page); await start(page); await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith("repforge_pending_v1:")), null, { timeout: 15000 }); await page.waitForTimeout(200); const size = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("repforge_pending_v1:")).map((k) => localStorage[k].length)); await page.reload(); await page.waitForFunction(() => window.__repforgeBooted === true); console.log(what, name, "journal chars", size.join()); same(`killed before the write: ${what}`, name, await replicas(page)); await context.close(); });
  // Crash 2: everything landed except removing the journal.
  await guard(`crash2 ${name}`, async () => { const { context, page } = await openStore(browser, V[name].url, 40); await fillWorkout(page); await page.evaluate(() => { const si = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k.startsWith("repforge_pending_v1:")) window.__j = [k, v]; return si.call(this, k, v); }; }); await timeOp(page, FINISH); await page.evaluate(() => localStorage.setItem(...window.__j)); await page.reload(); await page.waitForFunction(() => window.__repforgeBooted === true); same("killed before journal removal: finish", name, await replicas(page)); await context.close(); });
}
async function hold(page) { await page.evaluate(() => new Promise((yes) => { void navigator.locks.request("repforge:state-write", () => { yes(); return new Promise(() => {}); }); })); }

// B. Up to which size do saves work?
console.log("\n## reach (sessions of 18 sets)");
for (const [name, n] of [["sparse", 60], ["sparse", 156], ["sparse", 215], ["sparse", 224], ["sparse", 235], ["sparse", 400], ["fast", 215], ["fast", 235]]) await guard(`reach ${name} ${n}`, async () => {
  const { context, page, chars } = await openStore(browser, V[name].url, n), s = await timeOp(page, OPS.setting); await fillWorkout(page); const f = await timeOp(page, FINISH), r = await replicas(page);
  console.log(name, n, "chars", chars, "| setting", s.r.kind, s.r.localOk, s.r.idbOk, "| finish", f.r.kind, "shown as saved:", await page.evaluate(() => window.__finishOk), "| sessions local", ses(r.local), "idb", ses(r.idb), "| toast", await page.evaluate(() => document.querySelector("#toast")?.textContent));
  await context.close();
});

// C. Time per save, interleaved. Screens off.
console.log("\n## time"); const acc = {}, passes = {};
for (const [n, cpus, rounds, names] of [[13, [1, 4], 2, ["base", "sparse", "fast"]], [50, [1, 4], 3, ["base", "sparse", "fast"]], [156, [1, 4], 2, ["sparse", "fast"]], [780, [1, 4], 1, ["sparse", "fast"]]]) for (let round = 0; round < rounds; round++) for (const name of round % 2 ? [...names].reverse() : names) for (const cpu of cpus) { if (!left(9)) { console.log("time budget reached at", n, name, cpu); continue; } await guard(`${n} ${name} ${cpu}x`, async () => {
  const { context, page } = await openStore(browser, V[name].url, n); await cpuRate(page, cpu);
  const put = (op, m) => (acc[`${n}|${cpu}|${op}`] ||= {}, (acc[`${n}|${cpu}|${op}`][name] ||= []).push(m));
  for (let i = 0; i < (n > 200 ? 1 : 2); i++) { put("setting", await timeOp(page, OPS.setting)); await beginDelete(page); put("deleteSession", await timeOp(page, OPS.deleteSession)); }
  await cpuRate(page, 1); await fillWorkout(page); await cpuRate(page, cpu); const f = await timeOp(page, FINISH); put("finish", { ...f, ms: await page.evaluate(() => window.__commitMs) });
  await context.close(); }); }
const rows = Object.entries(acc).map(([k, by]) => { const [n, cpu, op] = k.split("|"), cell = (v) => by[v] ? fmt(by[v].map((m) => m.ms)) : "fails", b = by.base || by.sparse; return [`${n} sessions`, `${cpu}x`, op, cell("base"), cell("sparse"), cell("fast"), by.fast && b ? (stats(b.map((m) => m.ms)).median / stats(by.fast.map((m) => m.ms)).median).toFixed(1) + "x" : "-", by.fast ? `${Math.max(...b.map((m) => m.longest)).toFixed(0)} -> ${Math.max(...by.fast.map((m) => m.longest)).toFixed(0)}` : "-", (by.fast || b).at(-1).r?.kind]; });
table(["account", "cpu", "save", "today ms", "sparse ms", "fast ms", "gain", "longest freeze ms", "outcome"], rows); out.rows = rows;

// D. Passes per save in the fast version.
await guard("passes", async () => { const { context, page, chars } = await openStore(browser, V.fast.url, 40, { counters: true }); for (const [name, fn] of [["setting", OPS.setting], ["finish", FINISH]]) { if (name === "finish") await fillWorkout(page); const m = await timeOp(page, fn); console.log(`\n### fast ${name}`, m.r.kind); for (const [k, v] of Object.entries(summarize(m.counts))) console.log(String(v.n).padStart(4), k, v.chars ? (v.chars / chars).toFixed(2) + " states" : "", v.logRows ? (v.logRows / 720).toFixed(1) + " states" : ""); } await context.close(); });
save("store-proof.json", { out, acc }); await browser.close(); for (const s of Object.values(V)) await s.close();
