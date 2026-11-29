# CLAUDE.md

Fast orientation for coding agents. `AGENTS.md` owns repository operating rules. When guidance here conflicts with it, follow `AGENTS.md`. This file points to live owners; it does not define a second contract.

## Read for the task

- [`AGENTS.md`](AGENTS.md) for the static-app architecture, privacy and storage rules, generated-file sources, cache/revision procedure, UI catalog, and current execution constraints.
- [`CONTEXT.md`](CONTEXT.md) for domain terms and language to use in code and copy.
- [`docs/backlog.md`](docs/backlog.md) for the only list of open, deferred and paused work. Plans are implementation history and contracts; issues and draft PRs do not create another queue.
- [`plans/README.md`](plans/README.md) before executing an existing plan. The plans directory is history and bounded implementation guidance, not a roadmap.
- [`docs/ci.md`](docs/ci.md) and [`test/suites.mjs`](test/suites.mjs) for current verification commands and test ownership.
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
| `durable-state.js` | Durable localStorage/IndexedDB writes, lock and journal coordination, replica recovery, and DraftV2 storage/checkpoint protocol. |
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
| `shared-setup.js` | Setup-link codec and validation; this module and `AGENTS.md` own the current format, compatibility, and privacy contract. |
| `install-transfer.js`, `install-transfer-contract.js` | Browser transfer client and its shared request/envelope contract. `services/install-transfer/` owns the service. |
| `trainer-relay.js`, `trainer-relay-contract.js` | Trainer-relay browser client (encrypts on the device) and its shared request/record/link contract (ADR 0026, Plan 086). `services/trainer-relay/` owns the service. The app's Share and the first-run gate use them for program handoffs (slice 2). |
| `trainer-documents.js` | The trainer loop's two payloads (program handoff, training update): pure encode, decode and strict validation, sent and read through the relay client. The app's Share, gate and update sheet use the program handoff; the Today card, Program row and send sheet in `app.js` use the training update (slice 4). |
| `studio/`, `scripts/build-studio-dist.mjs` | The trainer site's foundation (Plan 086 slices 5 and 6): data model, review data, backup, IndexedDB store, service and an empty shell, assembled by copy into `dist-studio/` from the inventory in `studio/studio-assets.js`. A separate site and origin: not in `sw.js`, not in the app's release inventory. `studio/README.md` owns its layout, storage and service-worker decisions. |
| `qr-code.js` | First-party QR encoder for relay links (byte mode, error correction M); `services/trainer-relay/test/qr-code.test.mjs` decodes its output. |
| `install-policy.js`, `guide-registry.js` | Install-prompt eligibility and versioned contextual-guide definitions/state. |
| `motion-layer.js` | Motion vocabulary, reduced-motion decision, gesture controller, and fallback. `app.js` mounts and disposes the controller through this layer. |
| `telemetry.js`, `posthog-init.js` | Closed event/privacy boundary, consent and identity; `posthog-init.js` adapts the optional SDK using generated deployment configuration. |
| `schedule.js`, `notify.js` | Training schedule helpers; notification adapter and delivery helpers. |
| `rest-timer.js` | Pure rest-clock state machine (countdown, overtime up to one hour, pause, nudge, snapshot/restore); `app.js` owns `localStorage` persistence (`repforge_rest_v1`). |
| `share-cards.js` | On-device Canvas renderer and PNG export (`TauriferShareCards`) for share-card templates; `app.js` supplies the plain card model. |
| `sw.js` | Release asset inventory, cache lifecycle, offline shell, and code-response policy. |
| `styles.css`, `motion-polish.css` | Presentation tokens and component styles; appearance rules and exceptions are governed by `AGENTS.md` and the design audit. |
| `i18n-en.json`, `i18n-pt.json`, `tools/exercise-curation.json`, `tools/exercise-compiler-data.json` | Translation and exercise source data. `i18n.js` and `exercises.js` are generated runtime files; follow `AGENTS.md` and `tools/README.md`. |

The root JavaScript files are not all architecture owners. Check the relevant module and its callers before moving behavior or adding a new boundary.

## Cache and script revisions

`AGENTS.md` has the full release procedure. For a cache-related change, inspect the live `CACHE` and `ASSETS` in `sw.js`. The release inventory also determines shell routing and immutable asset behavior.

For query-versioned runtime scripts, use `transitionAssets` in `test/exercise-library.mjs` as the current inventory. Keep each listed script's `index.html` URL, its exact service-worker precache URL, and that contract's expected revision aligned. Cache revision and protected script query revisions have separate rules; follow `AGENTS.md` rather than copying a partial list or a revision number into this file. Optional script owners are recorded on the script tag and in `ASSETS`.

## Setup links and privacy

Setup-link encoding, validation, and compatibility are owned by `shared-setup.js`. Consult `AGENTS.md` and ADR 0007 before changing cookies, import eligibility, or sharing. The install-transfer cookie and setup-proposal handoff are separate mechanisms.

Telemetry event names and allowed properties live in `telemetry.js`; `AGENTS.md` and relevant ADRs define the data boundary.

## Working and verification

The app has no build step or root application dependency install. Test-only dependencies live under `test/`. Start with the owning suite or `node tools/run-tests.mjs edit`. Once a coherent commit is focused-test green, push it promptly so remote CI can run while independent review and any useful local `packet` feedback continue in parallel; do not delay the push merely to serialize broader local verification, and do not push known-red or half-implemented work. `packet` is supplemental feedback rather than merge evidence: if the local environment cannot complete it reliably or within its limits, report that limitation and rely on focused owning proofs, independent review, and the complete remote inventory instead of keeping `packet` on the critical path. For a non-prose PR, `ci` runs the pull-request inventory on the pushed head; genuinely prose-only PRs verify the plan and skip test jobs. Pushes to `main`, the nightly schedule and manual runs also run the full lane behind the separate `ci-full` check. A green `ci` check on the final head is the authoritative broad completion evidence. `test/suites.mjs` and `tools/run-tests.mjs` own test selection; do not copy a test list into this file.

For browser tests and the screen catalog, use the worktree-owned preview and capture procedures in `AGENTS.md` and `docs/ci.md`. Do not treat browser automation as physical iOS or Android validation.

Keep product and platform changes inside the current backlog authority. The current architecture remains the Phase 1 static PWA; the approved evidence gates and exclusions are in `AGENTS.md`, `docs/backlog.md`, and the product thesis.
