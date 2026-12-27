# Test execution and CI

`test/suites.mjs` is the single executable command inventory; `tools/run-tests.mjs`
is the only runner, locally and in CI.

## Environment and dependencies

The application has no dependencies to install and no application build/lint/test tooling. Do not look for a root `package.json`, an application test runner, or a bundler — none exist.

Browser suites are separate: they use pinned test-only npm dependencies under `test/` (Playwright, fast-check, TypeScript). In a fresh worktree run `node tools/setup-worktree.mjs`; before a first browser gate on a machine, also `npx --prefix test playwright install chromium --with-deps`. Do not add root or application dependencies, and do not use npm to run the app.

## Which command should I run?

| Purpose | Command | Meaning |
| --- | --- | --- |
| Run one suite | `node tools/run-tests.mjs <suite file, name or id>` | Finds the lane that owns it; `<lane> --suite-id <id>` is the exact form a failure prints. |
| Edit | `node tools/run-tests.mjs edit` | Dirty worktree, or the latest commit if clean; fail fast. Feedback only. |
| Packet | `node tools/run-tests.mjs packet --base <packet-start-sha>` | Coherent changes since an explicit base, plus dirty files; supplemental fail-fast feedback, not merge evidence. |
| Branch diagnostic | `node tools/run-tests.mjs branch --base origin/main` | Conservative merge-base impact. `affected` remains an alias. |
| One CI shard | `node tools/run-tests.mjs shard <k>/<n>` | Exactly what PR-lane runner `k` of `n` executes; keeps going after failures. |
| One full-lane shard | `node tools/run-tests.mjs full-shard <k>/<n>` | Exactly what full-lane runner `k` of `n` executes (`ci-full`). |
| Full-lane Node checks | `node tools/run-tests.mjs full-fast` | The full lane's pure-Node commands. |
| Everything on a PR | `node tools/run-tests.mjs candidate` | The complete pull-request inventory except the external service gate. |
| Inventory | `node tools/run-tests.mjs --check` | Reconcile every scheduled/support script. |
| Take CI's frames | `node tools/fetch-ci-captures.mjs <run-id>` | Place the catalog frames a CI run rendered differently, for review and commit. |

Use `--list` for exact commands and `--explain` for files, reasons and scope.
Pull-request lanes are `fast` (pure Node), `state`, `entry`, `workout`,
`privacy` (browser) and `service`. Full-lane lanes are `full-fast` (pure Node)
and `full-browser`. Local `edit`/`packet` selection is a latency tool owned by
`tools/test-selection.mjs`; unknown executable inputs widen to the whole PR
inventory. It selects a full-lane command only when that suite changed, or when
a changed test/tool input reaches no PR suite. CI does not use it.

## Agent verification loop

**Agent sessions on the shared machine run fast static checks and single Node suites locally** (`node tools/check-architecture.mjs`, `git diff --check`, `node tools/run-tests.mjs <suite file>`); CI is the proof. Multi-suite runs, `packet`/`all` lanes, UI-system or catalog sweeps, simulations, and benchmarks go to CI. Push coherent commits promptly so remote CI starts; do not delay a push merely to finish broader local verification that can run concurrently. Run independent review in parallel with that CI run. Do not push half-implemented or known-red work just to start CI early.

**Developers on their own machine** may, during correction, run the exact owning suite, or `node tools/run-tests.mjs edit` when ownership is unclear, and may run `node tools/run-tests.mjs packet --base <packet-start-sha>` in parallel when the local environment can complete it usefully; `packet` is supplemental feedback, not merge evidence. If the environment cannot complete `packet` reliably or within its limits, report that limitation and keep it off the critical path rather than duplicating the complete remote inventory locally.

For a non-prose PR, `ci` runs the pull-request inventory on its pushed head; genuinely prose-only PRs verify the plan and skip test jobs. Every run also runs the full lane behind the separate `ci-full` check, after the PR lane: the complete lane on pushes to `main` (less any browser work that exact tree already passed, ADR 0029), the nightly schedule and manual runs, and on a pull request only the full-lane commands and catalog states its changed files can affect, started only once `ci` passed (ADR 0024). Never dispatch `ci-full` by hand. A red `ci-full` on `main` is a main breakage to triage per "When `ci-full` is red on main" below. Since the owner's decision of 2026-11-29, a pull request merges on a green `ci` check on its final head without waiting for `ci-full`, except changes to catalog frames (`docs/ui-screens/`), the trainer relay, install transfer, or any production configuration, which wait for both `ci` and `ci-full`; after merging, the coordinator cancels the merged pull request's remaining `ci-full` jobs. Focused owning proofs, independent review, and the required green CI check(s) on the final head are completion evidence.

Do **not** run the exhaustive local `candidate` mode as routine handoff evidence; use it, or `shard k/n`, only to reproduce a CI failure or diagnose the verification tooling. `edit` and `packet` are feedback, not completion evidence; `branch` (the old `affected` semantics) is diagnostic. Focus an exact failure with `--suite-id` and use runner `--evidence /tmp/proof.json` on a clean commit when provenance is required. Do not retry a failed Actions run to seek green; diagnostic replay never changes red to green. Inspect retained logs/traces. Do not poll Actions repeatedly while useful independent work remains.

## Generative property suite

Generative property suite (`test/generative/`, fast-check, pure Node — no browser or server): run `node test/generative/run.mjs` (profiles `smoke` default, `ci`, `deep`, `campaign`; `--seed`/`--filter` for replay). It tests `shared-setup.js`/`exercises.js` through `test/generative/adapters/domain-adapter.mjs` and must not scrape app.js internals; see `test/generative/README.md` for the invariant catalogue and the Phase 2+ state-machine roadmap.

## What CI runs

`.github/workflows/ci.yml` is the whole configuration. It runs two lanes,
each behind its own aggregate check. This is the owner's "fast PRs, full on
main" decision of 2026-10-21 ([ADR 0022](adr/0022-fast-pr-full-main-verification.md)),
amended on 2026-10-23 by a targeted full lane staged behind the PR lane on every
pull request ([ADR 0024](adr/0024-targeted-staged-full-lane.md)).

**PR lane (`ci`)**: every pull request, push to `main`, nightly run and manual
dispatch runs the pull-request inventory (`SUITES`):

| Job | What |
| --- | --- |
| `plan` | Decides whether anything executable changed and publishes both shard lists. |
| `fast` | `--check` plus the complete `fast` lane (pure Node, no browser). |
| `browser` × `CI_SHARDS` | Every PR browser command, balanced across runners by measured duration, including the 21-frame critical UI matrix. |
| `service` | The install-transfer Worker gate (`check`, tests, dry deploy). |
| `ci` | The aggregate check: every selected job passed, and the critical UI report is complete, from this source, with its frame bytes. |

**Full lane (`ci-full`)**: every push to `main`, the nightly schedule
(03:23 UTC) and every manual dispatch run all of `FULL_SUITES`. A pull request
runs the **targeted** full lane: only the full-lane commands and catalog states
its changed files can affect (below). On every event the full jobs wait for the
PR lane; on a pull request they start only if `ci` passed, so a red PR lane never
spends a full run and the two lanes never compete for runners. On `main` they run
whatever the PR lane's result.

**A push to `main` does not repeat a tree that already passed**
([ADR 0029](adr/0029-reuse-proven-trees.md)). A squash merge of an up-to-date branch
gives `main` exactly the tree its pull request passed. When a lane passes, its gate
uploads an artifact named `proven-ci-<tree>` or, for the complete full lane,
`proven-ci-full-<tree>`, which GitHub deletes after seven days. A push to `main`
looks for both. For each one that counts, that lane's browser shards are skipped, and
the gate names the run that passed them. The `ci` and `ci-full` checks still run and
report, and so do `fast`, `service` and `full-fast`: the generative suite draws new
cases from every commit. The nightly run, manual runs and pull requests never skip
anything this way.

A proof counts only when its whole run finished green at its first attempt, in this
repository. A cancelled run or a re-run proves nothing, not even a lane that had
passed. Neither does a run in which a suite passed only on its diagnostic replay:
that run is red. A targeted full lane does not prove the complete one. A push that
skipped a lane records no proof for it, so every proof is a real run. A green nightly
run is proof for a later push of the same tree.

| Job | What |
| --- | --- |
| `full-fast` | The full lane's selected pure-Node commands (runtime budget, Program Lab). |
| `full-browser` × the planned count | The exhaustive catalog verify (every frame), the role/contrast audit over every state in two theme/language pairs (light English, dark Portuguese), the Direction-D and rules-only audits, the year-long simulation, and the retired dedicated browser permutations; on a pull request, the selected subset. |
| `ci-full` | The aggregate check: every selected full job passed (after a passing PR lane, on a pull request), and the UI-system shard reports merge: under the catalog-wide never-rendered rule for the complete lane, against exactly the selected states for a targeted one. |

Each job writes its per-command timings to the run's job summary.

The only shortcut is in `plan`: a pull request whose changed files are all
prose (`*.md`, `*.txt`, `.gitignore`, `LICENSE`) or standalone design gallery
inputs (`docs/design/native-fidelity-mocks/`) skips the test jobs and `ci`
passes on the plan alone. The gallery is a manual HTML/CSS/JS mock-and-image
comparison, not shipped PWA code, production test data or a scheduled test
dependency; `docs/ui-screens/` evidence and other unknown files remain gated. `README.md`, `NOTICE.md`, `docs/recovery-week-policy.md`
and `tools/README.md` are verification inputs, so changes to them run CI despite
their Markdown extension. Files in `fixture`, `fixtures` or `__fixtures__` paths
also run CI even when their extension is allowlisted. Any other file, an unknown
file, a change list the compare API cannot deliver, a push to `main`, the nightly
schedule or a manual dispatch runs the PR lane (a push, less the browser shards its
exact tree already passed, above). There is no draft/ready distinction and no
separate remote candidate mode. **The merge gate is a green `ci` check on the PR head**
without waiting for `ci-full`, except changes to catalog frames
(`docs/ui-screens/`), the trainer relay, install transfer, or any production
configuration, which wait for both `ci` and `ci-full` (owner 2026-11-29; the
frame exception was added on 2026-12-25, because from 2026-11-30 `ci-full`
failed after a green `ci` on 22 of 39 runs that changed frames and on 11 of 139
that did not); the
coordinator cancels a merged pull request's remaining `ci-full` jobs. Nobody dispatches `ci-full` by hand: the push runs it. Pull requests
test their head commit, so a red run reproduces with `git checkout <sha>` and
the printed rerun command.
`main` requires the `ci` status check (not strict, no review requirement, admins
not enforced), set 2026-12-27.

A newer push to the same pull request (or a newer manual run on the same branch)
cancels the run in progress, both lanes at once; runs on `main` never cancel each
other. Both aggregate jobs use `always()` to evaluate their upstream results even
when a run is cancelled: an unexpected cancellation or skip is never accepted as
successful verification. The replacement run for the current PR head supplies
the merge evidence.

### The targeted full lane on pull requests

`selectFullLane` in `tools/test-selection.mjs` decides it in the `plan` job from
the compare API's changed files and their patches, and publishes the selection
(`full_selection`), the runner list (`full_shards`) and whether each full job
runs. Every runner and the `ci-full` gate derive the same commands from that
selection with `fullLaneEntries`, so nothing is decided twice. The mapping is:

| Changed file | Full lane |
| --- | --- |
| Prose (`*.md`, `*.txt`, …) | Nothing, except the full-lane input `README.md` (simulation). |
| A full-lane suite | That command. A PR-lane suite already ran in `ci`: nothing. |
| A test/tool helper | The full-lane commands that import it (the same dependency graph local selection uses). One that reaches a catalog sweep, or nothing scheduled at all, runs everything. |
| `app.js`, `styles.css` | The domains of the reviewed `@ci-domain` regions its hunks touch (`// @ci-domain a,b` in app.js, `/* @ci-domain a,b */` in styles.css; `tools/visual-domains.mjs`). A hunk outside a region, in a `global` region, or that moves a marker runs everything; so does a patch GitHub does not show. |
| Other source owners | The domains in `tools/visual-domains.mjs` (`program-editor.js`, `program-entry*.js`, `progress-model.js`, `progression-engine.js`, `history-ui.js`, `guide-registry.js`, `install-*.js`, `notify.js`). Anything unmapped runs everything. |
| A committed catalog frame | That state's verify and role audit. |
| Program Lab (`programlab/`, `engine-policy.js`, its build tool and fixtures) | The Program Lab commands and the `programlab` states. |
| `sw.js`, `index.html` whose hunks only move `?v=` revisions and the `CACHE` token | Nothing for that file (the PR lane's revision contracts own it). |
| Shared foundations: the `styles.css` tokens and every other unannotated line, `motion-layer.js`, `motion-polish.css`, any other `sw.js`/`index.html` change, `i18n*`, `exercises.js`, `vendor/`, `fonts/`, `icons/`, `assets/`, the workflow, the CI and catalog tooling (`tools/ui-screens/`, the capture/verify/role tools, the manifest, the role inventory, `test/browser.mjs`, `test/suites.mjs`), and any unknown file | The complete full lane. |

**Reviewed boundaries added October 27:** the block-review flow's render and
action controls in app.js are scoped to progress/history/entry/program; the
Program and embedded editor rules in styles.css are scoped to
program/entry/library; and the onboarding entry-card/choice styles are scoped
to entry/program. Nearby code is explicitly returned to global: schedule
commit operations, the exercise-picker/search helpers, the navigation dock,
generic radio states, and exercise-detail header styles. Changing one of
those remains a complete full-lane run. `test/ci.mjs` guards the source-ownership
and selector boundaries.

A domain selects the catalog states of the flows with that name (an onboarding
flow counts as `entry`; `session` is the Session summary) and every full-lane
command whose `domains` in `test/suites.mjs` share it (`session` counts as
`workout`). Commands whose domains are `global` (motion integration,
accessibility, i18n, appearance, guide eligibility, sheet swipe, the catalog
contract, CI self-tests) run whenever any source domain is selected. The two
catalog sweeps are re-striped over the selected states only (`check-ui-system
--shard k/K`, `capture-ui-screens --verify --shard k/K` with
`REPFORGE_CATALOG_SCREENS`), never more stripes than the complete lane. The plan
packs the selected browser commands into about eight minutes per runner
(`FULL_TARGET_SHARD_SECONDS`), at most `FULL_SHARDS`. `test/ci.mjs` proves the
mapping: a Focus-only change selects the Workout and Session flows and their
journeys and nothing unrelated, a token change selects everything, and the
staged trigger, the gate and the targeted merge behave as described.

The reviewed regions today: in `app.js`, Today (its prescription, recap and
resume), the Focus workout and its sheets, the Session summary, History,
Progress (overview, Strength, PR timeline, volume, the exercise chart), the
Program overview and the installed editor's sheet, Settings (notifications,
profile, the settings page), the exercise library and custom-exercise editor,
the import review and free-form import, onboarding (routes, generation, review)
and the first-run landing; in `styles.css`, Settings, Today, the Focus block,
the library and import review, Progress, History, the Program ledger, the
landing and the entry route blocks. Shared helpers inside those areas
(`render`, `setFieldVals`, `summaries`, `detectPRs`, the program, settings,
setup-draft and import commits, activation, shared setup, the transition
adapter) stay `global`. `test/ci.mjs` proves each area selects its own flows and
that those shared lines still run everything.

Annotate a region only when everything it renders is drawn inside the flows it
names, and widen the list when a class is shared (the Focus block in
`styles.css` names `today` for the rest bar and `history` for the ledger rows it
shares with History). When unsure, leave it `global`. A wrong annotation can
narrow a PR's full lane, and the complete run on `main` then turns red; fix it
forward and widen the annotation.

Change-detection safety: the GitHub compare API provides changed files only
on the first commit page, with a limit of 300 files. The planner reads that
page once; an absent, empty, malformed or possibly truncated file list runs
the complete full lane. Renames inspect both the old and new paths. Deletions
just before a reviewed annotation boundary conservatively select both
neighboring domains: diff context can place the new-file pointer on the
following region, even when the removed code belonged to the previous one.

### When `ci-full` is red on main

A `ci-full` failure means main has a regression that the PR lane did not
catch. Treat it as a main breakage, not as a flake:

1. Open the run and find the failed command in the job summary. Each failure
   prints its log path and an exact rerun command
   (`node tools/run-tests.mjs full-browser --suite-id <id>`). Download the
   shard's `.ci-results/` artifact for logs, traces and `visual-failures/`.
2. File an issue titled `ci-full: <command>` with the failing command, the first red
   commit (a push run names it; for a nightly run, bisect with the rerun command
   over the commits since the last green `ci-full`), and the evidence. A green
   `ci-full` whose browser shards were skipped names the run that tested that tree.
3. The owner of the PR that introduced it fixes forward with a failing-first
   proof. If the defect is one the PR lane should have caught, add that proof to
   the PR lane (a new or strengthened owner in `SUITES`) as well. If the PR's
   targeted full lane skipped the failing command or state, widen the mapping
   (an annotation, a suite's `domains`, a foundation) in the same fix. A stale catalog
   frame (`capture-ui-screens --verify`) is fixed by reviewed recapture
   (`--accept-visual-change`), never by relaxing the comparison.
4. Do not re-run the workflow to get green. The rules for diagnostic replays are
   the same as for `ci`.

### Shards

`CI_SHARDS` (PR lane) and `FULL_SHARDS` (complete full lane) in `test/suites.mjs` are
the runner counts. `shardSuites` packs the
browser inventory longest-first into that many bins using each command's
`seconds` (measured on `ubuntu-latest`; a missing value falls back on `cost`).
The split is a pure function of the committed inventory, so every runner and
every local `shard k/n` computes the same plan. Adding a command to an existing
inventory lane needs no workflow edit; give a command that runs longer than
about twenty seconds a `seconds` value so packing stays balanced. An unknown
lane fails `--check` instead of being silently omitted.
`node tools/run-tests.mjs shard 1/5 --explain`
prints the estimate for that shard and the heaviest one. The account allows 20
concurrent jobs, so a run that overlaps another one queues a few shards for
about one shard's duration; that is why the count is not simply "as many as
possible".

Each runner works on up to three commands at once (`RUNNER_SLOTS` in
`test/suites.mjs`, `REPFORGE_SUITE_CONCURRENCY` in the `fast`, `browser`,
`full-browser` and `full-capture` jobs). Three is temporary. With four, three of
the first nine full-lane runs went red on tests that then passed alone (runs
52042120788, 52042400884 and 52049884908, 2026-12-27). Go back to four when the
known timing tests are fixed and ten consecutive full-lane runs have finished
without a test that failed and then passed on its replay. A browser suite
mostly waits on timers and the page: one at a time, a shard kept 1.33 of the
runner's four cores busy; four at a time, 3.5 (lab run 51783972171, 2026-12-25).
Commands start longest-first by `seconds`, so a shard is never shorter than its
longest command. Every command keeps its own process, browser, artifact
directory and timeout. `seconds` is a command's time on a runner of its own;
beside three others the same command took longer, about 1.4 times in the full
lane and 1.8 times in the PR lane (December 27 below), so compare its job-summary
time with that in mind. A diagnostic replay waits until the
other commands finish and runs alone, so a failure that needs load shows as
"failed, then passed alone": treat it as a synchronization defect in the test.
Commands must not write to a path another command reads. Without the variable,
which is every local run, commands run one at a time.

The counts come from measured data (2026-10-23, runs 40029356354 and
39951173955; every browser command's `seconds` is the larger of the two). The
PR lane's browser commands add up to about 1,950 s; five runners hold about
394 s each, which with roughly a minute of checkout and setup keeps the PR lane
near eight minutes, against fourteen runners before that started together with
the full lane and queued. The full lane starts only after the PR lane passes, so
within one run the two never hold runners at the same time.

The full lane was re-measured on 2026-11-20 (runs 44780322830 and 44789053010;
every full-lane command's `seconds` is the larger of the two). It had grown to
about 22,200 s, and twelve runners at roughly 1,850 s each ran close enough to
the 40-minute job limit that slower runners were cancelled four times that day.
Fourteen runners now hold about 1,230 s of `seconds` each and work through it
several commands at a time. The same measurement put one UI-system render at
7.12 s, so `UI_SYSTEM_STATE_SECONDS` is 7.5. The sweeps are split into fine
stripes, 21 for the role audit and 31 for the catalog verify: one stripe keeps
less than one core busy (0.71 for UI-system), and four stripes side by side
render about three times as many states per minute as one (lab run 51783972171,
2026-12-25). A verify stripe captures with one browser (`CAPTURE_CONCURRENCY`),
so every command counts as one slot.

On 2026-12-25 both catalog sweeps lost their repeated frames. The role audit
renders each state twice, light/English and dark/Portuguese, instead of four
times: contrast depends on the theme and text fit on the locale. In the 17 red
runs it had caused in 30 days, the two crossed pairs were never the only ones
with a finding. The catalog keeps a reduced-motion frame only for the eight
states that look different with reduced motion; the other 197 repeated the
normal frame.

On 2026-12-27 the two sweeps stopped rendering the same frame twice. The role
audit's renders include 247 app frames that the catalog also holds, so the audit
compares them itself (`--frames`) and the verify stripes leave them out
(`--without-role-frames`), which brought them from 36 to 31. The 93 onboarding
frames that both sweeps render stay with verify, because taking one scrolls the
page.

Both browser matrices retain full history (fetch-depth: 0) for migration
tests that read old commit files, but apply filter: blob:none to avoid
downloading every historical screenshot and other blob on every runner.
Git fetches missing old blobs on demand; the repository is public and
persist-credentials: false remains enabled. The planner, service and fast
jobs stay on shallow checkouts. This changes transfer/setup, not coverage.
The original efficiency measurements remain in git history.

Both lanes' weights were refreshed on December 25 from eight green runs
(51520927516 to 51773510831): each command that had drifted by 5 s and 15 %
takes the third quartile of its eight timings. The largest drifts were
`workout-finish-boundary` (70 s budgeted, 278–400 s measured) and
`progress-lifecycle` (23 s budgeted, 162–198 s measured), which had grown
without their weights. Replaying the eight runs' own timings through the new
packing takes the longest PR shard from a median 693 s to 546 s. When a suite's
job-summary time is well over its `seconds`, update the weight in that PR.

On December 27 they were checked against the first runs with four commands side by
side (52036284522, 52036578404, 52042120788, 52042400884 and 52043376785). Each
command's median time, divided by its lane's own stretch (1.37 and 1.81), replaced
a weight that was off by 8 s and 15 %. A command this change had trimmed counts
only the run that has the trim. The PR lane's browser commands now add up to about
2,900 s, 579 s on each of the five runners.

Focus geometry is now scheduled as nine independent `--only` commands (#765):
`stability`, `large`, `smallest`, `context`, `effort`, `test-set`, `guess`,
`dismissal` and `gestures`. The `smallest` section also retains both standing-ledger
checks. The original combined command reached 553s on main and the 600s cap on
an unrelated History PR. The split keeps every geometry assertion, the existing
600s per-command cap, shard counts and job budgets. Each command has its own
planner weight and artifact id, so the planner can distribute the work. A local
full run remains available with `node tools/run-tests.mjs full-browser --suite test/focus-geometry.mjs` (all nine commands), or the existing
`FOCUS_GEOMETRY_ONLY` selector for a direct invocation.

Five PR suites run the same way, because a shard cannot finish before its longest
command: `workout-finish-boundary`, `native-feel`, `install-transfer-import`,
`program-transition-crash-replay` and `progress-lifecycle` took 190 to 370 s each.
Each declares named sections with `test/lib/sections.mjs`, and `parts(...)` in
`test/suites.mjs` schedules them as `--only section[,section]` commands.
`node test/<suite>.mjs` still runs every section. `test/ci.mjs` fails when a
declared section is missing from the inventory or scheduled twice, and counts a
split suite as one command against the PR lane's size limit. When a suite passes
about 150 s, give it sections.

The PR lane keeps five runners within the account's concurrency limit.
The complete full lane uses fourteen and remains staged after the PR lane. A
targeted full lane gets one runner per `FULL_TARGET_SHARD_SECONDS` (1,200 s) of
`seconds`, about seven minutes of work with four slots.

The browser jobs cache the Chromium
shell and its apt packages: the mirror sometimes served the fonts at about
30 kB/s, which made a few shards spend 10–12 minutes installing.

At `651d5a92` main scheduled 213 commands in 199 files on every PR. The
adoption put 102 of them in the pull-request inventory (`SUITES`) and the
other 112 in `FULL_SUITES`, the full lane (below), so nothing main verified
before is dropped. Program Lab then added 3 PR-lane and 7 full-lane commands.
`node tools/run-tests.mjs --check` prints the current counts. Scheduling shards
and assertions are separate measures. The coverage contract, the good tests and
the rules for deleting a test are in
[test-suite-redesign.md](test-suite-redesign.md).

PR lane: `test/ui-system.mjs` opens the 21 explicitly declared critical frames
once each. Each settled production frame is shared between a fresh pixel
comparison, a semantic observation and live role/contrast checks. The suite
also runs real entry accessibility and deliberate checker defects. Every cell
must pass. The `ci` job's `merge-ui-system` step rejects missing or duplicate
reports, a foreign source identity, failed observations and incomplete
comparisons. `test/ui-system-checker.mjs` keeps the checker's own self-tests
(metadata, CSS debt, rendered contrast, boundary, focus, modal-inert and
device-pixel sampling negatives).

Full lane: the two exhaustive catalog sweeps are split into shard commands.

- `tools/check-ui-system.mjs --shard k/21 --frames` renders one stripe of the role
  matrix, every state in light/English and dark/Portuguese, and writes `ui-system-shard.json` beside its
  evidence. It also compares the app frames among those renders with the committed
  catalog, under the same rules as a verify stripe.
  `test/ci.mjs` keeps each stripe's renders × `UI_SYSTEM_STATE_SECONDS`
  (the slowest measured per-state cost) under 85% of its timeout; when the
  catalog outgrows that, raise `UI_SYSTEM_SHARDS` (#456). The rule "every inventory selector rendered somewhere" needs the
  union of all stripes, so the `ci-full` job downloads the shard artifacts and
  runs `node tools/ci-plan.mjs merge-ui-system-full .ci-results/full-shards`
  (browser-free, so the gate installs nothing).
- `tools/capture-ui-screens.mjs --verify --shard k/31 --without-role-frames` captures
  one stripe of the other catalog frames into a staging tree. It then compares the complete staged
  catalog with the committed one (`check-ui-screens` registration plus
  `compare-ui-screens` pixels and semantics). The committed frames are the
  immutable baseline; the working tree is never rewritten. Failing frames and
  their baselines are kept under the suite's evidence directory as
  `visual-failures/`.

## Browser preview and visual evidence

In a fresh checkout, run `(cd test && npm ci && npx playwright install --with-deps --only-shell chromium)` once. Browser gates run through `tools/run-tests.mjs`, which owns an isolated loopback preview on a fresh port when `REPFORGE_URL` is unset and passes that exact origin to every selected browser suite. `tools/local-preview.mjs` generates that analytics-disabled isolated current-worktree server, verifies identity and cleans up. If `REPFORGE_URL` names a local server, the runner first proves that server is rooted at the current worktree with a transient identity marker; a stale Taurifer server from another worktree is rejected even if its shell boots. Browser suites must use `REPFORGE_URL` (canonical standalone fallback `http://localhost:8000/`) and must not start private fixed-port static servers. Manual development may still use `python3 -m http.server <port> --directory <absolute-worktree>`, but set `REPFORGE_URL` when using it for test evidence.

## UI screen catalog

`docs/ui-screens/screens/` is the mobile phone-frame reference. **Agent sessions on the shared machine do not run catalog sweeps locally**: push the change, let CI render any changed frames, and fetch them with `node tools/fetch-ci-captures.mjs <run-id>` for review and commit. **Developers on their own machine** may, for a user-visible change, run `node tools/capture-ui-screens.mjs --affected --accept-visual-change` and review/commit the updated PNGs, or use unfiltered capture for shared/global changes or new screens (`--list-affected` shows the plan). Leave `REPFORGE_URL` unset in normal automated test and capture runs; both tools own an isolated worktree preview. Screens, variants and paths are declared in `docs/ui-screens/manifest.json`; a new screen needs a manifest entry and scenario.

Pull-request CI verifies every cell in the explicit representative matrix in `tools/critical-ui.mjs`, using fresh pixels, semantics and live roles, and its targeted full lane recaptures and compares the states the change can affect; the complete full lane (every push to `main` and nightly) covers every frame and audits roles in every state. A stale frame fails the PR. CI publishes the frames it rendered differently; `node tools/fetch-ci-captures.mjs <run-id>` places them for review instead of a local recapture. The affected-screen selector decides which authoring artifacts to regenerate locally. Do not hand-edit PNGs.

To push and take the frames CI rendered:

1. When the critical matrix (`test/ui-system.mjs`) or a catalog verify stripe finds a frame that differs from the committed one, the run publishes the frame it rendered as a `ci-captures-<job>-<index>-<attempt>` artifact, with a `changes-<producer>.json` manifest naming each path, state and reason. The verdict stays red. When a pull request's PR lane is red **only** because critical frames differ (`ci-plan.mjs visual-only`: every failed command is a `test/ui-system.mjs` run marked deterministic, and `fast` and `service` passed), the `full-capture` job runs the targeted verify stripes anyway (`run-tests.mjs full-verify k/n`, four stripes to a runner), so the same run publishes every affected frame and one fetch takes them all. `ci` and `ci-full` stay red until the frames are committed. Where both producers rendered a frame, the verify render is the one placed.
2. `node tools/fetch-ci-captures.mjs <run-id>` downloads those artifacts, refuses frames rendered from a commit other than your `HEAD` (`--allow-source-mismatch` overrides) and any path that is not a registered catalog frame, and writes them under `docs/ui-screens/screens/`. `--dry-run` lists them.
3. Review the frames and commit them. Verification stays exactly as strict: the committed frames must match what CI renders on the next run. If entry semantics changed too, recapture those onboarding states locally to refresh `docs/ui-screens/entry-semantics.json`.

The local selector (`tools/ci-selection.mjs`, `tools/visual-domains.mjs`) decides what you recapture; PR CI verifies the critical matrix and the targeted full lane verifies the affected states, so a stale frame fails the PR. `sw.js` is ignored by the local selector only when the canonical `CACHE` declaration is its sole change.

## Failures and evidence

Every command writes its command, result, duration and complete stdout/stderr
under `.ci-results/<lane>/<suite-id>/`. Browser contracts also write
`evidence.json` with source identity, exact command, outcome, duration, rerun
command and a SHA-256 digest of the retained output; contract-specific artifacts
go in the same directory via `REPFORGE_ARTIFACT_DIR`. The terminal shows only a
bounded failure excerpt unless `--verbose` is used. Local edit/packet/exact-suite
runs fail fast; `shard`, `candidate` and CI keep going to collect every failure.
Unexecuted suites are `not-run-after-failure`, never counted as passed. Per-script
timeouts terminate the process group, including abandoned browsers. Each CI job
uploads its `.ci-results/` (seven days) and the runner writes a timing table to
the job summary. `.ci-results/` is ignored by git.

In CI, a failing browser script is replayed once with diagnostic tracing
(`REPFORGE_DIAGNOSTIC_REPLAY=1`). **The initial failure remains authoritative
even if the replay passes**; both outcomes are recorded so a flake is visible
rather than retried away. Timed-out or cancelled scripts are not replayed, and
neither is a failure the suite marks deterministic: a catalog verify whose frames,
registration or entry semantics differ, a critical matrix whose only problems are
frame or semantic differences, or a UI-system shard whose only problems are
rendered-role findings. Those commands write `deterministic-failure.json` into
their evidence directory (`markDeterministicFailure` in `tools/ci-captures.mjs`),
and replaying them would only render the same frames again. A scenario error, a
live role finding in the critical matrix, a protocol assertion or any other
browser failure keeps its replay, so flakes are still labelled.

"Execution context was destroyed, most likely because of a navigation" does not
prove that a page moved: Playwright gives that text for any browser error it
does not know. In December 2026 it hid "Promise was collected", where Chromium
lost its answer to an `evaluate` that waited for a save that had ended.
`launchChromium` in `test/browser.mjs` therefore waits for
`__repforgeStorage.flush()` and `__repforgeWorkoutDraft.flush()` through a note
on the page. Tests keep writing `page.evaluate(() => window.__repforgeStorage.flush())`.
The note covers only an `evaluate` that does nothing but wait. One that also does
something else can still lose its answer, and app code changes how often: with one
more async function around the Settings save, a bench lost about 7% of such waits
(0 without it), and the saves had still ended. If the error appears on one branch
only, compare it with main side by side before you call it a flake.

Successful runs pay no tracing cost. For a targeted local trace:

```sh
REPFORGE_TRACE=1 node tools/run-tests.mjs entry --suite program-editor-sorting
```

Fixtures are synthetic. Do not point diagnostic runs at a real user's workout
database or production telemetry configuration. The privacy fixture intercepts
`posthog-config.js` as well as its fake SDK, so a generated local preview config
cannot overwrite the fixture or redirect its requests.

Property runs shrink failures with a bounded per-property budget. CI derives the
master seed deterministically from `CI_SOURCE_SHA` (the tested commit), so the
same commit exercises the same sample on every run; an explicit `--seed` or
`REPFORGE_GENERATIVE_SEED` still overrides it. Ordinary local runs without either
value remain randomized for exploration. Output includes the master seed, suite
seed, minimized counterexample, path and exact `--property` replay command.

## Service worker caching and asset revisions

`sw.js` uses a `repforge-vNN` cache name (the prefix is a codename and does not follow the brand). Read the live `CACHE` revision in `sw.js`; `ASSETS` is the canonical release/cache inventory, and shell routing plus immutable runtime policy derive from its entries. Bump `CACHE` when a cached file changes. Use the live `transitionAssets` inventory in `test/exercise-library.mjs`; keep every listed script's `index.html` URL and exact `sw.js` precache URL aligned.

The strings (`i18n.js`) and the stylesheets (`styles.css`, `motion-polish.css`) are query-versioned too: a browser's HTTP cache or an older worker's cache can answer an unchanged URL with the previous release's bytes during an update, which once paired new scripts with old strings and styles (raw keys, black icons). Any first-party script or stylesheet whose content changes takes the next revision (`node tools/bump-revisions.mjs` writes it) on its `index.html` URL and its exact `sw.js` precache URL; `test/asset-revisions.mjs` (via `tools/asset-revisions.mjs`) fails a branch that changed a versioned asset without moving its revision, and names the few files still unversioned with their reason. CI does not catch two branches that hold the same number, so check the number with `node tools/next-revision.mjs --pr <n>` before each merge. The local selector narrows only when the exact change is the canonical `CACHE` revision token increasing; inventory, protected query URL, behavior, downgrade, malformed, or unknown changes retain the full service-worker owner set. Optional runtime entries record their guarded owner and cache policy in `ASSETS`; document script tags identify optional owners, and tests require the load/precache contract to match. The two vendored runtimes under `vendor/` are precached unrevisioned; separate content hashes pin them. These revisions stop an older controlling worker from combining schema-incompatible state and interaction modules on the first updated navigation.

Before removing or renaming boot-bound shell IDs or globals, inspect retained historical-app fixtures; start with `rg "OLD_APP_SHA" test`. Those fixtures may run older scripts against current HTML. Run the affected compatibility proof with the removal. A cache revision bump alone does not establish compatibility, and historical fixtures do not imply permanent support for every retired element. Keep any required compatibility element hidden, non-interactive, and absent from the accessibility tree.

After editing cached files, hard-reload or clear/unregister the service worker to see changes. Every runtime `cache.put` in `sw.js` stores only a successful response (OK, and valid code for scripts and styles), and the catch-all never stores an HTML document (the host's app-shell fallback for a file it does not have), so a 404/5xx or a missing deploy file never replaces or poisons a good cached copy; `test/sw-error-responses.mjs` guards it.

## Test-authoring policy

Verification is risk-based (`docs/test-suite-redesign.md`). Prove algorithms, parsers, canonicalization and combinatorial boundaries through shipped production-module interfaces; reserve real browser journeys for browser state, durability, cross-tab/worker/service-worker protocols and important user flows. Write a failing focused proof before changing behavior. Never scrape private app helpers or recreate production normalization in a fake. Do not preserve redundant historical executables merely for their existence. Moving an important regression out of the pull-request lane requires an explicit retained owner there; exhaustive, permutation and presentation checks run in the full lane (`FULL_SUITES`, ADR 0022). Substantive browser runs retain source/command/seed/outcome evidence through `tools/run-tests.mjs` and `REPFORGE_ARTIFACT_DIR`.

## Test retention and limits

Tests are retained for unique bug-detection value, not historical existence,
coverage percentage or implementation-plan provenance. New isolated tests are
failure-first: enumerate the failure space and write the failing proof before the
implementation; never add a post-hoc unit test for code already written. Product
behavior should normally be asserted through a production-backed browser journey.
Isolated tests remain appropriate when the failure space is materially cheaper or
more deterministic outside the browser: serialization/canonicalization,
migrations, algorithmic boundaries, protocol fault injection, durable-state
recovery, concurrency/races and verification-tool self-tests.

Long simulations (full lane), persistence/race suites, migration compatibility,
privacy, offline behavior and accessibility remain because they cover distinct
failure modes. Any future deletion should name the stronger retained evidence that
catches the same plausible production bug. This remains Chromium automation, not
physical-device iOS or Android validation.

## Manual smoke-testing and device reset

To reset training state manually, use **Settings → Delete workout history**. For a fresh-device test, clear all site storage, including device UI preferences; deleting workout history is not a full device reset.

Core flow to smoke-test: on the **Log** tab fill a set's kg/reps/RIR and click **Save workout**, then confirm the session summary opens over the app, and that the **Stats** and **History** tabs populate with the saved session once it is dismissed.
