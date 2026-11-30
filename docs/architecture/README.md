# Taurifer architecture map

This is the map of the app's modules: which layer each one sits in, which way dependencies point, who owns each kind of state, and what a module may expose. [ADR 0027](../adr/0027-incremental-architecture-convergence.md) records the decision behind it. [Plan 087](../../plans/087-architecture-entropy-reduction.md) lists the work that moves the code toward it.

`AGENTS.md` owns the operating rules and wins on a conflict. `CLAUDE.md` keeps the short ownership table. This file adds what neither has: layers, dependency direction and interface rules.

Where the code does not yet match this map, the difference is listed under [Known gaps](#known-gaps). A gap is a debt to pay down, never a precedent to copy.

## The shape of the system

The app is a set of classic scripts loaded in order by `index.html`. Each script publishes one global (`RepForge<Name>`) and reads the globals of scripts above it. There is no bundler and no module loader, so **the script order in `index.html` is the dependency order**. The same files also run in Node (tests and tools), in the generation worker, inside the Cloudflare Workers, and on the two sibling sites (`programlab/`, `studio/`).

Four other deployables share this repository and import from the app, never the reverse:

| Deployable | Imports from the app | Owns |
| --- | --- | --- |
| `services/install-transfer/` | `install-transfer-contract.js` (which reaches the validators in `program-entry.js`, `program-compiler.js`, `workout-draft.js`) | Transfer storage and deletion |
| `services/trainer-relay/` | `trainer-relay-contract.js` | Ciphertext relay |
| `services/program-import/` | nothing | Managed import |
| `programlab/`, `studio/` | The generation chain, the catalog, `shared-setup.js`, the trainer documents, by script tag or copy | Their own UI, storage and release inventory |

## Layers

A module may read only modules in its own layer or a lower one. Lower layers never name a higher one.

| Layer | What belongs here | Modules |
| --- | --- | --- |
| 0. Primitives | Pure values and calculations. No DOM, no storage, no network, no clock except as an argument. | `exercise-metrics`, `engine-policy`, `generation-identity`, `generation-candidates`, `generation-layout`, `calibration-gauge`, `effort-calibration`, `starting-loads`, `warmup-suggestions`, `schedule`, `rest-timer`, `qr-code`, `unsupported-workout-grammar`, `trainer-relay-contract`, `install-policy`, `guide-registry` |
| 1. Domain | Business rules, validation, canonical forms and wire documents. Still pure: a function of its arguments and the catalog. | `exercise-catalog`, `program-compiler`, `program-entry`, `program-entry-adapter`, `program-transition`, `program-review` (its edit rules), `state-schema`, `workout-draft`, `progression-engine`, `progress-model`, `shared-setup` (codec), `trainer-documents`, `install-transfer-contract`, `telemetry` (schema and filter) |
| 2. Adapters | The only code that touches a platform service: storage, locks, network, cookies, workers, notifications, the analytics SDK. Each takes its domain rules from layer 1 and its host through injection. | `durable-state`, `install-transfer`, `trainer-relay`, `program-engine`, `notify`, `posthog-init`, `sw.js` |
| 3. UI modules | Self-contained surfaces that receive data and dependencies from their host and return intents. They do not read `app.js` globals. | `motion-layer`, `program-editor`, `program-review` (its mount), `history-ui`, `share-cards` |
| 4. Coordinator | Boot, navigation, the modal engine, and the wiring between layers. | `app.js` |

Two layer 1 modules are mixed today and are listed where their rules live: `exercise-catalog.js` also loads the catalog file (`fetch`), and `shared-setup.js` also reads and writes its handoff cookie (`document`). Their rules are pure; the platform access is a known exception in the checker's baseline, not a pattern to copy.

The coordinator is allowed to know everything. The aim is that it *decides* nothing a lower layer could decide: a rule, a validator, a parser or a storage record in `app.js` is in the wrong place.

## Rules

Each rule names the check that enforces it.

1. **One owner per concept.** A business rule, a validator, a constant, a storage key, a wire format or a formatter has one definition. Others import it. A copy kept on purpose (an independent test oracle, a privacy mirror) says so in a comment and is guarded by a test that compares it with the original. *Check: `tools/check-architecture.mjs` (`storage-key-ownership`, `ui-primitives`, and `draft-store-owner` rules).*
2. **Dependencies point down.** No layer 0–3 module reads `app.js` state or functions; what it needs arrives as an argument or an injected host. No module reads at load time a global defined by a later script. *Check: `tools/check-architecture.mjs` (`load-order` and `layer-purity` rules, from the `index.html` order).*
3. **Storage has owners.** A `repforge_*` key, cookie, database, lock or channel name is defined once, in its owner, and only the owner reads or writes it. Names are frozen forever: older tabs, installed builds and old service workers still use them. *Check: `tools/check-architecture.mjs` (`storage-key-ownership` and `draft-store-owner` rules).*
4. **One release inventory.** `index.html` script tags and `sw.js` `ASSETS` are the source. Every other list of shipped files is derived from them or compared with them by one checker. *Check: `tools/release-inventory.mjs` and `tools/check-architecture.mjs` (`release-inventory` rule); `tools/check-production-syntax.mjs` and `test/exercise-library.mjs` both derive their lists from `index.html` and `sw.js`.*
5. **Third-party runtimes have one door.** Motion is reached only through `motion-layer.js`; the analytics SDK only through `posthog-init.js`; @dnd-kit only from its declared callers. *Check: `test/motion-vocabulary.mjs` and `tools/check-architecture.mjs` (`runtime-doors` rule).*
6. **Telemetry is a closed schema.** Events and properties exist only in `telemetry.js`; product code calls the facade. *Check: `tools/check-production-syntax.mjs`, `test/telemetry-unit.mjs`, `test/telemetry-leakage.mjs`.*
7. **Test seams are declared.** A `window.__repforge*` hook is an interface. It is listed, has at least one consumer, and exposes a read-only view or a named command, not a private internal. *Check: `tools/check-architecture.mjs` (`test-seams` rule and `tools/test-seams.json`).*
8. **A replacement migrates its consumers.** A new helper or module lands in the same change that moves every caller to it and deletes what it replaces. No second way to do the same thing survives the merge.
9. **Prefer an existing owner to a new file.** A new root script costs a script tag, a precache entry, a revision and a test-selection mapping. Add one only when no existing module owns the concept.
10. **The Deletion Test.** Before adding or keeping an abstraction, ask whether removing it would delete complexity or only hand it to each caller. Keep it only in the second case.

## State ownership

| State | Owner | Others reach it through |
| --- | --- | --- |
| Durable snapshot validation, normalization and migration | `state-schema.js` | `isValidStateShape`, `normalizeLoaded` |
| Durable state (`repforge_v1`, the IndexedDB mirror, journals, revisions) | `durable-state.js` | `enqueueStateChange`, the accepted-snapshot callback |
| Workout in progress (DraftV2 aggregate, checkpoint, recovery) | `workout-draft.js` (rules), `durable-state.js` (storage) | Draft commands and the projection |
| Setup draft and entry answers | `program-entry.js` (rules); storage glue in `app.js` | `ProgramEntry` commands |
| Rest clock | `rest-timer.js` (model and record store with injected storage) | `createRestRecordStore` for record persistence |
| Device UI preferences (`repforge_ui_v1`) | `app.js` UI-prefs store | `setUiPref`, `uiPrefs` |
| Telemetry consent and identity | `telemetry.js` | Its facade |
| Transfer credentials, markers and freeze | `install-transfer.js` (client, credentials); markers in `app.js` | The client state machine |
| Setup-link and relay cookies | `shared-setup.js`, `install-transfer.js` | Their codecs |
| Cache | `sw.js` | — |

## Module conventions

- **Export pattern.** A module is an IIFE that builds one `api` object, assigns it to `root.RepForge<Name>`, and also to `module.exports` when `module` exists. New modules use the `globalThis`-first root expression.
- **Reading a dependency.** Read a lower-layer global at load time only when the module cannot work without it, and then fail loudly. Read at call time when the dependency is optional or when the module also runs somewhere the dependency is injected.
- **Public interface.** Export what a consumer in the repository uses. A member only tests use is a seam: keep it small and name it as one. A member nothing uses is deleted.
- **Purity.** Layer 0 and 1 modules do not touch `document`, `window` (beyond the root expression), `localStorage`, `fetch` or the clock. Time, storage and randomness are arguments.
- **UI modules.** A UI module exports a mount function that takes its container and a dependency object and returns a handle with `dispose`. It owns its DOM and listeners and nothing outside its container.

## Known gaps

Measured on `main` at v810 (2026-11-29). Plan 087 tracks each one.

- `app.js` still owns the UI-prefs store, install-transfer markers and recovery carrier semantic verification. It supplies row construction and prescription compaction to `state-schema.js` when normalizing a snapshot.
- A second copy of the workout draft lives in `app.js` as module-level Sets rebuilt from a flat projection.
- `workout-draft.js` depends on `program-entry.js` for the muscle vocabulary, which is a layer 0 concept.
- Lax canonical JSON exists five times, base64url four times, `isPlainObject` thirteen times; two storage keys and the telemetry keys are defined twice.
- There are at least ten hand-kept inventories of shipped files; `transitionAssets` is missing eight versioned scripts.
- @dnd-kit is used from `app.js` (`mountSessionSorting`) although `AGENTS.md` names `program-editor.js` as its only caller.
- 128 `window.__repforge*` hooks exist with no manifest; 17 have no consumer.
- No check enforces layers, key ownership, seams or dead code.
