# Performance baseline decision — Plan 089 Track P

Track P records measurements and proposed budgets; it makes **zero performance code changes**. The owner can approve follow-up packets after Plan 059's real-phone pass confirms user-visible lag. These are provisional review thresholds, not CI gates or promises of phone performance. Plan 059 must anchor and calibrate the emulated Chromium budgets before any CI budget gate is added.

## Baseline and provisional budgets

The tables use the medians from [P1](boot-cost-baseline.md) and [P2](interaction-cost-baseline.md): three samples on a shared machine, Chromium CPU emulation, 390 × 844 viewport. P1 measures navigation to the landing surface; cold has fresh storage and no service worker, while service-worker (SW) is a controlled offline navigation. P2 measures from click to the first animation-frame callback observing the result (render) and, for the picker, also DOM settlement. The render callback precedes paint and is not field INP. P2 uses a fresh Focus session for logging and the unfiltered substitute picker; Progress has 80 sessions and 720 sets. See the baselines for ranges, fixtures and limitations. These ceilings are rounded above the observed medians to record a starting reference, not targets justified by user research; sample variance, including P1's large 4x cold outlier, makes them unsuitable for enforcement.

| Path and metric | 4x median | 4x provisional ceiling | 6x median | 6x provisional ceiling |
| --- | ---: | ---: | ---: | ---: |
| Boot cold, surface | 4033 ms | 4500 ms | 5575 ms | 6000 ms |
| Boot SW, surface | 3079 ms | 3500 ms | 4761 ms | 5000 ms |
| Log set, render | 700 ms | 800 ms | 957 ms | 1100 ms |
| Progress, render | 1082 ms | 1200 ms | 1642 ms | 1800 ms |
| Picker, first row render | 460 ms | 550 ms | 653 ms | 750 ms |
| Picker, DOM settled | 5517 ms | 6000 ms | 8616 ms | 9500 ms |

## Plan 089 boot candidates

**Candidate 1 — Defer scripts a first-time visitor never runs: do not prioritize on the published evidence.** P1's cold landing median is 4032.6 ms at 4x and 5574.5 ms at 6x; SW is 3079.1 ms and 4761.0 ms. These are whole-boot times, not script evaluation totals. P1 reports the following attributed medians and 4x cold transfer sizes (the local server sends uncompressed bodies):

| Script | 4x cold / SW evaluate | 6x cold / SW evaluate | 4x cold transfer / decoded |
| --- | --- | --- | --- |
| app.js | 56.4 / 48.1 ms | 106.4 / 71.4 ms | 1,791,870 / 1,791,570 bytes |
| program-editor.js | not published | not published | 240,010 / 239,710 bytes |
| engine-policy.js | 9.3 / 4.0 ms | 10.3 / 5.8 ms | not published |
| trainer-relay.js | not published | cold not published / SW 4.7 ms | not published |

A missing span or transfer in P1's top-contributor tables is not zero; per-resource results would need a new capture before estimating it. At 4x cold, the published app.js and engine-policy.js evaluation medians together are 65.7 ms against 4032.6 ms boot; at 6x cold they are 116.7 ms against 5574.5 ms. Even that comparison is not a projected saving: app.js coordinates the landing and cannot simply be deferred wholesale, script spans can overlap or omit work, and transfer, evaluation and the critical path cannot be added or subtracted as independent costs. The editor's 240 KB is a transfer opportunity worth measuring on an actual network, not evidence of a fixed-time boot saving after compression, caching and dependency changes. No deferral packet is recommended without a profile showing removable critical-path work and a safe dependency boundary.

**Candidate 2 — Split the language catalogue: keep closed under the existing condition.** i18n.js transferred 434,793 bytes (434,493 decoded, about 435 KB uncompressed) in P1's 4x cold measurement. Its published SW evaluation medians were 3.6 ms at 4x and 4.7 ms at 6x; cold evaluation spans were not in the published top tables. Size alone does not establish a meaningful boot-time gain, particularly for cached and compressed deployments. The [backlog](../backlog.md) reopens browser-install caching and split-language catalogues only for CI cost/time or boot complaints; English remains the mandatory fallback. Neither baseline establishes that trigger by itself. Reassess only if that condition is met, with transfer and fallback behavior measured.

## Interaction findings and candidate packets

**Picker — candidate P-picker-windowing (strongest measured candidate).** P2's unfiltered picker settled in 5517.1 ms at 4x and 8615.8 ms at 6x, with 17 long tasks totaling 5302.0 / 8238.0 ms. The first row appears earlier (460.3 / 653.3 ms), so settlement and initial response are different measures. In app.js, openSubstitutePicker calls openExercisePicker, which calls renderPickerList. That function filters, groups and sorts the catalog, synchronously renders the first 40 rows, then appendChunk builds and inserts up to 80 more rows using insertAdjacentHTML on each successive requestAnimationFrame until all rows are present. This streaming path explains the repeated batches of work; P2 does not attribute each observed long task exclusively to row construction or layout. If the phone confirms lag, an owner-approved packet should measure and implement windowing or lazy off-screen rows, preserving search, grouping, selection, focus, accessibility and cancellation, and compare both initial response and settlement.

**Progress — candidate P-progress-projections, after Tracks X/W.** Opening Progress took 1081.8 / 1642.3 ms to render, with one long task of 1078.0 / 1652.3 ms. renderStats synchronously renders the overview, profile link and profile, Review and any evidence view. Those paths build history-derived strength, records, volume and profile data; savedProfile caches by serialized inputs but on a miss calls buildSavedProfile in progress-model.js. That model sorts and groups history, then for each lift repeatedly reads growing session prefixes twice, including calibration, before calculating the current profile. This repeated history projection is a plausible major cost, alongside the other synchronous projections and DOM work; P2 did not profile functions, so it does not prove which dominates the long task. After Tracks X/W, if phone measurements confirm a problem, profile the path and consider caching or deferring non-visible segments while preserving invalidation and the visible overview's correctness.

**Log set — candidate P-focus-commit, only if phone results warrant it.** P2 measured 699.9 / 957.1 ms to render, with maximum long tasks of 622.0 / 868.0 ms. The .saveset handler in app.js flushes pending draft writes, resolves the target and any carried values and effort prefill, dispatches completeSet, refreshes suggestions, then calls renderWorkout and hands focus onward. Dispatch reduces and serializes the draft, persists it through compare-and-swap, restores the session projection and records telemetry; asynchronous waits separate portions of this flow, while their JavaScript work and the redraw run on the main thread. The baseline does not assign the maximum task to a particular step. Anchor on a real phone and profile the actual expensive segment before choosing an optimization; preserve durable commit and recovery semantics.

## Recommendation

Record these budgets now, calibrate them with Plan 059 on a real phone, and prioritize the named packets only where real-phone measurements confirm user-visible lag. Start with picker incremental rendering if confirmed, then assess Progress after Tracks X/W and Focus commit using profiles rather than assuming the source of their long tasks. Revisit boot deferral or catalogue splitting only with the additional evidence and backlog condition above. Track P ships documentation only.
