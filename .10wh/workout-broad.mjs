// Every main tap of a workout: ms to paint and main-thread work, by account size and CPU.
import { serve, launch, SIZES, BASE, OUT, stats } from "./lib.mjs";
import { timed, openWorkoutPage, cpu, show, START, logOne, watchdog, within } from "./workout-kit.mjs";
import { writeFileSync, readFileSync, mkdirSync } from "node:fs"; import { join } from "node:path";
let config = { sizes: ["new", "month", "year"], plan: { 1: 2, 4: 3, 8: 1 }, finish: [1, 4], budget: 540 };
try { config = { ...config, ...JSON.parse(readFileSync(new URL("./workout-config.json", import.meta.url), "utf8")) }; } catch {}
const server = await serve(BASE), browser = await launch(), rows = [], t0 = Date.now();
const K = "const k=window.__k;";
function table() {
const names = [...new Set(rows.map((r) => r.name))], cols = config.sizes.flatMap((s) => Object.keys(config.plan).map((c) => [s, +c]));
for (const metric of ["painted", "longest", "busy", "layouts"]) {
  console.log(`\n## ${metric}\n| tap | ${cols.map(([s, c]) => `${s} ${c}x`).join(" | ")} |\n| --- |${cols.map(() => " ---: |").join("")}`);
  for (const name of names) console.log(`| ${name} | ` + cols.map(([s, c]) => { const v = rows.filter((r) => r.name === name && r.size === s && r.rate === c && !r.failed).map((r) => r[metric]); if (!v.length) return "-"; const a = stats(v); return `${a.median.toFixed(0)} (${a.min.toFixed(0)}-${a.max.toFixed(0)}, n=${a.n})`; }).join(" | ") + " |");
}
}
const save = () => { mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, "broad.json"), JSON.stringify(rows, null, 1)); };
watchdog(config.budget, () => { save(); table(); });
for (const size of config.sizes) {
  const o = Date.now(), { context, page, cdp } = await openWorkoutPage(browser, server.url, SIZES[size]);
  console.log(`\n# ${size}: opened in ${((Date.now() - o) / 1000).toFixed(1)}s`);
  for (const [rateText, reps] of Object.entries(config.plan)) {
    const rate = +rateText;
    const rec = (name, m) => { if (!m) return m; rows.push({ size, rate, name, ...m }); console.log(`${size} ${rate}x ${name.padEnd(18)} ${show(m)}`); return m; };
    const ev = (fn, arg) => within(page.evaluate(fn, arg), 60000, String(fn).slice(0, 90));
    const calm = () => ev(() => window.__k.calm());
    const step = async (name, fire, ready, opts) => { try { await calm(); const m = rec(name, await timed(page, cdp, K + fire, K + ready, opts)); if (m.failed) console.log("   state", await ev(() => JSON.stringify({ modal: activeModal?.el?.id, modalState: activeModal?.state, active: workoutActive, focusIndex, recovery: draftUiRecovery?.status, body: document.body.className, card: !!window.__k.card(), button: window.__k.button()?.textContent }))); return m; } catch (e) { console.log(size, rate, name, "ERROR", String(e).split("\n")[0]); } };
    try {
      for (let rep = 0; rep < reps; rep++) {
        await cpu(cdp, 1);
        await ev(async () => { await window.__k.clear(); if (activeWorkoutDraft) { await leaveWorkout(); await clearDraft(); } TodayUi.renderToday(); });
        await cpu(cdp, rate);
        await step("start", ...START.map((s) => s.replace(K, "")));
        await ev(() => window.__k.clear());
        for (let i = 0, sets = 0; i < 9 && sets < 3; i++) { const m = await logOne(page, cdp); if (!m) break; rec(m.warmup ? "log-warmup" : "log-set", m); if (!m.warmup) sets++; if (sets === 1 && rep === 0 && !m.warmup) await ev(() => window.__k.clear()); }
        // The rest is running now: its sheet and its nudge.
        await step("rest-open", `document.querySelector("#restTab").click()`, `return document.querySelector("#restSheet").classList.contains("is-open")`);
        await step("rest-plus", `k.rest=RestDialUi.restState().leftMs;document.querySelector("#restPlus").click()`, `return RestDialUi.restState().leftMs>k.rest`);
        await ev(() => window.__k.clear());
        await step("reopen-set", `[...k.card().querySelectorAll("[data-editn]")].at(-1).click()`, `return !!focusEdit`);
        await step("cancel-reopen", `k.card().querySelector("[data-fcancel]")?.click()`, `return !focusEdit`);
        await step("add-set", `k.n=k.card().querySelectorAll(".ledger__rows>.ledgerline").length;addFocusWorkingSet(k.card().dataset.ex)`, `return k.card().querySelectorAll(".ledger__rows>.ledgerline").length>k.n`);
        await step("next-exercise", `k.at=focusIndex;document.querySelector('[data-focusgo="'+(k.at+1)+'"]').click()`, `return focusIndex===k.at+1&&k.card().dataset.ex===focusList()[focusIndex].id`);
        await step("prev-exercise", `k.at=focusIndex;document.querySelector('[data-focusgo="'+(k.at-1)+'"]').click()`, `return focusIndex===k.at-1&&k.card().dataset.ex===focusList()[focusIndex].id`);
        // Field entry on an untouched second exercise, warm-ups skipped by logging them.
        await ev(async () => { await window.__k.calm(); focusJump(focusIndex + 1); await window.__k.calm(); });
        for (let i = 0; i < 6; i++) { const w = await ev(() => !!window.__k.button()?.dataset.wuLog); if (!w) break; const m = await logOne(page, cdp); if (!m) break; rec("log-warmup", m); }
        for (let i = 0; i < 2; i++) await step("type-digit", `const f=k.card().querySelector(".shelf__field"),el=f.querySelector("input.shelf__input");k.f=f.dataset.metric;k.v=String((parseFloat(el.value)||60)+1);el.value=k.v;el.dispatchEvent(new Event("input",{bubbles:true}))`, `return k.card().querySelector('.shelf__field[data-metric="'+k.f+'"] .shelf__val').textContent===k.v`);
        for (let i = 0; i < 2; i++) await step("pad-step", `const b=k.card().querySelector('.stepbtn[data-step][data-dir="1"]');k.key=b.dataset.step;k.v=liveShelfInput(k.key).value;b.click()`, `return liveShelfInput(k.key).value!==k.v`);
        await step("wheel-open", `k.card().querySelector(".shelf__field.is-sel [data-shelf-field]").click()`, `return document.querySelector("#wheelSheet").classList.contains("is-open")`);
        await step("wheel-step", `const c=document.querySelector("#wheelCol");k.v=c.getAttribute("aria-valuenow");c.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowUp",bubbles:true}))`, `return document.querySelector("#wheelCol").getAttribute("aria-valuenow")!==k.v`);
        await ev(() => window.__k.clear());
        await step("select-field", `const b=[...k.card().querySelectorAll(".shelf__field:not(.is-sel) [data-shelf-field]")][0];k.id=b.dataset.shelfField;b.click()`, `return k.card().querySelector(".shelf__field.is-sel [data-shelf-field]").dataset.shelfField===k.id`);
        await step("session-sheet", `document.querySelector("#sessionSheetBtn").click()`, `return document.querySelector("#sessionSheet").classList.contains("is-open")`);
        await ev(() => window.__k.clear());
        await step("actions-sheet", `k.card().querySelector("[data-ex-actions]").click()`, `return document.querySelector("#exActionsSheet").classList.contains("is-open")`);
        await ev(() => window.__k.clear());
        await step("why-sheet", `const b=k.card().querySelector("[data-why]");if(b)b.click();else WhyUi.openWhySheet(k.card().dataset.ex)`, `return document.querySelector("#whySheet").classList.contains("is-open")`, { cap: 8000 });
        await ev(() => window.__k.clear());
        // Swap and skip on the third exercise (nothing typed there).
        await ev(async () => { await window.__k.calm(); focusJump(focusIndex + 1); await window.__k.calm(); });
        await step("swap", `const id=k.card().dataset.ex,me=activeWorkoutDraft.exercises[id],ids=JSON.stringify(me.programmed.metricIds);const pick=pickableExercises().find(e=>e.id!==me.libraryId&&!prog.toJSON().some(p=>p.libraryId===e.id)&&JSON.stringify((rawMetricDefinitions(e.id)||[]).map(x=>x.id))===ids);k.name=document.querySelector(".wo-head__name").textContent;applyCustomSub(id,libraryName(pick),pick.id,{substitutionSource:"library"})`, `return document.querySelector(".wo-head__name").textContent!==k.name`);
        await step("skip", `k.ex=k.card().dataset.ex;WorkoutSession.dispatch("skipExercise",{exerciseInstanceId:k.ex}).then(()=>renderWorkout())`, `return k.card().dataset.ex!==k.ex`);
        if (rep === reps - 1 && config.finish.includes(rate)) {
          await ev(async () => { await window.__k.calm(); await window.__k.clear(); openSessionSheet(); document.querySelector("#sessionEarlyFinish").click(); await window.__k.calm(); });
          await step("finish", `document.querySelector("#sessionEarlyConfirm").click()`, `return sessionSummaryCurrent!==null&&modalShown(document.querySelector("#sessionSummary"))`, { cap: 170000 });
          await step("close-summary", `closeSessionSummary()`, `return !workoutActive&&!document.querySelector("#todayDash").classList.contains("hidden")&&!activeModal`, { cap: 90000 });
        }
      }
    } catch (e) { console.log(size, rate, "ABORTED", String(e).split("\n").slice(0, 2).join(" | ")); }
    save();
    console.log(`  elapsed ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }
  await context.close();
}
table();
save(); await browser.close(); await server.close();
