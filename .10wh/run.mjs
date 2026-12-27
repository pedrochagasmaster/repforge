import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
const MINUTES = Number(process.env.BENCH_MINUTES || 9);
const NAMES = ["main", "head", "mainframe", "inline", "nopaint"];
const trees = Object.fromEntries(NAMES.map((name, i) => [name, { dir: name, port: 8101 + i }]));
mkdirSync("out", { recursive: true });
for (const t of Object.values(trees)) {
  spawn("python3", ["-m", "http.server", String(t.port), "--bind", "127.0.0.1", "--directory", t.dir], { stdio: "ignore", detached: true }).unref();
  let up = false;
  for (let i = 0; i < 100 && !up; i++) { try { up = (await fetch(`http://127.0.0.1:${t.port}/index.html`)).ok; } catch {} if (!up) await new Promise((r) => setTimeout(r, 100)); }
  if (!up) throw new Error(`no server on ${t.port}`);
}
const tally = Object.fromEntries(NAMES.map((name) => [name, { runs: 0, clean: 0, lost: 0, other: 0, stepperMs: [], changeMs: [] }])), notes = [];
const one = (tree) => new Promise((resolve) => {
  const t = trees[tree], file = "test/native-feel.mjs";
  const child = spawn("node", [file], { cwd: t.dir, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, DEBUG: "pw:protocol", REPFORGE_URL: `http://127.0.0.1:${t.port}/`, NATIVE_FEEL_ONLY: "rest" } });
  let out = "", tail = "", collected = 0;
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { const text = tail + d; collected += text.split("Promise was collected").length - 1; tail = text.slice(-20); if (!text.includes("pw:protocol")) out += d; });
  child.on("exit", (code) => {
    const lost = out.split("\n").filter((l) => l.startsWith("LOST "));
    for (const [kind, key] of [["stepper", "stepperMs"], ["change-and-wait", "changeMs"]]) { const l = out.split("\n").find((x) => x.startsWith(`WAITS ${kind} `)); if (l) tally[tree][key].push(...JSON.parse(l.slice(l.indexOf("["))).slice(0, 60)); }
    const row = tally[tree]; row.runs++; row.lost += lost.length;
    if (!lost.length && code === 0) row.clean++; else if (!lost.length) row.other++;
    if (lost.length || code) notes.push({ tree, code, collected, lost, tail: lost.length ? undefined : out.slice(-600) });
    console.log(tree, "exit", code, "lost", lost.length, "browser said collected", collected, lost.join(" | ").slice(0, 900));
    resolve();
  });
});
const deadline = Date.now() + MINUTES * 60000;
// Three at once, as in a CI shard; the trees take turns, so all run under the same load.
let turn = Number(process.env.BENCH_JOB || 0);
const lane = async () => { while (Date.now() < deadline) await one(NAMES[turn++ % NAMES.length]); };
await Promise.all([lane(), lane(), lane()]);
writeFileSync("out/result.json", JSON.stringify({ tally, notes }));
console.log("SUMMARY " + JSON.stringify({ tally }));
process.exit(0);
