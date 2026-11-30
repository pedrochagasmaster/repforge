# Taurifer generative properties

These properties exercise the current browser-free production modules with
fast-check. They cover protocol and algorithm boundaries that are costly to
enumerate in a browser. Product journeys remain in the production-backed
Playwright suites.

The test dependency is pinned under `test/`. The app gains no dependency,
build step, or served file.

## Running

```bash
cd test
node generative/run.mjs
node generative/run.mjs --profile ci
node generative/run.mjs --profile deep
node generative/run.mjs --profile campaign
node generative/run.mjs --list
node generative/run.mjs --filter "setup links" --seed 12345
```

The default profile runs 100 examples. CI runs 300. Deep and campaign profiles
run 1,000 and 5,000. `REPFORGE_GENERATIVE_PROFILE` selects the default profile;
`REPFORGE_GENERATIVE_SEED` pins the master seed. CI derives a stable seed from
the exact source SHA when no explicit seed is supplied. A property failure
prints its seed and shrink path for replay.

These tests use pure Node and do not start a browser or static server.

## Test surface

`adapters/domain-adapter.mjs` loads `shared-setup.js`, `program-compiler.js`,
`progression-engine.js`, `exercise-metrics.js`, and the committed
`assets/exercise-catalog.json`. The compiler receives that same raw UUID
snapshot and remains the sole owner of ProgramDefinition validation. Metric
IDs, definitions, units, and compositions come from `exercise-metrics.js`.
No property scrapes `app.js`.

| Property module | Contract exercised |
| --- | --- |
| `canonicalization.mjs` | Canonicalization is idempotent, independent of input key order, preserves keys and array order, does not mutate input, and rejects unsafe leaves. |
| `setup-links.mjs` | v4 encode/decode preserves the canonical proposal, validates to a fixed point, refuses performed/device-state pollution, and respects the hard size ceiling. |
| `schema-boundaries.mjs` | Current settings and ProgramDefinition numeric fields stay finite and bounded; junk, dangerous keys, versions, and deep structures fail safely. |
| `identity.mjs` | Exact raw exercise UUIDs, source metric order, and compiler-approved custom definitions survive v4; unknown IDs and retired short aliases never resolve. |
| `malformed-inputs.mjs` | v4 decode is total over hostile input, over-limit envelopes fail early, and unsupported v1/v2/v3 inputs preserve their exact source string. |
| `progression-metrics.mjs` | The current metric recommendation API is deterministic and pure over source metric compositions, preserves actual value records, and never invents load/repetition targets for time/distance movements. |
| `workout-draft-store.mjs` | Acknowledged and uncertain DraftV2 aggregates survive generated saves, stale saves, removals, fault/quota injection and boot reconciliation without loss or invention. |
| `draft-store-model.mjs` | The DraftV2 store, driven through production interfaces by one or two tabs with fresh module state over shared fake storage, keeps invariants DS0–DS8 through saves, stale saves, removals, finishes, destructive program changes, storage faults, legacy writers, corruption, reboots and scheduled lock interleavings. |
| `program-compiler.mjs` | The actual compiler replays seeded requests against the raw UUID catalog, validates every result, preserves exact source metrics and null coefficients, and returns typed failures for arbitrary JSON. |

The setup arbitraries create small complete seven-day ProgramDefinitions so
the v4 lossless properties usually exercise successful URL encodes. Larger
payload refusal and the representative ≤700-character URL are proven in
`test/shared-setup-unit.mjs`.

## Failure records

When search finds a real defect, add a readable deterministic test beside the
production module when possible. Keep a seed/path record only for failures that
depend on a pathological shape, long action sequence, or rare ordering. A
regression fixture must describe a current production contract; old fixture
schemas do not stay merely because they once had a property.

`model/canonicalize.mjs` remains independent of `shared-setup.js`, so equality
checks do not trust the implementation under test to define its own oracle.

## DraftV2 store search

`workout-draft-store.mjs` drives the shipped `DraftStore.compareAndSwapV2`,
`removeV2` and `reconcileV2Checkpoint` interfaces with Map-backed localStorage
and sequential Web Locks callbacks. It exercises the draft store only, not
state journals, cross-tab scheduling or the browser's storage implementation.
Draft creation, edits, serialization and parsing use `workout-draft.js`.
The harness supplies the store's hidden `workoutDraftFault` global and restores
its globals after each journey.

The independent model tracks the last acknowledged aggregate and proposals
with uncertain outcomes. Generated journeys contain 1–40 weighted save,
stale-save, removal, fault, quota and reboot actions, followed by a final
reconciliation. Every action checks canonical validity and checkpoint validity;
stale saves must preserve exact bytes. Reconciliation may recover only an
acknowledged or pending aggregate. Failed boot repair keeps its uncertain
proposals until a later successful repair.

Quota faults can skip one matching write before firing. This reaches canonical
publication and final checkpoint writes: the canonical key is also the prefix
of the checkpoint key, so failing its first prefix match would only exercise
the pending checkpoint. Fixed journeys in `test/generative/self-test.mjs`
prove each injection fires, including both sides of canonical removal, and
negative controls prove the oracle rejects lost publication, accepted stale
writers, reboot loss and phantom drafts. These contracts run in the existing
registered generative self-test command; generated search runs in the existing
CI generative lane.

```bash
node test/generative/run.mjs --profile ci --filter "draft store" --seed 612009
node test/generative/run.mjs --profile deep --filter "draft store" --seed 612009
node --test test/generative/self-test.mjs
```

New production counterexamples belong in an issue with their shrunk sequence,
seed and path, plus an explicitly skipped regression naming that issue. This
slice never changes production code to make a counterexample pass.

## DraftV2 store model search

`properties/draft-store-model.mjs` generates command lists. `model/draft-store-model.mjs` plays them against
`model/draft-store-platform.mjs` and checks them against an independent record of what the store acknowledged. It
extends the single-instance search above. Each tab, and each tab after a reboot, is a fresh evaluation of the
production `durable-state.js` source with its own module state (persistence head, journal writer, write queue). All
tabs share one in-memory `localStorage`, one IndexedDB replica and one Web Locks manager. Nothing in the model
reimplements the store.

### Commands

| Command | Production interface |
| --- | --- |
| `start`, `save` | `DraftStore.compareAndSwapV2` (`expectedRaw: null` for a create; draft identity plus revision for an edit made with `workout-draft.js`) from the tab's in-memory view |
| `stale` | the same call with a stale revision or a wrong draft identity; it must be refused and change no byte |
| `remove` | `DraftStore.removeV2` |
| `finish` | `enqueueStateChange` with a session log row and a `clear-draft` effect (`abort-changed`), as the workout finish does |
| `programChange` | `enqueueStateChange` with a program edit and `clear-draft` of the draft read at that moment: the destructive change with the provisional `_storageDraftTransaction` marker, queued `:pending:` writes and `:closing:` markers |
| `hook` | arms the `workoutDraftFault` point (`before`/`after-canonical-write`, `before`/`after-canonical-remove`) for the tab's next command |
| `storageFault` | the next matching `setItem`/`removeItem` throws or raises `QuotaExceededError`, or a `getItem` throws or returns garbage, on the draft, checkpoint, sidecar, closing, journal or state key, after `skip` matching calls |
| `full` | lowers the storage quota to the current use plus a little room for the next command |
| `legacyWrite`, `corruptStored` | an older worker writes flat pre-V2 draft bytes, or the draft or checkpoint bytes are corrupted at rest |
| `refresh` | the tab re-reads the draft (`DraftStore.readRaw`) |
| `race` | runs one draft command in each tab concurrently. Its `schedule` picks which tab's waiting lock request is granted next |
| `reboot` | drops every tab and lock, opens fresh tabs over the same bytes, and boots each like `app.js`: `resolveBootReplicas`, `resetPersistenceBase`, `DraftStore.promote`, `reconcileV2Checkpoint`, then legacy migration through `compareAndSwapV2` |

Every journey ends with a reboot. Between commands, each tab adopts committed state (the app's storage event) and, after
a refusal or failure, reloads the latest draft (the app's `reloadLatest`). A tab's program context is stale only
inside a race. Its draft view may stay stale across commands, which is what the compare-and-swap exists for.

### Fake platform

`localStorage` counts key plus value against a quota and injects one armed fault at a time. The IndexedDB fake
completes requests on microtasks. The lock manager grants nothing on request. `settle()` drains microtasks, grants one
grantable request (only the oldest waiting request of each tab per lock name, so a tab's own requests keep their order)
and repeats. Work that is outstanding with nothing grantable is reported as a deadlock. The clock moves one second per
command and drives the journal order; ids come from a counter. A seed therefore replays exactly.

### Invariants

A violation throws an assertion whose message starts with the invariant name. Its details include the store's
canonical, checkpoint, recovery and marker keys and the last twelve trace steps.

| Name | Statement (derived from `docs/contracts/storage-and-state.md`, `docs/durable-state-reconstructed-model.md` and the code) |
| --- | --- |
| DS0 total | No store call throws, and every outcome status is one the store documents. |
| DS1 checkpoint state | The checkpoint bytes are absent or a record `readV2Checkpoint` accepts. After a settled boot, canonical stands in the protocol relation: `committed` ↔ its raw; `pending` ↔ base or raw; `pending-removal` ↔ raw or absent; `tombstone` ↔ absent; no checkpoint ↔ no V2 draft. |
| DS2 acknowledged save | An applied save publishes its exact aggregate. After every boot, canonical is the last acknowledged value or a proposal whose outcome was uncertain (a session that was saved may clear it). After an unsettled boot, the acknowledged value may instead still be durable in a sidecar, the checkpoint or recovery bytes. |
| DS3a refusal | A refused draft command (`stale`, `missing`, `checkpoint-conflict`, …) changes no durable byte. A stale or wrong-identity save is never applied. |
| DS3b rejected transaction | A rejected state transaction that reports itself settled leaves the state content and the draft value unchanged. The revision advances, foreign canonical bytes may be retained as recovery bytes and replaced by the acknowledged value, an acknowledged staged write may be promoted, the checkpoint may be repaired to vouch for the resulting acknowledged bytes, and older markers may be cleaned. No marker is added. |
| DS4 no resurrection | Canonical never again holds a draft whose removal or finish was acknowledged. |
| DS5 fault validity | Canonical bytes are absent, a valid DraftV2 aggregate, bytes a foreign writer put there, or bytes also retained as recovery bytes. |
| DS6 compare-and-swap | An applied save, removal or committed clear starts from the acknowledged value (a clear of an already-absent draft is a no-op). Within one interleaving, two tabs never both mutate the same base. |
| DS7 recovery retention | Boot never replaces or removes foreign or unacknowledged canonical bytes without retaining them as recovery bytes. A store-written value may give way to the acknowledged value or a pending proposal, and migration may convert a legacy draft. |
| DS8 bounded storage | After a boot that settled, no `:pending:`, `:closing:` or `repforge_pending_v1:` marker remains and storage holds only the state, draft, checkpoint and recovery keys. Long sequences therefore cannot accumulate markers. |

### Running and replaying

```bash
cd test
node generative/run.mjs --filter "draft store model"                      # smoke: 40 journeys per suite
node generative/run.mjs --profile ci --filter "draft store model" --seed 612009
node generative/run.mjs --profile deep --filter "draft store model" --seed 612009
node generative/run.mjs --profile deep --property "<exact suite name>" --seed <master seed> --path <path>
```

A suite may size itself per profile (`runs` in its definition); these suites run 40, 120, 1,500 and 6,000 journeys
for smoke, ci, deep and campaign, with up to 40 commands each. On the 2-core devbox, `ci` adds about 2.5 seconds for
both suites to the scheduled `run.mjs --profile ci` command, and `deep` takes about 26 seconds. A failure prints the
`REPLAY` line, and the row's `counterexample` holds the command list. To replay a command list directly:

```bash
node -e 'import("./test/generative/model/draft-store-model.mjs").then(m => m.runDraftStoreModel(COMMANDS, { tabs: 2 }))'
```

Read a counterexample from its message. The invariant name and statement come first. `store` summarizes the bytes as
`draftId@revision` for drafts and `raw:` for foreign bytes. `trace` lists each command's tab, operation, outcome status
and the base it started from, and each boot's replica decision, reconciliation status, migration, and the canonical
value after replica resolution and after promotion. Tab numbers grow across reboots: tabs 2 and 3 are the second boot's
tabs 0 and 1.

### Known production defects

`regressions/draft-store-known-failures.mjs` lists the production defects this search found, each with its issue, its
minimized command list and an exact `matches(evidence)` predicate. A matching violation is recorded in `world.known` and
ends that journey's checks (later checks would only report the defect's consequences). Any other violation of the same
invariant still fails. `self-test.mjs` replays every entry: it must still reproduce, and it must fail with the list
emptied. When production is fixed that test goes red, and the entry is deleted. Open entries: #885, #886, #887, #889,
#890 and #901. #888 is fixed; `self-test.mjs` replays its race for a finish and a program change.

### Where the documents and the code disagreed

The model follows the code and says so. Two of the three were resolved on 2026-11-29 by the owner in favour of the
code, and the documents were corrected; one stays open.

- Resolved (2026-11-29, in favour of the code): `docs/durable-state-reconstructed-model.md` said a rejection whose cleanup
  fails "remains `deferred_pending`". The code reports `kind: "rejected_conflict"` with `settled: false`,
  `deferred: true` and `recoveryPending: true` when the draft rollback cannot finish (`compensationPending`), and
  `deferred_pending` only when the journal or a closing marker cannot be removed (`pendingJournalCleanup`). The document
  now says both, citing `normalizeDurableOutcome` and `executeDraftTransaction`. The model treats a rollback that cannot
  finish as uncertain, not as a refusal.
- Ruled, not yet implemented: `docs/contracts/storage-and-state.md` says that, during a destructive change, "the exact
  captured draft is cleared". The code treats a `clear-draft` whose draft is already absent as satisfied, so a stale tab's
  finish of a draft that another tab removed still commits and logs the session. The model counts that clear as a no-op.
  The owner ruled on 2026-11-29 that discard wins: that finish is refused and logs nothing. The contract says so; the
  code does not yet (`docs/backlog.md`, Bugs after alpha).
- Resolved (2026-11-29, in favour of the code): the reconstructed model said a rejected conflict leaves "State …
  unmutated". Rejected transactions do write draft bytes: they retain foreign bytes as recovery bytes, promote
  acknowledged staged writes and re-vouch the checkpoint, and a rollback writes the previous state at the next revision.
  The document now says what rollback writes and why. DS3b allows exactly those writes.

### What passing establishes, and what it does not

Passing shows that, for the generated command lists, the shipped `DraftStore` and transaction engine keep DS0–DS8
through: every `workoutDraftFault` point; throw, quota and garbage-read faults on each draft, checkpoint, sidecar,
closing-marker, journal and state key; a full quota; legacy and corrupt bytes at rest; reboots between any two
commands; and every cross-tab lock-grant order for two concurrent draft commands.

It does not cover:

- IndexedDB faults: replica writes always succeed.
- Faults on `repforge_draft_v1:recovery` itself. The host swallows a failed recovery write.
- A crash inside a synchronous section. Reboots fall between commands; the fault hooks stand in for crash points.
- More than two tabs, or interleavings other than lock-grant order. A tab's work between lock grants runs to completion.
- Install-transfer freezes, setup activation, `replace-draft` and day-rename effects, preflight rebases,
  `DraftStore.publish`/`removeLegacy`, and a program change that makes the draft stale by parse context (the context is fixed).
- The real browser's `localStorage`, IndexedDB, Web Locks and storage-event delivery.
