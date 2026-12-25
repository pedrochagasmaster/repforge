// What a new visitor waits for: landing, tap "build", cold app, service worker install, return visits.
import { writeFileSync, mkdirSync, readFileSync } from "node:fs"; import { join } from "node:path";
import { OUT } from "./lib.mjs";
import { buildDist, liveServe, launchCold, phone, marks, waitMark, sum, table, NETS } from "./coldnet-lib.mjs";
mkdirSync(OUT, { recursive: true });
const began = Date.now(), left = () => 8.2 * 60e3 - (Date.now() - began);
const dist = buildDist(), browser = await launchCold(), all = {};
const push = (key, m) => { (all[key] ??= []).push(m); console.log(key, JSON.stringify(m)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waterfall = (log, from) => log.filter((e) => e.at >= from).map((e) => `${String(e.at - from).padStart(6)} ${String((e.end ?? 0) - from).padStart(6)} ${String(e.bytes ?? 0).padStart(7)} ${e.status} ${e.sw ? "SW " : "   "}${e.url}`).join("\n");

async function visit(netName, cpu, run, { lang = "pt", dwell = 3000, limit = 60000 } = {}) {
  const net = NETS[netName], key = `${netName}/cpu${cpu}`, server = await liveServe(dist, { network: net });
  const { context, page } = await phone(browser, { cpu });
  try {
    // A. first visit to the public page
    let t0 = Date.now();
    await page.goto(server.url + (lang === "en" ? "en/" : ""), { waitUntil: "load", timeout: 120000 }); await sleep(300);
    let m = await marks(page), bytes = sum(server.log, t0);
    push(`landing-${lang} ${key}`, { fcp: m.fcp, h1: m.marks.landing - m.origin, lcp: m.lcp?.t, lcpEl: m.lcp && `${m.lcp.tag}:${m.lcp.url}`, load: m.marks.load - m.origin, req: bytes.n, kb: bytes.kb, tbt: m.tbt });
    if (run === 0) writeFileSync(join(OUT, `wf-landing-${lang}-${netName}-${cpu}.txt`), waterfall(server.log, t0));
    await sleep(dwell);
    // B. tap the first "build" button
    t0 = Date.now();
    const click = await page.evaluate(() => { const at = performance.timeOrigin + performance.now(); document.querySelector('.hero a.cta[href*="start=build"]').click(); return at; });
    await page.waitForURL(/start=build|\/$/, { timeout: 60000, waitUntil: "commit" }).catch(() => {});
    const shots = []; if (run === 0) (async () => { for (const at of [500, 1500, 4000, 8000, 13000]) { await sleep(Math.max(0, click + at - Date.now())); try { await page.screenshot({ path: join(OUT, `tap-${lang}-${netName}-${cpu}-${at}.jpg`), type: "jpeg", quality: 40, scale: "css", timeout: 3000 }); shots.push(at); } catch {} } })();
    const ok = await waitMark(page, "entry", limit); m = await marks(page);
    const at = (k) => k in m.marks ? m.marks[k] - click : null, usable = m.marks.entry ?? Infinity, page0 = sum(server.log, t0, usable, (e) => !e.sw);
    push(`tap-build-${lang} ${key}`, { ok, nextDoc: m.origin - click, landingFlash: at("landing"), splash: at("splash"), failPanel: at("failPanel"), booted: at("booted"), usable: at("entry"), req: page0.n, kb: page0.kb, tbt: m.tbt, blocked: m.blocked });
    if (run === 0) writeFileSync(join(OUT, `wf-tap-${lang}-${netName}-${cpu}.txt`), waterfall(server.log, t0));
    // C. the service worker's install
    const swLimit = netName === "3g" ? 0 : Math.min(45000, left() / 4);
    if (ok && swLimit > 2000) {
      const ready = await page.evaluate((ms) => Promise.race([navigator.serviceWorker.ready.then(() => performance.timeOrigin + performance.now()), new Promise((r) => setTimeout(() => r(null), ms))]), swLimit);
      const sw = sum(server.log, t0, Infinity, (e) => e.sw);
      const seen = new Set(server.log.filter((e) => !e.sw).map((e) => e.url.split("?")[0])), dup = server.log.filter((e) => e.sw && seen.has(e.url.split("?")[0]));
      push(`sw-install ${key}`, { swStart: Math.min(...server.log.filter((e) => e.sw).map((e) => e.at)) - click, offlineReady: ready ? ready - click : null, req: sw.n, kb: sw.kb, dupReq: dup.length, dupKb: Math.round(dup.reduce((a, e) => a + (e.bytes || 0), 0) / 1000), wireKb: Math.round(server.wire.down / 1000) });
      if (run === 0) writeFileSync(join(OUT, `wf-sw-${netName}-${cpu}.txt`), waterfall(server.log.filter((e) => e.sw), t0));
      if (ready) {
        // D. come back to the root with the worker installed (state exists, so the app boots)
        t0 = Date.now(); await page.goto(server.url, { waitUntil: "commit" }); await waitMark(page, "booted", 30000); await sleep(200); m = await marks(page); bytes = sum(server.log, t0);
        push(`return-sw ${key}`, { fcp: m.fcp, landingFlash: m.marks.landing ? m.marks.landing - m.origin : null, splash: m.marks.splash - m.origin, booted: m.marks.booted - m.origin, req: bytes.n, kb: bytes.kb });
      }
    }
  } catch (e) { console.log(key, "FAILED", String(e).split("\n").slice(0, 2).join(" | ")); } finally { await context.close(); await server.close(); }
}
// E. The landing again, no worker (they left without tapping), and a link straight into the app (a trainer's link).
async function others(netName, cpu) {
  const key = `${netName}/cpu${cpu}`, server = await liveServe(dist, { network: NETS[netName] });
  try {
    let p = await phone(browser, { cpu }); await p.page.goto(server.url, { waitUntil: "load", timeout: 120000 }); await sleep(300);
    const t0 = Date.now(); await p.page.goto("about:blank"); await p.page.goto(server.url, { waitUntil: "load", timeout: 120000 }); await sleep(300);
    let m = await marks(p.page), b = sum(server.log, t0); push(`landing-again ${key}`, { fcp: m.fcp, lcp: m.lcp?.t, load: m.marks.load - m.origin, req: b.n, kb: b.kb }); await p.context.close();
    p = await phone(browser, { cpu }); const t1 = Date.now(); await p.page.goto(server.url + "?start=build&lang=pt", { waitUntil: "commit", timeout: 120000 }); await waitMark(p.page, "entry", 60000); m = await marks(p.page); b = sum(server.log, t1, m.marks.entry, (e) => !e.sw);
    const at = (k) => k in m.marks ? m.marks[k] - m.origin : null; push(`direct-link ${key}`, { fcp: m.fcp, landingFlash: at("landing"), splash: at("splash"), failPanel: at("failPanel"), usable: at("entry"), req: b.n, kb: b.kb, tbt: m.tbt }); await p.context.close();
  } catch (e) { console.log(key, "FAILED", String(e).split("\n").slice(0, 2).join(" | ")); } finally { await server.close(); }
}
for (let run = 0; run < 3; run++) for (const net of ["fast", "4g", "slow4g"]) { await visit(net, 4, run); await others(net, 4); }
console.log("elapsed", Math.round((Date.now() - began) / 1000));
await visit("4g", 1, 0); await visit("slow4g", 4, 0, { lang: "en" });
if (left() > 150000) await visit("3g", 4, 0);
if (left() > 60000) await visit("4g", 8, 0);
for (const kind of ["landing-pt", "landing-en", "landing-again", "tap-build", "direct-link", "sw-install", "return-sw"]) {
  const rows = Object.entries(all).filter(([k]) => k.startsWith(kind)); if (!rows.length) continue;
  table(kind, rows, [...new Set(rows.flatMap(([, s]) => s.flatMap((x) => Object.keys(x))))].filter((c) => !["lcpEl", "ok"].includes(c)));
}
console.log("\n" + readFileSync(join(OUT, "wf-tap-pt-slow4g-4.txt"), "utf8").split("\n").slice(0, 90).join("\n"));
console.log("\nlanding waterfall slow4g\n" + readFileSync(join(OUT, "wf-landing-pt-slow4g-4.txt"), "utf8"));
writeFileSync(join(OUT, "coldnet-map.json"), JSON.stringify(all, null, 1));
await browser.close(); process.exit(0);
