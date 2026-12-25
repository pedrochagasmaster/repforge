// Proof: program editor edit cost, and result-review edits and activation. Base and patched pages are open side by side and take turns.
import { serve, launch, throttle, profile, openSeeded, fmt, BASE, OUT, SIZES } from "./lib.mjs";
import { fresh, timed, click, show, section, onboard } from "./compute-lib.mjs";
import { patched, EDITOR_COMPARE, EDITOR_CLONES, REVIEW } from "./compute-patch.mjs";
import { writeFileSync, mkdirSync } from "node:fs"; import { join } from "node:path";
mkdirSync(OUT, { recursive: true });
const started = Date.now(), dirs = { base: BASE, compare: patched("compare", EDITOR_COMPARE), clones: patched("clones", [...EDITOR_COMPARE, ...EDITOR_CLONES]), review: patched("review", REVIEW) };
const servers = Object.fromEntries(await Promise.all(Object.entries(dirs).map(async ([k, d]) => [k, await serve(d)])));
const browser = await launch(), all = {};
const add = (group, metric, variant, m) => { ((all[group] ??= {})[metric] ??= {})[variant] ??= []; all[group][metric][variant].push(m); };
const table = (group, variants) => { console.log(`\n### ${group}\n| step | ${variants.join(" | ")} |`); for (const [metric, by] of Object.entries(all[group] || {})) console.log(`| ${metric} | ${variants.map((v) => by[v] ? `${fmt(by[v].map((m) => m.ms))} busy ${fmt(by[v].map((m) => m.busyMs))}` : "-").join(" | ")} |`); };
const idle = 'const e=document.querySelector("#programEditor [data-role=editor][data-layout=review]");return !!e&&e.getAttribute("aria-busy")!=="true"';
const install = (page, days, minutes) => page.evaluate(async ({ days, minutes }) => { await window.RepForgeExerciseCatalog.load(); const cat = window.RepForgeExerciseCatalog.snapshot(); const m = window.RepForgeProgramEntryAdapter.programRequestFromAnswers({ desiredResult: "muscle_growth", structuredExperience: "over_24m", daysPerWeek: days, sessionMinutes: minutes, environment: { kind: "commercial_gym" } }, cat);
  const d = window.RepForgeProgramCompiler.generateProgram(m.value, cat).value; await window.__repforgeFinalizeProgramSetup({ programDefinition: d, name: "Generated", answers: {}, destination: "log", origin: "first-run", draftConfirmed: true, telemetryRoute: "recommend", entrySource: { route: "recommend", fingerprint: "bench" } }); await window.__repforgeStorage.flush(); window.closeFirstRun?.(); window.closeTour?.(); return JSON.stringify(d).length; }, { days, minutes });
const stepValue = "#reviewSheet [data-role=sets-step-value]";

for (const [days, minutes, cpu, taps] of [[5, 90, 4, 7], [3, 60, 4, 7], [4, 60, 8, 3]]) await section(`editor, generated ${days} days / ${minutes} min, cpu ${cpu}x`, async () => {
  const group = `editor ${days}d/${minutes} at ${cpu}x`, names = ["base", "compare", "clones"], pages = {};
  for (const v of names) { const { context, page } = await openSeeded(browser, servers[v].url, 0); const size = await install(page, days, minutes); if (v === "base") console.log("definition JSON", size); await throttle(page, { cpu }); pages[v] = { context, page };
    page.on("pageerror", (e) => console.log("PAGEERROR", v, String(e).slice(0, 200))); }
  const each = async (metric, fn) => { for (const v of names) add(group, metric, v, await fn(pages[v].page)); };
  await each("program tab", (p) => timed(p, click('nav button[data-view="program"]'), 'return !!document.querySelector("#program.view.active")'));
  await each("open editor", (p) => timed(p, click("#programEditToggle"), idle));
  await each("open exercise sheet", (p) => timed(p, click('#programEditor [data-role="exercise-row"]'), `return !!document.querySelector("#reviewSheet.is-open [data-role=sets-step-value]")`));
  for (let i = 0; i < taps; i++) await each("sets step", (p) => timed(p, `window.__v=document.querySelector("${stepValue}").textContent;` + click(`#reviewSheet [data-role="sets-step"][data-delta="${i % 2 ? -1 : 1}"]`), `return document.querySelector("${stepValue}")?.textContent!==window.__v`));
  // Same stored draft and same document in every variant.
  const drafts = {}; for (const v of names) drafts[v] = await pages[v].page.evaluate(() => { const d = JSON.parse(sessionStorage.getItem("repforge_installed_editor_draft_v1")); const ids = new Map(); return { n: d?.edits.length, kinds: d?.edits.map((e) => e.kind).join(","), len: JSON.stringify(d?.document).length }; });
  console.log("drafts", JSON.stringify(drafts));
  try { await each("remove exercise", (p) => timed(p, 'window.__n=document.querySelectorAll("#programEditor [data-role=exercise-row]").length;' + click('#reviewSheet [data-role="remove-exercise"]'), `if(document.querySelectorAll("#programEditor [data-role=exercise-row]").length>=window.__n)return false;${idle}`, { timeout: 20000 })); } catch (e) { console.log("remove failed", String(e).split("\n")[0]); }
  try { await each("undo", (p) => timed(p, 'window.__n=document.querySelectorAll("#programEditor [data-role=exercise-row]").length;' + click('[data-role="toast-undo"], #programEditor [data-role="undo"]'), `if(document.querySelectorAll("#programEditor [data-role=exercise-row]").length<=window.__n)return false;${idle}`, { timeout: 20000 })); } catch (e) { console.log("undo failed", String(e).split("\n")[0]); }
  await each("Done", (p) => timed(p, click("#programEditDone"), 'return document.querySelector("#programEditorWrap")?.classList.contains("is-hidden")'));
  console.log("saved sets", JSON.stringify(Object.fromEntries(await Promise.all(names.map(async (v) => [v, await pages[v].page.evaluate(() => { const s = window.__repforgeWorkoutDraft.state(); return [s.program.length, s.program.reduce((a, r) => a + r.sets, 0)]; })])))));
  table(group, names); for (const v of names) await pages[v].context.close();
});

for (let run = 0; run < 3; run++) await section(`result review, run ${run + 1}`, async () => {
  const cpu = 4, group = "result review 5d/90 at 4x", names = run % 2 ? ["review", "base"] : ["base", "review"], pages = {};
  for (const v of names) { const { context, page } = await fresh(browser, servers[v].url, {}); pages[v] = { context, page }; await page.evaluate(() => document.querySelector("#firstRunCreate").click()); await page.waitForSelector("#onboarding.active #entryHeading"); await onboard(page, {}); await page.waitForTimeout(2500); await throttle(page, { cpu }); }
  const each = async (metric, fn) => { for (const v of names) add(group, metric, v, await fn(pages[v].page)); };
  await each("open exercise sheet", (p) => timed(p, click("#entryReview [data-review-slot]"), 'return !!document.querySelector("#reviewSheet.is-open [data-review-sets]")'));
  for (let i = 0; i < 4; i++) await each("sets step", (p) => timed(p, 'window.__c0=document.querySelector("#reviewSheet [data-review-set-count]").textContent;' + click(`#reviewSheet [data-review-sets="${i % 2 ? -1 : 1}"]`), 'return document.querySelector("#reviewSheet [data-review-set-count]")?.textContent!==window.__c0'));
  for (const v of names) { const p = pages[v].page; await p.evaluate(() => document.querySelector("#reviewSheet [data-review-done]")?.click()); await p.waitForTimeout(600); }
  await each("Use this program", (p) => timed(p, click("#entryActivate"), 'return !!document.querySelector("#log.view.active")&&!document.querySelector("#onboarding.active")'));
  if (run === 2) table(group, ["base", "review"]);
  for (const v of names) await pages[v].context.close();
});
writeFileSync(join(OUT, "editor.json"), JSON.stringify(all, null, 1)); console.log("total s", Math.round((Date.now() - started) / 1000));
await browser.close(); for (const s of Object.values(servers)) await s.close();
