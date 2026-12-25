// Patched copies of the production artifact. Every edit is an exact match or it throws.
import { execFileSync } from "node:child_process"; import { readFileSync, writeFileSync, readdirSync, statSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path"; import { tmpdir } from "node:os";
import { patchDist, br } from "./coldnet-lib.mjs";

const WARM = `const warm=()=>{if(navigator.connection?.saveData||!("serviceWorker" in navigator))return;navigator.serviceWorker.register("/sw.js").catch(()=>{})};const later=()=>(window.requestIdleCallback||((f)=>setTimeout(f,200)))(warm,{timeout:2000});document.readyState==="complete"?later():addEventListener("load",later,{once:true});`;
/** The landing starts the app's own service worker install once it has loaded and is idle. */
export const warmSw = {
  "landing/entry.js": [["void mightHaveReplica().then((hasReplica) => { if (hasReplica) startApp(); });", `void mightHaveReplica().then((hasReplica) => { if (hasReplica) startApp(); else { ${WARM} } });`]],
  "landing/warm.js": () => `(()=>{${WARM}})();\n`,
  "en/index.html": [["</body>", `<script src="/landing/warm.js" defer></script></body>`]],
};
/** The service worker's install takes ?v= files from the HTTP cache the page has just filled. */
export const noDup = { "sw.js": [[`fetch(primary.resolved.href, { cache: "reload" })`, `fetch(primary.resolved.href, { cache: primary.search ? "default" : "reload" })`]] };
/** A script at the top of <head> that, when this load will start the app, asks for the app's files at once. */
export const early = {
  "index.html": (html) => {
    const head = /<template id="app-shell-head">([\s\S]*?)<\/template>/.exec(html)[1], body = html.slice(html.indexOf('<template id="app-shell">'));
    const css = [...head.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]), js = [...body.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]).filter((s) => !s.startsWith("/landing"));
    if (css.length !== 2 || js.length < 60) throw new Error(`early: ${css.length} css ${js.length} js`);
    const code = `(()=>{const q=new URLSearchParams(location.search).get("start");let app=q==="build"||q==="track"||location.hash.startsWith("#r=")||new URLSearchParams(location.hash.slice(1)).has("setup");try{for(let i=0;!app&&i<localStorage.length;i++)app=localStorage.key(i).startsWith("repforge_")}catch{app=true}if(!app)return;const add=(as,h,x)=>{const l=document.createElement("link");l.rel="preload";l.as=as;l.href=h;if(x)l.crossOrigin="anonymous";document.head.append(l)};${JSON.stringify(css)}.forEach(h=>add("style",h));${JSON.stringify(js)}.forEach(h=>add("script",h));add("fetch","assets/exercise-catalog.json?v=067",true)})();`;
    return html.replace('<meta charset="utf-8">', () => `<meta charset="utf-8"><script>${code}</script>`);
  },
};
/** Minified first-party code. `level`: "ws" = comments and whitespace only, "full" = esbuild --minify. */
export function minified(dist, name, level, base = {}) {
  const out = patchDist(dist, name, base), tmp = mkdtempSync(join(tmpdir(), "min-")), report = [];
  const files = readdirSync(out).filter((f) => /\.(js|css)$/.test(f) && f !== "sw.js" && statSync(join(out, f)).isFile());
  execFileSync("npx", ["-y", "esbuild@0.25.10", ...files.map((f) => join(out, f)), `--outdir=${tmp}`, ...(level === "ws" ? ["--minify-whitespace"] : ["--minify"]), "--charset=utf8", "--legal-comments=none", "--log-level=error"], { stdio: ["ignore", "inherit", "inherit"], cwd: tmp });
  for (const f of files) { const a = readFileSync(join(out, f)), b = readFileSync(join(tmp, f)); report.push([f, a.length, b.length, br(a).length, br(b).length]); rmSync(join(out, f)); writeFileSync(join(out, f), b); }
  const t = report.reduce((s, r) => s.map((v, i) => v + r[i + 1]), [0, 0, 0, 0]);
  console.log(`minify ${level}: ${files.length} files raw ${t[0]} -> ${t[1]}, brotli-4 ${t[2]} -> ${t[3]}`);
  for (const r of report.sort((x, y) => (y[3] - y[4]) - (x[3] - x[4])).slice(0, 8)) console.log("  ", r.join(" "));
  return out;
}
