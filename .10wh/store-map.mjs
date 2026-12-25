// What storage costs today, by account size, and exactly where saves stop working.
import { serve, launch, throttle, profile, fmt, OUT } from "./lib.mjs";
import { patched, NO_RENDER, openStore, timeOp, fillWorkout, OPS, FINISH, summarize, table, save } from "./store-lib.mjs";
import { join } from "node:path";
const dir = patched("plain", NO_RENDER), server = await serve(dir), browser = await launch();
const guard = async (label, fn) => { try { return await fn(); } catch (e) { console.log(label, "FAILED", String(e).split("\n").slice(0, 4).join(" | ")); return null; } };
const beginDelete = (page) => page.evaluate(async () => { const ids = [...new Set(state.log.map((r) => r.session))]; await window.__repforgeHistory.beginDelete(ids[Math.floor(ids.length / 2)]); });
const out = {};

// 1. Boundary: at which account size do saves start failing?
console.log("## boundary"); const boundary = [];
for (const n of [13, 45, 50, 52, 54, 55, 56, 57, 58, 60, 64, 70]) await guard(`boundary ${n}`, async () => {
  const { context, page, chars } = await openStore(browser, server.url, n);
  const s = await timeOp(page, OPS.setting), real = await page.evaluate(() => JSON.stringify(state).length);
  const w = await fillWorkout(page), f = await timeOp(page, FINISH);
  const after = await page.evaluate(() => ({ chars: JSON.stringify(state).length, rows: state.log.length, last: JSON.stringify(state.log.at(-1)).length, first: JSON.stringify(state.log[0]).length, toast: document.querySelector("#toast")?.textContent, ok: window.__finishOk, sample: state.log.at(-1), usage: Object.keys(localStorage).map((k) => [k, localStorage[k].length]) }));
  boundary.push({ n, chars, setting: s.r, finish: f.r, toast: after.toast });
  console.log(n, "chars", chars, "setting", JSON.stringify(s.r), "| finish", after.ok, JSON.stringify(f.r), "| toast", after.toast);
  if (n === 13) { console.log("real session adds", after.chars - real, "chars for", w.sets, "sets; real row", after.last, "fixture row", after.first, "draft", w.draftChars, JSON.stringify(after.usage)); save("real-row.json", after.sample); }
  if (n === 60) {
    await page.waitForTimeout(400); await page.screenshot({ path: join(OUT, "finish-failed.png") });
    console.log("visible after failed finish:", (await page.evaluate(() => [...document.querySelectorAll("[role=alert],#draftRecovery,.draft-recovery,#toast")].filter((e) => e.offsetParent !== null || getComputedStyle(e).position === "fixed").map((e) => e.id + ": " + e.innerText.replace(/\s+/g, " ").slice(0, 300)))));
    const again = await page.evaluate(async () => { const r = await window.__repforgeWorkoutDraft.retryRecovery?.(); return { r: r && { kind: r.kind, code: r.code, committed: r.committed }, sessions: new Set(state.log.map((x) => x.session)).size, draft: !!window.__repforgeWorkoutDraft.current() }; });
    console.log("retry:", JSON.stringify(again));
  }
  await context.close();
});
out.boundary = boundary;

// 2. Cost of each op (screens off), 1x and 4x CPU.
console.log("\n## ops"); const rows = [];
for (const [size, n, runs] of [["new", 1, 4], ["month", 13, 4], ["4 months", 52, 4], ["year", 156, 3], ["five", 780, 2], ["ten", 1560, 1]]) for (const cpu of [1, 4]) await guard(`${size} ${cpu}x`, async () => {
  const { context, page, chars } = await openStore(browser, server.url, n), acc = {};
  await throttle(page, { cpu });
  const put = (k, m) => { (acc[k] ||= []).push(m); };
  for (let i = 0; i < runs; i++) {
    put("setting", await timeOp(page, OPS.setting)); put("rename", await timeOp(page, OPS.rename));
    if (n > 5) { await beginDelete(page); put("deleteSession", await timeOp(page, OPS.deleteSession)); }
  }
  if (n <= 780) { const w = await fillWorkout(page); put("draftWrite", { ms: w.times.sort((a, b) => a - b)[w.times.length >> 1], busy: 0, longest: Math.max(...w.times), r: { kind: "applied" } }); const f = await timeOp(page, FINISH); put("finish", { ...f, ms: await page.evaluate(() => window.__commitMs) }); }
  for (const [k, ms] of Object.entries(acc)) { rows.push([`${size} (${(chars / 1e6).toFixed(2)}M chars)`, `${cpu}x`, k, fmt(ms.map((m) => m.ms)), fmt(ms.map((m) => m.busy)), fmt(ms.map((m) => m.longest)), ms.at(-1).r?.kind + (ms.at(-1).r?.code ? `/${ms.at(-1).r.code}` : "")]); console.log(rows.at(-1).join(" | ")); }
  await context.close();
});
table(["account", "cpu", "op", "wall ms", "main thread ms", "longest task ms", "outcome"], rows); out.ops = rows;

// 3. Passes and bytes per op, instrumented, at a size where saves still work.
console.log("\n## passes at 40 sessions");
await guard("counts", async () => {
  const { context, page, chars } = await openStore(browser, server.url, 40, { counters: true }); console.log("state chars", chars);
  const show = (name, m) => { console.log(`\n### ${name}`, JSON.stringify(m.r)); for (const [k, v] of Object.entries(summarize(m.counts))) console.log(`${String(v.n).padStart(4)}  ${k}  ${v.chars ? (v.chars / chars).toFixed(1) + " states" : ""} ${v.logRows ? (v.logRows / 720).toFixed(1) + " states" : ""} ${v.heldMs ? `wait ${v.waitMs.toFixed(1)} held ${v.heldMs.toFixed(1)}` : ""}`); save(`counts-${name}.json`, m.counts); };
  show("setting", await timeOp(page, OPS.setting)); show("rename", await timeOp(page, OPS.rename)); await beginDelete(page); show("deleteSession", await timeOp(page, OPS.deleteSession));
  await fillWorkout(page);
  show("draftWrite", await timeOp(page, async () => { const W = window.__repforgeWorkoutDraft, d = W.current(), ex = d.exerciseOrder[0], s = d.exercises[ex].setOrder[0]; return W.dispatch("setSessionNotes", { value: "x", notes: "x" }); }));
  show("finish", await timeOp(page, FINISH)); await context.close();
});
// 4. Where the time goes.
await guard("profile", async () => { const { context, page } = await openStore(browser, server.url, 52); await profile(page, "setting-52", () => page.evaluate(OPS.setting)); await fillWorkout(page); await profile(page, "finish-52", () => page.evaluate(FINISH)); await context.close(); });
save("store-map.json", out); await browser.close(); await server.close();
