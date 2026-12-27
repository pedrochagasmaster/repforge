// Alternates the same step between the two trees, beside the two suites that shared the shard when it failed.
import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync, writeFileSync } from "node:fs";
import { loadavg } from "node:os";
const { BASE_DIR, HEAD_DIR, OUT_DIR } = process.env;
const JOB = Number(process.env.BENCH_JOB || 0), SMOKE = process.env.BENCH_SMOKE === "1";
const PER_BLOCK = 4, MINUTES = SMOKE ? 8 : Number(process.env.BENCH_MINUTES || 24);
mkdirSync(OUT_DIR, { recursive: true });
const trees = { main: { dir: BASE_DIR, port: 8101 }, branch: { dir: HEAD_DIR, port: 8102 } };
const kids = new Set();
const start = (cmd, args, opts = {}) => { const child = spawn(cmd, args, { detached: true, stdio: "ignore", ...opts }); kids.add(child); child.on("exit", () => kids.delete(child)); return child; };
for (const t of Object.values(trees)) start("python3", ["-m", "http.server", String(t.port), "--bind", "127.0.0.1", "--directory", t.dir]);
for (const t of Object.values(trees)) {
  let up = false;
  for (let i = 0; i < 100 && !up; i++) { try { up = (await fetch(`http://127.0.0.1:${t.port}/index.html`)).ok; } catch {} if (!up) await new Promise((r) => setTimeout(r, 100)); }
  if (!up) throw new Error(`no server on ${t.port}`);
}
let stopping = false;
const loads = [["node", "test/install-modes.mjs"], ["node", "tools/check-ui-system.mjs", "--shard", "13/21"]];
const loadRuns = loads.map((cmd) => ({ cmd: cmd.join(" "), runs: [] }));
loads.forEach(([bin, ...args], i) => {
  const log = createWriteStream(`${OUT_DIR}/load-${i}.log`);
  const again = () => {
    if (stopping) return;
    const t0 = Date.now();
    const child = start(bin, args, { cwd: BASE_DIR, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, REPFORGE_URL: "http://127.0.0.1:8101/" } });
    child.stdout.on("data", (d) => log.write(d)); child.stderr.on("data", (d) => log.write(d));
    child.on("exit", (code) => { loadRuns[i].runs.push([Math.round((Date.now() - t0) / 1000), code]); setTimeout(again, code === 0 ? 0 : 1000); });
  };
  again();
});
const rows = [];
function block(tree, count, touch, seed) {
  return new Promise((resolve) => {
    const t = trees[tree];
    const child = start("node", ["test/bench-activate.mjs"], { cwd: t.dir, stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, REPFORGE_URL: `http://127.0.0.1:${t.port}/`, BENCH_TREE: tree, BENCH_COUNT: String(count), BENCH_OUT: OUT_DIR, BENCH_TOUCH: touch ? "1" : "", BENCH_SEED: String(seed) } });
    let text = "", err = "", attempts = 0;
    child.stdout.on("data", (d) => { text += d; }); child.stderr.on("data", (d) => { err += d; });
    const killer = setTimeout(() => { try { process.kill(-child.pid, "SIGKILL"); } catch {} }, 6 * 60000);
    child.on("exit", (code) => {
      clearTimeout(killer);
      for (const line of text.split("\n")) if (line.startsWith("BENCH ")) {
        const row = JSON.parse(line.slice(6));
        if (row.done) { attempts = row.attempts; continue; }
        row.load = loadavg()[0].toFixed(1); row.seed = seed;
        rows.push(row);
        if (!row.ok || row.ignored) console.log(JSON.stringify(row));
      }
      if (code) { console.log(`block ${tree} exited ${code}: ${err.slice(-1500)} ${text.slice(-500)}`); rows.push({ tree, ok: false, stalled: false, phase: "harness", error: err.slice(-800) }); }
      resolve(attempts);
    });
  });
}
const deadline = Date.now() + MINUTES * 60000;
for (let pair = 0; Date.now() < deadline; pair++) {
  const order = (pair + JOB) % 2 ? ["branch", "main"] : ["main", "branch"], touch = (pair >> 1) % 2 === (JOB % 2);
  for (const tree of order) await block(tree, PER_BLOCK, SMOKE ? pair === 1 : touch, JOB * 100 + pair);
  if (SMOKE && pair === 1) break;
}
stopping = true;
for (const child of kids) { try { process.kill(-child.pid, "SIGKILL"); } catch {} }
const tally = {};
for (const r of rows) {
  const key = `${r.tree} ${r.touch ? "touch" : "mouse"} ${!r.ok ? "error" : r.held ? (r.replacedDuringPress ? "held" : "held-but-late") : "finger"}`, t = (tally[key] ||= { n: 0, replacedDuringPress: 0, ignored: 0, ignoredWhenReplaced: 0 });
  t.n++; if (r.replacedDuringPress) t.replacedDuringPress++; if (r.ignored) t.ignored++; if (r.ignored && r.replacedDuringPress) t.ignoredWhenReplaced++;
}
writeFileSync(`${OUT_DIR}/rows-${JOB}.json`, JSON.stringify({ tally, rows, loadRuns }));
console.log("SUMMARY " + JSON.stringify({ job: JOB, tally, loadRuns, load: loadavg() }));
if (SMOKE && (rows.filter((r) => r.ok).length < 12 || !rows.some((r) => r.ok && r.held && r.touch) || !rows.some((r) => r.ok && r.held && r.replacedDuringPress))) { console.error("harness is not trustworthy yet"); process.exit(1); }
process.exit(0);
