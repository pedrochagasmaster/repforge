// The exercise picker and the full library: open, stream, type, filter, preview, scroll. Base vs content-visibility rows.
import { serve, launch, openSeeded, throttle, profile, enterWorkout, SIZES, BASE, OUT } from "./lib.mjs";
import { patched, trace, install, table } from "./lists-lib.mjs";
import { writeFileSync } from "node:fs"; import { join } from "node:path";
const cv = [["styles.css", null, "\n#exPickSheet .pickrow{content-visibility:auto;contain-intrinsic-size:auto 68px}\n#library .librow{content-visibility:auto;contain-intrinsic-size:auto 72px}\n"]];
const dirs = { base: BASE, cv: patched("cv", cv), nopretty: patched("nopretty", [["styles.css", null, "\n#exPickSheet .pickrow__meta,#exPickSheet .pickrow__name,#library .librow__name,#library .librow__meta{text-wrap:wrap!important}\n"]]) };
const names = Object.keys(dirs), servers = {}; for (const n of names) servers[n] = await serve(dirs[n]);
const browser = await launch(), rows = [];
const OPEN = 'window.__repforgeOpenPicker({title:"Pick",onPick(){}})', ROWS = 'return !!document.querySelector("#exPickList .pickrow")', DONE = 'return document.querySelector("#exPickList").getAttribute("aria-busy")==="false"';
const LIBROWS = 'return document.body.classList.contains("is-library")&&!!document.querySelector("#libList .librow")', LIBDONE = 'return document.querySelector("#libList").getAttribute("aria-busy")==="false"';
const act = (page, ...a) => page.evaluate((a) => window.__act(...a), a);
const close = async (page) => { await page.evaluate(() => document.querySelector("#exPickCancel").click()); await page.waitForFunction(() => document.querySelector("#exPickSheet").hidden); };

async function journey(variant, cpu, run) {
  const rec = (step, m) => rows.push({ step: `${cpu}x ${step}`, variant, ...m });
  const { context, page } = await openSeeded(browser, servers[variant].url, SIZES.month);
  try {
    await install(page); const before = await page.evaluate(() => window.__nodes()); await throttle(page, { cpu });
    rec("open picker (cold)", await act(page, OPEN, ROWS, DONE));
    if (!run && cpu === 4) console.log(variant, "nodes before", before, "picker list", await page.evaluate(() => ({ nodes: window.__nodes("#exPickList"), rows: document.querySelectorAll("#exPickList .pickrow").length, seen: [...document.querySelectorAll("#exPickList .pickrow")].filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }).length })));
    rec("scroll picker 90 frames x 400px", await page.evaluate(() => window.__scroll("#exPickList", 400, 90)));
    rec("tab key in picker", await page.evaluate(async () => { const t = performance.now(); document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })); return { handler: performance.now() - t }; }));
    rec("filter Legs", await act(page, `document.querySelector('#exPickFilters [data-val="legs"]').click()`, ROWS, DONE));
    rec("filter All", await act(page, `document.querySelector('#exPickFilters [data-filter="clear"]').click()`, ROWS, DONE));
    await close(page);
    rec("open picker (again)", await act(page, OPEN, ROWS, DONE)); await close(page);
    await page.evaluate((s) => new Function(s)(), OPEN); rec("type 'bench press' right after opening, 150ms/key", await page.evaluate(() => window.__type("#exPickSearch", "bench press", 150)));
    await page.waitForFunction(() => document.querySelector("#exPickList").getAttribute("aria-busy") === "false"); await close(page);
    rec("open library", await act(page, "window.__repforgeOpenLibrary({day:window.__repforgeBlockPlace().rows[0].day})", LIBROWS, LIBDONE));
    rec("scroll library 90 frames x 400px", await page.evaluate(() => window.__scroll("", 400, 90)));
    rec("library filter Legs", await act(page, `document.querySelector('#libFilters [data-val="legs"]').click()`, LIBROWS, LIBDONE));
    rec("library filter All", await act(page, `document.querySelector('#libFilters [data-lf="clear"]').click()`, LIBROWS, LIBDONE));
    rec("library type 'squat' 150ms/key", await page.evaluate(() => window.__type("#libSearch", "squat", 150)));
    rec("library clear search", await act(page, `const s=document.querySelector("#libSearch");s.value="";s.dispatchEvent(new Event("input",{bubbles:true}))`, LIBROWS, LIBDONE));
    rec("open exercise detail", await act(page, `document.querySelectorAll("#libList [data-lib-preview]")[8].click()`, 'return document.body.classList.contains("is-preview")&&!!document.querySelector("#previewBody h2")'));
    rec("back to library", await act(page, `document.querySelector("#previewBack").click()`, 'return !document.body.classList.contains("is-preview")&&!!document.querySelector("#libList .librow")', LIBDONE));
  } catch (e) { console.log(variant, cpu, "FAILED", String(e).split("\n").slice(0, 3).join(" | ")); } finally { await context.close(); }
}
for (let run = 0; run < 3; run++) for (const v of run % 2 ? [...names].reverse() : names) await journey(v, 4, run);
for (const v of names.slice(0, 2)) await journey(v, 8, 1);
table("picker and library", rows, names);

// Where the time goes, unthrottled so events keep their real proportions. Focus is the route most people open it from.
for (const v of ["base", "cv"]) for (const from of ["today", "focus"]) {
  const { context, page } = await openSeeded(browser, servers[v].url, SIZES.month);
  try { if (from === "focus") await enterWorkout(page); await install(page); const { value } = await trace(browser, page, `${v} open picker from ${from}`, () => act(page, OPEN, ROWS, DONE)); console.log(JSON.stringify(value)); } catch (e) { console.log("trace FAILED", v, from, String(e).split("\n")[0]); } finally { await context.close(); }
}
{ const { context, page } = await openSeeded(browser, servers.base.url, SIZES.month); await install(page);
  await trace(browser, page, "base open picker, selector cost", () => act(page, OPEN, ROWS, DONE), { selectors: true }); await close(page);
  await profile(page, "picker-open", () => act(page, OPEN, ROWS, DONE), { top: 14 }); await context.close(); }

// Same list? Rows, order, names in the accessibility tree, keyboard, pixels at three scroll positions.
const seen = {};
for (const v of ["base", "cv"]) {
  const { context, page } = await openSeeded(browser, servers[v].url, SIZES.month); await install(page); await act(page, OPEN, ROWS, DONE);
  const cdp = await context.newCDPSession(page), ax = (await cdp.send("Accessibility.getFullAXTree")).nodes.filter((n) => n.role?.value === "button" && n.name?.value);
  const shots = []; const heights = [];
  for (const at of [0, .5, 1]) { await page.evaluate((at) => { const l = document.querySelector("#exPickList"); l.scrollTop = at * 40000; }, at); await page.waitForTimeout(700); heights.push(await page.evaluate(() => ({ top: document.querySelector("#exPickList").scrollTop, h: document.querySelector("#exPickList").scrollHeight }))); shots.push(await page.screenshot()); writeFileSync(join(OUT, `picker-${v}-${at}.png`), shots.at(-1)); }
  await page.evaluate(() => [...document.querySelectorAll("#exPickList .pickrow")].at(-1).focus()); await page.waitForTimeout(200);
  const last = await page.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); return { focused: document.activeElement.className, onScreen: r.top >= 0 && r.bottom <= innerHeight }; });
  seen[v] = { text: await page.evaluate(() => [...document.querySelectorAll("#exPickList > *")].map((e) => e.textContent).join("\n")), ax: ax.length, shots };
  console.log(v, "ax buttons", ax.length, "heights", JSON.stringify(heights), "last row focus", JSON.stringify(last)); await context.close();
}
console.log("same text", seen.base.text === seen.cv.text, "same ax count", seen.base.ax === seen.cv.ax, "same pixels", seen.base.shots.map((s, i) => s.equals(seen.cv.shots[i])));
await browser.close(); for (const n of names) await servers[n].close();
