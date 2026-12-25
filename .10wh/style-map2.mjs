import { serve, launch, openSeeded, booted, throttle, SIZES, BASE, OUT, fmt } from "./lib.mjs";
import { traced, analyse, row } from "./style-lib.mjs";
import { writeFileSync } from "node:fs"; import { join } from "node:path";
const server = await serve(BASE), browser = await launch(), rows = [], started = Date.now();
const MOBILE = { reducedMotion: "no-preference", isMobile: true, hasTouch: true };
export const GUIDES = Object.fromEntries(Object.entries({ entry: 2, "first-set": 1, "focus-utilities": 1, progress: 2, "block-transition": 2, backup: 1, install: 1, privacy: 1 }).map(([id, version]) => [id, { version, status: "dismissed", lastTransitionAt: 1 }]));
async function session(size, cpu, detail) {
  const tag = `${size}@${cpu}x`, { context, page } = await openSeeded(browser, server.url, SIZES[size], { contextOptions: MOBILE });
  await page.evaluate((g) => localStorage.setItem("repforge_ui_v1", JSON.stringify({ tourDone: true, guideState: g })), GUIDES);
  page.on("pageerror", (e) => console.log("PAGEERROR", String(e).slice(0, 200)));
  const cdp = await throttle(page, { cpu }), wait = (fn, arg, timeout = 9000) => page.waitForFunction(fn, arg, { timeout, polling: "raf" });
  const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts }), sleep = (ms) => page.waitForTimeout(ms);
  const at = (selector) => page.evaluate((s) => { const el = [...document.querySelectorAll(s)].find((x) => x.getClientRects().length); if (!el) throw new Error(`not visible: ${s}`); let r = el.getBoundingClientRect(); if (!el.closest("nav,.sheet,#workout") && (r.top < 60 || r.bottom > innerHeight - 100)) { el.scrollIntoView({ block: "center", behavior: "instant" }); r = el.getBoundingClientRect(); } return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, selector);
  const act = async (name, prep, work, opts = {}) => {
    try {
      const go = await prep?.(), t = await traced(browser, page, () => work(go), { frames: opts.frames !== false, settle: opts.settle ?? 450 }), r = analyse(t.buffer); delete t.buffer;
      rows.push({ tag, size, cpu, name, ...t, ...r });
      console.log(`${tag} ${name}: ${row(r)} | gap ${t.maxGap?.toFixed(0)} drop ${t.dropped}/${t.frames} loaf ${t.loaf}x max ${t.loafMax?.toFixed(0)}`);
      if (detail) { for (const f of r.forcedBy.slice(0, 7)) if (f.ms > 2) console.log(`      forced ${f.ms.toFixed(1)}ms/${f.n}x/${f.els}el ${f.at}`); for (const s of r.seq.slice(0, name === "boot" ? 30 : 9)) console.log(`      recalc ${s}`); for (const b of r.bigLayouts.slice(0, 3)) if (b.ms > 3) console.log(`      layout ${b.ms.toFixed(1)}ms ${b.dirty}/${b.total} forced=${b.forced} ${b.at}`); }
      return true;
    } catch (e) { console.log(`${tag} ${name} FAILED ${String(e).split("\n")[0]}`); return false; }
  };
  const tapAct = (name, selector, until, arg, opts = {}) => act(name, () => at(selector), async (p) => { await touch("touchStart", [p]); await sleep(35); await touch("touchEnd", []); if (!(await wait(until, arg, 5000).then(() => true, () => false))) { console.log(`   (${name}: tap did nothing, clicking; top element ${await page.evaluate((p) => { const e = document.elementFromPoint(p.x, p.y); return e?.id || e?.className; }, p)})`); await page.evaluate((s) => [...document.querySelectorAll(s)].find((x) => x.getClientRects().length).click(), selector); await wait(until, arg); } }, opts);
  const scroll = (name) => act(name, async () => { await page.evaluate(() => window.scrollTo(0, 0)); await sleep(150); }, async () => { for (const dir of [-1, 1]) { const y0 = dir < 0 ? 700 : 200; await touch("touchStart", [{ x: 6, y: y0 }]); for (let i = 1; i <= 24; i++) { await touch("touchMove", [{ x: 6, y: y0 + dir * 20 * i }]); await sleep(8); } await touch("touchEnd", []); await sleep(250); } });
  const esc = (name, gone) => act(name, null, async () => { await page.keyboard.press("Escape"); await wait((s) => document.querySelector(s).hidden && !document.body.classList.contains("is-sheet-open"), gone); });
  const js = (name, fn, until, arg) => act(name, null, async () => { await page.evaluate(fn); if (until) await wait(until, arg); });
  const on = (id) => document.querySelector(`#${id}.view.active`) && !document.body.classList.contains("is-pushing");
  try {
    await act("boot", () => page.goto("about:blank"), async () => { await page.goto(server.url, { waitUntil: "commit", timeout: 120000 }); await booted(page); }, { frames: false });
    await page.evaluate(() => { window.closeFirstRun?.(); window.closeTour?.(); }); await sleep(700);
    for (const [v, id] of [["stats", "stats"], ["history", "history"], ["program", "program"], ["log", "log"]]) { await tapAct(`tab-${id}`, `nav button[data-view="${v}"]`, on, id); if (detail) console.log(`   nodes: ${await page.evaluate(() => `${document.querySelectorAll("*").length} total, ${[...document.querySelectorAll("*")].filter((e) => e.getClientRects().length).length} rendered, scrollHeight ${document.documentElement.scrollHeight}`)}`); await scroll(`scroll-${id}`); }
    await page.evaluate(() => scrollTo(0, 0));
    await tapAct("push-settings", "#openSettings", on, "settings"); await scroll("scroll-settings");
    await js("theme-dark", () => { window.__repforgeUi.setTheme("dark"); }); await js("theme-light", () => { window.__repforgeUi.setTheme("light"); });
    await page.evaluate(() => scrollTo(0, 0));
    await tapAct("pop-settings", "#settingsBack", on, "log");
    if (size !== "new") { await page.evaluate(() => document.querySelector('nav button[data-view="history"]').click()); await sleep(600); await page.evaluate(() => scrollTo(0, 0)); await tapAct("push-session", "#history [data-session]", () => document.querySelector("#history").classList.contains("is-session-page") && !document.body.classList.contains("is-pushing")); await js("pop-session", () => document.querySelector("#history [data-history-back]").click(), () => !document.querySelector("#history").classList.contains("is-session-page") && !document.body.classList.contains("is-pushing")); await page.evaluate(() => document.querySelector('nav button[data-view="log"]').click()); await sleep(600); await page.evaluate(() => scrollTo(0, 0)); }
    await js("text-200", () => { document.documentElement.style.fontSize = "200%"; }); await js("text-100", () => { document.documentElement.style.fontSize = ""; });
    await js("sheet-open", () => window.openPrivacySheet(), () => document.querySelector("#privacySheet.is-open"));
    await act("sheet-drag", async () => { await sleep(300); return at("#privacySheet .sheet__head, #privacySheet .sheetband"); }, async (p) => { await touch("touchStart", [p]); for (let i = 1; i <= 30; i++) { await touch("touchMove", [{ x: p.x, y: p.y - 4 * Math.min(i, 24) }]); await sleep(8); } await sleep(120); await touch("touchEnd", []); });
    await esc("sheet-close", "#privacySheet");
    await tapAct("enter-workout", "#startWorkout", () => document.querySelector("#workout.is-focus .exercise.is-current .saveset") && !document.body.classList.contains("is-pushing"), null, { settle: 900 });
    if (detail) console.log(`   nodes: ${await page.evaluate(() => `${document.querySelectorAll("*").length} total, ${[...document.querySelectorAll("*")].filter((e) => e.getClientRects().length).length} rendered; dialog ${document.querySelector("dialog[open]")?.id}`)}`);
    for (const i of [1, 2]) await act(`swipe-${i}`, () => page.evaluate(() => window.__repforgeFocus.at()), async (was) => { await touch("touchStart", [{ x: 330, y: 260 }]); for (let k = 1; k <= 14; k++) { await touch("touchMove", [{ x: 330 - 18 * k, y: 260 + k }]); await sleep(8); } await touch("touchEnd", []); await wait((w) => window.__repforgeFocus.at() !== w, was); }, { settle: 700 });
    await tapAct("wheel-open", "#workout .exercise.is-current .shelf__fieldbtn", () => document.querySelector("#wheelSheet.is-open"), null, { settle: 600 });
    await act("wheel-spin", null, async () => { const p = await at("#wheelCol"); await touch("touchStart", [p]); for (let i = 1; i <= 25; i++) { await touch("touchMove", [{ x: p.x, y: p.y - 5 * i }]); await sleep(8); } await touch("touchEnd", []); }, { settle: 900 });
    await esc("wheel-close", "#wheelSheet");
    await act("pad-tap", () => at("#workout .exercise.is-current .shelf__pad"), async (p) => { await touch("touchStart", [p]); await sleep(35); await touch("touchEnd", []); await sleep(200); });
    await act("log-set", async () => { await page.evaluate(() => { const card = document.querySelector("#workout .exercise.is-current"); card.querySelectorAll("input").forEach((el) => { if (el.value || !el.dataset.metricId) return; el.value = el.dataset.metricId === "2555c6f170d8805cafa6d16d3fdddbaa" ? "60" : "8"; el.dispatchEvent(new Event("input", { bubbles: true })); }); const b = card.querySelector(".saveset"); window.__sig = JSON.stringify([b.dataset, b.textContent]); }); await sleep(500); return at("#workout .exercise.is-current .saveset"); }, async (p) => { await touch("touchStart", [p]); await sleep(35); await touch("touchEnd", []); await wait(() => { const b = document.querySelector("#workout .exercise.is-current .saveset"); return !b || JSON.stringify([b.dataset, b.textContent]) !== window.__sig; }); }, { settle: 900 });
    await act("idle-resting-3s", null, () => sleep(3000), { frames: false, settle: 0 });
    await tapAct("rest-open", "#restTab, #workoutRestBtn", () => document.querySelector("#restSheet.is-open"), null, { settle: 600 });
    await esc("rest-close", "#restSheet");
    await js("leave-workout", () => { window.__repforgeLeaveWorkout(); }, () => !document.body.classList.contains("is-workout") && !document.body.classList.contains("is-pushing"));
    await page.evaluate(() => document.querySelector('nav button[data-view="history"]').click()); await sleep(500); await page.evaluate(() => document.querySelector("#historySearchBtn")?.click()); await sleep(400);
    await act("type-history-search", () => page.evaluate(() => { const e = [...document.querySelectorAll("#history input")].find((x) => x.getClientRects().length); if (!e) throw new Error("no visible input: " + [...document.querySelectorAll("#history input")].map((x) => x.id)); e.focus(); }), async () => { for (const c of "bench") { await page.keyboard.press(c); await sleep(80); } });
  } catch (e) { console.log(tag, "SESSION FAILED", String(e).split("\n").slice(0, 2).join(" | ")); } finally { await context.close(); }
  console.log(`-- ${tag} done at ${((Date.now() - started) / 1000).toFixed(0)}s`);
}
let n = 0; for (const [size, cpu] of [["month", 4], ["new", 4], ["month", 1], ["month", 8], ["month", 4], ["new", 1]]) { if (Date.now() - started > 390000) break; await session(size, cpu, n++ < 2); }
const names = [...new Set(rows.map((r) => r.name))], tags = [...new Set(rows.map((r) => r.tag))];
console.log(`\n| action (recalc+layout ms / script ms / longest frame gap ms) | ${tags.join(" | ")} |`);
for (const name of names) console.log(`| ${name} | ` + tags.map((t) => { const x = rows.filter((r) => r.tag === t && r.name === name); if (!x.length) return "-"; const m = (f) => x.map(f).sort((a, b) => a - b)[Math.floor(x.length / 2)].toFixed(0); return `${m((r) => r.recalc.ms + r.layout.ms)} / ${m((r) => (r.self.FunctionCall || 0) + (r.self.EvaluateScript || 0))} / ${m((r) => r.maxGap ?? r.longestTask)}`; }).join(" | ") + " |");
writeFileSync(join(OUT, "style-map2.json"), JSON.stringify(rows, null, 1));
await browser.close(); await server.close();
