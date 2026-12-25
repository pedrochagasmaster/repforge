/** What one app boot costs, per process: static-server and service-worker variants, plus a CPU profile of the app's own boot. */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { loadManifest, ROOT, screenKey } from "../tools/ui-screens/manifest.mjs";
import { appState } from "../tools/ui-screens/screens-app.mjs";
import { launchChromium, openPage, setCaptureBase } from "../tools/ui-screens/session.mjs";
import { maybeStartLocalPreview } from "../tools/local-preview.mjs";
mkdirSync("lab-out", { recursive: true });
const manifest = loadManifest(), N = Number(process.env.BOOTS || 16);
const screens = ["today", "progress", "history", "program"].map((flow) => manifest.screens.find((screen) => screen.flow === flow)).filter(Boolean);
function classify(cmd, pid) {
  if (pid === process.pid) return "test process (node)";
  if (cmd.includes("http.server")) return "static server"; if (cmd.includes("lab/server.mjs")) return "static server";
  if (!/headless_shell|headless-shell|chrome/.test(cmd)) return null;
  const type = /--type=([\w-]+)/.exec(cmd)?.[1];
  return type === "utility" ? `chromium ${/--utility-sub-type=([\w.]+)/.exec(cmd)?.[1]?.split(".")[0] || "utility"}` : `chromium ${type || "browser"}`;
}
function snapshot() {
  const out = new Map();
  for (const pid of readdirSync("/proc")) {
    if (!/^\d+$/.test(pid)) continue;
    try {
      const kind = classify(readFileSync(`/proc/${pid}/cmdline`, "latin1").replaceAll("\0", " "), Number(pid)); if (!kind) continue;
      const stat = readFileSync(`/proc/${pid}/stat`, "latin1"), f = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      out.set(`${pid}:${f[19]}`, { kind, ms: (Number(f[11]) + Number(f[12])) * 10 });
    } catch { /* exited */ }
  }
  return out;
}
async function variant(name, base, { sw }) {
  setCaptureBase(base);
  const browser = await launchChromium(), make = browser.newContext.bind(browser), metrics = {};
  let cdp;
  browser.newContext = async (options) => {
    const context = await make({ ...options, serviceWorkers: sw ? "allow" : "block" }), open = context.newPage.bind(context);
    context.newPage = async () => { const page = await open(); cdp = await context.newCDPSession(page); await cdp.send("Performance.enable"); return page; };
    return context;
  };
  const boot = async (i, record) => {
    const screen = screens[i % screens.length], key = screenKey({ flow: screen.flow, screen: screen.id });
    const { context, page } = await openPage(browser, manifest, { flow: screen.flow, screen: screen.id, viewport: "phone-390", theme: "light", locale: "en", text: "normal", motion: "normal" }, appState(key, "en"), { catalog: true });
    if (sw) await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    if (record) for (const { name: metric, value } of (await cdp.send("Performance.getMetrics")).metrics) if (/Duration$/.test(metric)) metrics[metric] = (metrics[metric] || 0) + value * 1000 / N;
    const seen = snapshot(); await context.close(); return seen;
  };
  for (let i = 0; i < 3; i++) await boot(i, false);
  const first = snapshot(), last = new Map(first), started = performance.now();
  for (let i = 0; i < N; i++) for (const [key, value] of await boot(i, true)) last.set(key, value);
  for (const [key, value] of snapshot()) last.set(key, value);
  const wall = (performance.now() - started) / N, by = {};
  for (const [key, { kind, ms }] of last) by[kind] = (by[kind] || 0) + (ms - (first.get(key)?.ms || 0)) / N;
  await browser.close();
  const total = Object.values(by).reduce((a, b) => a + b, 0);
  console.log(`\n== ${name}: wall ${wall.toFixed(0)} ms, CPU ${total.toFixed(0)} ms per boot`);
  for (const [kind, ms] of Object.entries(by).sort((a, b) => b[1] - a[1])) if (ms >= 1) console.log(`  ${kind.padEnd(28)} ${ms.toFixed(0)} ms`);
  console.log("  page metrics", Object.entries(metrics).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(", "));
  return { name, wall, total, by, metrics };
}
async function profile(base) {
  setCaptureBase(base);
  const browser = await launchChromium(), make = browser.newContext.bind(browser); let cdp;
  browser.newContext = async (options) => { const context = await make(options), open = context.newPage.bind(context);
    context.newPage = async () => { const page = await open(); cdp = await context.newCDPSession(page); await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 200 }); await cdp.send("Profiler.start"); return page; }; return context; };
  const self = new Map(), incl = new Map(), files = new Map(); const rounds = 6;
  for (let i = 0; i < rounds; i++) {
    const screen = screens[i % screens.length], key = screenKey({ flow: screen.flow, screen: screen.id });
    const { context } = await openPage(browser, manifest, { flow: screen.flow, screen: screen.id, viewport: "phone-390", theme: "light", locale: "en", text: "normal", motion: "normal" }, appState(key, "en"), { catalog: true });
    const { profile: p } = await cdp.send("Profiler.stop");
    if (i === 0) writeFileSync("lab-out/boot.cpuprofile", JSON.stringify(p));
    const nodes = new Map(p.nodes.map((n) => [n.id, { ...n, ms: 0 }]));
    p.samples.forEach((id, k) => { nodes.get(id).ms += (p.timeDeltas[k] || 0) / 1000; });
    const label = ({ callFrame: c }) => `${c.functionName || "(anonymous)"} ${(c.url.split("/").pop() || "").split("?")[0]}:${c.lineNumber + 1}`;
    const root = p.nodes.find((n) => n.callFrame.functionName === "(root)");
    const walk = (id, stack) => { const n = nodes.get(id), l = label(n); let total = n.ms; self.set(l, (self.get(l) || 0) + n.ms / rounds);
      const file = (n.callFrame.url.split("/").pop() || n.callFrame.functionName).split("?")[0]; files.set(file, (files.get(file) || 0) + n.ms / rounds);
      const nested = stack.has(l); if (!nested) stack.add(l); for (const child of n.children || []) total += walk(child, stack); if (!nested) { stack.delete(l); incl.set(l, (incl.get(l) || 0) + total / rounds); } return total; };
    walk(root.id, new Set()); await context.close();
  }
  await browser.close();
  for (const [title, map, n] of [["self time by file", files, 25], ["self time by function", self, 45], ["inclusive time by function", incl, 70]]) {
    console.log(`\n== boot profile, ${title} (ms per boot)`); for (const [k, v] of [...map].sort((a, b) => b[1] - a[1]).slice(0, n)) console.log(`${v.toFixed(1).padStart(8)}  ${k}`);
  }
}
const preview = await maybeStartLocalPreview([{ lane: "state" }], { cwd: ROOT }), python = preview.env.REPFORGE_URL;
const port = 8917, server = spawn(process.execPath, ["lab/server.mjs", String(port), ROOT], { stdio: ["ignore", "pipe", "inherit"] }); await once(server.stdout, "data");
const node = `http://127.0.0.1:${port}/`, results = [];
for (const round of [1, 2]) for (const [name, base, sw] of [["python server, worker blocked", python, false], ["keep-alive server, worker blocked", node, false], ["python server, worker installed", python, true], ["keep-alive server, worker installed", node, true]])
  results.push(await variant(`${name} (round ${round})`, base, { sw }));
await profile(node);
writeFileSync("lab-out/boot.json", JSON.stringify(results, null, 1));
server.kill(); preview.cleanup();
