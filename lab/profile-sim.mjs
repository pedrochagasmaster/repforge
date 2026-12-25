/** Runs only the simulation's F7 phase, with a clock on every helper and Playwright action it uses. */
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { maybeStartLocalPreview } from "../tools/local-preview.mjs";
let src = readFileSync("test/simulation.mjs", "utf8"); const L = src.split("\n");
const at = (t) => { const i = L.findIndex((l) => l.includes(t)); if (i < 0) throw new Error(`no ${t}`); return i; };
const first = at('beginPhase(`Phase 1: Historical'), f7 = at('beginPhase("Phase: F7 load validation")'), after = at('beginPhase("Phase: presentation audit'), errors = L.findIndex((l) => l.trim() === "// Console errors");
let kept = [...L.slice(0, first), ...L.slice(f7, after), ...L.slice(errors)].join("\n");
const helpers = ["seedF7History", "openF7HistoryEdit", "resetWorkoutDraft", "hideToast", "readToast", "clickSaveSet", "finishEarlyOrRefused", "fillNamed", "nav", "selectDay", "readHistoryReason", "waitForSetDone", "saveWorkout", "draftSetState", "logJson", "setLangUnit", "resetWithSeedProgram", "getState", "getExerciseMeta", "dismissSessionSummary", "selectFocusExercise", "flushDraftWork"];
for (const h of helpers) {
  if (!new RegExp(`async function ${h}\\(`).test(kept)) { console.log("not wrapped:", h); continue; }
  kept = kept.replace(new RegExp(`async function ${h}\\(`), `function ${h}(...a){return __timed(${JSON.stringify(h)},()=>${h}__orig(...a));}\nasync function ${h}__orig(`);
}
kept += `
function __timed(name, run) { const g = (globalThis.__lab ??= { stack: [], total: new Map() }); const f = { name, child: 0, t: performance.now() }; g.stack.push(f);
  return run().finally(() => { const ms = performance.now() - f.t; g.stack.splice(g.stack.lastIndexOf(f), 1); const p = g.stack.at(-1); if (p) p.child += ms; const t = g.total.get(name) || { n: 0, ms: 0, self: 0 }; t.n++; t.ms += ms; t.self += ms - f.child; g.total.set(name, t); }); }
process.on("exit", () => { const g = globalThis.__lab; if (!g) return; console.log("\\nF7 helpers (self time)"); for (const [n, t] of [...g.total].sort((a, b) => b[1].self - a[1].self)) console.log("  " + n.padEnd(24) + " n=" + String(t.n).padStart(5) + "  self " + (t.self / 1000).toFixed(1).padStart(7) + " s  total " + (t.ms / 1000).toFixed(1).padStart(7) + " s  each " + (t.ms / t.n).toFixed(0).padStart(6) + " ms"); });
`;
writeFileSync("test/lab-sim-f7.mjs", kept);
const preview = await maybeStartLocalPreview([{ lane: "state" }], { cwd: process.cwd() });
const t0 = Date.now(); const r = spawnSync(process.execPath, ["test/lab-sim-f7.mjs"], { stdio: "inherit", env: { ...process.env, ...preview.env, REPFORGE_SIM_WEEKS: "52", REPFORGE_PROFILE: "1" }, timeout: 900000 });
console.log(`F7 phase alone: ${((Date.now() - t0) / 1000).toFixed(1)} s, exit ${r.status}`); preview.cleanup();
