// History and every Progress page on year / five / ten-year accounts. A realistic block: started 20 days ago, older rows in older blocks.
// Track A's boot work (the Today and Progress profile) is stubbed in every variant, so a five-year account can boot at all.
import { serve, launch, openSeeded, throttle, profile, buildState, seedProgramMeta, SIZES } from "./lib.mjs";
import { patched, trace, install, table, HAS_FIX } from "./lists-lib.mjs";
const BOOT = [["app.js", "renderTodayProfile:ProfileUi.renderTodayProfile,", "renderTodayProfile:()=>{},"], ["app.js", "renderOverviewProfileLink();ProfileUi.renderOverviewProfile();", "renderOverviewProfileLink();"]];
const variants = { base: patched("base", BOOT), has: patched("has", [...BOOT, ...HAS_FIX]) };
const names = Object.keys(variants), servers = {}; for (const n of names) servers[n] = await serve(variants[n]);
const browser = await launch(), rows = [], ymd = (d) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
const act = (page, ...a) => page.evaluate((a) => window.__act(...a), a);
const click = (s) => `document.querySelector(${JSON.stringify(s)}).click()`;
function account(sessions) {
  const { log } = buildState(sessions), started = ymd(20), programMeta = seedProgramMeta({ started, blockId: "block-now" });
  for (const row of log) row.blockId = row.date >= started ? "block-now" : `block-${Math.floor((Date.parse(started) - Date.parse(row.date)) / 864e5 / 49)}`;
  return { log, programMeta };
}
const LIST = 'return document.querySelector("#history").classList.contains("active")&&!document.querySelector("#history").classList.contains("is-session-page")&&!!document.querySelector("#sessions .hist-row")';
const PAGE = 'return !!document.querySelector("#history.is-session-page .histpage__totals")', STATS = (id) => `return document.querySelector("#${id}").offsetParent!==null&&document.querySelector("#${id}").children.length>0`;
const CHART = 'return document.querySelector("#exercise").classList.contains("active")&&!!document.querySelector("#exDetail .exchart__svg")';

async function journey(variant, size, cpu, { deep = false, only = null } = {}) {
  const { context, page } = await openSeeded(browser, servers[variant].url, SIZES[size], { state: account(SIZES[size]) });
  const step = async (name, ...a) => { try {
    if (only && !only.test(name)) { await (typeof a[0] === "function" ? a[0]() : act(page, ...a)); return; }
    const go = () => typeof a[0] === "function" ? a[0]() : act(page, ...a); let m;
    if (deep === "profile") m = (await profile(page, `${size}-${name.replace(/\W+/g, "-")}`, go, { top: 9 })).value; else if (deep === "trace") m = (await trace(browser, page, `${size} ${name}`, go)).value; else m = await go();
    if (!deep) rows.push({ step: `${size} ${cpu}x ${name}`, variant, ...m }); else console.log(size, name, JSON.stringify(m));
  } catch (e) { console.log(variant, size, name, "FAILED", String(e).split("\n").slice(0, 2).join(" | ")); } };
  try {
    await install(page); await throttle(page, { cpu });
    await step("tap History (whole app render)", click('nav button[data-view="history"]'), LIST);
    if (deep === "trace") console.log("DOM", size, JSON.stringify(await page.evaluate(() => ({ all: window.__nodes(), list: window.__nodes("#sessions"), everySet: window.__nodes("#historyTable"), rows: document.querySelectorAll("#sessions .hist-row").length, onScreen: [...document.querySelectorAll("#sessions .hist-row")].filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }).length, height: document.documentElement.scrollHeight }))));
    await step("History render alone", "window.__repforgeHistory.render()", LIST);
    await step("scroll History 90 x 400px", () => page.evaluate(() => window.__scroll("", 400, 90)));
    await step("open a past session", click("#sessions [data-edit]"), PAGE);
    await step("edit it", click("#history [data-history-edit]"), 'return !!document.querySelector("#history .session--edit .edrow__in")');
    await step("type a load, 150ms/key", () => page.evaluate(() => window.__type("#history .edrow__in", "82.5", 150)));
    await step("discard edit", async () => { await page.evaluate(click("#history [data-edcancel]")); await page.waitForSelector("#historyDiscardDrop", { state: "visible", timeout: 5000 }); return act(page, click("#historyDiscardDrop"), PAGE); });
    await step("back to the list", click("#history [data-history-back]"), LIST);
    await step("search 'chest press' 150ms/key", async () => { await page.evaluate(() => document.querySelector("#historySearchBtn").click()); return page.evaluate(() => window.__type("#historySearch", "chest press", 150)); });
    await step("clear search", click("#historySearchClear"), LIST);
    await step("open Every set", "document.querySelector('#history details.advanced').open=true", 'return document.querySelector("#historyTable").offsetHeight>0');
    await page.evaluate(() => { document.querySelector("#history details.advanced").open = false; });
    await step("open calendar", click("#historyCalBtn"), 'return !document.querySelector("#historyCalSheet").hidden&&!!document.querySelector("#historyCalendar .cal-grid")');
    await step("calendar previous month", click("#calPrev"), 'return !!document.querySelector("#historyCalendar .cal-grid")');
    await page.evaluate(click("#historyCalClose")); await page.waitForTimeout(500);
    await step("tap Progress (whole app render)", click('nav button[data-view="stats"]'), 'return document.querySelector("#stats").classList.contains("active")&&!!document.querySelector("#overviewStrength .liftrow")');
    for (const [name, page_, id] of [["Strength", "strength", "strengthDash"], ["Volume", "volume", "volumeDash"], ["Records", "prs", "prTimeline"], ["Review", "review", "reviewPanel"]]) {
      await step(`open ${name}`, `window.__repforgeStatsNav.openStatsPage(${JSON.stringify(page_)})`, STATS(id));
      if (deep === "trace") console.log("DOM", name, await page.evaluate((id) => window.__nodes("#" + id), id));
      if (page_ === "strength") await step("Strength: all history", click('#strengthScopeSeg [data-scope="all-history"]'), STATS(id));
      if (page_ === "volume") await step("Volume: other period", 'document.querySelector("#volumeScopeSeg button:not(.active)").click()', STATS(id));
      if (page_ === "prs") { await step("Records: search 'press' 150ms/key", () => page.evaluate(() => window.__type("#prSearch", "press", 150))); await page.evaluate(() => document.querySelector("#prSearchClear").click()); await step("Records: this program", click('#prFilterSeg [data-prf="program"]'), STATS(id)); }
      await step(`${name} back to Progress`, "window.__repforgeStatsNav.closeStatsPage()", 'return document.querySelector("#overviewStrength").offsetParent!==null');
    }
    await step("open exercise chart", click("#overviewStrength button[data-ovkey]"), CHART);
    await step("chart: all history", click('#exDetail [data-scope="all-history"]'), CHART + '&&document.querySelector(\'#exDetail [data-scope="all-history"]\').getAttribute("aria-pressed")==="true"');
    if (deep === "trace") console.log("DOM chart", await page.evaluate(() => ({ nodes: window.__nodes("#exDetail"), rows: document.querySelectorAll("#exDetail .exrow").length })));
    await step("chart: scrub 40 moves", () => page.evaluate(async () => {
      const s = document.querySelector("#exDetail .exchart__plot"), r = s.getBoundingClientRect(), ev = (type, x) => s.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, clientX: x, clientY: r.top + 40, bubbles: true })), d = [], h = [];
      s.setPointerCapture = () => {}; ev("pointerdown", r.left + 60); let last = performance.now();
      for (let i = 1; i <= 40; i++) { const t = performance.now(); ev("pointermove", r.left + 60 + i * (r.width - 80) / 40); h.push(performance.now() - t); await new Promise((q) => requestAnimationFrame(q)); const n = performance.now(); d.push(n - last); last = n; }
      ev("pointerup", r.right - 20); d.sort((a, b) => a - b); h.sort((a, b) => a - b); return { frameP50: d[20], frameP95: d[37], handlerP50: h[20] }; }));
    await step("chart: e1RM metric", 'document.querySelector("#exDetail [data-metric]:not([aria-pressed=true])").click()', CHART);
    await step("close exercise", click("#exBack"), 'return document.querySelector("#stats").classList.contains("active")');
    await step("exercise page from Program", async () => { await page.evaluate(click('nav button[data-view="program"]')); return act(page, click("#programOverview [data-exopen]"), 'return document.querySelector("#exercise").classList.contains("active")&&!!document.querySelector("#exChart")'); });
    if (deep === "trace") console.log("DOM exercise", await page.evaluate(() => window.__nodes("#exDetail")));
  } catch (e) { console.log(variant, size, "FAILED", String(e).split("\n").slice(0, 3).join(" | ")); } finally { await context.close(); }
}
await journey("base", "five", 1, { deep: "profile", only: /^(History render|open a past|back to the|search|open Every|open Records|open Strength|Strength: all|open Volume|open Review|open exercise|chart:|exercise page)/ });
await journey("base", "five", 1, { deep: "trace", only: /^(tap History|History render|open a past|edit it|back to the|clear search|open Every|open Records|Strength: all|chart: all|chart: scrub|exercise page)/ });
for (let run = 0; run < 3; run++) for (const v of run % 2 ? [...names].reverse() : names) { await journey(v, "five", 4); if (run < 1) await journey(v, "year", 4); }
table("history and progress", rows, names);
await browser.close(); for (const n of names) await servers[n].close();
