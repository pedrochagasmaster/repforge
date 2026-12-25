// Proof: the public landing starts the app's service worker install while the visitor reads. Tap -> usable, by reading time.
import { writeFileSync, mkdirSync } from "node:fs"; import { join } from "node:path";
import { OUT } from "./lib.mjs";
import { buildDist, patchDist, liveServe, launchCold, phone, marks, waitMark, sum, table, NETS } from "./coldnet-lib.mjs";
import { warmSw, noDup } from "./coldnet-variants.mjs";
mkdirSync(OUT, { recursive: true });
const began = Date.now(), left = () => 8.5 * 60e3 - (Date.now() - began), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const base = buildDist(), roots = { base, warm: patchDist(base, "warm", warmSw), nodup: patchDist(base, "nodup", noDup) };
const browser = await launchCold(), all = {};
const push = (key, m) => { (all[key] ??= []).push(m); console.log(Math.round((Date.now() - began) / 1000), key, JSON.stringify(m)); };

async function tap(variant, net, dwell, { lang = "pt", cpu = 4, limit = 60000, offline = false } = {}) {
  const server = await liveServe(roots[variant], { network: NETS[net] }), { context, page } = await phone(browser, { cpu });
  try {
    await page.goto(server.url + (lang === "en" ? "en/" : ""), { waitUntil: "load", timeout: 120000 }); const L = await marks(page);
    await sleep(dwell);
    const t0 = Date.now(), before = sum(server.log).kb;
    const click = await page.evaluate(() => { const at = performance.timeOrigin + performance.now(); document.querySelector('.hero a.cta[href*="start=build"]').click(); return at; });
    await page.waitForURL(/start=build|\/$/, { timeout: 60000, waitUntil: "commit" }).catch(() => {});
    const ok = await waitMark(page, "entry", limit), m = await marks(page), at = (k) => k in m.marks ? m.marks[k] - click : null;
    const after = sum(server.log, t0, m.marks.entry ?? Infinity);
    push(`${net} cpu${cpu} ${lang} read ${dwell / 1000}s ${variant}`, { landingFcp: L.fcp, usable: at("entry"), splash: at("splash"), landingFlash: at("landing"), failPanel: at("failPanel"), kbBeforeTap: before, reqAfterTap: after.n, kbAfterTap: after.kb, ok: ok ? 1 : 0 });
  } catch (e) { console.log(variant, net, "FAILED", String(e).split("\n").slice(0, 2).join(" | ")); } finally { await context.close(); await server.close(); }
}
/** Someone who scrolls the landing at once: do its own pictures wait behind the install? */
async function scroll(variant, net) {
  const server = await liveServe(roots[variant], { network: NETS[net] }), { context, page } = await phone(browser);
  try {
    await page.goto(server.url, { waitUntil: "load", timeout: 120000 }); await sleep(1500);
    const ms = await page.evaluate(async () => { const t = performance.now(); document.querySelector(".wall").scrollIntoView(); document.querySelectorAll(".wall__row").forEach((r) => { r.scrollLeft = 99999; }); const imgs = [...document.querySelectorAll(".wall img, .features img")]; while (!imgs.every((i) => i.complete && i.naturalWidth) && performance.now() - t < 20000) await new Promise((r) => setTimeout(r, 30)); return performance.now() - t; });
    push(`scroll ${net} ${variant}`, { picturesMs: ms });
  } finally { await context.close(); await server.close(); }
}
/** Install time and bytes when the worker may reuse the page's fresh ?v= files. */
async function install(variant, net) {
  const server = await liveServe(roots[variant], { network: NETS[net] }), { context, page } = await phone(browser);
  try {
    const t0 = Date.now(); await page.goto(server.url + "?start=build&lang=pt", { waitUntil: "commit", timeout: 60000 }); await waitMark(page, "entry", 60000); const m = await marks(page);
    const ready = await page.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => performance.timeOrigin + performance.now()), new Promise((r) => setTimeout(() => r(null), 40000))]));
    push(`install ${net} ${variant}`, { usable: m.marks.entry - m.origin, offlineReadyAfterUsable: ready ? ready - m.marks.entry : null, totalKb: sum(server.log, t0).kb, req: sum(server.log, t0).n });
  } finally { await context.close(); await server.close(); }
}
for (let run = 0; run < 3; run++) {
  const jobs = [["base", "slow4g", 3000], ["warm", "slow4g", 3000], ["warm", "slow4g", 10000], ["warm", "slow4g", 20000], ["base", "4g", 3000], ["warm", "4g", 1000], ["warm", "4g", 3000], ["warm", "4g", 8000]];
  for (const j of run % 2 ? jobs.reverse() : jobs) await tap(...j);
  for (const v of run % 2 ? ["warm", "base"] : ["base", "warm"]) await scroll(v, "slow4g");
  for (const v of run % 2 ? ["nodup", "base"] : ["base", "nodup"]) await install(v, "4g");
}
await tap("warm", "4g", 8000, { lang: "en" });
if (left() > 100000) { await tap("warm", "3g", 30000); }
if (left() > 60000) { await tap("warm", "3g", 15000); }
if (left() > 60000) { await install("base", "slow4g"); await install("nodup", "slow4g"); }
if (left() > 40000) { await tap("base", "slow4g", 1000, { cpu: 8 }); await tap("warm", "slow4g", 20000, { cpu: 8 }); }
table("tap build -> usable", Object.entries(all).filter(([k]) => k.includes("read")), ["landingFcp", "usable", "splash", "landingFlash", "failPanel", "kbBeforeTap", "reqAfterTap", "kbAfterTap"]);
table("scroll", Object.entries(all).filter(([k]) => k.startsWith("scroll")), ["picturesMs"]);
table("install", Object.entries(all).filter(([k]) => k.startsWith("install")), ["usable", "offlineReadyAfterUsable", "totalKb", "req"]);
writeFileSync(join(OUT, "coldnet-warm.json"), JSON.stringify(all, null, 1));
await browser.close(); process.exit(0);
