# CLAUDE.md

Fast orientation for coding agents. `AGENTS.md` owns repository operating rules. When guidance here conflicts with it, follow `AGENTS.md`. This file points to live owners; it does not define a second contract.

## Read for the task

- [`AGENTS.md`](AGENTS.md) for the static-app orientation, hard boundaries, `repforge` naming inventory, product strategy, and contract pointers.
- Module contracts under `docs/contracts/`: [`storage-and-state.md`](docs/contracts/storage-and-state.md), [`first-run.md`](docs/contracts/first-run.md), [`profile.md`](docs/contracts/profile.md), [`setup-links.md`](docs/contracts/setup-links.md), [`trainer-loop.md`](docs/contracts/trainer-loop.md), [`program-entry-and-generation.md`](docs/contracts/program-entry-and-generation.md), and [`runtimes-and-generated-files.md`](docs/contracts/runtimes-and-generated-files.md).
- [`docs/agents/hard-rules.md`](docs/agents/hard-rules.md) for standing workspace, local-testing, shared-machine, and merge rules.
- [`CONTEXT.md`](CONTEXT.md) for domain terms and language to use in code and copy.
- [`docs/backlog.md`](docs/backlog.md) for the only list of open, deferred and paused work. Plans are implementation history and contracts; issues and draft PRs do not create another queue.
- [`plans/README.md`](plans/README.md) before executing an existing plan. The plans directory is history and bounded implementation guidance, not a roadmap.
- [`docs/ci.md`](docs/ci.md) and [`test/suites.mjs`](test/suites.mjs) for the verification loop, test ownership, preview/catalog procedures, and service-worker asset revisions.
- Relevant records in [`docs/adr/`](docs/adr/) for settled decisions. Managed Taurifer AI follows ADR 0011; the superseded BYOK plan is not an implementation path.
- [`docs/architecture/README.md`](docs/architecture/README.md) for layers, dependency direction, state ownership and module conventions, before adding a module, moving code between modules, or adding a storage key or test hook.
- [`docs/design/interaction-runtime-audit.md`](docs/design/interaction-runtime-audit.md) before adding, removing, or retuning motion.

## What this app is

Taurifer is a local-first mobile PWA served as a static site. Workout records stay on the device; the app sends only opted-in telemetry and supports the explicitly approved short-lived install transfer. User-facing name: Taurifer. Historical `repforge` identifiers preserve existing installs; see the naming inventory in `AGENTS.md` before touching identifiers.

## Application ownership

Use the module that owns the behavior. These are the principal production owners; `app.js` coordinates boot, UI, and host workflows, and still contains substantial application behavior.

| Owner | Responsibility |
| --- | --- |
| `index.html`, `app.js` | Script loading and shell; pre-paint theme setup; boot and UI coordination. `app.js` owns the production transition adapter and commit/recovery orchestration, the `WorkoutSession` lifecycle interface, and setup-link routing/confirmation, file and free-form import review, activation, and backup flows while delegating domain contracts to their modules. |
| `state-schema.js` | Durable snapshot validation, normalization and migration, including recovery envelopes and draft transaction receipts. |
| `durable-state.js` | localStorage and IndexedDB writes, change rebase, locks, journals, replica recovery and the DraftV2 checkpoint protocol. Uses `state-schema.js` to validate snapshots. |
| `workout-draft.js` | Pure DraftV2 aggregate, validation, commands, projection, and serialization. |
| `program-transition.js` | Validated block-transition proposals, identity mapping, recovery eligibility, recovery projections, and the slot diff of a received program against the current one. `app.js` owns the production adapter and transition commit/recovery workflows. |
| `progression-engine.js` | Deterministic set-level progression recommendations, calculations, and strategy evaluation. |
| `effort-calibration.js`, `calibration-gauge.js` | Pure effort-calibration and evidence modules: test-set eligibility, request reasons, frequency ceilings and per-lift RIR calibration (`effort-calibration.js`), plus the six decayed calibration-evidence signals (`calibration-gauge.js`). |
| `starting-loads.js` | Pure opening-load priors, ramp steps, ratio transfers, and dumbbell load ladders (never replaces history or a live anchor). |
| `warmup-suggestions.js` | Pure suggested warm-up policy (Plan 085): warm-up plans, finish classification, and edit-learning previews. `workout-draft.js` owns warm-up observation/preference validation and resolution. |
| `progress-model.js` | Pure Progress/history evidence and view-model projections. It consumes outcomes and recommendations from its caller. |
| `program-entry.js`, `program-entry-adapter.js` | Entry state and shared entry vocabulary; production compiler/catalog integration and entry choices. |
| `program-import.js` | Program file and free-form reply parsing, exercise matching, and construction of the import review draft. The app supplies catalog and compiler operations, locale, and the translated fallback name. |
| `unsupported-workout-grammar.js` | Pure normalization and display filtering for unsupported workout-grammar categories reported by program import. |
| `program-compiler.js` | Versioned program-family definitions, compilation, authored catalogue functions, week-aware selection, dose fitting, and structural validation. |
| `engine-policy.js`, `generation-candidates.js`, `generation-identity.js`, `generation-layout.js` | Pure generator policy and layout modules: per-call experimental policies and periodization positions (`engine-policy.js`), movement-role candidate pools (`generation-candidates.js`), canonical JSON/catalog/generation digests and ID allocation (`generation-identity.js`), and the 13 split layouts / 17 frequency variants (`generation-layout.js`). |
| `exercise-catalog.js`, `exercise-metrics.js` | Lazy loader and query API for the full raw catalog (`assets/exercise-catalog.json`, pinned by `exercises.js`); pure metric definitions, validation, and load/value normalization (`exercise-metrics.js`). |
| `program-engine.js` | Generation and Review regeneration in a precached dedicated worker that loads the page's own compiler, transition and catalog scripts; when no worker can run, the same code runs on the main thread. `app.js` owns the one async generation call site (`generateEntryCandidate`). |
| `program-editor.js` | Reusable program editor. Its host supplies data and handles returned intents. |
| `program-review.js` | Onboarding B's review editor on Generate's result screen: pure edit rules on a `ProgramDefinition` (validated, replayable), the diff against the recommendation, and `mountProgramReview`. `app.js` supplies the document, persistence, sheet and picker. |
| `history-ui.js` | History rendering and interactions through dependencies supplied by the app. |
| `shared-setup.js` | Setup-link codec and validation; this module and `docs/contracts/setup-links.md` own the current format, compatibility, and privacy contract. |
| `install-transfer.js`, `install-transfer-contract.js` | Browser transfer client and its shared request/envelope contract. `services/install-transfer/` owns the service. |
| `trainer-relay.js`, `trainer-relay-contract.js` | Trainer-relay browser client (encrypts on the device) and its shared request/record/link contract (ADR 0026, Plan 086). `services/trainer-relay/` owns the service. The app's Share and the first-run gate use them for program handoffs (slice 2). |
| `trainer-documents.js` | The trainer loop's two payloads (program handoff, training update): pure encode, decode and strict validation, sent and read through the relay client. The app's Share, gate and update sheet use the program handoff; the Today card, Program row and send sheet in `app.js` use the training update (slice 4). |
| `studio/`, `scripts/build-studio-dist.mjs` | The trainer site (Plan 086 slices 5 and 6): data model, review data, backup, IndexedDB store and service, the screens (`studio-ui.js`, copy in `studio-strings.js`), and its own service worker (`studio/sw.js`), assembled by copy into `dist-studio/` from the inventory in `studio/studio-assets.js`. A separate site and origin: not in the app's `sw.js`, not in the app's release inventory. `studio/README.md` owns its layout, storage, screens and service-worker decisions. |
| `qr-code.js` | First-party QR encoder for relay links (byte mode, error correction M); `services/trainer-relay/test/qr-code.test.mjs` decodes its output. |
| `install-policy.js`, `guide-registry.js` | Install-prompt eligibility and versioned contextual-guide definitions/state. |
| `motion-layer.js` | Motion vocabulary, reduced-motion decision, gesture controller, and fallback. `app.js` mounts and disposes the controller through this layer. |
| `telemetry.js`, `posthog-init.js` | Closed event/privacy boundary, consent and identity; `posthog-init.js` adapts the optional SDK using generated deployment configuration. |
| `schedule.js`, `notify.js` | Training schedule helpers; notification adapter and delivery helpers. |
| `rest-timer.js` | Rest-clock state machine and record store. `app.js` supplies the storage objects and clock. |
| `share-cards.js` | On-device Canvas renderer and PNG export (`TauriferShareCards`) for share-card templates; `app.js` supplies the plain card model. |
| `sw.js` | Release asset inventory, cache lifecycle, offline shell, and code-response policy. |
| `styles.css`, `motion-polish.css` | Presentation tokens and component styles; appearance rules and exceptions are governed by `docs/contracts/storage-and-state.md` and the design audit. |
| `i18n-en.json`, `i18n-pt.json`, `tools/exercise-curation.json`, `tools/exercise-compiler-data.json` | Translation and exercise source data. `i18n.js` and `exercises.js` are generated runtime files; follow `docs/contracts/runtimes-and-generated-files.md` and `tools/README.md`. |

The root JavaScript files are not all architecture owners. Check the relevant module and its callers before moving behavior or adding a new boundary.

## Cache and script revisions

[`docs/ci.md`](docs/ci.md) ("Service worker caching and asset revisions") and [`docs/agents/hard-rules.md`](docs/agents/hard-rules.md) (rule 5) own the cache and query-revision procedure. Inspect the live `CACHE` and `ASSETS` in `sw.js` and `transitionAssets` in `test/exercise-library.mjs` rather than copying lists or revision numbers here.

## Setup links and privacy

Setup-link encoding, validation, and compatibility are owned by `shared-setup.js` and [`docs/contracts/setup-links.md`](docs/contracts/setup-links.md) (with [ADR 0007](docs/adr/0007-shared-setup-links.md)); trainer-loop handoffs and updates are governed by [`docs/contracts/trainer-loop.md`](docs/contracts/trainer-loop.md). The install-transfer cookie and setup-proposal handoff are separate mechanisms.

Telemetry event names and allowed properties live in `telemetry.js`; `AGENTS.md` and relevant ADRs define the data boundary.

## Working and verification

The app has no build step or root application dependency install; test-only dependencies live under `test/`. [`docs/ci.md`](docs/ci.md) owns the verification loop, browser preview, and screen catalog procedures, and [`docs/agents/hard-rules.md`](docs/agents/hard-rules.md) (rules 11, 12, and 17) governs agent sessions. `test/suites.mjs` and `tools/run-tests.mjs` own test selection; do not copy a test list into this file. Do not treat browser automation as physical iOS or Android validation.

Keep product and platform changes inside the current backlog authority. The current architecture remains the Phase 1 static PWA; the approved evidence gates and exclusions are in `AGENTS.md`, `docs/backlog.md`, and the product thesis.
