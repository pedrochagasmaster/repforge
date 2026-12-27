// Alternates the same step between the two trees, beside the two suites that shared the shard when it failed.
import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync, writeFileSync } from "node:fs";
import { loadavg } from "node:os";
const { BASE_DIR, HEAD_DIR, OUT_DIR } = process.env;
const JOB = Number(process.env.BENCH_JOB || 0), SMOKE = process.env.BENCH_SMOKE === "1";
const PER_BLOCK = SMOKE ? 2 : 5, MINUTES = SMOKE ? 2 : Number(process.env.BENCH_MINUTES || 24);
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
function block(tree, count, control = false) {
  return new Promise((resolve) => {
    const t = trees[tree];
    const child = start("node", ["test/bench-activate.mjs"], { cwd: t.dir, stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, REPFORGE_URL: `http://127.0.0.1:${t.port}/`, BENCH_TREE: tree, BENCH_COUNT: String(count), BENCH_OUT: OUT_DIR, BENCH_CONTROL: control ? "1" : "" } });
    let text = "", err = "", attempts = 0;
    child.stdout.on("data", (d) => { text += d; }); child.stderr.on("data", (d) => { err += d; });
    const killer = setTimeout(() => { try { process.kill(-child.pid, "SIGKILL"); } catch {} }, 6 * 60000);
    child.on("exit", (code) => {
      clearTimeout(killer);
      for (const line of text.split("\n")) if (line.startsWith("BENCH ")) {
        const row = JSON.parse(line.slice(6));
        if (row.done) { attempts = row.attempts; continue; }
        row.load = loadavg()[0].toFixed(1); if (control) row.control = true;
        rows.push(row);
        if (!row.ok) console.log(JSON.stringify(row));
      }
      if (code) { console.log(`block ${tree} exited ${code}: ${err.slice(-1500)} ${text.slice(-500)}`); rows.push({ tree, ok: false, stalled: false, phase: "harness", error: err.slice(-800) }); }
      resolve(attempts);
    });
  });
}
const deadline = Date.now() + MINUTES * 60000;
const tally = { main: 0, branch: 0 };
let control = null;
if (SMOKE) { await block("main", 1, true); control = rows.find((r) => r.control) || null; }
for (let pair = 0; Date.now() < deadline; pair++) {
  const order = (pair + JOB) % 2 ? ["branch", "main"] : ["main", "branch"];
  for (const tree of order) { let left = PER_BLOCK, tries = 0; while (left > 0 && tries++ < 6) { const did = await block(tree, left); left -= did; tally[tree] += did; } }
  if (SMOKE) break;
}
stopping = true;
for (const child of kids) { try { process.kill(-child.pid, "SIGKILL"); } catch {} }
const sum = (tree) => { const mine = rows.filter((r) => r.tree === tree && !r.control), ok = mine.filter((r) => r.ok), ms = ok.map((r) => r.ms).sort((a, b) => a - b);
  return { attempts: tally[tree], stored: ok.length, stalled: mine.filter((r) => r.stalled).length, brokeEarlier: mine.filter((r) => !r.ok && !r.stalled).length, p50: ms[ms.length >> 1] ?? null, max: ms.at(-1) ?? null }; };
const summary = { job: JOB, main: sum("main"), branch: sum("branch"), loadRuns, load: loadavg() };
writeFileSync(`${OUT_DIR}/rows-${JOB}.json`, JSON.stringify({ summary, rows }));
console.log("SUMMARY " + JSON.stringify(summary));
if (SMOKE) {
  const reason = control?.at30s?.act?.some?.((a) => a[1] === "exit" && a[2] === "already-pending");
  console.log("CONTROL " + JSON.stringify({ stalled: control?.stalled, reason, secondTap: control?.secondTap }));
  if (!control?.stalled || !reason || summary.main.stored + summary.main.stalled < 1 || summary.branch.stored + summary.branch.stalled < 1) { console.error("harness is not trustworthy yet"); process.exit(1); }
}
process.exit(0);
