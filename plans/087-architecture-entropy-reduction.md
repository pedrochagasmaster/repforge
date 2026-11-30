# Plan 087: Architecture entropy reduction

Status: **in progress** (started 2026-11-29; ADR 0027 accepted and the gated packets G1, G2, G5 and S12 approved by the owner the same day). Decision: [ADR 0027](../docs/adr/0027-incremental-architecture-convergence.md). Target: [the architecture map](../docs/architecture/README.md). This file is the packet list, the approval register and the progress log.

## 1. Outcome

The code matches the architecture map closely enough that an agent can find the one owner of a concept, change it in one place, and be stopped by a check when it breaks a boundary. Behaviour, stored data, wire formats and pixels do not change.

Out of scope: the module-system migration (paused in the backlog), any new feature, any visible change, and any behaviour fix. A defect found on the way is recorded in section 7 and filed as an issue (hard rule 10); the packet does not widen.

## 2. Baseline (main at v810, 2026-11-29)

| Area | Measured |
| --- | --- |
| `app.js` | 30,155 lines, 2,032 top-level functions, about 295 module-level mutable names, 115 `__repforge*` hooks |
| Dead code in `app.js` | 34 functions nothing calls (168 lines), 17 hooks nothing reads, about 200 lines of pre-engine suggestion logic that cannot run, about 50 lines of fallbacks for a script that is always loaded |
| Other root modules | 42 files, no dependency cycle; about 55 exported members with no consumer |
| Duplicates | Lax canonical JSON ×5, base64url ×4, `isPlainObject` ×13, SHA-256 hex ×10, clipboard copy ×4, modal close guard ×13, sheet-open boilerplate ×23, loopback detection ×5 |
| Storage | `repforge_v1`, `repforge_draft_v1` and both telemetry keys defined twice; six draft-key literals repeated in `install-transfer.js`; one draft-recovery write outside its owner |
| Release inventories | At least ten hand-kept lists; `transitionAssets` lacks 8 of 38 versioned scripts; six separate parsers of `sw.js` `ASSETS`; 17 copies of the `CACHE` regex |
| CSS | 75 class or id names with no consumer (140 whole rules, about 208 lines); about 156 shadowed declarations; 320 i18n keys with no reference found |
| Tests | 262 suites, 146,558 lines; `check()` reporter ×68, state seeding ×17 (62 files open IndexedDB by hand), static server ×9, about 40 ad hoc module loaders, 484 `waitForTimeout` calls, 7 suites that read `app.js` source |
| Enforcement | No check for layers, key ownership, seams, dead code or dead CSS; three passing contract checkers that nothing runs |
| Documents | No architecture overview; `AGENTS.md` is 41 KB of which about 29 KB is module contracts; about 50 dead path references; `CLAUDE.md` table omits 13 modules |

The five audit reports behind these numbers are summarised here; counts from text matching are accurate to a few percent and each packet re-verifies its own targets before it deletes anything.

## 3. Rules for every packet

1. One packet, one branch, one pull request, in its own worktree off `origin/main`. Hard rules 1–19 apply.
2. **Behaviour-preserving only.** Code that moves keeps its text; a helper that replaces copies must be shown equal to each copy it replaces, or the copy stays. A real difference between copies is a finding for section 7, not something to smooth over.
3. **Verify before deleting.** A name is dead only when `rg` finds no reference in the whole repository, including `test/`, `tools/`, `services/`, `programlab/`, `studio/`, `scripts/`, `index.html`, the historical-app fixtures and strings that build the name dynamically. Record the search in the pull request.
4. **Baseline first.** Before the change, name the existing suites that cover the code and run the single most direct one locally (rule 11). Where no suite covers the moved code, add a characterization test through the production interface, see it pass on the unchanged code, then change.
5. **Consumers migrate in the same pull request**, and what they replaced is deleted there.
6. **A shipped file that changes takes the next revision** (`node tools/next-revision.mjs --pr <n>`), on its `index.html` URL, its exact `sw.js` URL and `CACHE`. Shipped packets merge one at a time.
7. **Add the guard with the fix.** A packet that makes a rule true adds or tightens that rule in `tools/check-architecture.mjs` (after T1 lands) so it cannot regress.
8. **Independent review** on the final head by a reviewer that did not write it; for shipped packets the reviewer drives the affected surface, not only the diff.
9. No model names anywhere (rule 9). Tiers below say how much risk a packet carries, and so how strong an implementer and reviewer it needs: **A** touches user data, storage or a wire format; **B** is shipped code with no data effect; **C** is mechanical work on tests, tools or documents.

## 4. Packets

### Track T: tests, tools and documents (not shipped, no revision, may run in parallel)

| # | Packet | What it does | Tier | Owning proof |
| --- | --- | --- | --- | --- |
| T1 | Architecture checker | Add `tools/check-architecture.mjs` with negative-control fixtures, run from the fast lane in the slot `move-draft-store-owner --check` holds today (that check becomes one of its rules, so the pull-request command count does not grow). First rules: release-inventory parity (derive the syntax gate's list and `transitionAssets` from `index.html` and `sw.js`); load-order direction; third-party runtime doors; `repforge_*` literal ownership; purity of layer 0–1 modules; `__repforge*` seam manifest; `CLAUDE.md` table lists every root module. Each rule ships with today's violations listed and may only shrink. | B | The checker's own negative controls; `test/ci.mjs` |
| T2 | One release-inventory reader | `tools/release-inventory.mjs`: one parser for `sw.js` `CACHE` and `ASSETS` and for `index.html` script URLs. Replace the six `ASSETS` extractors and 17 `CACHE` regexes in tools and tests. | C | Each touched suite; `test/ci.mjs` |
| T3 | Orphan checkers and tool inventory | Run `check-canonical-contradictions`, `check-recovery-invariants` and `check-canonical-hash-semantics` from an existing fast-lane owner. Add the rule that every `tools/*.mjs` is scheduled, imported, or listed as manual with a reason. Remove the spent rewrite mode of `move-draft-store-owner.mjs`. | C | `run-tests.mjs --check`, `test/ci.mjs` |
| T4 | Test kit, slice 1 | `test/lib/`: static server (9 copies), storage-key constants read from the production modules, and the root-module loader (about 40 sites). | C | Every touched suite green in CI |
| T5 | Test kit, slice 2 | `test/lib/`: state seeding for both replicas (17 functions, 62 files) and the lock helpers. | B | Every touched suite green in CI; no assertion weakened |
| T6 | Test kit, slice 3 | `test/lib/check.mjs`: the pass/fail reporter (68 copies). | C | Every touched suite green in CI |
| T7 | Debt ratchets | In `test/ci.mjs`: fixed-sleep counts per file may only fall; reading `app.js` source is limited to today's seven suites. | C | `test/ci.mjs` |
| T8 | Document repairs | Full-repository dead-reference scan scheduled and the roughly 50 dead references fixed; `CLAUDE.md` table completed; stale counts in `docs/test-suite-redesign.md` corrected; correct the @dnd-kit sentence in `AGENTS.md` to name both callers. | C | `check-doc-references`, `check-canonical-contradictions` |

T2 lands before T1 uses it. T4–T6 touch many suites, so they run one at a time among themselves.

### Track S: shipped code (serial on the revision line)

| # | Packet | What it does | Tier | Owning proof |
| --- | --- | --- | --- | --- |
| S1 | Dead functions and hooks | Delete the 34 uncalled functions and 17 unread hooks in `app.js`, then any function that became uncalled. Leave the entry host region (about lines 21610–25877) until the onboarding work in #850 has merged. | B | `rg` record per name; PR lane |
| S2 | Pre-engine suggestion logic | Remove the branches behind `Array.isArray(rec.targetSets)` that cannot run, their helpers and unused strings; trim `__repforgeCapacity` and `__repforgeProgression` to what tests read. Prove unreachability first with a characterization test over every `recommendation()` return path. | B | `why-sheet`, `why-verb-locale`, `workout-finish-boundary`, `performed-attribution`, `simulation` |
| S3 | Always-loaded fallbacks | Remove the `legacy*` fallbacks and `typeof RepForgeProgressModel` guards for a required script; update the anchor in `test/ci.mjs`. | B | `week-review-browser`, `management-summary`, progress suites |
| S4 | Dead exports | Remove exported members with no consumer from modules outside the gated list (section 5). | B | Module unit suites; checker rule for unused exports |
| S5 | UI primitives in `app.js` | One `copyToClipboard` (4 copies), one undo toast (2), one `modalShown(el)` (13), drop three redundant return-focus variables, and one `openSheet` for the repeated open sequence (23 sites). Each site keeps its exact order of effects; a site that differs stays as it is and is recorded. | B | `accessibility`, `sheet-swipe-dismiss`, `focus-session-sheet`, `guide-modal`, `motion-integration`, `why-sheet`, `trainer-send-browser` |
| S6 | Small single sources | `dayNumber`/`weekOf` (two byte-equal copies), `KG_PER_LB`, the goal list, the duplicate `ENDPOINTS` in `install-transfer.js`, `esc`/`uid` in `program-editor.js`, the five inline date builders and three clock formatters in `app.js`, mesocycle week math read from `progress-model.js`. Excludes gated files. | B | `calibration-gauge`, `effort-calibration`, `progress-model-dst`, `install-transfer-client-contract`, `program-editor-a` |
| S7 | Dead CSS | Delete the rules for the 75 names with no consumer and add a dead-selector rule to the checker with an allowlist of dynamic prefixes, each citing its JS site. Leave `.entry-*` families until #850 has merged. Neutrality: no catalog frame changes in CI. | B | Screen catalog in CI, `ui-system-checker` |
| S8 | Shadowed CSS declarations | Remove earlier declarations that a later one in the same selector and context overrides, starting with the 42 whose values are equal. Same proof as S7. | B | Screen catalog in CI |
| S9 | Unused strings | Add an unused-key check to `test/i18n.mjs` (all production files, dynamic families allowed), prune the 22 stale families, delete the keys that pass both. | B | `test/i18n.mjs`, `build-i18n --check`, rendered-string gate |
| S10 | `program-import.js` | Move the program-source parser, exercise matcher and free-form reply parsing out of `app.js` (about 565 lines) into one pure module with Node tests. Wait for #850. | B | `import-matching`, `import-matcher-pt`, `program-import-review`, `program-freeform-import`, `program-text-export` |
| S11 | Storage-key single source | `app.js` reads `DurableState.KEY`/`DRAFT`, telemetry's exported key names and the transfer lock name instead of repeating them; `install-transfer.js` receives the draft-key prefixes instead of re-declaring six literals. No key changes. | A | `persistence`, `install-transfer-import`, `install-transfer-telemetry`, `privacy-contract`; checker key-ownership rule tightened |
| S12 | Rest-record store | Move rest-record persistence from `app.js` into `rest-timer.js` behind `createRestRecordStore`, storage injected. | A | `rest-record`, `rest-timer-model`, `rest-timer` |

Order: S1 → S2 → S3 (deletions first, so later packets move less), then S4–S9 in any order one at a time, then S10–S12.

## 5. Gated: needs the owner before it starts

| # | Change | Why it is gated | Recommendation |
| --- | --- | --- | --- |
| G1 | Durable-state schema out of `app.js`: validators and migration into a `state-schema.js`, change rebase into `durable-state.js`, the draft-recovery write behind its owner, the undeclared `workoutDraftFault` global replaced by host injection, and the 12 dead `durable-state.js` exports removed. Removes 8 of 17 host callbacks. | Owner rule of 2026-11-07: the draft-store model search comes before any durable refactor. | Schedule the model search (already in the backlog), then G1 as verbatim moves, one pull request each. Highest structural value in this plan. |
| G2 | One batch for files bundled into the transfer Workers: muscle vocabulary moved from `program-entry.js` to `exercise-metrics.js` (removes the `workout-draft` → `program-entry` dependency), the five lax canonical-JSON copies reduced to one, dead exports in `program-entry.js`, `program-compiler.js`, `workout-draft.js`, the service's own base64url replaced by the contract's. | Hard rule 18: a production Worker redeploy before merge. Output must stay byte-identical because it feeds hashes. | Approve one batch and one redeploy after Track S. |
| G3 | Replace the draft mirror Sets in `app.js` (`committed`, `touched`, `warmups`, `skipped`, `substituted`) with reads of the DraftV2 projection. | Largest simplification available, touches 59 functions in the workout path. | After alpha and after G1; one Set per pull request. |
| G4 | Install-transfer markers and freeze from `app.js` into `install-transfer.js`; one transfer lock helper. | Transfer and storage change one at a time (owner, 2026-11-07); the #842 latch work is open in the same area. | After the latch decision. |
| G5 | Split `AGENTS.md`: move the module contracts beside their owners or into ADRs, keep operating rules and pointers; make `docs/ci.md` the one owner of the verification, revision and catalog procedures. | Every session loads `AGENTS.md`; moving text changes what agents see by default. | Approve; also settle the conflict in D1 below. |
| G6 | Icon masks: one custom property per icon instead of the data URI written twice (about 20 KB). | Cannot be proven on Chromium alone; needs a real iOS Safari check. | Fold into the real-phone pass. |
| G7 | Remove tracked reference material: the root experiment `.zip` (named in `NOTICE.md`), `.audit/`, the brief-assets zip, two historical `docs/agents` documents. | Deletion of reference material. | Approve or keep; low value either way. |
| G8 | One loopback and origin helper for the five copies that disagree (`*.localhost`, IPv6, `127.0.0.2`). | Unifying them changes which hosts count as local, which decides the cookie `Secure` flag. | Decide the intended table first (D3). |

## 6. Decisions the owner is asked for

- **D1.** `AGENTS.md` tells agents to recapture catalog frames and run `packet` locally; hard rule 11 sends both to CI. `hard-rules.md` says `AGENTS.md` wins. Which is intended? (Recommendation: rule 11, and correct `AGENTS.md`.)
- **D2.** Accept ADR 0027.
- **D3.** Which hosts count as local for cookies and the relay (G8).
- **D4.** The share-link fallback in `app.js` still builds a `github.io` URL when the page is not local. Keep or retire?
- **D5.** An earlier unpushed session left a worktree on branch `t3/reduce-architectural-entropy` with two local commits and uncommitted edits to `durable-state.js` and the transfer contract. This plan does not build on it (it mixes behaviour fixes with refactors and touches gated files); its findings are in section 7. Keep or discard that worktree?

## 7. Defects found, not fixed here

Each is filed as an issue by the packet that confirms it. "Read" means confirmed by reading the code; the rest are unconfirmed reports.

| Finding | Where | State |
| --- | --- | --- |
| Session-replay mask recognises only `v1.`/`v2.` setup payloads and `setup=`; a bare `v4.`/`v5.` payload or `#r=` locator outside a URL is not refused | `telemetry.js:509` | Read; low severity (text nodes are masked wholesale) |
| Relay client `fetch` has no timeout | `trainer-relay.js:124` | Reported |
| `.btn--secondary` is used three times and has no CSS rule | `styles.css`, `index.html` | Reported |
| Studio loopback check omits IPv6 | `studio/studio-boot.js:20` | Reported |
| `@media(forced-colors.is-pressed)` is not a valid query, so its rules never apply | `styles.css` near 7147 | Reported by the earlier session |
| `saveNotifyMeta` writes storage with no guard | `app.js:123` | Reported |
| `usualHour` across midnight; suggested warm-up rows counted as working rows in one projection | `schedule.js`, `progress-model.js` | Reported by the earlier session; the first is already in the backlog |

## 8. Progress log

| Date | Packet | Pull request | Result |
| --- | --- | --- | --- |
| 2026-11-29 | Plan, ADR 0027, architecture map | this one | Written |
| 2026-11-29 | T8 document repairs | #865 | Merged `80d97339a`. 27 dead references fixed, ownership table complete, `check-doc-references --all` added (not yet scheduled). |
| 2026-11-29 | Main repair (not a packet) | #866 | Merged. 172 catalog frames stale since #860 refreshed from CI renders (issue #862). The selection gap that let #860 through is described in the PR and not fixed. |
| 2026-11-29 | T2 release-inventory reader | #863 | Merged `dcc0c9f1e`. `tools/release-inventory.mjs`; 19 call sites migrated; tool outputs byte-identical. |
| 2026-11-29 | S1 dead functions and hooks | #864 | Merged `61d0b05f9` (v812). 57 declarations, 267 lines. Follow-ups for S4, S7, S9: about 25 more unreferenced top-level names, five unread `stats.*` strings, `.spark*`/`.ovtotal*` rules, five dead names in the #850 region. |
| 2026-11-29 | T1 architecture checker, T4 test kit slice 1 | — | Dispatched. |
| 2026-11-29 | T4 test kit slice 1 | #868 | Merged `4e325f79e`. `test/lib/` static server (7 copies), root-module loader (12 sites), storage names read from `durable-state.js` (222 declarations in 96 suites). |
| 2026-11-29 | T1 architecture checker | #869 | Merged `8baca3a36`. Eight rules, baseline: storage-key-ownership 15, layer-purity 2, test-seams 2, the rest 0. Syntax-gate module list and `transitionAssets` are now derived. Open questions for the owner: `exercise-catalog.js` (`fetch`) and `shared-setup.js` (`document`) are listed as pure domain modules; `notify.js` uses `"repforge"` as a notification tag. |
| 2026-11-29 | S2+S3 unreachable code | #870 | Merged `d99a567f3` (v814) after an independent review (ACCEPT; base and head produced byte-identical output in a real browser). 895 lines and 128 strings per language removed. |
| 2026-11-29 | T5 test kit slice 2 | #871 | Merged `6cce647c8`. Seeding and lock helpers; 59 suites migrated. |
| 2026-11-29 | T3+T7 | #872 | Merged `fdc31e381`. Orphan contract checkers run inside the architecture checker; tool-inventory, fixed-sleeps (538) and app-source-scraping (8) ratchets. |
| 2026-11-29 | S4 dead exports | #875 | Merged `59229166d` (v816). Unused exports in 17 modules, dead `add2`/`drop`/`tempered` reads, 25 unreferenced names in `app.js`, the why-sheet guard tightened. |
| 2026-11-29 | Working mode changed (owner) | — | Plan 087 packets now batch: agents push branches, the coordinator combines them into one pull request with one revision. Merge on green `ci`, except relay, install transfer and production configuration, and the CSS batch, whose pixel proof is in the full lane. |
| 2026-11-29 | Batch 1: S7–S9 | #878 | Merged. Removed dead and shadowed CSS and unused strings, with checks for each. |
| 2026-11-29 | Batch 2: S5, S6, T6 | #882 | Merged. Shared UI primitives, consolidated helpers and a shared test reporter. |
| 2026-11-29 | Batch 3: S10, S11 | #883 | Merged. Extracted program import and consolidated storage-key ownership. |
| 2026-11-29 | Owner approvals | — | ADR 0027 accepted. S12, G1 after the draft-store model search, G2 with one redeploy, and G5 approved. Hard rule 11 governs local testing. The architecture map records the mixed catalog and setup-link modules, and the checker allows the notification tag. |
| 2026-11-29 | G5 | #884 | Merged. Split `AGENTS.md` and moved verification procedures to `docs/ci.md`. |
| 2026-11-29 | Draft-store model search | #891 | Merged. Exercised the production store across tabs, faults and reboots before G1. |
| 2026-11-29 | Batch 4: S12, G2, G8 | #897 | Merged. Extracted the rest-record store, consolidated validators and canonical JSON in the Worker-bundled files, and unified the local-origin checks. |
| 2026-11-29 | G7 | #898 | Merged. Removed unused tracked reference material. |
| 2026-11-29 | Draft finish and create race | #899 | Merged. A new draft cannot write against a provisional clear while a finish is settling. |
| 2026-11-29 | G1a | #905 | Merged (v827). Moved draft-recovery writes to the durable owner, injected the draft fault hook and removed dead exports. |
| 2026-11-30 | G1b | #908 | Merged (v828). Moved change rebase into `durable-state.js`. |
| 2026-11-30 | G1c | This PR | Implemented (v829). Extracted `state-schema.js` and removed the six schema callbacks from the durable host. |

Implementation is complete for all approved Plan 087 packets. G3 stays deferred until after alpha, G4 follows the install-transfer sequencing ruling, and G6 stays deferred to the real iOS Safari pass.
