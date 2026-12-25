/** Runs shard k/n of every browser suite in both lanes except the two catalog sweeps, with the wait clock loaded. */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { SUITES, FULL_SUITES, BROWSER_LANES, commandArgs, suiteSeconds } from "../test/suites.mjs";
import { execute } from "../tools/run-tests.mjs";
import { maybeStartLocalPreview } from "../tools/local-preview.mjs";
import { busy } from "./cpu.mjs";
const [k, n] = process.argv[2].split("/").map(Number), root = process.cwd(), out = resolve("lab-out");
const sweeps = new Set(["tools/check-ui-system.mjs", "tools/capture-ui-screens.mjs"]);
const all = [SUITES, FULL_SUITES].flatMap((inv, full) => Object.entries(inv).filter(([lane]) => BROWSER_LANES.has(lane)).flatMap(([lane, l]) => l.map((suite) => ({ lane, suite, full: !!full })))).filter(({ suite }) => !sweeps.has(suite.file));
const bins = Array.from({ length: n }, () => ({ s: 0, l: [] }));
for (const e of [...all].sort((a, b) => suiteSeconds(b.suite) - suiteSeconds(a.suite))) { const b = bins.reduce((a, c) => c.s < a.s ? c : a); b.l.push(e); b.s += suiteSeconds(e.suite); }
const mine = bins[k - 1].l; console.log(`${all.length} suites in all, ${mine.length} here, about ${Math.round(bins[k - 1].s / 60)} min`);
mkdirSync(out, { recursive: true }); const rows = [];
for (const { lane, suite, full } of mine) {
  const preview = await maybeStartLocalPreview([{ lane, suite }], { cwd: root });
  const c = busy(), t = performance.now();
  const r = await execute(suite, { outputDir: resolve("lab-logs", String(rows.length)), env: { ...process.env, ...preview?.env, LAB_ROOT: root, LAB_OUT: resolve(out, "waits"), NODE_OPTIONS: `--import=${resolve("lab/waits.mjs")}` } });
  preview?.cleanup?.();
  rows.push({ cmd: commandArgs(suite).join(" "), lane, full, weight: suiteSeconds(suite), wall: (performance.now() - t) / 1000, cpu: busy() - c, status: r.status, exit: r.exitCode });
  const x = rows.at(-1); console.log(`${x.status.padEnd(7)} wall ${x.wall.toFixed(0).padStart(4)} s  cpu ${x.cpu.toFixed(0).padStart(4)} s  ${x.cmd}`);
  if (r.status !== "passed") console.log(String(r.tail || "").slice(-1200));
  writeFileSync(resolve(out, `suites-${k}.json`), JSON.stringify(rows));
}
