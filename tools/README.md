# tools

Offline generators. Nothing here runs in the browser, at install time, or as
part of serving the app — Taurifer stays build-free. These scripts produce
committed files, the same way `i18n.js` is produced from `i18n-en.json` and
`i18n-pt.json`.

## measure-interaction-cost.mjs

Manually profiles logging a set, opening Progress with a long history, and
opening the exercise picker on a local loopback server. It uses Playwright from
`test/node_modules`; it is not a CI suite. The 390 × 844 Chromium viewport uses
4x and 6x CPU throttling. Each sample has fresh storage and service workers
blocked. The Progress fixture uses canonical saved-set rows and the shared seed
program. See [the baseline](../docs/measurement/interaction-cost-baseline.md).

```bash
node tools/measure-interaction-cost.mjs --runs 3
node tools/measure-interaction-cost.mjs --runs 3 --json > /tmp/interaction-cost.json
```

The click listener starts timing before the app handler. Render is the first
animation frame with the path-specific result present; settled is three frames
without child-list or text mutations in the target surface thereafter. Frame
deltas, Long Task count, total, maximum,
and blocking time are reported for that interval. These are approximations, not
field INP or a substitute for real-device measurements. Tables show median and
range; JSON includes individual samples.

## measure-boot-cost.mjs

Manually profiles first-visit boot at 4x and 6x Chromium CPU throttling. It
starts an isolated loopback server for this worktree and uses the Playwright
installation in `test/node_modules`. Run on a machine suitable for measurement;
this is not a CI suite. See [the baseline](../docs/measurement/boot-cost-baseline.md).

```bash
node tools/measure-boot-cost.mjs --runs 3
node tools/measure-boot-cost.mjs --runs 3 --json > /tmp/boot-cost.json
```

Each cold sample has a fresh browser context and service workers blocked. Each
warm sample primes a fresh context, waits for worker readiness, then loads offline;
the tool requires the navigation to be served by the worker. Both use the
first-visit landing. The surface is boot completion, document load and splash
removal with visible content. Resource Timing reports bytes; the CDP trace
attributes `v8.compile` and `EvaluateScript` durations to URLs. Nested trace
spans can overlap and are not additive. Long tasks are clipped at the surface;
blocking time is the sum of each task's duration above 50 ms. Tables give the
median and range; JSON contains individual samples. Timing varies by machine,
Chromium version and load, and does not represent a physical phone.

## build-vendor-runtimes.mjs

Regenerates the two third-party runtimes the app ships from `vendor/`: Motion
and @dnd-kit/dom. Each is bundled with the pinned esbuild from the entry file
that names the exports the app is allowed to use, so everything else in the
package is tree-shaken away. The bundle and a pin recording the package version,
the bundler version, the byte length and a sha256 are committed beside each
other, and the service worker precaches the bundles with the rest of the shell.
The browser resolves no package and reaches no CDN.

```bash
(cd tools/vendor-runtimes && npm ci)      # build-time only; the app ships no deps
node tools/build-vendor-runtimes.mjs      # all runtimes
node tools/build-vendor-runtimes.mjs motion
node tools/build-vendor-runtimes.mjs --check
```

`--check` is offline: it re-hashes the committed bundles against their pins with
no network and no `node_modules`, which is what CI runs. It fails the moment
vendored code is hand-edited or a pin drifts from `package.json`.

Upgrading a runtime means editing `tools/vendor-runtimes/package.json`, running
`npm install` there, re-running this tool, and re-reading
`docs/design/interaction-runtime-audit.md` — a new runtime can change how a
gesture feels with no application diff at all.

## build-seed-program-fixture.mjs

Evaluates the page's runtime scripts in Node through `app-runtime-harness.mjs`
and writes
`test/fixtures/seed-program-v067.json`, the ready-to-log program behind
`test/fixtures/seed-program.mjs`: the app's own Build definition over real
Weight + Reps catalog movements, each aliased to its familiar seed name.

```bash
node tools/build-seed-program-fixture.mjs
```

## record-verification.mjs

Records one command's actual stdout, stderr, exit status, duration, Node version,
and Git HEAD/tree/status before and after execution. Use it for focused proof
after committing a coherent slice. Run ordinary checks before committing too.

```bash
node tools/record-verification.mjs --output /tmp/taurifer-audit-proof.json -- node docs/backlog.md --check
node --test test/verification-recorder.mjs
```

Choose a fresh output path outside the worktree. Existing reports are never
overwritten. `--timeout-ms` defaults to 1200000 and accepts 1–3600000. The
command and each argument follow `--`; no shell interprets them. The current
directory and environment are inherited. Set required test environment variables
before invoking the recorder. Environment values are not captured automatically.
Do not pass secrets or real user data in commands or test output.

Exit zero means `command-passed`: the actual child exited zero and Git remained
clean at the same commit. Dirty source is refused before execution. Nonzero exit,
timeout, spawn failure, output above 8 MiB, or a changed source cannot pass.
On Unix, timeout/output-limit termination kills the command's process group.
On Windows only the immediate child is terminated. Use finite commands that clean
up their own resources, especially browser servers.

Reports are execution records, not attestations of semantic coverage, hermetic
environments, or owner approval. Ignored files, installed dependencies, external
services, and transient edits restored before the final Git check are outside
the source-state check. Pin relevant environments and inspect the test assertion
when those affect the claim. The recorder does not infer which tests to run.
Record environment prerequisites and assertion locations in the PR's acceptance
contract for verification provenance.

Upload reports as CI artifacts or attach them to the PR. Keep their tested SHA
even when a later documentation-only commit changes the branch head. Current-head
claims require a new run. This tool never labels a phase complete or changes a PR.

## app-coupling.mjs

Reports how a part of `app.js` is tied to the rest of it, for
[Plan 088](../plans/088-coordinator-decomposition.md). Run by hand; it changes
nothing.

```bash
node tools/app-coupling.mjs                                # one row per section marker
node tools/app-coupling.mjs --range landing=25618-27050    # a detailed report for a range
node tools/app-coupling.mjs --json                         # the same data as JSON
node tools/app-coupling.mjs --file program-editor.js       # another classic script
```

For a range it lists what a `create(host)` module made from it would need from
its host (outside functions, state and constants, with write counts), what it
would export (names the rest of the file uses), and the state that moves with
it. It reads tokens, not a syntax tree: a local that shadows a top-level name is
resolved by scope, but names built from strings or reached through `window.` are
not seen, and `var` is treated as block-scoped.

## check-architecture.mjs

The one owner of the repository's structural rules (ADR 0027, Plan 087 T1). It
reads files and never runs them, and it runs in the fast lane. Its rules:

| Rule | What it enforces |
| --- | --- |
| `release-inventory` | Every local script and stylesheet in `index.html` is precached in `sw.js` `ASSETS` with the same URL and `?v=`; every root `*.js` is a page script or is listed in `NOT_PAGE_SCRIPTS` with a reason. `check-production-syntax.mjs` takes its module list from here. |
| `load-order` | No script reads, while it loads, a global that a later script in `index.html`, `studio/index.html` or `programlab/index.html` defines. |
| `kg-per-lb-owner` | The numeric literal `0.45359237` appears in root scripts only in `starting-loads.js`. |
| `runtime-doors` | Motion only in `motion-layer.js`; the analytics SDK only in `posthog-init.js`; @dnd-kit only in `program-editor.js` and `session-sheet-ui.js`'s `mountSessionSorting`/`teardownSessionSorting`. |
| `storage-key-ownership` | A `repforge_*` key, the IndexedDB, lock and cookie names appear in root `*.js` only in the owner `STORAGE_OWNERS` names. |
| `layer-purity` | Layer 0 and 1 modules (`PURE_LAYERS`, from the layer map) do not touch `document`, storage, `navigator`, `fetch` or `window.`. |
| `test-seams` | Every assigned `window.__repforge*` seam is in `tools/test-seams.json` and has a reader: a test, a tool, a sibling site, another root file, or code in its own file outside the assignment (a seam production code calls through its window name has a consumer; comments and strings do not count). |
| `module-layers` | Every root `*.js` is assigned a layer in `MODULE_LAYERS` inside `tools/check-architecture.mjs`. |
| `draft-store-owner` | `app.js` only forwards to the DraftStore that `durable-state.js` owns. |
| `draft-assignment-point` | `app.js` assigns `activeWorkoutDraft` and `activeWorkoutDraftRaw` only inside `setActiveWorkoutDraft`, keeping the active draft and raw snapshot paired. |
| `no-draft-mirror-collections` | `app.js` does not declare top-level collections (`committed`, `warmups`, `skipped`, `substituted`, `substitutedRef`, `touched`, or any top-level `Set`/`Map` populated from draft projection fields or draft lifecycle hooks) that mirror workout draft fields; callers read the DraftV2 projection on demand instead. |
| `dead-css` | Class and ID selectors in `styles.css` and `motion-polish.css` have a bare-token consumer or a registered dynamic producer. |
| `shadowed-css` | A rule has no declaration fully covered by later declarations of the same property and priority for the same selector alternatives and at-rule chain in that file. |

`dead-css` searches the app shell and root scripts, Studio, ProgramLab,
design pages that load either shared stylesheet, and the tests and capture
tools. If code assembles a name, add its prefix, producer file, a stable
source substring and a short reason to `tools/css-dynamic-prefixes.json`.
Use `suffixes` to bound a shared prefix to the values that producer can
emit. For generated IDs, set `kind` to `id`. Inventory-only references and
names inside shared functional selectors can require retained CSS.

`shadowed-css` compares declarations by exact property name. It skips
repeated properties within the same rule and custom-property declarations
on root and theme selectors. Check browser support for the later value
before removing an earlier declaration that may act as a fallback.

| `tool-inventory` | Every `tools/*.mjs` and `scripts/*.mjs` is scheduled in `test/suites.mjs`, run by the contract-checker step, imported, spawned or invoked by another tool, test, script, `package.json` or workflow (a `.generated.` file that names its generator is provenance, not a call), or is listed in `MANUAL_TOOLS` with why it is manual and who runs it. A listed tool that gains a caller leaves the table. |
| `app-top-level-state` | Counts top-level `let` declarations in `app.js` as coordinator debt. New declarations fail; after removing one, run `--prune` to lower the baseline. The coupling report also counts top-level state names. |
| `fixed-sleeps` | A test file (any `test/` directory; `test/browser.mjs`, which owns the waiting helpers, is exempt) may not wait a fixed time beyond its baseline. It counts `.waitForTimeout(`, a promise whose resolver goes straight to `setTimeout` with a delay other than a literal `0`, and each call of a local helper that wraps one (`const wait = (ms) => new Promise(...)`, a name imported from `node:timers/promises`), and a `waitForFunction` whose predicate only compares the clock with a time. It does not count a deadline that rejects, a bare timer, a stubbed `window.setTimeout` or a zero-delay yield. The fix is to wait on an observable state with the helpers in `test/browser.mjs`, or to install a fake clock and move it. |
| `app-source-scraping` | Protects coordinator and layer 3 source text using `MODULE_LAYERS`. Checks literal file reads, including lists handed to readers and Git revision paths. Tests drive the app and module interfaces through the runtime loaders. A checker or tool that needs the text has a reason recorded for its target. |
| `ui-primitives` | In `app.js`, `copyToClipboard` owns the clipboard fallback, `modalShown` owns the modal visibility check, and `openSheet` sets the body marker for the standard sheet sequence. The baseline records sheets with their own opening sequence. |
| `no-direct-smooth-scroll` | Rejects literal `behavior: "smooth"` / `behavior: 'smooth'` in `app.js`, every handwritten root module in `MODULE_LAYERS`, and `index.html`; smooth scrolling must route through `scrollBehavior()` or a reduced-motion check. |
| `no-spring-literals` | Rejects inline spring parameters (`stiffness` or `type: "spring"`) in `app.js` and every layer-3 UI module in `MODULE_LAYERS` except `motion-layer.js`. |
| `no-direct-motion-runtime` | Rejects direct `window.Motion`, `root.Motion`, and `Motion.animate` access in `app.js` and every layer-3 UI module in `MODULE_LAYERS` except `motion-layer.js`. |
| `motion-layer-contract` | Keeps the integration layer local, keeps spring parameters and caller timing in the named vocabulary, and reserves set acknowledgement, navigation, toasts and effort explanations for CSS. It also checks entry and exit easing and scale limits. |
| `motion-caller-contract` | Keeps the coordinator and editor on the Motion interface, guards finish counts against staged blocks and row stagger, and holds editor exercise dragging at the library boundary. |
| `module-member-contract` | Every `Global.member` read on a root module's global names a member that module exports. The export lists are read from the modules (`moduleMembers`): an object literal, `Object.freeze` of one, a name declared with one, a later `api.key = ...`, the return of the wrapper factory, and the union when two scripts assign the same global. A global whose exports cannot be read statically fails unless `MEMBER_CONTRACT_SKIPPED` lists it with a reason; its readers are then not checked. Readers are root scripts and `test/`, `tools/`, `studio/` and `programlab/` (not `vendor/`). A read is `Global.member` or `Global?.member`, the same through a local name whose initializer can only hold that global (`const Model = window.RepForgeProgressModel`, with `typeof` guards or a `require()` fallback), and a key destructured from either. Not reads: an assignment to the member (and a file may read what it set or stubbed itself); the probes `typeof Global.member` and `Global.member?.`, which cannot throw; computed access; comments and strings. A call guarded by a probe is still a read: all modules ship in one revision, so a member no module exports is dead code, not an optional feature. A local name that is rebound is dropped, so the rule may miss a read but does not invent one. The baseline holds the reads `app.js` makes today of members no module exports (Plan 088 section 7). |
| `page-global-contract` | Every `window.name(`, `window.name?.(`, `if (window.name)` and `typeof window.name` in `test/` and `tools/` names something the page has: a top-level function or `var` of a root script, a property a root script assigns to the global object, a name the reading file assigns itself, or an entry of `PLATFORM_GLOBALS`. `__` names belong to `test-seams`; a bare call already throws, so it is not read. `PAGE_GLOBAL_EXEMPTIONS` names the lines that call a global only an old release has. The baseline holds the calls of `closeTour` and `startTour`, which were removed from the app. |
| `no-ts-directives` | Forbids `@ts-ignore`, `@ts-expect-error`, and `@ts-nocheck` comments in handwritten root scripts (zero baseline). |
| `no-useless-catch` | Forbids `catch (e) { throw e; }` in handwritten root scripts (zero baseline). |
| `no-empty-catch` | Debt ratchet: flags empty or comment-only `catch` blocks in handwritten root scripts. |
| `no-silent-catch` | Debt ratchet: flags `catch` blocks that silently return a bare literal (`null`, `undefined`, `false`, `true`, `0`, `""`, `[]`, `{}`). |
| `no-conditional-empty-object-spread` | Debt ratchet: flags `...(cond ? expr : {})` and `...(cond ? {} : expr)`. |
| `no-runtime-typeof` | Debt ratchet: flags non-environment `typeof x === "function"` / `"undefined"` (and `!==`) guards. |
| `max-function-lines` | Debt ratchet: flags functions longer than 80 lines (excluding top-level module IIFE/factory wrappers). |
| `max-nesting-depth` | Debt ratchet: flags functions with braced control-flow nesting deeper than 5 levels (`else if` stays at the same level). |
| `max-params` | Debt ratchet: flags functions with more than 6 formal parameters. |
| `no-thin-wrapper` | Debt ratchet: flags named single-statement pass-through forwarding wrappers (`function f(a, b) { return g(a, b); }`). |

A failure prints one line per violation: `file:line  rule-id  what is wrong
and what to do instead`. Fix the code the line names. Never add a new
violation to the baseline.

After the rules it runs `CONTRACT_CHECKERS` once each (about 1.5 s together):
the static checkers that read documents, policies and fixtures and need no
network, browser or test dependencies. A checker that fails prints its own
output under its path, so the fast lane that runs `check-architecture.mjs`
reports `check-canonical-contradictions` (docs agree on the canonical
contracts, plan numbers and links), `check-recovery-invariants` (the recovery
policy against the 20 compiler fixtures and its mutation controls),
`check-canonical-hash-semantics` (an independent serializer against the hash
helpers), `check-transition-mapping-negative-controls` (the transition oracle
rejects each isolated corruption), `check-doc-references --all` (no living
document names a missing path), `test/asset-revisions.mjs`,
`check-inventories` (catalog states have a role inventory row, stylesheets use
tokens, the revision this branch took is on no other pushed branch, the trainer
site's revision matches its files), and `check-types.mjs --changed` (strict TypeScript
`--checkJs --strict` ratchet against `tools/typecheck-baseline.json`: the root
scripts the branch changed locally, every one in CI). A checker that cannot run
here prints a `not run:` line, and the summary repeats it as `NOT RUN`; that is
not a pass. Add a checker to the list; do not schedule it as a separate
pull-request command (the lane is capped at 106).

The typecheck baseline may contain entries only for the frozen
`LEGACY_TYPECHECK_BASELINE_FILES` list in `tools/check-types.mjs`. New root
scripts must pass strict typechecking with zero baseline entries. When the last
entry for a legacy script is pruned, remove its name from that list in the same
change; it cannot return to the baseline. The file-list contract is checked even
when TypeScript dependencies are unavailable locally. `--prune` reports any
names that must be removed after it writes the reduced baseline.

`tools/architecture-baseline.json` lists today's violations, one entry per
rule, file and `match` (a global, key, token or seam name; never a line number),
with a `count` and the reason or the Plan 087 packet that removes it. The
baseline may only shrink: an entry that matches less than it allows fails the
check, so the change that fixes a violation also removes or lowers its entry.

```bash
node tools/check-architecture.mjs            # check
node tools/check-architecture.mjs --prune    # drop stale entries and lower counts; never adds one
node tools/check-architecture.mjs --seams    # rewrite tools/test-seams.json from the hooks the tree assigns
node tools/check-architecture.mjs --no-contracts   # the rules alone (about 3 s), without the spawned checkers
node tools/check-architecture.mjs --record <rule> # first baseline of a debt rule (tool-inventory, fixed-sleeps, app-top-level-state, module-member-contract, page-global-contract)
```

`--record` introduces a ratchet from what the tree has today; it refuses a rule
that already has a baseline, so it can never raise one. If a merge brings in
code a ratchet had not seen, fix it. Re-measure only by deleting that rule's
entries in a reviewed change and recording again, or lower the counts with
`--prune`. The sleep and `app.js` baselines are debt: a suite leaves the list
by converting its waits to observable states, or by moving the code it reads
into a tested module, and `--prune` then removes its entry.

To add a rule, write its negative control in `test/architecture-check.mjs`
first: a minimal violating repository (a `{ path: text }` map) and a conforming
one. Then add a function of the repository model to `RULES` that returns
`{ rule, file, line, match, message }`, and baseline what it finds on `main`
with a reason for each entry. Rules about code read `model.scan(file).code`,
where comments and string contents are blanked; rules about literals read
`model.scan(file).strings`.

## draft-store-owner-rule.mjs

The `draft-store-owner` rule of `check-architecture.mjs` as a command, for one
checkout (`TAURIFER_DRAFT_STORE_ROOT=<dir>`). It began as the check of the spent
migration that moved the DraftStore checkpoint, CAS, tombstone, sidecar and boot
reconciliation algorithms from `app.js` into `durable-state.js`; the rewrite
mode is gone and only the check remains. CI runs the same rule inside
`check-architecture.mjs`.

## build-i18n.mjs

Rewrites `i18n.js` from `i18n-en.json`, `i18n-pt.json`, and
`tools/i18n-runtime.js`.

```bash
node tools/build-i18n.mjs           # regenerate
node tools/build-i18n.mjs --check   # fail if i18n.js has drifted
```

Edit the two JSON catalogs or the runtime source, then regenerate.
`test/i18n.mjs` checks key parity, placeholders, and catalog/runtime agreement.

## build-icon-masks.mjs

Writes Taurifer's one icon set into `styles.css` between the markers
`/* G icon set: generated by tools/build-icon-masks.mjs — do not edit by hand */`
and `/* end G icon set */`. The drawings are onboarding direction G's
(PR #279, closed unmerged, commit `1acee97`, where the Round 3 polish icon set
was authored before being folded into `tools/build-icon-masks.mjs`):
a 24 grid, stroke 1.75 (2 for check, arrow, plus, minus and close), round caps
and joins. The tool's `GLYPHS` table is the inventory of the set. It emits the
`.icon-mask--NAME` mask images, `icon-mask--chev-down`/`--chev-up` and the
`.chevron` family (chevron rotated in the path coordinates), and the `--arrow`
and `--check` tokens. Size, ink and mask geometry stay with `.icon-mask` and
`.chevron`. Names G did not draw (history, note, overflow, rosette, skip, sm,
stop, timer, and the dock's `data-i` glyphs) keep their own rules outside the
block. A name has one definition: add a G drawing here and delete the old rule.

```bash
node tools/build-icon-masks.mjs           # rewrite the block
node tools/build-icon-masks.mjs --check   # fail if the block has drifted
```

Never edit between the markers by hand; `test/ui-system-checker.mjs` fails when the block
differs from the generator's output or a G name is defined twice.

## check-ui-semantic-roles.mjs

Verifies the semantic role inventory and release matrix in
[`docs/adr/0012-ui-overhaul-canonical-reconciliation.md`](../docs/adr/0012-ui-overhaul-canonical-reconciliation.md):
all six role families present with at least the Plan 049 minimum counts,
globally unique role names each with a meaning and a consuming plan, and a
demanding-surfaces matrix whose entries name existing manifest flow/screens
and only known variant sets.

```bash
node tools/check-ui-semantic-roles.mjs
node tools/check-ui-semantic-roles.mjs --check
```

## check-recovery-invariants.mjs

Parses the executable JSON contract in
[`docs/recovery-week-policy.md`](../docs/recovery-week-policy.md) through
`recovery-policy-contract.mjs`, then recomputes approved Rule B over the 20
Plan 047 review compilations in `test/fixtures/program-families-v1.json`.
The reviewed fixture table is an independent expected-output oracle, so a
rounding, pattern, band, or allowlist mutation cannot update its own expected
answer. The check covers determinism, optional removal, canonical primary-
pattern coverage with rescue, the two-pattern/Yes eligibility gate, the
persisted reassessment enum, and overlay representation. It also mutates
protected rounding, reducible rounding, primary-pattern order and mapping, the
version allowlist, checkpoint answers, and reassessment outcomes; each
negative control must be rejected with a semantic message.

```bash
node tools/check-recovery-invariants.mjs
node tools/check-recovery-invariants.mjs --check
```

`recovery-policy-contract.mjs` is a planning/test helper only. Production
runtime code must consume the versioned policy through the future Plan 052
domain boundary rather than importing this tool.

## check-canonical-contradictions.mjs

Phase 0 contradiction, path, and schema-consumer gate over 24 current-tense
governing documents (frozen source-evidence reports and old plan bodies are
out of scope by design). It fails on stale live-policy phrases (no-card
rule, pinned cache example, stale READY states, unqualified never-uploads
outside the wholesale/quoted carve-outs), rejected-claim reintroduction
outside the register/sequence/audit, stale five-tab policy, and missing
canonical anchors. Downstream vocabularies are derived from the owning plans
at check time — Plan 052's record/overlay/kind fields, Plan 053's clone
fields, states, and endpoint paths, Plan 058's type steps, radii, elevations,
progress dimensions, and colors — and each extracted token must appear in the
corresponding Phase 0 contract, so downstream edits fail here until the
contract follows. It also asserts every child plan's dependency/atomic/STOP/
gate sections and resolves relative doc links across the scope docs plus
every plan file. Lifecycle rules beyond vocabulary are pinned as named
anchors: terminal `claimed-expired` with no silent Safari resume in ADR 0013
and Plan 053, tombstone retention through the polling margin, sealed
inbound/outbound credential ownership, slot+movement
overlay identity, the closed `recovery_week` enum (hyphenated code forms
fail), deletion-only-on-verified-import wording, documented v1/v2/v3 setup
formats, and a Next-free backlog without stale Now-scoped claims.

```bash
node tools/check-canonical-contradictions.mjs
node tools/check-canonical-contradictions.mjs --check
```

## transition-mapping-oracle.mjs

The compiler-grounded transition oracle derives the exhaustive three-pass slot
mapping (including optional same-template slots), emits successor-only and
removed day identities in canonical order, and reconstructs all three
`diff.days`, `diff.exercises`, and `diff.prescriptions` collections from the
real review compilations. Closed reason vocabularies reject fabricated prose.
The contradiction checker and the negative-control harness share this
validator; they do not maintain separate expected mappings.

## build-transition-fixture.mjs

Rebuilds `test/fixtures/transition-proposal-v1.json`, its embedded example in
`docs/block-transition-provenance.md`, and the optional-slot sibling fixture
from `test/fixtures/program-families-v1.json`. It preserves reviewed reasons,
derives every identity/order/snapshot, and recomputes the proposal hash.

```bash
node tools/build-transition-fixture.mjs
node tools/check-transition-mapping-negative-controls.mjs
```

The negative harness sends isolated pair/addition/removal ordering, earliest
pairing, identity, movement, structure, enum, hash, deleted-day-diff,
deleted-prescription-diff, fabricated-reason, and successor-only-day mutations
through the same oracle. It also validates all 40 real same-family descending
sibling combinations and the five compiler-enumerated successor-only-day
cases. It must reject each mutation and accept the repaired artifacts.

## canonical-hash-core.mjs

Shared prototype-safe canonicalization for the two hash contracts: `deepClone`
(walks own keys, rejects `__proto__`/`constructor`/`prototype`) and
`canonicalJson` (recursively sorted keys, own enumerable properties, UTF-8,
no whitespace). Both hash helpers import it — there is exactly one
canonicalization implementation.

## canonical-proposal-hash.mjs

Computes and verifies `proposalHash` for
[`docs/block-transition-provenance.md`](../docs/block-transition-provenance.md):
lowercase hex SHA-256 over the proposal's canonical preimage (the proposal
minus `proposalHash`/`status`/`confirmedAt`/`archiveId`, with set-like
evidence arrays deduplicated and sorted, and `slotMapping` prose excluded).
Verifies `test/fixtures/transition-proposal-v1.json`, proves frozen inputs
are accepted without mutation, and rejects hostile keys.

```bash
node tools/canonical-proposal-hash.mjs            # print the digest
node tools/canonical-proposal-hash.mjs --check    # verify + mutation/hostile proofs
```

## canonical-clone-hash.mjs

Computes and verifies `integrity.canonicalPayloadHash` for
[`docs/adr/0013-temporary-install-transfer.md`](../docs/adr/0013-temporary-install-transfer.md):
lowercase hex SHA-256 over the envelope minus the hash field itself. Verifies
`test/fixtures/install-transfer-clone-v1.json`, generated by
`build-clone-fixture.mjs`, against the digest the tool and ADR 0013 record.

```bash
node tools/canonical-clone-hash.mjs               # print the digest
node tools/canonical-clone-hash.mjs --check       # verify + mutation/hostile proofs
```

## check-canonical-hash-semantics.mjs

Runs an independent canonical-JSON oracle against both hash helpers. It checks
scalar and ordered-array changes, proposal set-like normalization, lifecycle
exclusions, the clone integrity self-field exclusion, frozen-input
nonmutation, and rejection of `__proto__`, `constructor`, and `prototype`.

```bash
node tools/check-canonical-hash-semantics.mjs
```

## build-clone-fixture.mjs

Regenerates `test/fixtures/install-transfer-clone-v1.json` through the actual
application path (see `app-runtime-harness.mjs`): Generate's answer mapping and
the canonical generator produce a one-cycle program, DraftV2 compiles one
completed set into a metric History row, `normalizeLoaded` normalizes the
state, and the production `storageIO` writer and
`readLocalStatus`/`readIdbStatus`/`chooseSnapshot` reader boundary round-trip
it. It then boots `telemetry.js` against the same storage, proves the UUID-v4
identity is preserved, and fills the canonical digest through
`canonical-hash-core.mjs`. Update the digest recorded in ADR 0013,
`canonical-clone-hash.mjs` and `check-canonical-hash-semantics.mjs` after a
deliberate regeneration.

```bash
node tools/build-clone-fixture.mjs
node tools/canonical-clone-hash.mjs --check   # always verify after regenerating
```

## review-pt-names-server.mjs (owner-only, issue #315)

Run this from a checkout containing Plan 067's complete catalog:

```bash
node tools/review-pt-names-server.mjs
# Open http://127.0.0.1:8765/
```

Optional port: `node tools/review-pt-names-server.mjs 8766`. The server binds **only**
to `127.0.0.1` and accepts same-origin writes; it is not part of the PWA, CI
preview, service worker, or public Pages deployment. Do not expose this port
through a public tunnel or reverse proxy.

The local page shows the queue grouped by equipment on the left, the current
exercise in the middle, and similar reviewed names and draft variants on the
right so terminology stays consistent. The Portuguese name is edited in place
and aliases are chips. `Enter` approves, with any edits, including from inside
the name field. `S` skips, `←` goes back, `Z` undoes an approval made in this
session, and `?` lists every shortcut. On a phone, swipe right to approve or
left to skip. Skipped entries remain drafts. An approval
removes the UUID from `exercise-names-pt-draft.json`, creates a reviewed entry
in `exercise-catalog-curation.json`, and runs `build-exercises.mjs` to
regenerate `exercises.js` and `assets/exercise-catalog.json`. The server
rejects stale, duplicate, or malformed approvals and restores the original
input/generated files if the build fails. No approval is automatically made
by starting the server. Edits are local Git changes: review the diff before
committing them.

Optional confidence scores: start the server with `REVIEW_PT_SCORES=<path>` to show
an external reviewer's score (0–100), short analysis, and suggested name on each
card and in the queue. The queue then starts lowest score first; untick
"Menor nota primeiro" to return to the equipment grouping. The file is
`{"schemaVersion":1,"model":"…","entries":{"<uuid>":{"namePt":"<scored draft>","score":0,"analysis":"…","suggestion":"…"|null}}}`.
A score is shown only while its `namePt` matches the current draft. "Usar" only
fills the name field; nothing is approved without the reviewer. The scorer
itself is not part of this repository.

```bash
node --test test/review-pt-names.mjs
node tools/build-exercises.mjs --check
node test/exercise-library.mjs
```

## vendor-exercise-gifs.mjs

Copies the Gym visual animations that `exercise-gif-matches.json` assigns to
catalog movements out of a local clone of hasaneyldrm/exercises-dataset (at the
commit pinned in the script) into `assets/exercise-gifs/`, derives each one's
first frame into `assets/exercise-stills/` with ffmpeg (lossless WebP), and
writes `tools/exercise-gifs.json` with both hashes. Licence and attribution
terms are in `NOTICE.md`. `build-exercises.mjs` reads the manifest: a movement
with an animation gets its still as `media`, and a `similar` one its
`mediaShown` codes.

```
node tools/vendor-exercise-gifs.mjs <path-to-dataset-clone>
node tools/vendor-exercise-gifs.mjs --check
```

### exercise-gif-matches.json

The reviewed decision for each catalog movement that shows an animation. A
movement absent from it shows its illustration or the empty tile. Each entry
names the dataset animation and one tier:

- `exact`: the same movement, equipment class, body position and laterality.
- `variant`: as exact, differing only in something the animation cannot show or
  barely shows: tempo, pauses, rep scheme, a small grip or stance width change,
  a bench angle within about 15°, a cue, a handle on the same cable station.
  Pin-loaded and plate-loaded machines count as the dataset's lever machine.
- `similar`: the same movement (same joint actions along the same path) with
  one or two visible differences, each named by a `differences` code from
  `DIFFERENCES` in the script. The page prints them under the animation. An
  equipment code is allowed only when the load sits in the same place and moves
  along the same path.

Never a different exercise for the same muscle, an added or missing object
(ball, box, band), or more than two differences. The 2026-11-25 set was built in
three passes: a reviewer per movement with the full dataset and the start/end
frames, an independent verifier on every exact and variant pair, and a final
check of every similar pair and every verifier rejection. Edit an entry only
after looking at the animation's frames.

## build-exercises.mjs

Generates the compact synchronous picker index in `exercises.js` and the full
local detail asset at `assets/exercise-catalog.json` from the committed Plan
067 corpus. It has no package dependencies and makes no network requests.

```bash
node tools/build-exercises.mjs
node tools/build-exercises.mjs --check
node tools/build-exercises.mjs --report
```

`exercises.js` holds only the UUID and canonical name, display name, searchable
aliases, optional source search boost, and reviewed media path/background. Its
aliases include the source's alternative-name records plus explicit Portuguese
terms. The full raw object retains every equipment, metric, muscle, movement,
ROM/stability, prerequisite, role-tier, and reference field in
`assets/exercise-catalog.json`. The latter is fetched locally only when a
consumer calls `RepForgeExerciseCatalog.load()`. `exercises.js` embeds a
generated SHA-256 pin of the exact detail-asset bytes; the runtime verifies it
before exposing a snapshot, so a stale or malformed asset cannot be paired with
the current compact index.

### Reviewed mappings

`exercise-catalog-curation.json` maps raw exercise UUIDs to Portuguese display
names, Portuguese search aliases, and optional existing illustration IDs. Each
mapping names the exact canonical source name too; generation stops if that
identity changes. Names are never used to join an exercise to another record.

The generator does not translate or infer muscle, pattern, equipment, or
progression labels. It leaves uncurated display names in their canonical source
language and uses exact UUID references from the raw snapshot when resolving
alternative names or detail objects.

The runtime is `exercise-catalog.js`, exposed as
`window.RepForgeExerciseCatalog` and through CommonJS for Node proofs. It shares
one promise for the versioned local asset fetch. `snapshot()` returns the raw
`{exercises, uuidIndex, generatedAt}` object after load. Lookups return raw
records; `metricsFor()` resolves metric UUIDs to their original objects.
`equipmentClosure()` expands plural-to-singular links transitively.
`isAvailable()` treats each resistance/support list as OR alternatives, each
referenced group as requiring all members, and requires both lists to pass.
`resolveName()` matches canonical names before display/source aliases and
returns all matches when an alias is ambiguous; it never fuzzy-matches.

The Plan 067 replacement uses raw UUID identity. `LEGACY_LIBRARY_IDS` remains
an empty public object during migration so old short IDs are not silently
repointed to new movements.

`--check` compares both generated files byte for byte with the deterministic
build output. `test/exercise-library.mjs` checks source counts and references,
compact-index equality, the empty-tile behavior, the reviewed media map, and
the browser cache inventory.

### Artwork

Twenty of the existing 96 licensed illustrations have explicit raw UUID
mappings with exact canonical-name guards. The other 1,325 exercises render the
established empty tile. The remaining 76 licensed files stay unreferenced; no
new images, initials, silhouettes, or placeholders are generated.

Each mapped entry also carries `mediaBg`, the paper colour that illustration is
drawn on, which the exercise detail page uses as the field behind the artwork so
the opaque square dissolves instead of reading as a pasted tile. The shipped set
spans `#E3D4BE` to `#F4EDE1`, so this cannot be one constant — see
`docs/design/exercise-detail-illustration.md`.

## sample-media-bg.mjs

Rewrites `exercise-media-bg.json`, the `libraryId → #rrggbb` map that
`build-exercises.mjs` reads for `mediaBg`. It samples the empty border ring of
each file and takes the median.

```bash
(cd test && npm ci && npx playwright install chromium)   # once
node tools/sample-media-bg.mjs           # rewrite the JSON
node tools/sample-media-bg.mjs --check   # fail if it has drifted from the files
```

The illustrations are lossy VP8, Node ships no image decoder, and Taurifer has
no application dependencies — so this borrows the Chromium the browser suites
already pin, as `build-brand-mark.mjs` does. The artwork set is
closed, so it is a maintenance script rather than a build step: run it only when
the files change. Its output is committed and may be hand-corrected; the build
reads the file and never re-derives it. `build-exercises.mjs` fails if any
mapped id has no colour or an id has a colour but no artwork, and
`test/simulation.mjs` (full lane) decodes every file to confirm each recorded
colour really is that drawing's paper.

## capture-ui-screens.mjs

Rewrites `docs/ui-screens/screens/` — the phone-frame catalog UI and Brand
Designers use as the visual source of truth. Agents must re-run it whenever a
user-visible surface changes (see [`docs/ci.md`](../docs/ci.md) and `docs/ui-screens/README.md`).

```bash
python3 -m http.server 8000
(cd test && npm ci && npx playwright install chromium --with-deps)   # once
node tools/capture-ui-screens.mjs
```

The screen list, the variant matrix and every output path come from
`docs/ui-screens/manifest.json`. Each screen names a scenario in
`tools/ui-screens/screens-app.mjs` or `tools/ui-screens/screens-onboarding.mjs`
that drives the real controls; nothing renders a fixture. Every capture gets an
isolated context with service workers blocked, a pinned clock, locale and
timezone, so a previously installed shell can never serve stale code into the
evidence.

The catalog is **mobile only** — the manifest rejects a non-phone viewport.
Onboarding is covered state by state across every route in `ROUTE_STEPS`, not
just each route's entrance, and onboarding frames also record a normalized
semantic snapshot (`docs/ui-screens/entry-semantics.json`) so a copy or role
change is caught without depending on glyph pixels.

Options:

```bash
node tools/capture-ui-screens.mjs --flow onboarding-build   # one flow
node tools/capture-ui-screens.mjs --screen today/day-picker # one screen
node tools/capture-ui-screens.mjs --canonical               # one frame each
node tools/capture-ui-screens.mjs --keep-going              # report, don't abort
```

Every capture runs the rendered-copy, document/component-overflow, non-overlap,
and intentional-scroller contract after its stable production scenario. The
manifest's narrow `catalogChecks` metadata documents the only intentional
scrollers; a marker alone is never an allowance.

A filtered run merges into a copy of the committed catalog, so the folder on
disk stays complete. Nothing replaces committed evidence until every requested
capture succeeds. Do not hand-edit the PNGs.

## check-ui-screens.mjs

The registration gate. Fails when a registered frame is missing, an
unregistered PNG is sitting in the tree, a screen has no capture scenario, a
scenario is not in the manifest, or a frame was captured at the wrong pixel
size.

```bash
node tools/check-ui-screens.mjs           # release gate
node tools/check-ui-screens.mjs --report  # list gaps, exit 0
```

## compare-ui-screens.mjs

Compares a regenerated catalog with an immutable copy of the committed one. CI
makes that copy, captures, runs the registration gate, then runs this. The
comparator walks **every** manifest-declared PNG — not one favoured subtree —
requires dimensions to match the manifest exactly, and compares a fixed 96×128
sample grid using colour, luminance-edge, and luminance-histogram features. It
also compares the normalized semantic snapshots exactly.

PNG bytes are intentionally not compared: Chromium font rasterisation and
anti-aliasing can differ between hosted runners while the rendered UI remains
the same. A cell counts as changed only above an 8% colour delta; the default
gate rejects broad changes (more than 4.5% of cells or a 3.5% mean colour
delta), coordinated edge changes, and a 16% luminance-histogram delta.
CI uses stricter thresholds: no cell above the 8% delta may change. It also
checks the full-resolution difference after a one-pixel erosion, using an
8/255 channel threshold. A four-connected interior must contain at least
128 pixels and span 8 pixels in both axes to fail (4 CSS pixels at catalog
DPR 2). Disconnected text edges are never added together.

For differences with an interior but no large filled region, CI compares
local edge positions. It allows a three-pixel raster fringe, rejecting
unmatched regions of at least 64 pixels spanning 8 pixels in both axes.
A second, one-pixel match catches compact digit changes: at least 9 unmatched
pixels spanning 3 pixels in both axes and covering 70% of their bounding box.
Long thin fringes and sparse edge flecks do not qualify. Reports include each
retained region's bounds, pixel count and edge-match radius.

A rule or outline one CSS pixel thick leaves no interior after the erosion, so
CI also measures straight runs of changed pixels before it. A run of 64 pixels
(32 CSS pixels) along one row or one column fails, and the report names its
start, direction and length. The limit sits between the tallest glyph stem seen
as raster noise (41 pixels) and the shortest real line known to have been
missed (104 pixels). Both cases are fixtures.

These checks catch small controls, changed corners, fills, shadows and thin
content changes while tolerating glyph rasterisation. Default comparisons keep
the aggregate thresholds above. The self-tests retain the deliberately stale
430 px execution-mode control and small RGB crops of real changes and real
raster noise in `test/fixtures/catalog/`; the crops are test fixtures, not
catalog baselines.

```bash
baseline="$(mktemp -d)"
cp -a docs/ui-screens/screens "$baseline/"
cp -a docs/ui-screens/entry-semantics.json "$baseline/"
chmod -R a-w "$baseline"
cleanup() {
  chmod -R u+w -- "$baseline" 2>/dev/null || true
  rm -rf -- "$baseline"
}
trap cleanup EXIT
node tools/capture-ui-screens.mjs
node tools/check-ui-screens.mjs
node tools/compare-ui-screens.mjs \
  --baseline "$baseline/screens" \
  --baseline-semantic "$baseline/entry-semantics.json"
```

The manifest, gate and comparator self-test runs with:

```bash
node test/ui-screens.mjs
```

## build-brand-mark.mjs

Renders `assets/brand/mark.png`: the Taurifer yoke with no paper under it, at
192×192 (the 48 CSS px the first-run gate draws, at 4×).

```bash
(cd test && npm ci && npx playwright install chromium)   # once
node tools/build-brand-mark.mjs
```

`icons/icon.svg` paints its own warm ground (`#EFE5DF`) as one full-bleed rect,
which is right for an app icon and wrong inside the app: on the gate's paper
(`#F4F2EF`) it reads as a plate around the mark. CSS cannot reach inside an
`<img>` to hide that rect, so the ground comes off in the render instead — this
removes exactly that one path and rasterises everything else, borrowing the
same pinned Chromium as `sample-media-bg.mjs`. It refuses to run if the source
no longer paints exactly one ground of that colour, because that means the mark
itself changed. Re-run it when a new mark lands; the output is generated art,
replaced wholesale and never hand-edited (`docs/brand-guide.md`, "The mark").

## setup-worktree.mjs

Gives a fresh checkout the pinned test packages (TypeScript, Playwright,
fast-check). `node tools/setup-worktree.mjs` installs them once per
`test/package-lock.json` in the user cache and links `test/node_modules` to
that install, so a second worktree takes a moment and no disk. It replaces a
link to another worktree's folder, which breaks when that worktree is removed,
and leaves a real `test/node_modules` folder alone.

## bump-revisions.mjs

Moves every revision the branch's changed files need, in one step:

```bash
node tools/bump-revisions.mjs           # write them
node tools/bump-revisions.mjs --check   # name what is missing, write nothing
```

A changed script or stylesheet gets a new `?v=` in `index.html`, the same URL in
the `sw.js` precache list, and a new `CACHE`. A changed file that the trainer
site ships moves `REVISION` in `studio/studio-assets.js` and its recorded
fingerprint in `studio/test/sw.test.mjs`. The number is the next one above main
and above every branch pushed in the last two weeks, with or without a pull
request; a number this branch holds alone is kept. To use an assigned number,
write it in `CACHE` first. After merging main, take either side of a conflicting
revision line and run it again: files only main changed get main's revision.

Two branches that choose before either is pushed take the same number. Once both
are pushed, `check-inventories.mjs` fails in each; the first to run this command
moves, and the other keeps its number. CI does not check this, so run
`next-revision.mjs --pr <n>` before a merge.

## next-revision.mjs

Prints the next free `CACHE`/script revision for a PR. Parallel PRs share one
revision line: `const CACHE = "repforge-vN"` in `sw.js` and the `?v=N` query
revisions in `index.html` ([`docs/ci.md`](../docs/ci.md), "Service worker caching and asset revisions"). A
tree's revision is the highest of those numbers, and an open PR claims it only
when it is above main's.

```bash
node tools/next-revision.mjs            # main, every claim, next free
node tools/next-revision.mjs --pr 622   # keep #622's claim if no other PR holds it
node tools/next-revision.mjs --json     # the same plan as JSON
```

It reads main and each open PR head through `gh`, so it needs an
authenticated `gh` and changes nothing. A new number also skips the branches
pushed to origin in the last two weeks without a pull request. Collisions (two
PRs holding the same number) are listed. `bump-revisions.mjs` writes the number.
`--input state.json` replays a recorded state without `gh`;
`test/ci.mjs` covers the rules (the "next-revision:" tests).

## Critical verification

Pull requests verify rendering through the 21-cell matrix in `critical-ui.mjs`,
executed by `test/ui-system.mjs`. It shares one production frame between
pixel/semantic comparison and live role checks. The exhaustive sweeps run in the
full lane (`ci-full`) on every push to main, nightly and on demand:
`check-ui-system --shard k/n --frames` audits every state in light/English and
dark/Portuguese and compares the app frames it renders, and `capture-ui-screens
--verify --shard k/n --without-role-frames` compares all the others; a pull request runs them over the states
its change can affect (`REPFORGE_CATALOG_SCREENS`, set by the targeted full
lane in `docs/ci.md`). See `docs/test-suite-redesign.md` and its ledger.

## fetch-ci-captures.mjs

When the critical matrix or a catalog verify stripe renders a frame that differs
from the committed one, CI publishes it (`ci-captures.mjs`) as a
`ci-captures-*` artifact. `node tools/fetch-ci-captures.mjs <run-id>` downloads
them with `gh`, refuses frames rendered from another commit than `HEAD` and any
path that is not a registered catalog frame, and writes them under
`docs/ui-screens/screens/` for review. `--dry-run` only lists them.

## check-doc-references.mjs

After removing documentation, reject working-tree links and code pointers to
removed files. The check scans tracked and untracked text consumers, resolves
relative paths, and derives removals from the supplied base without storing a
second document inventory.

```bash
node tools/check-doc-references.mjs --base origin/main
```

`test/ci.mjs` proves that stale Markdown and code references fail and that
redirecting them to a retained document passes.
