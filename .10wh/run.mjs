import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
const KIND = process.env.BENCH_KIND, MINUTES = Number(process.env.BENCH_MINUTES || 9);
const trees = { main: { dir: "main", port: 8101 }, head: { dir: "head", port: 8102 } };
mkdirSync("out", { recursive: true });
for (const t of Object.values(trees)) {
  spawn("python3", ["-m", "http.server", String(t.port), "--bind", "127.0.0.1", "--directory", t.dir], { stdio: "ignore", detached: true }).unref();
  let up = false;
  for (let i = 0; i < 100 && !up; i++) { try { up = (await fetch(`http://127.0.0.1:${t.port}/index.html`)).ok; } catch {} if (!up) await new Promise((r) => setTimeout(r, 100)); }
  if (!up) throw new Error(`no server on ${t.port}`);
}
const tally = { main: { runs: 0, clean: 0, lost: 0, other: 0 }, head: { runs: 0, clean: 0, lost: 0, other: 0 } }, notes = [];
const one = (tree) => new Promise((resolve) => {
  const t = trees[tree], file = KIND === "rest" ? "test/native-feel.mjs" : "test/simulation.mjs";
  const child = spawn("node", [file], { cwd: t.dir, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, DEBUG: "pw:protocol", REPFORGE_URL: `http://127.0.0.1:${t.port}/`, ...(KIND === "rest" ? { NATIVE_FEEL_ONLY: "rest" } : {}) } });
  let out = "", tail = "", collected = 0;
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { const text = tail + d; collected += text.split("Promise was collected").length - 1; tail = text.slice(-20); if (!text.includes("pw:protocol")) out += d; });
  child.on("exit", (code) => {
    const lost = KIND === "rest" ? out.split("\n").filter((l) => l.startsWith("LOST ")) : /Execution context was destroyed/.test(out) ? [out.match(/.*Execution context was destroyed[\s\S]{0,300}/)[0]] : [];
    const row = tally[tree]; row.runs++; row.lost += lost.length;
    if (!lost.length && code === 0) row.clean++; else if (!lost.length) row.other++;
    if (lost.length || code) notes.push({ tree, code, collected, lost, tail: lost.length ? undefined : out.slice(-600) });
    console.log(tree, "exit", code, "lost", lost.length, "browser said collected", collected, lost.join(" | ").slice(0, 900));
    resolve();
  });
});
const deadline = Date.now() + MINUTES * 60000;
// Three at once, as in a CI shard. The third alternates, so both trees run under the same load.
const lane = async (order) => { for (let i = 0; Date.now() < deadline; i++) await one(order[i % order.length]); };
await Promise.all([lane(["main"]), lane(["head"]), lane(["head", "main"])]);
writeFileSync("out/result.json", JSON.stringify({ KIND, tally, notes }));
console.log("SUMMARY " + JSON.stringify({ KIND, tally }));
process.exit(0);
