# Taurifer

Taurifer (formerly RepForge) is a local-first mobile PWA for tracking progressive overload. It is a static site (`index.html`, `styles.css`, `app.js`, `shared-setup.js`, `schedule.js`, `notify.js`, `i18n.js`, `exercises.js`, `exercise-catalog.js`, `exercise-metrics.js`, `sw.js`, `manifest.webmanifest`, `icons/`, `assets/exercises/`) with no build step, no package manager, and no application dependencies. Workout logs, drafts, and history stay on this device and Taurifer never uploads them except through the explicit one-hour install-transfer exception (`docs/adr/0013-temporary-install-transfer.md`), a training update the lifter sends to their trainer through the seven-day encrypted relay (`docs/adr/0026-trainer-loop-relay-and-trainer-site.md`), or opted-in telemetry. Setup links intentionally share a program, its configuration, eight allowlisted settings, and language; their temporary iOS handoff cookie is sent to the static host. The install-transfer token cookie is a separate object from the setup-proposal cookie and never carries the clone.

Only the user-facing brand is Taurifer. Internal identifiers deliberately keep the historical `repforge` codename so existing installs keep their data and scope: storage keys and the `repforge_setup_v1` handoff cookie, the IndexedDB name, the cache-name prefix, the cross-tab lock name, `window.__repforge*` test hooks, the `RepForgeI18n`/`RepForgeSchedule`/`RepForgeNotify`/`RepForgeSharedSetup` globals, the repository slug, and the GitHub Pages URL. Do not rename these. The full naming-surface inventory, plus voice, copy, and visual rules, lives in `docs/brand-guide.md` (rationale in `docs/adr/0004-taurifer-rebrand-neutral-copy.md`).

Appearance (System/Light/Dark) is the one visible setting that is not a setting: it lives in the device-only UI prefs (`repforge_ui_v1`, key `theme`), so ordinary backup import excludes it and it never enters a state proposal or the setup-link allowlist. The approved one-hour install transfer is the single exception that includes UI preferences (`docs/adr/0013-temporary-install-transfer.md`). `app.js` resolves it to `<html data-theme>`, an inline snippet in `index.html` replays it before the first paint, and `styles.css` reads nothing else — dark is a `:root[data-theme="dark"]` token swap, so a new rule must name tokens rather than colours. See `docs/adr/0009-appearance-setting-dark-theme.md`.

When adding or changing device UI preferences, check both install-transfer clone fidelity and destination eligibility. Automatic presentation metadata must not make an otherwise fresh destination ineligible for transfer; explicit user choices and unknown or malformed records must remain protected. Exercise both acceptance after normal boot and reload and refusal through the production import path.

Durable state is mirrored in `localStorage` (`repforge_v1`) and IndexedDB (`repforge` / `kv`). While state writes wait on the cross-tab lock, immutable unversioned write-ahead entries under the `repforge_pending_v1:` key prefix preserve their order for boot-time replay without claiming durable revisions. An in-progress DraftV2 workout lives in `localStorage` under the historical `repforge_draft_v1` key and is acknowledged by `repforge_draft_v1:v2-checkpoint`; the checkpoint records a pending publication, committed aggregate, pending removal, or tombstone. `repforge_draft_v1:recovery` retains raw bytes when canonical storage or its checkpoint cannot be trusted. Draft commands use the cross-tab lock and compare-and-swap on draft identity plus revision; the whole aggregate is the durable value, and the checkpoint is authoritative during rollback or legacy-writer races. Legacy flat drafts remain readable for the cache-upgrade window and are migrated once, while an older worker's later overwrite is retained for recovery and cannot displace an acknowledged V2 value. Compatibility across releases is about stored data, not markup. A release's `app.js` boots only against its own `index.html` shell (Plan 064 changed the shell's markup and ids), so a legacy-writer fixture that runs an older `app.js` serves that release's shell with it. Destructive program changes use a provisional `_storageDraftTransaction` marker plus queued `repforge_draft_v1:pending:` writes and short-lived `repforge_draft_v1:closing:` ownership markers, so a newer draft either survives with the old program or the exact captured draft is cleared/replaced atomically. The un-suffixed `repforge_pending_v1` key is read only for legacy-journal migration.

A device that has not been through onboarding holds no program. First-run state is `program: []` with `programMeta.onboarded === false`; there is no bundled starter split, and nothing may mint one behind the lifter's back. The entry hub is the only thing that creates a program, and until it does, Today and the Program tab render their no-program state (`#todayNoProgram` / `#programNoProgram`) and offer setup instead of a session — cancelling out of onboarding is exactly this state, not a fallback program. Both surfaces gate on `hasProgramContent()` — is there a program at all — which is deliberately blind to `programMeta.onboarded`, because a restored backup or migrated legacy snapshot can carry a real program with the flag unset and must not be hidden behind "No program yet". The Program tab additionally requires the device to be un-onboarded before it shows the invitation, so a lifter who emptied their own program keeps the editor and its Add day. `hasActiveProgram()` stays the separate question of whether the entry hub is replacing something. Browser tests wait on `window.__repforgeBooted` (set at the end of `init()`), never on a day tab, which such a device never grows.

A setup link is a coach-created URL fragment (`index.html#setup=v4.<base64url-gzip>`), not a backend upload. The semantic document is kind `taurifer-shared-setup` / version 2: the program's name, its complete canonical `ProgramDefinition`, the custom definitions it references, the eight allowlisted settings, and the language. An unedited generated program travels as its generator request and seed and the receiver regenerates it with the same generator version, verifying the identical definition; an edited one whose request still regenerates travels as that request plus an id-keyed patch and a digest of the edited definition on a `v5.` wire (#527, ADR 0007 amendment 2026-10-30); anything else travels in full. `v1.`, `v2.`, and `v3.` links are unsupported (Plan 067 retired them with no existing-user migration): they decode to `unsupported-version`, are refused with an explanation, and their source bytes are left untouched. Its first-run gate is the confirmation surface: persist no payload field until **Start this program**, and never apply one when a program is onboarded or any workout log/program history exists (relay program handoffs follow the next paragraph instead). Received exercise IDs must be current catalog UUIDs or custom definitions carried in that payload; do not fuzzy-match or accept legacy ids. The encoded value has a hard 3,072-character limit; a representative complete URL is a ≤700-character regression target, not a universal maximum, and a program that does not fit is refused whole, never truncated. A temporary `repforge_setup_v1` cookie (historical name, even for `v4.` values; the app-scope path (`/` on taurifer.com; ADR 0007 amendment 2026-10-15), seven days, `SameSite=Lax`, and `Secure` outside localhost) carries the encoded—not encrypted—proposal into iOS/iPadOS 17.2+ Home Screen installs and is sent with that matching HTML request. Outbound system share is title plus URL only; the Share sheet stays task-only and the privacy/cookie disclosure lives on the cached in-app Privacy page, never in the outbound message. Never log the payload, cookie, or full URL, and do not claim older Home Screen installs inherit it or that physical iOS validation was done. See `docs/adr/0007-shared-setup-links.md`.

The trainer relay (`docs/adr/0026-trainer-loop-relay-and-trainer-site.md`, Plan 086) is a separate way to hand a trainer's program to a client and the way a client sends training back; each user-visible slice waits for an approved design and EN/PT copy. Slice 2 is built: the Share sheet creates a relay link (one tap; an optional name, registration and message behind one collapsed row, the name and registration remembered on the device under `repforge_share_attribution_v1`, never the message) and shows it as a QR code from `qr-code.js`, falling back to the setup link or file when the relay fails; a `#r=` link opens at the first-run gate with the sender's name and message. The app calls the relay cross-origin only on `taurifer.com`; a local page uses it only when a test sets `window.__repforgeLocalRelay` and answers the relay's requests (`test/fixtures/relay-handoff.mjs`), so tests never reach production. A relay share sends one closed event, `relay_share_outcome` with `action: "link_ready"`, and nothing else about it, and a client's answer to a program update sends one closed event, `relay_update_outcome` with `action` `used` or `kept`, and nothing else about it; the `share_setup_outcome` event's values are frozen. `trainer-relay.js` gzips and encrypts a document on the device with a fresh AES-256-GCM key, uploads only ciphertext to `services/trainer-relay/` (EU Durable Objects, at most seven days, readable more than once until then) and returns `<origin>/#r=<record id>.<key>`; the key leaves the device only inside that link. `trainer-documents.js` owns the two payloads, `taurifer-program-handoff` and `taurifer-training-update` (both version 1), which are validated strictly and refused whole when unknown, newer or malformed; neither mutates the locked setup-link document. A program handoff is a proposal: a new client confirms it at the first-run gate with the trainer's name shown, and an existing client sees what changed and chooses to use it or keep the current program through `program-transition.js` and the `app.js` transition adapter, with history and the archive kept either way. This replaces the never-apply rule above for relay handoffs only; `#setup=` links keep it. A training update leaves the device only when the lifter taps Send, every time, after a sheet that lists what goes and what stays; it carries the current program and the sessions logged under it since the last update sent, and never earlier history, body weight, settings, profile or device preferences; nothing is sent automatically and a trainer cannot request it. For a relay program handoff (never a training update) the iOS handoff cookie carries only the `r=` locator; the installed (standalone) app clears it as soon as it has opened the program, a browser tab keeps it for the Home Screen app only while the program is an unopened proposal (starting it or choosing another one clears it), and expired, newer or incomplete links clear it at once. A share from the app carries no starting loads; they arrive with the trainer site (slice 5). Slice 3 is built: on a device with a program, a `#r=` link (or its cookie in the installed app) opens a sheet over Today with the changes `program-transition.js` `diffProgramDefinitions` finds by slot id (swapped, changed, added, removed; a program that shares no slot is shown whole as a new program), the trainer's message and the whole program. An update that keeps at least half of the current program's training slots is related: Use the update changes the block in place through the adapter's `updateInPlace` (the program editor's commit boundary), so the client keeps their week, deload and review, history, the archive and a workout in progress are untouched, and the previous version is not archived (ADR 0026 amendment of 2026-11-28). A new program, an update shorter than the weeks done, a finished block, or a block already past its planned length goes through `proposeHandoff` and `confirmTransition`, which archives the current program and starts a new block at week 1; the received program takes a fresh meta with its own name and merges its custom exercises as a program file does, and the lifter's settings and language stay. Keep my current program writes nothing. Either answer clears the cookie; a device with no active program but an archive keeps the never-apply rule. A training update carries at most 120 sessions; above that the app sends the oldest 120 and the rest go with the next send. Slice 4 is built: a program that came from a relay handoff with attribution keeps it as `programMeta.trainer` (`displayName`, optional `registration`; written when the gate's program is started and when an update is used, kept by a repeat block, replaced by an update that names someone else, dropped by a new program that names no one), and only such a program shows the Today card (`#todaySendCard`: the count since the last send, Send to the trainer's first name, Not now, which hides it for seven days) and the permanent Program row above Share setup link. Both open `#relaySendSheet`, which lists what goes and what stays with the 7-day and bearer disclosure; nothing is uploaded before Send. Send builds the update with `encodeTrainingUpdate` from the current block's sessions completed after the last one sent, uploads the ciphertext and shows the link to `studio.taurifer.com` as a QR code with Copy link and Share link (the system share gets the link only); a relay that cannot be reached offers Try again only, never a file. The lifter's record of sending is `programMeta.trainerSend` (`blockId`, `lastSentAt`: the completion time of the newest session sent, `prevSentAt`: the marker before that send, `linkCreatedAt`, `snoozedAt`), read only while its `blockId` is the current block. A link that was created but never handed over is not kept (no key or link is stored); the nothing-new sheet's Create the link again uploads the last send's sessions again, from `prevSentAt` to `lastSentAt`, under a new record, and moves no marker, so a trainer can receive the same sessions twice. If the marker cannot be saved the link is still shown and the next send repeats those sessions. Both fields are the lifter's own durable state, so a backup and the install transfer carry them (the installed app then does not offer the same sessions again); a training update, a setup link, a relay share, a program file and telemetry never carry either, the trainer's name is shown only on the card, the row and the sheet, and a link that becomes ready sends one closed event, `relay_send_outcome` with `action: "link_ready"`, and nothing else about it (no count, link, id or name). Copy says a link was created, never that anything was sent. Programs started from a handoff before slice 4 have no stored name and get no card. The relay's production origin is `relay.taurifer.com`, separate from install transfer's `taurifer.com/v1/*`. Never log a key, link, record id or payload, and never make one, or a trainer name, a telemetry property. Trainer attribution is text: it never restyles the app or steers a recommendation. The trainer site (`studio.taurifer.com`) is a separate static site with its own origin and storage; it is not part of this app's shell, `sw.js` cache or release inventory. Its foundation lives in `studio/` (no screens yet) and is assembled by `scripts/build-studio-dist.mjs` into `dist-studio/`; `studio/README.md` owns its layout, storage and service-worker decisions, and its tests run from the service lane and `test/studio-shell-browser.mjs`.

The import route has two doors. One reads a Taurifer program file; the other
takes a free-form program pasted as text — a coach's message, a note — and
hands it to the lifter's own ChatGPT or Claude for conversion through a link
they tap. This is a hand-off, not an integration: no key, no account, no
request made by the app, and nothing leaves the device until a link is tapped.
The pasted program and the reply are never exported, put in a state proposal,
or logged. They are held for the length of the flow in tab-scoped
`sessionStorage` (`repforge_freeform_session_v1`, carrying source, reply, stage
and last provider), so a phone that evicts the tab during the hand-off does not
lose a coach's message, and they are cleared at all six exits: transition to
review, cancel, start over, switching to the file door, writing the program from
scratch in Build (after a confirmation when text was pasted), and activation. Which
door a staged import came through rides the same tab scope
(`repforge_import_source_v1`) from the review commit to the activation a screen
later, because `importDraft` is already null by then; it holds only
`freeform` or `file`. Which door was last used is remembered across tabs, in the
device-only UI prefs (`repforge_ui_v1`, key `importSourceMode`). The prompt is a reviewed i18n
string (`entry.freeform.prompt`), not assembled in code, and the reply is
validated and reviewed exactly like a file before anything is written. It does
not pull an LLM dependency into Free or core and does not front-run ADR 0011.
See `docs/adr/0014-free-form-program-import-handoff.md`.

Generate's result screen is onboarding B's review editor (`program-review.js`,
Plan 070, ADR 0020 on PR #350). Each adjustment is one validated edit,
committed to the setup draft as the edited definition; the recommendation it
is compared with is regenerated in memory from the canonical request, generator
version and semantic catalogue identity.
The edit log that lets Undo survive a reload is tab-scoped `sessionStorage`
(`repforge_entry_review_v1`: draft id, the recommendation's fingerprint, the
edits). It is never exported, transferred or logged, is kept after a reload
only when replaying it rebuilds the saved definition, and is cleared on
activation and whenever the setup draft is removed.

Suggested warm-ups (Plan 085, "Prelude") live in the DraftV2 exercise's versioned `warmupPrelude`, outside `setOrder` and `sets`, so they take no working ordinal and reach no total, record, completion or progression input. Completed steps project into History as warm-up rows (`origin: "suggested-warmup"`, `set: 0`, `warmupOrdinal` 1–6). What a saved session taught the suggestion lives in two optional durable maps: `warmupObservations`, keyed by saved session id and naming rows by natural selectors (never row ids), and `warmupPreferences`, one reset token per comparable lift. Both are the lifter's own record: backups and the install transfer carry them, a present nonempty or malformed map protects a transfer destination, history delete and edit prune them with their rows, and `warmup-suggestions.js` (pure) is the only policy. `WorkoutDraft` owns their validators and resolver; the transfer contract and the Worker call the same functions.

The armed rest clock is kept on the device so it survives the app being killed: `localStorage` (`repforge_rest_v1`: the draft id it started in, a rest id, its deadline or held remainder, its length, exercise and whether its bell has rung, and an expiry at the moment its count-up would pass the one-hour cap). Only that draft restores it, and an expired record is dropped at restore. It is never exported, transferred, logged or put in a setup link, and a fresh destination holding only it stays eligible for transfer (`test/install-transfer-import.mjs`). Ending the rest removes it; ending the workout or its draft, and replacing the state it belongs to (discard, clear, delete log, backup replace, transfer, activation), removes it for the device. Tabs share one rest: the bell rings once across them, and a rest ended in one tab ends in the others. `rest-timer.js` stays free of storage; `snapshot`, `expiresAt`, `restore` and `consume` are its only contact with it.

Generation policy is owned by `program-compiler.js`, `generation-candidates.js`
and `generation-layout.js`. When changing generation, split choices, cycle
prescriptions, recipes or rebuild, read `plans/073/implementation-status.md` and
`docs/generator-rule-parity-spec.md`. `generation-layout.js` owns the 13 split
identities and 17 frequency variants; do not add a parallel compatibility list
or restore the retired jobs/time-cut generator. Stored definitions are read by
their authored structure, separately from current generation eligibility.

Generation runs off the main thread whenever a worker can (#353).
`program-engine.js` is both the page client and its dedicated worker. The worker
imports the exact compiler, transition and catalog script URLs the page loaded
and reads the catalog itself through the integrity-pinned loader, so no catalog
crosses threads. When Workers are unavailable, or the script or catalog fails to
load, the same code runs on the main thread. Generate, the review's
recommendation, the answer chips and Review's block regenerations are therefore
asynchronous. Continue and Update program commit the answers together with their
program, and anything that moves the flow on supersedes a pending generation.
Setup-link decoding still regenerates synchronously.

Onboarding B's Basics (Plan 072: sex, birth date, height, weight, cardio
experience) live in the setup draft while the lifter answers and, at
activation, in the durable state's `profile` record (`normalizeProfile` in
`program-entry.js`). The record is the lifter's own data: it is in a backup
file and in the install transfer, it is listed in Settings with a delete
action, and it never enters the generator request, a setup link, a state
proposal's programming context or telemetry (no event property may name a
Basics answer; `test/telemetry-unit.mjs` enforces it). Only weight is read:
it stands in for bodyweight until a session logs one, and its unit becomes
`settings.unit`.

## Product strategy

`docs/business-product-thesis.md` is the strategic source of truth for market, business model, Free/Pro boundaries, validation sequencing, creator distribution, data principles, and the eventual native direction. `docs/backlog.md` is the only list of open, deferred and paused product and engineering work. Issues, draft PRs, plans, audits and handoffs do not create another queue. `docs/adr/0010-product-business-thesis-and-validation-sequencing.md` records the governing decisions. The completed owner grilling session through Q602 is preserved in `docs/product-grilling-decision-register.md` and has been reconciled into the thesis, backlog, ADR 0010, and Plan 044. Managed Taurifer AI is governed by `docs/adr/0011-managed-taurifer-ai.md`; `docs/adr/0002-byok-ai-coach.md` and Plan 038 are superseded and must not be executed. Precedence: this file governs how the repository works today; the strategy documents govern why we are building and what strategic direction is authorized. The current repository architecture remains the Phase 1 static PWA until the evidence gates described there justify native commercialization. Do not implement Phase 2 platform hardening on the strength of the thesis alone: no native shells, no package managers at the root, and no production platform/backend architecture (an account platform, production cloud sync, hosted workout-history storage, a production subscription backend, hosted creator publishing, a generalized API layer). The ADR 0026 relay is not hosted workout-history storage: it holds ciphertext it cannot read, for at most seven days. Minimal infrastructure whose direct purpose is validating an approved Phase 1 hypothesis is allowed — e.g. a telemetry collector, attribution endpoint, lightweight checkout integration, payment webhook, small entitlement service, or experiment assignment/config — only where the canonical backlog authorizes it. Treat the thesis's quantitative figures as hypotheses to test, not requirements.

## Cursor Cloud specific instructions

- The application has no dependencies to install and no application build/lint/test tooling. Do not look for a root `package.json`, an application test runner, or a bundler — none exist.
- Browser suites are separate: they use pinned test-only npm dependencies under `test/` (Playwright, fast-check). In a fresh checkout run `(cd test && npm ci && npx playwright install chromium --with-deps)` before a browser gate. Do not add root or application dependencies, and do not use npm to run the app.
- **Agent verification loop:** During correction, run the exact owning suite, or `node tools/run-tests.mjs edit` when ownership is unclear. Once a coherent commit is focused-test green, push it promptly so remote CI starts; do not delay a push merely to finish broader local verification that can run concurrently. Run independent review in parallel with that CI run. Run `node tools/run-tests.mjs packet --base <packet-start-sha>` in parallel when the local environment can complete it usefully; `packet` is supplemental feedback, not merge evidence. If the environment cannot complete `packet` reliably or within its limits, report that limitation and keep it off the critical path rather than duplicating the complete remote inventory locally. Do not push half-implemented or known-red work just to start CI early. For a non-prose PR, `ci` runs the pull-request inventory on its pushed head; genuinely prose-only PRs verify the plan and skip test jobs. Every run also runs the full lane behind the separate `ci-full` check, after the PR lane: the complete lane on pushes to `main`, the nightly schedule and manual runs, and on a pull request only the full-lane commands and catalog states its changed files can affect, started only once `ci` passed (ADR 0024). Never dispatch `ci-full` by hand. A red `ci-full` on `main` is a main breakage to triage per `docs/ci.md`. Focused owning proofs, independent review, and green `ci` and `ci-full` checks on the final head are completion evidence. Do **not** run the exhaustive local `candidate` mode as routine handoff evidence; use it, or `shard k/n`, only to reproduce a CI failure or diagnose the verification tooling. `edit` and `packet` are feedback, not completion evidence; `branch` (the old `affected` semantics) is diagnostic. Focus an exact failure with `--suite-id` and use runner `--evidence /tmp/proof.json` on a clean commit when provenance is required. Do not retry a failed Actions run to seek green; diagnostic replay never changes red to green. Inspect retained logs/traces. Do not poll Actions repeatedly while useful independent work remains. See `docs/ci.md` and `test/AGENTS.md`.
- **Test-authoring policy:** Verification is risk-based (`docs/test-suite-redesign.md`). Prove algorithms, parsers, canonicalization and combinatorial boundaries through shipped production-module interfaces; reserve real browser journeys for browser state, durability, cross-tab/worker/service-worker protocols and important user flows. Write a failing focused proof before changing behavior. Never scrape private app helpers or recreate production normalization in a fake. Do not preserve redundant historical executables merely for their existence. Moving an important regression out of the pull-request lane requires an explicit retained owner there; exhaustive, permutation and presentation checks run in the full lane (`FULL_SUITES`, ADR 0022) and the ledger records where each went. Substantive browser runs retain source/command/seed/outcome evidence through `tools/run-tests.mjs` and `REPFORGE_ARTIFACT_DIR`.
- Regenerating a vendored runtime needs `(cd tools/vendor-runtimes && npm ci)` first. Those are build-time dependencies for `tools/build-vendor-runtimes.mjs` only — the app ships the committed bundles and still resolves nothing at runtime. Verifying them (`--check`) needs neither network nor `node_modules`.
- Generative property suite (`test/generative/`, fast-check, pure Node — no browser or server): run `node test/generative/run.mjs` (profiles `smoke` default, `ci`, `deep`, `campaign`; `--seed`/`--filter` for replay). It tests `shared-setup.js`/`exercises.js` through `test/generative/adapters/domain-adapter.mjs` and must not scrape app.js internals; see `test/generative/README.md` for the invariant catalogue and the Phase 2+ state-machine roadmap.
- Browser gates run through `tools/run-tests.mjs`, which owns an isolated loopback preview on a fresh port when `REPFORGE_URL` is unset and passes that exact origin to every selected browser suite. If `REPFORGE_URL` names a local server, the runner first proves that server is rooted at the current worktree with a transient identity marker; a stale Taurifer server from another worktree is rejected even if its shell boots. Browser suites must use `REPFORGE_URL` (canonical standalone fallback `http://localhost:8000/`) and must not start private fixed-port static servers. Manual development may still use `python3 -m http.server <port> --directory <absolute-worktree>`, but set `REPFORGE_URL` when using it for test evidence.
- Service worker caching gotcha: `sw.js` uses a `repforge-vNN` cache name (the prefix is a codename and does not follow the brand). Read the live `CACHE` revision in `sw.js`; `ASSETS` is the canonical release/cache inventory, and shell routing plus immutable runtime policy derive from its entries. Bump `CACHE` when a cached file changes. Use the live `transitionAssets` inventory in `test/exercise-library.mjs`; keep every listed script's `index.html` URL and exact `sw.js` precache URL aligned. The strings (`i18n.js`) and the stylesheets (`styles.css`, `motion-polish.css`) are query-versioned too: a browser's HTTP cache or an older worker's cache can answer an unchanged URL with the previous release's bytes during an update, which once paired new scripts with old strings and styles (raw keys, black icons). Any first-party script or stylesheet whose content changes takes the next revision (`node tools/next-revision.mjs`) on its `index.html` URL and its exact `sw.js` precache URL; `test/asset-revisions.mjs` (via `tools/asset-revisions.mjs`) fails a branch that changed a versioned asset without moving its revision, and names the few files still unversioned with their reason. The local selector narrows only when the exact change is the canonical `CACHE` revision token increasing; inventory, protected query URL, behavior, downgrade, malformed, or unknown changes retain the full service-worker owner set. Optional runtime entries record their guarded owner and cache policy in `ASSETS`; document script tags identify optional owners, and tests require the load/precache contract to match. The two vendored runtimes under `vendor/` are precached unrevisioned; separate content hashes pin them. These revisions stop an older controlling worker from combining schema-incompatible state and interaction modules on the first updated navigation. Before removing or renaming boot-bound shell IDs or globals, inspect retained historical-app fixtures; start with `rg "OLD_APP_SHA" test`. Those fixtures may run older scripts against current HTML. Run the affected compatibility proof with the removal. A cache revision bump alone does not establish compatibility, and historical fixtures do not imply permanent support for every retired element. Keep any required compatibility element hidden, non-interactive, and absent from the accessibility tree. After editing cached files, hard-reload or clear/unregister the service worker to see changes. Every runtime `cache.put` in `sw.js` stores only a successful response (OK, and valid code for scripts and styles), and the catch-all never stores an HTML document (the host's app-shell fallback for a file it does not have), so a 404/5xx or a missing deploy file never replaces or poisons a good cached copy; `test/sw-error-responses.mjs` guards it.
- To reset training state manually, use **Settings → Delete workout history**. For a fresh-device test, clear all site storage, including device UI preferences; deleting workout history is not a full device reset.
- Core flow to smoke-test: on the **Log** tab fill a set's kg/reps/RIR and click **Save workout**, then confirm the session summary opens over the app, and that the **Stats** and **History** tabs populate with the saved session once it is dismissed.
- **UI screen catalog (keep in sync):** `docs/ui-screens/screens/` is the mobile phone-frame reference. For a user-visible change, run `node tools/capture-ui-screens.mjs --affected --accept-visual-change` and review/commit the updated PNGs; use unfiltered capture for shared/global changes or new screens. Leave `REPFORGE_URL` unset in normal automated test and capture runs; both tools own an isolated worktree preview. Screens, variants and paths are declared in `docs/ui-screens/manifest.json`; a new screen needs a manifest entry and scenario. Pull-request CI verifies every cell in the explicit representative matrix in `tools/critical-ui.mjs`, using fresh pixels, semantics and live roles, and its targeted full lane recaptures and compares the states the change can affect; the complete full lane (every push to `main` and nightly) covers every frame and audits roles in every state. A stale frame fails the PR. CI publishes the frames it rendered differently; `node tools/fetch-ci-captures.mjs <run-id>` places them for review instead of a local recapture. The affected-screen selector decides which authoring artifacts to regenerate locally. Do not hand-edit PNGs.

### Vendored runtimes

The app loads exactly two third-party runtimes, and neither is a dependency in
the package-manager sense: `vendor/motion/motion.js` (Motion, animation and
gesture physics) and `vendor/dnd-kit/dnd-kit.js` (@dnd-kit/dom, exercise
reordering in the program editor and session sheet). Both are bundled offline from `tools/vendor-runtimes/`
by `node tools/build-vendor-runtimes.mjs`, tree-shaken to the exports named in
that directory's entry files, committed, pinned by version and content hash
beside each bundle, and precached by the service worker. The browser resolves no
package and reaches no CDN, so the app behaves identically offline. `--check`
re-hashes the committed bundles with no network and no `node_modules`; CI runs
it, so hand-editing vendored code fails the build.

Application code never touches `window.Motion`. Everything animated through
Motion goes via `motion-layer.js`, which owns the motion vocabulary, the single
reduced-motion decision, and the fallback for a runtime that failed to load.

Boot mounts one sheet/Focus gesture controller through
`RepForgeMotion.mountGestureController()` and keeps its disposal handle in
`window.__repforgeGestureHandle`. The layer selects Motion or delegates to
`mountFallbackGestures()`; if the layer itself is absent, boot mounts that
fallback directly. The controller has three gesture owners: sheets, the Focus
deck, and edge-swipe back on pushed pages (`RepForgeMotion.registerEdgeSwipeBack`),
which stays inert until a page registers, never runs in Focus, and runs only in
standalone display mode. Each owner binds and removes its own listeners. Mounting is
idempotent, and disposal cancels navigation, releases drag state, and permits a
fresh mount. Route deck navigation through the handle rather than replacing a
global callback. `test/focus-geometry.mjs` proves cancellation/disposal with
Motion, without Motion, and without the layer; `test/motion-integration.mjs`
guards the live gesture path.
@dnd-kit is reached from `program-editor.js` and `app.js` (`mountSessionSorting`,
reordering exercises in the session sheet). Both runtimes are optional by
construction: without Motion every caller keeps its stylesheet path; without
@dnd-kit the editor and session sheet still mount and reordering stays reachable
through each row's Move controls (the editor's Move controls and the session
sheet's row menu). What is animated where, and why each interaction was or was
not migrated, is recorded in `docs/design/interaction-runtime-audit.md` — read it
before adding, removing or re-tuning motion.

Widening either entry file grows a payload every lifter downloads before their
first set. Do it deliberately, and record why in the audit.

### Generated files

`i18n.js`, `exercises.js` and `assets/exercise-catalog.json` are generated and
committed; nothing regenerates them at serve or install time. `i18n.js` comes
from `i18n-en.json` + `i18n-pt.json` via `node tools/build-i18n.mjs` (`--check`
fails when the three files drift). `exercises.js` (the synchronous search index)
and `assets/exercise-catalog.json` (the full raw catalog, loaded by
`exercise-catalog.js` and pinned by hash in `exercises.js`) come from
`tools/build-exercises.mjs` over the Plan 067 corpus `plans/067/data/app_file.json`,
the reviewed names in `tools/exercise-catalog-curation.json`, and the drafted
Portuguese names in `tools/exercise-names-pt-draft.json` — edit those and re-run,
never the generated files. See `tools/README.md` and `plans/067/README.md`.
Catalog UUIDs are stored in programs and logs as identity (`exerciseId`,
`libraryId`) and must never be repointed at a different movement; names are
search inputs only.

`assets/exercises/` holds the 96 licensed exercise illustrations. Twenty map to
catalog movements whose exact name matches (`mediaId` in the curation file);
every other movement, built-in or custom, renders a deliberately empty tile.
Do not add exercise media without a licence covering it, do not map an
illustration to a movement it does not show, and do not fill the empty state
with icons, initials or silhouettes — `test/exercise-library.mjs` and
`test/library-flow.mjs` both hold that line. Each mapped entry also carries
`mediaBg`, the paper colour that drawing sits on, read from
`tools/exercise-media-bg.json` and regenerated by `node tools/sample-media-bg.mjs`
— the one tool that needs the pinned test browser, because the files are lossy
VP8 and Node has no decoder.

`assets/exercise-gifs/` holds the Gym visual animations vendored from
hasaneyldrm/exercises-dataset under the owner's permission (`NOTICE.md`).
`tools/exercise-gif-matches.json` is the reviewed source: one entry per catalog
UUID naming its animation, a tier (`exact`, `variant`, `similar`) and why; the
review rule is in `tools/README.md`. Several movements may share one animation.
`node tools/vendor-exercise-gifs.mjs <clone>` copies the animations those
matches use, derives each one's lossless first frame under
`assets/exercise-stills/` (needs ffmpeg) and writes `tools/exercise-gifs.json`
with their hashes (`--check` verifies it all offline). Keep the files at 180×180
and unmodified, keep the "© Gym visual — https://gymvisual.com/" credit in
Settings, and never add a match without the review the rule describes. An
animation replaces a movement's illustration. `exercises.js` names only its
still; a `similar` match also carries `mediaShown`, the closed difference codes
the page prints under the animation ("Shown with both arms, seated.",
`media.shown.*` strings). Lists show the still, and the exercise page and
library preview play the animation over it, at no more than 270px, except under
reduced motion. `app.js` derives the animation's path from the still's dataset
id. Neither stills nor animations are precached; the worker keeps each the
first time it is shown, and one that fails offline falls back to the empty tile.
The screen catalog draws the still (`__repforgeStillFigures`), because a frame
taken mid-loop differs between runs.

## Implementation and review evidence

For UI-overhaul implementation or review, durable-schema changes, and new
completion checkers, read `docs/agents/implementation-evidence.md` before
substantive work. It governs acceptance evidence, first-contract proof,
correction review, and completion claims. For Plans 049–059, also read the
matching checkpoint in `docs/agents/ui-overhaul-proof-checkpoints.md`.

## Agent sessions

Every agent session follows the standing owner rules in
`docs/agents/hard-rules.md`: workspace, verification, the shared machine, and
merging and production. They are numbered so briefs can cite them; briefs and
skills link to that file instead of copying it. Repository-specific Claude Code
skills live in `.claude/skills/`: `taurifer-orchestrator` (the coordinator
role), `taurifer-judge-merge`, `taurifer-rebump`, `taurifer-fidelity-gate` and
`ci-watch-and-flakes`.

## Agent skills

Matt Pocock's engineering skills are installed under `.agents/skills/` (see `skills-lock.json`). The configuration below tells those skills where this repo tracks work, which triage labels it uses, and how its domain docs are laid out.

### Issue tracker

Issues and specs live as GitHub issues in `pedrochagasmaster/repforge` (via the `gh` CLI); external PRs are not a triage surface. See `docs/agents/issue-tracker.md`.

### Triage labels

Canonical roles use their default label strings (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context — one `CONTEXT.md` + `docs/adr/` at the repo root (created lazily by the skills as terms and decisions get resolved). See `docs/agents/domain.md`.
