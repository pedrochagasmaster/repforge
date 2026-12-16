# Interaction cost baseline

Measured application base: `a55d18329e5bdfea53d7ad8fc4d14ce77b41aaa5`. Three independent samples per
condition, 390 × 844 viewport, headless Chromium 149.0.7827.0, Node v22.23.2,
Linux arm64, 2 vCPU ARM Neoverse-N1 shared machine. CPU throttling is Chromium
emulation, not a phone; machine contention and browser scheduling affect the
results. Plan 059 will anchor these measurements with a real-phone reading.

Each sample uses fresh storage, blocked service workers, English locale and
reduced motion. Setup and boot occur before throttling and measurement. Logging
and picker start in Focus on the first day of the shared seed program, with no
history. Logging fills load 60 kg and 8 reps and clicks Log set; success requires
an actual completed set in the workout draft. The picker opens from the Focus
exercise actions' substitute button, with the unfiltered catalog. Progress
starts with 80 sessions, 720 completed sets and three weighted exercises,
spaced four days apart from 2025-01-01 to 2025-11-13, seeded into both durable
replicas using the canonical metric-row fixture. Navigation is from Today to
Progress. Results are median (minimum–maximum).

| CPU | Path | Render ms | Settled ms | Frame max ms | Frame p95 ms | Long tasks | Task total ms | Task max ms | Blocking ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 4x | log-set | 699.9 (602.6–798.0) | 864.3 (752.3–876.9) | 633.3 (549.9–766.6) | 633.3 (549.9–766.6) | 3.0 (2.0–3.0) | 718.1 (620.0–766.0) | 622.0 (538.0–738.0) | 584.0 (491.0–688.0) |
| 4x | progress | 1081.8 (982.8–1553.0) | 1136.9 (1031.7–1607.5) | 1066.8 (979.3–1548.5) | 1066.8 (979.3–1548.5) | 1.0 (1.0–1.0) | 1078.0 (979.2–1549.6) | 1078.0 (979.2–1549.6) | 1028.0 (929.2–1499.6) |
| 4x | picker | 460.3 (445.6–486.6) | 5517.1 (5408.0–5607.3) | 466.6 (450.1–550.0) | 449.9 (416.6–450.0) | 17.0 (17.0–17.0) | 5302.0 (5153.0–5396.0) | 463.0 (462.0–555.0) | 4452.0 (4303.0–4546.0) |
| 6x | log-set | 957.1 (954.1–976.6) | 1099.6 (1067.6–1309.2) | 883.3 (866.7–916.7) | 883.3 (866.7–916.7) | 2.0 (2.0–4.0) | 937.2 (920.1–1048.8) | 868.0 (868.0–886.0) | 837.2 (820.1–848.8) |
| 6x | progress | 1642.3 (1640.9–1658.2) | 1718.0 (1717.2–1752.3) | 1639.9 (1627.2–1699.9) | 1639.9 (1627.2–1699.9) | 1.0 (1.0–1.0) | 1652.3 (1638.3–1670.4) | 1652.3 (1638.3–1670.4) | 1602.3 (1588.3–1620.4) |
| 6x | picker | 653.3 (651.3–733.2) | 8615.8 (8193.2–8668.8) | 716.7 (716.7–783.3) | 683.2 (666.6–699.9) | 17.0 (17.0–17.0) | 8238.0 (7911.0–8378.0) | 771.0 (733.0–798.0) | 7388.0 (7061.0–7528.0) |

The click capture listener starts the clock immediately before the application
handler. Render is the first animation-frame callback observing the completed
set, the active Progress overview, or a picker row, respectively; that callback
precedes its paint, so this is an approximation of interaction-to-next-paint,
not the browser's field INP metric. Settled is the first callback after three
consecutive frames without child-list or text changes in the target surface.
Incremental picker rendering continues after the first visible row. The tool
counts frame deltas from the click through settlement, including the first
delta; p95 is the nearest-rank percentile within each run. With few frames,
p95 can equal the maximum. Long Task entries are clipped to the interval;
blocking sums each clipped duration beyond 50 ms. The observer does not capture
work after settlement or work outside the main thread. The DOM criterion does
not guarantee all later asynchronous work or animations have finished. These
small samples are a directional baseline, not a statistically stable estimate.

Reproduce with `node tools/measure-interaction-cost.mjs --runs 3`, or add
`--json` for individual samples. See [the tool documentation](../../tools/README.md#measure-interaction-costmjs).
