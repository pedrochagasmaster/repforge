/** Busy CPU seconds of the whole runner, so a stage can be split into work and waiting. */
import { readFileSync } from "node:fs";
export function busy() {
  const f = readFileSync("/proc/stat", "utf8").split("\n")[0].trim().split(/\s+/).slice(1).map(Number);
  return (f[0] + f[1] + f[2] + f[5] + f[6]) / 100; // user nice system irq softirq, in seconds
}
export function stages() {
  const total = new Map();
  let at = null, wall = 0, cpu = 0;
  const close = () => { if (at) { const t = total.get(at) || { n: 0, wall: 0, cpu: 0 }; t.n++; t.wall += (performance.now() - wall) / 1000; t.cpu += busy() - cpu; total.set(at, t); } };
  return { stage(name) { close(); at = name; wall = performance.now(); cpu = busy(); }, end() { close(); at = null; }, total };
}
export function table(title, total) {
  const rows = [...total].sort((a, b) => b[1].wall - a[1].wall), W = rows.reduce((s, [, t]) => s + t.wall, 0), C = rows.reduce((s, [, t]) => s + t.cpu, 0);
  console.log(`\n${title}: wall ${W.toFixed(1)} s, busy CPU ${C.toFixed(1)} s`);
  for (const [name, t] of rows) console.log(`  ${name.padEnd(30)} n=${String(t.n).padStart(5)}  wall ${t.wall.toFixed(1).padStart(7)} s ${(100 * t.wall / W).toFixed(0).padStart(3)}%  each ${(1000 * t.wall / t.n).toFixed(0).padStart(6)} ms  cpu ${t.cpu.toFixed(1).padStart(7)} s`);
}
