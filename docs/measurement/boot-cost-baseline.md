# Boot cost baseline

Measured application base: `32bdc6e3407da1ec5b871dd772f1a1f8ab6daf59`. Three independent samples per condition, 390 × 844 viewport, headless Chromium 149.0.7827.0, Node v22.23.2, Linux aarch64, 2 vCPU ARM Neoverse-N1 shared machine. CPU throttling is Chromium emulation, not a phone; contention, tracing and machine performance affect these results. Plan 059 will anchor them with one real-phone reading.

Cold samples use fresh storage with service workers blocked. Warm samples prime a fresh context, wait for worker readiness, then navigate offline; the tool verifies worker control and a worker-served document. Both show the first-visit landing. Surface means document complete, boot/storage ready, splash removed and visible landing. Times run from navigation start through the first animation frame observing that state. Values are median (minimum–maximum).

| CPU | Load | Surface ms | Long tasks | Long task total ms | Max task ms | Blocking ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 4x | cold | 4032.6 (3970.8–13334.7) | 7.0 (7.0–11.0) | 2763.4 (2530.3–9674.4) | 2373.0 (2214.0–7696.0) | 2460.0 (2228.0–9168.0) |
| 4x | service-worker | 3079.1 (2816.2–3737.2) | 6.0 (5.0–6.0) | 2056.4 (1751.2–2848.4) | 1667.0 (1474.0–2518.0) | 1776.0 (1520.0–2572.0) |
| 6x | cold | 5574.5 (5395.8–5922.8) | 8.0 (8.0–10.0) | 3823.1 (3741.7–4168.4) | 3329.0 (3048.0–3635.0) | 3469.0 (3289.0–3815.0) |
| 6x | service-worker | 4761.0 (4308.7–4907.8) | 8.0 (8.0–10.0) | 3301.8 (3127.8–3501.3) | 2597.0 (2584.0–2622.0) | 2814.0 (2742.0–3115.0) |

Long Task observer entries are clipped at the surface; blocking is the sum of each task above 50 ms. These are main-thread task durations, not script-only time.

### 4x cold: top evaluation spans

| Script | Evaluate ms | Compile ms |
| --- | ---: | ---: |
| app.js | 56.4 (50.6–84.2) | 1.1 (0.9–1.2) |
| (inline document) | 10.3 (5.6–313.4) | 1.4 (1.0–4.8) |
| engine-policy.js | 9.3 (8.9–53.8) | 0.0 (0.0–1.3) |
| vendor/motion/motion.js | 7.1 (6.0–19.3) | 0.0 (0.0–0.0) |

### 4x service-worker: top evaluation spans

| Script | Evaluate ms | Compile ms |
| --- | ---: | ---: |
| app.js | 48.1 (47.1–49.4) | 0.7 (0.1–1.1) |
| engine-policy.js | 4.0 (3.2–5.4) | 0.0 (0.0–0.0) |
| i18n.js | 3.6 (3.1–4.3) | 0.0 (0.0–0.0) |
| motion-layer.js | 3.2 (2.8–3.3) | 0.0 (0.0–0.0) |

### 6x cold: top evaluation spans

| Script | Evaluate ms | Compile ms |
| --- | ---: | ---: |
| app.js | 106.4 (98.5–108.7) | 1.0 (0.8–1.6) |
| telemetry.js | 10.9 (10.2–11.2) | 0.0 (0.0–1.0) |
| engine-policy.js | 10.3 (10.1–11.1) | 0.0 (0.0–0.0) |
| motion-layer.js | 10.0 (9.8–10.2) | 0.0 (0.0–0.0) |

### 6x service-worker: top evaluation spans

| Script | Evaluate ms | Compile ms |
| --- | ---: | ---: |
| app.js | 71.4 (65.9–74.3) | 1.4 (0.1–1.4) |
| engine-policy.js | 5.8 (4.9–6.7) | 0.0 (0.0–0.0) |
| trainer-relay.js | 4.7 (0.1–4.9) | 0.0 (0.0–0.0) |
| i18n.js | 4.7 (2.7–5.2) | 0.0 (0.0–0.0) |

The largest attributed median compile spans were inline document 1.409 ms (4x cold), app.js 0.679 ms (4x worker), inline document 2.375 ms (6x cold), and app.js 1.357 ms (6x worker). These events capture only the URL-attributed `v8.compile` spans and should not be interpreted as all parse or compile work.

### Largest cold resource transfers

4x cold samples; bytes, median (range). The local server sends uncompressed bodies.

| Asset | Transfer bytes | Decoded bytes |
| --- | ---: | ---: |
| app.js?v=863 | 1791870.0 (1791870.0–1791870.0) | 1791570.0 (1791570.0–1791570.0) |
| styles.css?v=853 | 883762.0 (883762.0–883762.0) | 883462.0 (883462.0–883462.0) |
| i18n.js?v=863 | 434793.0 (434793.0–434793.0) | 434493.0 (434493.0–434493.0) |
| exercises.js?v=838 | 371309.0 (371309.0–371309.0) | 371009.0 (371009.0–371009.0) |
| program-editor.js?v=840 | 240010.0 (240010.0–240010.0) | 239710.0 (239710.0–239710.0) |
| durable-state.js?v=861 | 171275.0 (171275.0–171275.0) | 170975.0 (170975.0–170975.0) |

Resource Timing transfer size includes browser-reported headers; cached responses can report zero transfer and do not measure storage I/O. The tool reports every observed script, stylesheet, font and media resource and each condition in JSON or markdown, not just the contributors above. CDP `EvaluateScript` and `v8.compile` spans are attributed when a URL is present, truncated at the surface, and may overlap or omit unattributed/other V8 work; they are not a complete CPU accounting. Inline document spans are separate.

Reproduce with `node tools/measure-boot-cost.mjs --runs 3` or add `--json` for individual samples. See [the tool documentation](../../tools/README.md#measure-boot-costmjs).
