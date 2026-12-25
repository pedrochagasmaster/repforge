// Area map 1: generation (raw, worker), catalog load, onboarding steps, the result review.
import { serve, launch, throttle, profile, BASE, OUT, stats, fmt } from "./lib.mjs";
import { fresh, timed, click, show, section, onboard } from "./compute-lib.mjs";
import { writeFileSync, mkdirSync } from "node:fs"; import { join } from "node:path";
mkdirSync(OUT, { recursive: true });
const server = await serve(BASE), browser = await launch(), data = {};

await section("raw generation on the main thread", async () => {
  for (const cpu of [1, 4]) {
    const { context, page } = await fresh(browser, server.url, { cpu });
    const rows = await page.evaluate(async (cpu) => {
      const C = window.RepForgeProgramCompiler, A = window.RepForgeProgramEntryAdapter; await window.RepForgeExerciseCatalog.load(); const cat = window.RepForgeExerciseCatalog.snapshot();
      const out = [];
      for (const days of cpu === 1 ? [2, 3, 4, 5, 6] : [3, 6]) for (const minutes of cpu === 1 ? [20, 40, 60, 90] : [20, 90]) for (const env of cpu === 1 ? ["everything", "commercial_gym", "basic_gym", "limited_home", "full_home"] : ["everything", "limited_home"]) for (const exp of cpu === 1 ? ["first", "6_to_24m", "over_24m"] : ["over_24m"]) {
        const mapped = A.programRequestFromAnswers({ desiredResult: "muscle_growth", structuredExperience: exp, daysPerWeek: days, sessionMinutes: minutes, environment: { kind: env } }, cat);
        if (!mapped.ok) { out.push({ key: [days, minutes, env, exp].join("/"), ms: 0, ok: "unmapped" }); continue; }
        const t = performance.now(), r = C.generateProgram(mapped.value, cat); const ms = performance.now() - t;
        out.push({ key: [days, minutes, env, exp].join("/"), ms, ok: r.ok, code: r.ok ? "" : r.conflicts?.[0]?.code, offers: r.confirmationOffers?.length || 0, slots: r.ok ? r.value.days.flatMap((d) => d.slots || []).length : 0, bytes: r.ok ? JSON.stringify(r.value).length : 0 });
        await new Promise((y) => setTimeout(y, 0));
      }
      return out;
    }, cpu);
    data["generate" + cpu] = rows;
    const ms = rows.filter((r) => r.ms).map((r) => r.ms); console.log(`cpu ${cpu}x generateProgram ms ${fmt(ms)}; ok ${rows.filter((r) => r.ok === true).length}/${rows.length}`);
    console.log("slowest", [...rows].sort((a, b) => b.ms - a.ms).slice(0, 8).map((r) => `${r.key} ${r.ms.toFixed(0)}ms ok=${r.ok}${r.code || ""} offers=${r.offers} slots=${r.slots} ${r.bytes}B`).join("\n        "));
    console.log("ops on a 5/90/commercial/over_24m program", JSON.stringify(await page.evaluate(() => {
      const C = window.RepForgeProgramCompiler, A = window.RepForgeProgramEntryAdapter, cat = window.RepForgeExerciseCatalog.snapshot();
      const m = A.programRequestFromAnswers({ desiredResult: "muscle_growth", structuredExperience: "over_24m", daysPerWeek: 5, sessionMinutes: 90, environment: { kind: "commercial_gym" } }, cat);
      const d = C.generateProgram(m.value, cat).value, slot = d.days.find((x) => x.kind === "training").slots[0];
      const time = (fn, n = 7) => { const a = []; for (let i = 0; i < n; i++) { const t = performance.now(); fn(); a.push(performance.now() - t); } a.sort((x, y) => x - y); return +a[n >> 1].toFixed(1); };
      return { bytes: JSON.stringify(d).length, clone: time(() => JSON.parse(JSON.stringify(d))), generationIdentity: time(() => C.generationIdentity(m.value, cat)), canonicalizeRequest: time(() => C.canonicalizeRequest(m.value, cat)),
        validateProgramDefinition: time(() => C.validateProgramDefinition(d, cat)), canonicalizeProgramDefinition: time(() => C.canonicalizeProgramDefinition(d)), findSubstitutions: time(() => C.findSubstitutions(d, slot.id, {}, cat)),
        estimateDaySeconds: time(() => C.estimateDaySeconds(d.days.find((x) => x.kind === "training"), undefined, cat)), programRequestFromAnswers: time(() => A.programRequestFromAnswers({ desiredResult: "muscle_growth", structuredExperience: "over_24m", daysPerWeek: 5, sessionMinutes: 90, environment: { kind: "commercial_gym" } }, cat)),
        services: time(() => A.createProductionServices({ Compiler: C, catalog: cat })) };
    })));
    await context.close();
  }
});

await section("catalog load, main thread", async () => {
  for (const cpu of [1, 4]) {
    const { context, page } = await fresh(browser, server.url, { cpu });
    console.log(`cpu ${cpu}x`, JSON.stringify(await page.evaluate(async () => {
      const out = [];
      for (let i = 0; i < 3; i++) { const mark = {}, t = (k, a) => { mark[k] = +(performance.now() - a).toFixed(1); };
        let a = performance.now(); const buf = await (await fetch("./assets/exercise-catalog.json?v=067")).arrayBuffer(); t("fetch", a);
        a = performance.now(); await crypto.subtle.digest("SHA-256", buf); t("sha", a); a = performance.now(); const s = new TextDecoder().decode(buf); t("decode", a);
        a = performance.now(); const v = JSON.parse(s); t("parse", a); a = performance.now(); window.RepForgeGenerationIdentity.prepareCatalog(v, { verifiedIdentity: window.RepForgeExercises.catalogIdentity }); t("prepare", a);
        a = performance.now(); JSON.parse(JSON.stringify(v)); t("jsonClone", a); out.push(mark); }
      return out; })));
    await context.close();
  }
});

await section("program engine worker start and requests (workers are not CPU-throttled)", async () => {
  for (let run = 0; run < 3; run++) {
    const { context, page } = await fresh(browser, server.url, {});
    console.log(JSON.stringify(await page.evaluate(async () => {
      const A = window.RepForgeProgramEntryAdapter; await window.RepForgeExerciseCatalog.load(); const cat = window.RepForgeExerciseCatalog.snapshot();
      const req = (d, m) => A.programRequestFromAnswers({ desiredResult: "muscle_growth", structuredExperience: "over_24m", daysPerWeek: d, sessionMinutes: m, environment: { kind: "commercial_gym" } }, cat).value;
      const e = window.__repforgeProgramEngine; let t = performance.now(); await e.ready(); const start = performance.now() - t, out = { start: +start.toFixed(0), requests: [] };
      for (const [d, m] of [[5, 90], [5, 90], [3, 60], [6, 90]]) { t = performance.now(); await e.generate(req(d, m)); out.requests.push(+(performance.now() - t).toFixed(0)); }
      return { ...out, ...e.stats() }; })));
    await context.close();
  }
});

for (const cpu of [1, 4]) await section(`onboarding by hand at cpu ${cpu}x`, async () => {
  const workers = [];
  const { context, page } = await fresh(browser, server.url, { cpu, init: () => { const W = window.Worker; window.__workers = []; window.Worker = class extends W { constructor(...a) { super(...a); const rec = { at: performance.now(), sent: [] }; window.__workers.push(rec); const post = this.postMessage.bind(this); this.postMessage = (m, ...r) => { rec.sent.push({ at: Math.round(performance.now()), type: m?.type, id: m?.id }); return post(m, ...r); }; this.addEventListener("message", (e) => { const s = rec.sent.find((x) => x.id === e.data?.id && !x.back); if (s) s.back = Math.round(performance.now()); }); } }; } });
  const log = []; const onStep = (name, m) => { log.push({ name, ...m }); console.log(name.padEnd(28), show(m)); };
  onStep("landing > hub", await timed(page, click("#firstRunCreate"), 'return !!document.querySelector("#onboarding.active #entryHeading")'));
  const flow = () => onboard(page, {}, onStep);
  if (cpu === 4) await profile(page, "onboarding-4x", flow, { top: 30 }); else await flow();
  data["onboarding" + cpu] = log;
  await page.waitForFunction(() => document.querySelector("#entryReview [data-review-slot]"), null, { timeout: 60000 }); await page.waitForTimeout(3000);
  console.log("workers", JSON.stringify(await page.evaluate(() => window.__workers.map((w) => ({ at: Math.round(w.at), n: w.sent.length, sent: w.sent.map((s) => `${s.type}:${s.at}->${s.back ?? "-"}`) })))));
  const edits = async () => {
    onStep("open exercise sheet", await timed(page, click("#entryReview [data-review-slot]"), 'return !!document.querySelector("#reviewSheet.is-open [data-review-sets]")'));
    for (let i = 0; i < 3; i++) { const n = await page.evaluate(() => { window.__c0 = document.querySelector("#reviewSheet [data-review-set-count]")?.textContent; return window.__c0; }); onStep(`sets ${i % 2 ? "-1" : "+1"} (${n})`, await timed(page, click(`#reviewSheet [data-review-sets="${i % 2 ? "-1" : "1"}"]`), 'return document.querySelector("#reviewSheet [data-review-set-count]")?.textContent!==window.__c0')); }
    onStep("rest preset", await timed(page, 'const b=[...document.querySelectorAll("#reviewSheet [data-review-rest]")].find(x=>x.getAttribute("aria-checked")!=="true");window.__r=b.dataset.reviewRest;b.click()', 'return document.querySelector(`#reviewSheet [data-review-rest="${window.__r}"]`)?.getAttribute("aria-checked")==="true"'));
    onStep("swap", await timed(page, 'window.__s0=document.querySelector("#entryReview [data-review-panel]")?.textContent;document.querySelector("#reviewSheet [data-review-swap]").click()', 'return document.querySelector("#entryReview [data-review-panel]")?.textContent!==window.__s0'));
  };
  try { if (cpu === 4) await profile(page, "review-edits-4x", edits, { top: 30 }); else await edits(); } catch (e) { console.log("edits failed", String(e).split("\n")[0]); }
  try { await page.evaluate(() => document.querySelector("#reviewSheet [data-review-done]")?.click()); await page.waitForTimeout(600);
    onStep("day tab 2", await timed(page, 'document.querySelectorAll("#entryReview [data-review-tab]")[1].click()', "return true"));
    const act = () => timed(page, click("#entryActivate"), 'return !!document.querySelector("#log.view.active")&&!document.querySelector("#onboarding.active")');
    onStep("activate", cpu === 4 ? (await profile(page, "activate-4x", act, { top: 25 })).value : await act());
  } catch (e) { console.log("activate failed", String(e).split("\n")[0]); }
  await context.close();
});
writeFileSync(join(OUT, "map1.json"), JSON.stringify(data, null, 1));
await browser.close(); await server.close();
