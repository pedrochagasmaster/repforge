// Which CSS rules make every appended chunk restyle the whole list? Count styled elements (deterministic) while removing rules.
import { serve, launch, openSeeded, SIZES, BASE } from "./lib.mjs";
import { install } from "./lists-lib.mjs";
const server = await serve(BASE), browser = await launch();
const { context, page } = await openSeeded(browser, server.url, SIZES.month); await install(page);
const SURFACES = {
  picker: { open: 'window.__repforgeOpenPicker({title:"Pick",onPick(){}})', done: 'const l=document.querySelector("#exPickList");return !!l.querySelector(".pickrow")&&l.getAttribute("aria-busy")==="false"', close: async () => { await page.evaluate(() => document.querySelector("#exPickCancel").click()); await page.waitForFunction(() => document.querySelector("#exPickSheet").hidden); } },
  library: { open: 'window.__repforgeOpenLibrary({day:window.__repforgeBlockPlace().rows[0].day})', done: 'const l=document.querySelector("#libList");return !!l.querySelector(".librow")&&l.getAttribute("aria-busy")==="false"', close: async () => { await page.evaluate(() => document.querySelector("#libBack")?.click()); await page.waitForTimeout(150); await page.evaluate(() => { document.querySelector("#libList").innerHTML = ""; }); } },
};
async function traced(surface, invalidation = false) {
  const s = SURFACES[surface];
  await browser.startTracing(page, { categories: ["-*", "devtools.timeline", "disabled-by-default-devtools.timeline", ...(invalidation ? ["disabled-by-default-devtools.timeline.invalidationTracking"] : [])] });
  let m; try { m = await page.evaluate((a) => window.__act(...a), [s.open, s.done]); } finally { var buf = await browser.stopTracing(); }
  await s.close(); const ev = JSON.parse(buf.toString()).traceEvents;
  return { m, ev, styled: ev.filter((e) => e.name === "UpdateLayoutTree").reduce((n, e) => n + (e.args?.elementCount || 0), 0) };
}
// 1. What Blink says about it.
for (const surface of ["picker", "library"]) {
  const { ev, styled } = await traced(surface, true), n = new Map();
  for (const e of ev) if (/InvalidationTracking/.test(e.name) && !/Layout|Paint/.test(e.name)) { const d = e.args?.data || {}, k = [e.name, d.reason, d.extraData, d.subtree, d.nodeName?.replace(/ (style|data|aria)[^>]*/g, "").slice(0, 60), d.invalidatedSelectorId, d.changedPseudo, d.changedClass, d.invalidationSet, JSON.stringify(d.invalidationList || "").slice(0, 200)].filter((x) => x !== undefined && x !== '""').join(" | "); n.set(k, (n.get(k) || 0) + 1); }
  console.log(`\n## ${surface}: styled ${styled}`); for (const [k, c] of [...n].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(c, k.slice(0, 420));
}
// 2. Remove a group of rules, count again, put them back. Then put each rule of a guilty group back alone.
await page.evaluate(() => {
  const all = []; const walk = (owner) => { for (let i = 0; i < owner.cssRules.length; i++) { const r = owner.cssRules[i]; if (r.selectorText) all.push({ owner, sel: r.selectorText, text: r.cssText, rule: r }); else if (r.cssRules) walk(r); } };
  for (const s of document.styleSheets) walk(s); window.__rules = all;
  window.__drop = (ids) => { for (const id of ids) { const x = all[id]; const i = [...x.owner.cssRules].indexOf(x.rule); if (i >= 0) x.owner.deleteRule(i); } };
  window.__put = (ids) => { for (const id of ids) { const x = all[id]; x.owner.insertRule(x.text, x.owner.cssRules.length); x.rule = x.owner.cssRules[x.owner.cssRules.length - 1]; } };
  window.__match = (src) => all.map((x, i) => [new RegExp(src).test(x.sel), i]).filter((x) => x[0]).map((x) => x[1]);
});
const GROUPS = { "last-of-type": ":(last-of-type|nth-last|only-of-type)", "of-type/nth-child": ":(first-of-type|nth-of-type|nth-child|only-child)", has: ":has\\(", "last-child": ":last-child", empty: ":empty", sibling: "[+~]" };
for (const surface of ["picker", "library"]) {
  const base = (await traced(surface)).styled; console.log(`\n## ${surface}: all rules ${base}`);
  for (const [g, re] of Object.entries(GROUPS)) {
    const ids = await page.evaluate((re) => window.__match(re), re); await page.evaluate((ids) => window.__drop(ids), ids);
    const { styled, m } = await traced(surface); console.log(`without ${g} (${ids.length} rules): styled ${styled}, settled ${m.settled.toFixed(0)} ms`);
    if (styled < base * .6) for (const id of ids) { await page.evaluate((id) => window.__put([id]), id); const one = (await traced(surface)).styled; if (one > styled * 1.5) console.log(`   guilty alone: ${one}  ${(await page.evaluate((id) => window.__rules[id].sel, id)).slice(0, 300)}`); await page.evaluate((id) => window.__drop([id]), id); }
    await page.evaluate((ids) => window.__put(ids), ids);
  }
}
await context.close(); await browser.close(); await server.close();
