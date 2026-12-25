// Area map 2: program import and matching, backup export/import, CSV, share link/card, language and units, the installed editor.
import { serve, launch, throttle, profile, openSeeded, booted, BASE, OUT, SIZES } from "./lib.mjs";
import { fresh, timed, click, show, section, onboard } from "./compute-lib.mjs";
import { writeFileSync, mkdirSync, statSync } from "node:fs"; import { join } from "node:path";
mkdirSync(OUT, { recursive: true });
const server = await serve(BASE), browser = await launch(), rec = [], data = {};
const log = (size, cpu, name, m) => { rec.push({ size, cpu, name, ...m }); console.log(`${size} ${cpu}x ${name}`.padEnd(48), show(m)); };
// A program text in the app's own export grammar: a third exact names, a third gym variants, a third unknown names.
const text = (lines) => `const lib=window.RepForgeExercises.library.filter(e=>e.name);const pt=["Supino reto na máquina articulada","Remada baixa pegada neutra","Desenvolvimento sentado com halteres pesado","Puxada aberta na polia alta","Agachamento no smith pés à frente","Rosca inversa na barra w","Elevação lateral inclinado","Flexão de joelho em pé na polia","Bulgarian squat with dumbbells slow","Chest supported row wide grip"];
  const weird=["Movimento da casa do treinador","Bloco final surpresa","Zercher carry medley","Trabalho de core livre"];const out=["My imported program"];
  for(let i=0;i<${lines};i++){if(i%8===0)out.push("Day "+(i/8+1)+": training");const k=i%3;out.push(((i%8)+1)+". "+(k===0?lib[(i*37)%lib.length].name:k===1?pt[(i*7)%pt.length]+(i>30?" v"+i:""):weird[(i*3)%weird.length]+" "+i)+": 3× 8 to 12")}
  const program=out.join("\\n");`;
const pickFile = (sel, build, name) => `${build};const dt=new DataTransfer();dt.items.add(new File([program],"${name}",{type:"text/plain"}));const el=document.querySelector("${sel}");el.files=dt.files;el.dispatchEvent(new Event("change",{bubbles:true}))`;

for (const cpu of [4, 8]) await section(`onboarding by hand at cpu ${cpu}x`, async () => {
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

for (const [cpu, lines] of [[1, 24], [4, 24], [4, 60], [4, 200]]) await section(`import ${lines} lines, cpu ${cpu}x`, async () => {
  const { context, page } = await openSeeded(browser, server.url, 0); await throttle(page, { cpu });
  console.log("matcher per line, ms", JSON.stringify(await page.evaluate(() => { const out = []; for (const n of ["Supino reto na máquina articulada", "Remada baixa pegada neutra", "Zercher carry medley", "Bench Press", "Lat pulldown"]) { const t = performance.now(); const r = window.__repforgeMatchCandidates(n); out.push([n, +(performance.now() - t).toFixed(1), r.status]); } return out; })));
  await page.reload({ waitUntil: "load" }); await booted(page); await page.evaluate(() => { window.closeFirstRun?.(); window.closeTour?.(); });
  const act = () => timed(page, pickFile("#importProgram", text(lines), "p.txt"), 'return !!document.querySelector("#importReview.active #importRows > *")');
  log("new", cpu, `pick file ${lines} lines`, lines === 60 ? (await profile(page, "import-60-4x", act, { top: 20 })).value : await act());
  console.log("rows", JSON.stringify(await page.evaluate(() => { const d = window.__repforgeImportDraft(); return d && { ...d.counts, by: d.rows.reduce((a, r) => (a[r.status] = (a[r.status] || 0) + 1, a), {}) }; })));
  log("new", cpu, `decide one row of ${lines}`, await timed(page, 'window.__n=document.querySelector("#importCounts").dataset.review;document.querySelector("#importRows .improw.is-open [data-imp-act], #importRows [data-imp-act]").click()', "return true"));
  const useAll = await page.evaluate(() => !!document.querySelector("#importUseAll")); if (useAll) log("new", cpu, `use all of ${lines}`, await timed(page, click("#importUseAll"), "return true"));
  await context.close();
});

for (const [size, cpu] of [["year", 4], ["five", 1]]) await section(`backup, csv, settings: ${size} at ${cpu}x`, async () => {
  const { context, page, fits } = await openSeeded(browser, server.url, SIZES[size], { contextOptions: { acceptDownloads: true } });
  console.log("log rows", await page.evaluate(() => window.__repforgeWorkoutDraft.state().log.length), "fits localStorage", fits);
  await throttle(page, { cpu });
  await page.evaluate(() => window.__repforgeShowSettings()); await page.waitForTimeout(500);
  const dl = page.waitForEvent("download", { timeout: 60000 }); dl.catch(() => {});
  const ex = () => timed(page, click("#exportJson"), "return true", { timeout: 120000 });
  log(size, cpu, "export backup JSON", size === "five" ? (await profile(page, "export-five", ex, { top: 14 })).value : await ex());
  const path = await (await dl).path(); const bytes = statSync(path).size; console.log("backup file bytes", bytes, `${(bytes / 1048576).toFixed(1)} MiB; app limit 16 MiB / 2,000,000 nodes`);
  log(size, cpu, "export CSV", await timed(page, click("#exportCsv"), "return true", { timeout: 120000 }));
  if (size !== "ten") { log(size, cpu, "language to pt", await timed(page, 'const s=document.querySelector("#lang");s.value="pt";s.onchange()', 'return document.documentElement.lang==="pt-BR"', { timeout: 120000 }));
    log(size, cpu, "unit to lb", await timed(page, 'const s=document.querySelector("#unit");s.value="lb";s.onchange()', 'return window.__repforgeWorkoutDraft.state().settings.unit==="lb"', { timeout: 120000 })); }
  await context.close();
  const b = await fresh(browser, server.url, { cpu }); await b.page.evaluate(() => { window.closeFirstRun?.(); window.closeTour?.(); });
  await b.page.evaluate(() => { const i = document.createElement("input"); i.type = "file"; i.id = "probeFile"; document.body.append(i); }); await b.page.setInputFiles("#probeFile", path);
  const m = () => timed(b.page, 'const f=document.querySelector("#probeFile").files[0];const dt=new DataTransfer();dt.items.add(f);const el=document.querySelector("#importJson");el.files=dt.files;el.dispatchEvent(new Event("change",{bubbles:true}))', 'return document.querySelector("#importChoice").open||!!document.querySelector("#toast:not(.hidden)")?.textContent.trim()', { timeout: 120000 });
  log(size, cpu, "pick the backup on a new phone", await m());
  console.log("RESTORE OUTCOME", JSON.stringify(await b.page.evaluate(() => ({ choiceOpen: document.querySelector("#importChoice").open, body: document.querySelector("#importChoiceBody").textContent.slice(0, 200), toast: document.querySelector("#toast").textContent }))));
  if (await b.page.evaluate(() => document.querySelector("#importChoice").open)) { const act = () => timed(b.page, click("#importReplace"), 'return !document.querySelector("#importChoice").open', { timeout: 200000 }); log(size, cpu, "Replace all", size === "year" ? (await profile(b.page, "restore-year-4x", act, { top: 18 })).value : await act());
    console.log("restored rows", await b.page.evaluate(() => window.__repforgeWorkoutDraft.state().log.length)); }
  await b.context.close();
});

await section("ten-year and year-by-year backup files on a new phone", async () => {
  const { buildState } = await import("./lib.mjs"); const { context, page } = await fresh(browser, server.url, {}); await page.evaluate(() => { window.closeFirstRun?.(); window.closeTour?.(); const i = document.createElement("input"); i.type = "file"; i.id = "probeFile"; document.body.append(i); });
  const live = await page.evaluate(() => JSON.parse(localStorage.getItem("repforge_v1") || "{}"));
  for (const sessions of [600, 700, 780, 1560]) { const file = join(OUT, `b.json`), body = JSON.stringify({ ...live, ...buildState(sessions) }); writeFileSync(file, body); await page.setInputFiles("#probeFile", file);
    const m = await timed(page, 'document.querySelector("#toast").textContent="";const dt=new DataTransfer();dt.items.add(document.querySelector("#probeFile").files[0]);const el=document.querySelector("#importJson");el.files=dt.files;el.dispatchEvent(new Event("change",{bubbles:true}))', 'return document.querySelector("#importChoice").open||!!document.querySelector("#toast").textContent.trim()', { timeout: 120000 });
    console.log(`${sessions} sessions, ${(body.length / 1048576).toFixed(1)} MiB:`, JSON.stringify(await page.evaluate(() => ({ choiceOpen: document.querySelector("#importChoice").open, toast: document.querySelector("#toast").textContent }))), show(m));
    await page.evaluate(() => document.querySelector("#importCancel").click()); await page.waitForTimeout(500); }
  const { rmSync } = await import("node:fs"); rmSync(join(OUT, "b.json")); await context.close();
});

await section("generated program: editor and share link at 4x", async () => {
  const { context, page } = await openSeeded(browser, server.url, 0, { state: {} });
  const ok = await page.evaluate(async () => { const cat = (await window.RepForgeExerciseCatalog.load(), window.RepForgeExerciseCatalog.snapshot()); const m = window.RepForgeProgramEntryAdapter.programRequestFromAnswers({ desiredResult: "muscle_growth", structuredExperience: "over_24m", daysPerWeek: 5, sessionMinutes: 90, environment: { kind: "commercial_gym" } }, cat);
    const d = window.RepForgeProgramCompiler.generateProgram(m.value, cat).value; const r = await window.__repforgeFinalizeProgramSetup({ programDefinition: d, name: "Generated", answers: {}, destination: "log", origin: "first-run", draftConfirmed: true, telemetryRoute: "recommend", entrySource: { route: "recommend", fingerprint: "bench" } }); await window.__repforgeStorage.flush(); return { ok: !!(r?.localOk || r?.idbOk), state: JSON.stringify(window.__repforgeWorkoutDraft.state()).length, def: JSON.stringify(d).length }; });
  console.log("activated", JSON.stringify(ok)); await page.evaluate(() => { window.closeFirstRun?.(); window.closeTour?.(); }); await throttle(page, { cpu: 4 });
  log("gen", 4, "program tab", await timed(page, click('nav button[data-view="program"]'), 'return !!document.querySelector("#program.view.active")'));
  const idle = 'const e=document.querySelector("#programEditor [data-role=editor][data-layout=review]");return !!e&&e.getAttribute("aria-busy")!=="true"';
  const steps = async () => {
    log("gen", 4, "open editor", await timed(page, click("#programEditToggle"), idle));
    log("gen", 4, "open exercise sheet", await timed(page, click('#programEditor [data-role="exercise-row"]'), 'return !!document.querySelector("#reviewSheet.is-open [data-role=sets-step-value]")'));
    for (const d of [1, -1, 1]) log("gen", 4, `sets ${d}`, await timed(page, 'window.__v=document.querySelector("#reviewSheet [data-role=sets-step-value]").textContent;' + click(`#reviewSheet [data-role="sets-step"][data-delta="${d}"]`), 'return document.querySelector("#reviewSheet [data-role=sets-step-value]")?.textContent!==window.__v'));
    log("gen", 4, "close sheet", await timed(page, click('#reviewSheet [data-role="sheet-done"]'), 'return document.querySelector("#reviewSheet").hidden'));
    log("gen", 4, "day tab 2", await timed(page, 'document.querySelectorAll("#programEditor [data-role=day-tab]")[1].click()', 'return document.querySelectorAll("#programEditor [data-role=day-tab]")[1].getAttribute("aria-selected")==="true"'));
    log("gen", 4, "Done", await timed(page, click("#programEditDone"), 'return document.querySelector("#programEditorWrap")?.classList.contains("is-hidden")'));
  };
  await profile(page, "editor-gen-4x", steps, { top: 25 });
  const share = () => timed(page, click("#shareProgramSetup"), 'const l=document.querySelector("#shareSetupLink");return !!l&&(!!l.textContent||!document.querySelector("#shareSetupStatus").classList.contains("hidden"))');
  log("gen", 4, "share setup link", (await profile(page, "share-link-4x", share, { top: 14 })).value);
  console.log("share", JSON.stringify(await page.evaluate(() => ({ link: document.querySelector("#shareSetupLink").textContent.length, status: document.querySelector("#shareSetupStatus").textContent.slice(0, 120) }))));
  await context.close();
});

for (const size of ["month", "year"]) await section(`${size} account at 4x: editor Done, share card`, async () => {
  const { context, page } = await openSeeded(browser, server.url, SIZES[size]); await throttle(page, { cpu: 4 });
  await page.evaluate(() => document.querySelector('nav button[data-view="history"]').click()); await page.waitForSelector("#history.view.active .hist-row.session"); await page.waitForTimeout(500);
  log(size, 4, "open a session page", await timed(page, 'const r=document.querySelector("#history .hist-row.session");(r.querySelector("button")||r).click()', 'return !!document.querySelector("[data-history-share]")'));
  log(size, 4, "open share card sheet", (await profile(page, `share-card-${size}`, () => timed(page, click("[data-history-share]"), 'const s=document.querySelector("#shareCardSave");return !!document.querySelector("#shareRail canvas")&&!s.disabled'), { top: 14 })).value);
  console.log("cards", await page.evaluate(() => [...document.querySelectorAll("#shareRail canvas")].map((c) => `${c.width}x${c.height}`).join(" ")));
  await context.close();
});
writeFileSync(join(OUT, "map2.json"), JSON.stringify(rec, null, 1));
await browser.close(); await server.close();
