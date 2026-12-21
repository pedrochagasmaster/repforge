# Plan 088: Coordinator decomposition

Status: **in progress (Track M complete; Track X: X1–X3, X4a.1, X5, X8 complete; next: X4b/X4c, X6, X7)** (updated 2026-12-17 at `243113dfb`; started 2026-12-09). Owner-gated items (X4a.2 backup restore, Track F behaviour changes, splitting `styles.css`, and RC cut timing) remain explicitly owner-gated. Decision: [ADR 0027](../docs/adr/0027-incremental-architecture-convergence.md), which this plan continues; no new ADR. Predecessor: [Plan 087](./087-architecture-entropy-reduction.md). This file is the packet list, the approval register and the progress log.

## 1. Outcome

`app.js` composes screens instead of implementing them. Each screen is a layer 3 module with its own state behind `create(host)`, the workout path reads one source of truth, and the long workflows have explicit states. Behaviour, stored data, wire formats and pixels do not change, except in Track F, where each change is approved on its own.

Out of scope: the module-system migration (paused in the backlog), a framework, a storage redesign, and any new feature.

## 2. Owner decisions (2026-12-09)

- The release candidate ([Plan 059](./059-public-launch-ui-validation.md)) waits for this plan. It is cut after the last packet, and the workout part of the real-phone pass is repeated on it.
- Extraction uses `create(host)` modules, the pattern `history-ui.js` already follows. A plain split into more classic scripts that share globals is not used.
- Plan 087's G3 (draft mirror Sets) moves from "after alpha" to this plan, before the workout path is extracted. It is Track M below.

## 3. Baseline (main at `2904b21d4`, 2026-12-08)

Measured with `node tools/app-coupling.mjs` (packet C1). `app.js` has 29,367 lines, 2,186 top-level functions (1,975 declarations and 211 arrow constants), 419 top-level state names (`let`, and `const` containers that are mutated in place) and 206 constants.

| Candidate | Lines | Functions | State (private) | Calls out | Outside state used (written) | Called from outside | State read from outside |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Share (13115–13579; the marker's section ran to 13635, see the note under the table) | 465 | 39 | 4 (4) | 25 | 3 (0) | 4 | 0 |
| Why this weight (27051–27418, with the iOS install sheet) | 368 | 27 | 3 (3) | 47 | 6 (0) | 13 | 0 |
| Landing (25618–27050) | 1,433 | 44 | 13 (13) | 41 | 6 (2) | 9 | 0 |
| Entry, onboarding and free-form import (19871–25032) | 5,162 | 394 | 101 (89) | 114 | 15 (8) | 47 | 12 |
| Exercise library and custom editor (18169–19870) | 1,702 | 99 | 22 (16) | 89 | 10 (3) | 45 | 6 |
| Finish and session summary (12328–13114) | 787 | 44 | 7 (5) | 94 | 12 (4) | 16 | 2 |
| Installed-editor host and weekly volume (16465–18168) | 1,704 | 114 | 24 (22) | 137 | 32 (17) | 50 | 2 |
| Progress (13636–16464) | 2,829 | 150 | 12 (9) | 238 | 35 (14) | 36 | 3 |
| Workout path (1854–12327) | 10,474 | 837 | 156 (91) | 240 | 25 (8) | 289 | 65 |

The Share marker's section (13115–13635: 521 lines, 41 functions, 43 calls out, 4 outside state names, 6 called from outside, 3 load-time statements) ended with four things that are not Share. X1 measured them and left them in `app.js`: `historyShareSummary` (a session-summary builder, which `test/workout-finish-boundary.mjs` also calls by name) and the `__repforgeSessionSummary` seam go with Finish and session summary; `summaries()` and the `__repforgeProgression` seam go with Progress. The Share row above is the real cut.

What the numbers say:

- The entry region is the largest clean cut: 17.6% of the file, and 89 of its 101 state names are used nowhere else.
- Share, the Why sheet and the landing write almost no outside state. They are the cheapest first packets and prove the mechanic.
- Progress looks self-contained on the page but calls 238 outside functions and has 56 load-time statements. It goes late.
- The Why row above also covers the iOS install sheet, which shares its marker range. X2 moved only the Why sheet (27051–27294 here, 244 lines); the install sheet (124 lines, 3 private state names, writes `activeModal.onEscape`) belongs to X8.
- The "Contextual guides" marker (27419–29283) also covers `init` and boot. It is not a screen as it stands and needs sub-ranges before it is a candidate.
- The workout path is called from 289 outside functions and exposes 65 state names. It is not extractable until Track M has removed the mirrors.

The mirror collections are `committed`, `touched`, `warmups`, `skipped`, `substituted` and `substitutedRef` (`app.js` 2213–2222). They are in memory only. `hydrateDraftCollections` rebuilds them from the DraftV2 projection and is called from nine places; nothing else writes them. References outside local shadows: `committed` 16, `skipped` 12, `warmups` 6, `substituted` 6, `touched` 3. Packet M1 found that `touched` had no reader: its 3 references were the reset and the two writes in `hydrateDraftCollections`.

## 4. Rules for every packet

Plan 087 section 3 applies unchanged (one packet per branch, behaviour-preserving, verify before deleting, baseline first, consumers migrate in the same pull request, next revision for shipped files, guard with the fix, independent review, no model names). In addition:

1. **Measure first.** A packet's pull request carries the `app-coupling.mjs --range` report for its region, taken on its base commit. The "host would provide" list is the host interface; the "module would export" list is the module's surface.
2. **Function bodies move verbatim.** Only the wiring changes: outside names become `host.` reads, and the region's own state becomes the module's closure state.
3. **Existing owner first** (ADR 0027 point 7). Share code goes to `share-cards.js`, installed-editor host code to `program-editor.js`. A new root script is added only where no layer 3 owner exists, and it enters `MODULE_LAYERS` in the same pull request.
4. **No state is shared by reference in both directions.** Where the rest of the file reads a region's state, the module exports a reader. Where the region writes outside state, the host provides a named command. A packet that would need more than about ten host commands is split.
5. **Load-time statements move into an explicit `mount()`** that `app.js` calls where the statements ran, so the order of effects is kept.
6. Shipped packets batch as approved on 2026-11-29: agents push branches, the coordinator combines non-overlapping regions into one pull request with one revision.
7. **A packet that creates or fills a layer 3 module adds its CI selection mapping in the same pull request**: a `MAPPING` row in `tools/visual-domains.mjs` with the domains of the `@ci-domain` region the code left, and a `DOMAIN_RULES` row in `tools/test-selection.mjs`. An unmapped module is safe, but every change to it runs the whole lane.

## 5. Packets

### Track C: tools and checks (not shipped, parallel)

| # | Packet | What it does | Tier |
| --- | --- | --- | --- |
| C1 | Coupling report | `tools/app-coupling.mjs`: per section or line range, the top-level names a region reads, writes and calls outside itself, and the names it declares that the rest of the file uses. Scoped handling of local names that shadow a top-level one. | C |
| C2 | Module member contract | A checker rule: every `Global.member` a root script, test or tool reads on a root module's global names a member that module exports. The export lists are derived from the modules, not hand-kept. Today's violations enter the baseline and may only shrink. | C |
| C3 | Domain shape contracts | For layer 0–1 modules whose results cross a boundary (progression recommendation, compiled program, draft projection, state schema), one Node suite per module that asserts the result shape on the existing fixtures, inside an existing fast-lane command. | C |
| C4 | Checks follow moved code | Checks that find UI code take their files from `MODULE_LAYERS` instead of naming `app.js` or a hand-kept list: the i18n unused-key and key-family checks (layer 3 and 4 modules, plus any module that calls the translator), the `ui-primitives` rule (`app.js` and every layer 3 module) and the motion sweeps. Each with a negative control. Lands on the X1 pull request, whose move exposed it. | C |

### Track M: one source of workout state (shipped, tier A, serial)

**M0 (first, behaviour change approved by the owner on 2026-12-09):** every assignment of the active draft goes through `setActiveWorkoutDraft`, which derives the mirrors from the draft in the same synchronous step and clears them for `null`. `hydrateDraftCollections` keeps its callers and splits into the derivation (`deriveDraftCollections`, text unchanged) and `restoreDraftSession` (`sessionStartedAt` and the optional selection restore). The checker rule `draft-assignment-point` keeps the assignment in that one function. The mirrors still also depend on the program and the exercise library, and no program or library change calls `hydrateDraftCollections`: they are re-derived only incidentally, through the `hydrateWorkoutDraft()` calls in render helpers. Those changes are `applyAcceptedSnapshot`, `persist`'s structure pass, `adoptHistoryDurableHead` and the custom-library edits that reach the state through them. The per-collection packets below remove that dependency with the collections.

Then one collection per pull request, least-read first: `touched`, `substituted` with `substitutedRef`, `warmups`, `skipped`, `committed`. Each packet:

1. Adds a characterization test through the production interface for every reader of that collection, green on the unchanged code.
2. Replaces the readers with a read of the DraftV2 projection through one accessor that applies the same filter the mirror applies today (entries for exercises that no longer exist are dropped; substitution names are trimmed to 80 characters).
3. Deletes the collection and its lines in `hydrateDraftCollections` and the reset.

After the last one, `hydrateDraftCollections` keeps only what is not a mirror (`sessionStartedAt`, the restored selection), and the checker forbids a top-level collection that mirrors draft fields.

### Track X: screens off the workout path (shipped, tier B, batched; parallel with Track M)

| # | Region | Destination | Notes |
| --- | --- | --- | --- |
| X1 | Share (13115–13579) | `share-cards.js` | Writes no outside state. First, to prove the mechanic. Host: 5 commands, 3 state readers, 20 pure helpers. The section's last 54 lines stay in `app.js` for the Finish and Progress packets. |
| X2 | Why this weight | new layer 3 module | Reads only. The sheet and its engine-fact readers only; the iOS install sheet that §3's row included goes to X8. |
| X3 | Landing | new layer 3 module | Two outside writes; five load-time statements become `mount()`. Four of its host commands (`renderFirstRunHeroCopy`, `renderFirstRunProgramMode`, `setFirstRunOffer`, `renderFirstRunInstall`) live in "First-run setup" (`app.js` 24834–25013 at `3b377c5`), which goes with X8: when X8 lands they disappear from the landing's host or flip direction. |
| X4 | Entry, onboarding, free-form import | new layer 3 modules, by concept (X4a–X4c) | Sliced by concept, not by line range (measured 2026-12-09, below). Starts only when no onboarding pull request is open. |
| X5 | Exercise library and custom editor | new layer 3 module | The picker is also opened from the workout path; its entry points become exports. |
| X6 | Installed-editor host and weekly volume | `program-editor.js` | Writes 17 outside state names: split first. |
| X7 | Progress | new layer 3 module, in slices | Highest outward coupling; after X1–X5 have moved the helpers it shares. |
| X8 | Guides, device preferences, install helpers | `device-guides-ui.js`, `settings-ui.js`, `device-prefs-ui.js` (X8a–X8c) | Split into three slices (X8a iOS install, Privacy, guides and SW banner; X8b Settings panel; X8c device prefs, theme and install helpers including first-run install). Completed in #975, #978, and #983. |

X4 measured on `3b377c5` ("Free-form program import" marker, `app.js` 19297–24428: 5,132 lines, 392 functions, 101 state names, 89 private, 6 load-time statements). As one module the host would need 113 functions, 15 outside state names and 20 constants. It writes 8 outside names: `onboardingOrigin`, `setupEditorOpen`, `programEditMode`, `pendingBlockTransition`, `programFileRead`, `day`, `onboardingProgramEditor`, `pendingImportIo`. It would export 47 functions and 12 state names the rest of the file reads (`entryState`, `entryUiNotice`, `entryDraftHandle`, `setupDraftWriteQueue`, …). Line-range slices (State: total/private; In: called from outside, functions/state):

| Slice | Range | Lines | Fns | State | Out fns | Out writes | In |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| free-form import and restore | 19297–20050 | 754 | 49 | 34/19 | 33 | 3 | 33/15 |
| entry state, funnel, origin, startOnboarding | 20051–20531 | 481 | 45 | 40/4 | 32 | 8 | 36/36 |
| questionnaire steps, pickers, search | 20532–21480 | 949 | 119 | 8/3 | 41 | 18 | 71/5 |
| Generate, building, preview, review copy | 21481–22552 | 1,072 | 85 | 12/4 | 45 | 14 | 47/8 |
| review editor, activation, import route | 22553–23121 | 569 | 41 | 1/1 | 83 | 8 | 25/0 |
| dialogs, answer rail, wireEntryDom | 23122–24130 | 1,009 | 49 | 3/1 | 144 | 38 | 15/2 |
| tail | 24131–24428 | 298 | 4 | 3/1 | 65 | 8 | 2/2 |

Range slices break rule 4. The entry state is declared in the second slice and written from every later one. The free-form import's own state (`entryFreeformStage`, `…Input`, `…Reply`, `…Status`, `…CopiedApps`, `…GapResult`, `…GapErrors`, …) is written from `wireEntryDom` and `wireFreeformAppControls`. The split (coordinator, 2026-12-09):

- **X4a free-form import:** split into **X4a.1** (free-form import and its controls into `freeform-import-ui.js`, merged in #943) and **X4a.2** (backup restore, kept in `app.js` and explicitly owner-gated).
- **X4b entry-core prep:** route the 8 outside writes through named setters in `app.js`, plus an assignment-point rule if cheap.
- **X4c entry-ui.js:** the rest, with `entryState` as module state, re-measured after X4b. The order of X4b and X4c against X5–X8 is decided after X4a's numbers.

### Track W: the workout path (shipped, tier A, after Track M)

Re-run the report after Track M and Track X; the numbers in section 3 will have changed. Expected packets: rest and shelf, Focus and gestures, session and exercise sheets, finish and summary, the program model. Each is defined here with its measured interface before it starts. The packet that moves `workoutDraftProjection` out of `app.js` owes its C3 shape contract (in the existing owner of its new module), which C3 could not write while the function is layer 4.

**W1. Session sheet rendering and exercise reorder.** Measured on `721a91ab3ffd54ca7c1059714fc6d556be70783c` with `node tools/app-coupling.mjs --range session=8790-9019`: 230 lines, eight functions, one private state value (`sessionSorting`), zero load-time statements and zero direct outside writes.

- Host state reads are `activeWorkoutDraft`, `state` and `prog`. Read helpers are `t`, `$`, `$$`, `esc`, `exerciseDisplayName`, `unitLabel`, `canonicalPrescriptionSlot`, `materialBodyweightCoefficient`, `slotLoadingProjection`, `today`, `displayDraftText` and `dayLabel`, plus `WorkoutSession.projection`, `WhyUi.whyList` and Focus `list`.
- The 11 application commands (including navigation) are `WorkoutSession.dispatch`, `hydrateDraftCollections`, `renderWorkout`, `quietFocus`, `announce`, `openRowContextMenu`, `closeSessionSheet`, `openExActionsSheet`, Focus `to`, `WorkoutSession.cancelEarlyFinish` and `closeAbandonPrompt`. The module owns the lazy DnD runtime calls, sorting lifecycle and DOM effects.
- `session-sheet-ui.js` exports `renderSessionSheet`, `syncSessionBodyweightUnit`, `fitSessionNotes`, `teardownSessionSorting` and `sessionRowContext`. Modal lifecycle, the public sheet hook and input/finish bindings stay in `app.js`.

**W2. Rest hand-dial and its adjacent sheet controls.** Measured on `f6eef4c3c8f54b28e6ce9543ff9c195baffef945` with `node tools/app-coupling.mjs --range rest=6927-7024`: 98 lines, 12 functions, one drag state read once from outside, two constant declarations, zero load-time statements and zero direct outside writes. The three dial bounds at line 6748 have no other consumers and move with the cut.

- The raw host boundary has 13 functions: `restPlanSec`, `restState`, `tp`, `$`, `t`, `applyRest`, `syncRest`, `paintRestSheet`, `restTimeLeftSec`, `startRest`, `setRestLeftMs`, `stopRest` and `closeRestSheet`. The two reads of `restClock` and the associated apply/sync pairs stay behind idle-length and active-hold commands in the coordinator.
- The resulting seven host commands are `setIdleRestLength`, `toggleActiveRestHold`, `setRestLeftMs`, `paintRestSheet`, `startRest`, `stopRest` and `closeRestSheet`. The other six host functions are readers. The clock view is a frozen snapshot. The dial's mutable drag stays inside the new layer 3 owner, `rest-dial-ui.js`.
- The six incoming functions become exports: `paintRestDialSlider`, `bindRestDial`, `releaseRestDialDrag`, `toggleRestHold`, `resetRest` and `endRestFromSheet`. `isDragging` replaces the outside drag read. The coordinator keeps sheet lifecycle, presets and undo. `rest-timer.js` keeps the clock and record logic.

**W3. Completed-session summary presentation.** Measured on `6dc47fd80a604ab902b019784c0115562cbfaef1`. The finish region (11899–12380) is 482 lines, 18 functions and one outside state write. The summary region (12381–12730) is 350 lines, 27 functions, 56 outward functions, three outside state writes and one load-time fixture assignment. The Progress tail (12731–12752) is 22 lines, one function and one load-time fixture assignment.

- Move the markup (12382–12446), profile and totals presentation (12455–12572), render bindings (12592–12606), and backup cue bindings (12625–12638). Together these are 212 lines, 18 functions, three private animation state values, zero shared writes and zero load-time statements.
- `session-summary-ui.js` owns the completed-session report and its Today lift markup. Share owns card rendering and sharing, History owns saved-session reading, and the session sheet owns the live workout. The report composes those surfaces through commands for opening the two Profile views, closing the summary, painting and opening Share, reading History, exporting and dismissing the backup cue, and animating the profile fill.
- Keep the finish settlement and projections, summary modal lifecycle, current summary, Profile return state and navigation, backup eligibility and storage, History's summary builder, and the Progress tail in `app.js`. Leave `historyShareSummary` and the `__repforgeSessionSummary` fixture in place. Select the `session` and `today` visual domains and the fast and workout lanes.

**W4. Focus outlines and CSS beats.** Measured on `02f2064c45d8c988aea5a034fcc8fa9944b63d7c` with `node tools/app-coupling.mjs --range motion=1257-1307 --range value=1331-1333 --range wheel=10635-10836`. Motion and shelf value feedback total 54 lines, six functions, two private state values and one load-time fixture assignment. Together they need zero host commands, reads or shared writes. The wheel has 202 lines, 16 functions, 20 outward functions, three outside state reads and one load-time fixture assignment. Its modal and draft-input lifecycle stays in the coordinator.

- `focus-motion-ui.js` owns travelling outlines, CSS beat playback and cleanup, and the shelf value mode. `motion-layer.js` remains the runtime owner. Focus geometry and entry tests also exercise the shell with that optional script blocked, so the CSS presentation must load independently of it.
- Export `focusMotion`, `travelOutline`, `beatsOn`, `settleBeats` and `shelfValueMove`. Install `__repforgeShelfValueBeat` through `mount()` at its original load point. Keep pad direction, pending field writes, workout rendering and navigation in the coordinator.
- Use the global visual domain and the fast and workout lanes. The shared availability and reduced-motion helpers also serve Progress and entry.

**W5. Focus wheel presentation and input.** Measured on `7ab92293001bda81e29c5754ee9e35be3b27c23b` with `node tools/app-coupling.mjs --range load=10589-10614 --range range=10615-10626 --range drum=10627-10664 --range events=10665-10699 --range seed=10701-10717 --range open=10718-10775 --range close=10776-10786 --range wheel=10583-10786`. The complete wheel is 204 lines, 16 functions, 20 outward functions, three outside state reads, two private state values and one load-time fixture assignment.

- Move the rails, nearest index, static fallback, drum lifecycle, spinbutton rendering and keyboard steps into a wheel instance in `focus-motion-ui.js`. Keep both private state values there. Its five host readers are `$`, `fmt`, `esc`, `toDisplay` and `ladderRungs`. The two effectful callbacks apply formatted text through the coordinator's existing input path and continue the synchronous keyboard handoff. No draft, modal or input state crosses by reference in both directions.
- Keep target resolution, the opening value and target range, sheet lifecycle and synchronous keyboard handoff in `app.js`. The coordinator calls the presentation in the same order around modal open and close. Mount the existing wheel fixture at its original load point. Keep the item-height constant available to Landing.
- The extracted region serves the workout and session visual domains. The existing module mapping already selects global visual coverage. The fast and workout lanes cover the shell and wheel flows.

**W6. Focus shelf markup.** Measured on `3f39de231552907bc5ca3d88d706344183797d80`. The former 10247–10941 shelf window now reports 46 functions and one state name reached from outside (`shelfUi`). Including the complete prescription header (10241–10941) gives 701 lines and 48 functions. Concept cuts:

| Slice | Base range | Lines | Functions |
| --- | --- | ---: | ---: |
| Prescription and field context, parsing, and shelf selection | 10241–10384 | 144 | 21 |
| Shelf fields, pads, and action markup | 10385–10581 | 197 | 7 |
| Wheel lifecycle, refresh, input handoff, and field synchronization | 10583–10817 | 235 | 15 |
| Skip bar, Focus card and peek deck | 10818–10889 | 72 | 3 |
| Open-row geometry and workout rendering | 10890–10941 | 52 | 2 |

- Move 10385–10581 to the layer 3 owner `focus-shelf-ui.js`. The base report measures 41 callable readers, two callable constants, three outside state reads, one private label table, two outward rendering functions, zero commands, zero shared writes, and zero load-time statements. Preserve the DOM read for ladder pad text and the call order for draft, pending input and warm-up reads. The warm-up view reader retains its coordinator memoization.
- Keep the ledger disclosure state and mutations, field selection and edits, refresh and bindings, wheel lifecycle, draft changes and storage in the coordinator. The shelf exposes markup for the full and partial Focus render, the prelude field, and the Landing demo. Select Workout, Session and Landing visuals and the fast and workout lanes.

**W7. Focus skip bar, card and peek deck.** Measured on `e163efa4845ec8223820c7cff1a64c564d8aee94` with `node tools/app-coupling.mjs --range card=10634-10707`. The 74 lines include three functions, two private translation key tables, zero shared writes and zero load-time statements.

- Move the cut into `focus-shelf-ui.js`. The report gives 24 callable readers: `esc`, `t`, `dead`, `exerciseDisplayName`, `sessionExercise`, `draftSkippedExerciseIds`, `exercises`, `focusActiveSet`, `lastExerciseNote`, `preludeView`, `focusCue`, `focusPlateBarKg`, `focusPlateText`, `setFieldVals`, `preludeCueHtml`, `focusSlotHtml`, `preludeQuietRowHtml`, `focusExMeta`, `exerciseActionIcon`, `focusLedgerHtml`, `draftCommittedSetKeys`, `sessionSetCount`, `recommendation` and `last`. Six already belong to the shelf host. The callable `focusShelfHtml` becomes local. The existing getters provide `activeWorkoutDraft` and `focusEdit`; a membership reader supplies `focusHeroCompact.has`. Zero host commands and no bidirectional state.
- Export `focusDeckHtml` for workout rendering and `focusSkipbarHtml` for the storage fixture. Keep `focusCardHtml` private. The coordinator selects the workout list, current index and exercise, owns geometry and effects, and supplies the read operations for neighbours in their original call order. The existing module mapping covers workout and session visuals and fast and workout lanes.

**W8. Focus deck geometry.** Measured on `2deeaca2dc698430047bdc9e34534cca371b06c9` with `node tools/app-coupling.mjs --range geometry=10850-11085 --range memory=10118-10120`. The geometry region spans 236 lines and 12 functions, with five private observer and frame values, one constant and zero load-time statements.

- Move the deck fit, floor and open-row positioning together into `focus-shelf-ui.js`. Four host readers supply `focusCard`, `$`, `$$`, and `focusLedgerMoreLabel`. Move the folded-row and compact-hero caches into the owner as private state. The coordinator reads a folded count for ledger markup, and the card uses the compact cache locally. Zero host write commands.
- Export `refitFocusSoon`, `sizeFocusCard`, `rootTextScaled`, `syncFocusFloor`, `sizeFocusDeck`, `fitFocusLedger` and `focusLedgerFoldedCount`. Preserve observer and frame scheduling and keep render orchestration and ledger disclosure in the coordinator. The geometry leaves a global visual region and is exercised by the existing workout lane, including the Focus geometry catalog.

**W9. Exercise Actions sheet presentation.** Measured on `12b504d6bc6113af1ee95c99a3505b824230fb32` with `node tools/app-coupling.mjs --range sheet=8781-8933`. The full cut spans 153 lines and four functions, with 20 outward functions, two outside state reads, one callable constant (draft dispatch), one state value reached by eight outside references, and one load-time fixture assignment. That cut mixes presentation, dispatch, and modal lifecycle.

- Move the 67 lines of header and action availability (8791–8857) and the 11 lines of skip and trim status (8893–8903) to `exercise-actions-ui.js`. These slices sit inside one function, so their boundary is counted manually. The ten readers are `$`, `t`, `tp`, `exerciseDisplayName`, `sessionExercise`, `muscleListLabel`, `last`, `previousSetsLine`, `focusCanAddSet` and `exerciseActionIcon`. The two render methods take read-only inputs, hold no state, and require zero host commands.
- Keep the active exercise, draft lookup, prelude and warmup DOM and event bindings, draft dispatch, rerender and focus handoff, modal lifecycle, and fixture in the coordinator. Call the header render before prelude and warmup rendering and the status render afterward. Select Workout, Session and Today visuals and the fast and workout lanes.
- Baselines shrink in `app.js`: `max-function-lines` 17 → 16 because `renderExActionsSheet` is now under 80 lines, and TS7006 2577 → 2576 because the moved discomfort callback receives its parameter type from the read-only input. No entries transfer to the new module.

**W10. Focus rest tab, contour and dial progress presentation.** Measured on `349f02cdfa19b907c4030084c4952271e28a2230` with `node tools/app-coupling.mjs --range former=6298-6673 --range contour=6299-6355 --range tab=6439-6501 --range flick=6527-6533`. The 376-line region has 44 functions and writes to the external clock, draft ID and interval ID. The three selected ranges have 127 lines, 11 functions and zero load-time statements.

- Extend `rest-dial-ui.js` with tab and contour rendering, the geometry shared with Landing, dial progress paint and the visual bell flick. The contour, its observer and the flick counter are private. The two geometry constants remain shared read-only inputs. The six coordinator commands are `syncRestTip`, `refitFocusSoon`, `fitMaxSetBar`, `openRestSheet`, `stopRestFrames` and `startRestFrames`. There are no shared state writes.
- Keep tip eligibility and actions, clock and frame scheduling, bell detection, audio, notifications, records, presets and undo in the coordinator. Keep the global visual domain and the fast and workout selection of the existing rest UI module. Browser callers in the rest timer and effort stage suites use the module methods. Revision 906 covers the PWA coordinator and rest UI. Studio inventory is unchanged.
- The architecture baseline drops one coordinator `let` declaration (133 → 132). Strict typing removes 23 coordinator diagnostics across five entries (three TS2339, six TS7005, five TS7006, seven TS7031 and two TS7034). The rest UI has zero diagnostics and takes no baseline entries.

**W11. Rest sheet paint.** Measured on `cfd9b24c9443b2918abe6f4409de5fa138c53d02` with `node tools/app-coupling.mjs --range sheet=6685-6709`. The slice has 25 lines, one function, 11 coordinator readers, three calls through `RestDialUi`, and nine coordinator references (eight direct calls and one dial host callback). It has zero outside state writes, private state or load-time statements.

- Move the paint function to `rest-dial-ui.js`. Keep next-set draft hydration behind `restNextLine`, and combine the two preset readers behind a single lazy host reader. The paint reads the next-set text and preset value at their original points in the DOM update sequence. Clock, modal lifecycle and preset persistence stay in the coordinator.
- Preserve the global visual domain and existing fast and workout lane selection. The browser suites exercise the sheet through its DOM and the runtime harness loads the module before the coordinator from the HTML script list. Revision 907 covers the PWA coordinator and rest UI. Neither file is in the Studio inventory.
- Strict typing removes two coordinator TS2339 diagnostics (594 → 592) for the motion member reads. The rest UI takes no baseline entries.


**W12. Early-finish prompt presentation.** Measured on `3a3cf6b4fa0fc36eb1e836be8d1a00d61046a405` with `node tools/app-coupling.mjs --range finish=11012-11492 --range summary=11494-11647 --range preview=8586-8601`. Finish has 481 lines, 18 functions, 62 outward functions and one outside state write. The completed-summary range has 154 lines, nine functions, 56 outward functions, three outside state writes and one load-time fixture. Its remaining work combines modal routing, preference writes, or shared History and Share readbacks.

- Move the omissions renderer and the open, cancel and stale-message DOM effects to `session-sheet-ui.js` (8586–8601, 20757–20767, 20772–20776 and 20881–20882). The omissions renderer has four outward helpers, a draft read and a projection call, two incoming references, and zero writes or load-time statements. The prompt receives the projection and draft as read-only inputs. Its only new host command is `focusRoute`.
- Keep projection, confirmation capture and refresh, toast, closing the sheet and saving in the coordinator, with effects in their original order. The existing session-sheet visual domains and fast/workout lanes cover the prompt.

**W13. Abandon prompt presentation.** Measured on `b842faacb357146c609d702f8fe78b18ce7729a7` with `node tools/app-coupling.mjs --range reasons=8521-8529 --range prompt=8521-8551`. The reason renderer has nine lines, one function, three outward helpers and one outside state write. The full prompt has 31 lines, four functions, five outward helpers, three writes to the reason selection, and zero load-time statements. The report counts the reason renderer's self-call as an incoming reference.

- Move reason markup and the prompt's DOM, scroll and focus effects into `session-sheet-ui.js`. Keep reason selection, the active-draft guard, the origin-based close decision, and confirmation, undo and draft persistence in the coordinator. Pass selection as a value and update it through one callback before repaint and focus. Reuse the existing focus command.
- Keep the session sheet's workout, session and today visual domains and existing fast and workout lane selection. Revision 909 covers both PWA scripts.

**W14. Warm-up status rows.** Measured on `f92db0469ccf297779c1a20d78314e6eba98071b` with `node tools/app-coupling.mjs --range rows=9137-9154 --range shelf=9103-9136`. The rows have 18 lines, two functions, seven host readers, two incoming references and zero outside state access, writes or load-time statements. The shelf has 34 lines, four functions, 15 host functions, two callable constants, one selection state read and two incoming references.

- Move the logged summary and suppressed-suggestion row markup to `focus-shelf-ui.js`. Keep draft projection and step facts in the coordinator. Preserve row insertion, peek attributes and the timing of the facts and formatting reads.
- Keep the shelf with its selection and editing path for this packet. Its pad renderer is directly exercised by the ladder audit. Revision 910 covers both PWA scripts. The module keeps its global visual domain and fast/workout lane selection. Neither script is in the Studio inventory. Strict typing removes six TS7006 and two TS7031 diagnostics from the coordinator baseline.

**W15. Warm-up shelf and cue.** Measured on `0cf509acefccde26e8ea9853b503a3881cc19ee4` with `node tools/app-coupling.mjs --range cue=9066-9096 --range evidence=9046-9057 --range shelf=9103-9136 --range selection=9099-9102 --range plates=9017-9022`. The five ranges cover 87 lines and nine functions with zero writes or load-time statements. The cue and evidence ranges have eight and six callable dependencies respectively. The shelf has 15 callable dependencies, two callable constants and an editing-state read. Selection reads the same state and the plate text uses two formatters.

- Move cue, rail, evidence, plate text, selection and shelf markup into the Focus shelf owner. Warm-up projection, earlier-lift lookup, field values and ladder policy remain coordinator readers. The shelf reads selection and editing state without writing it. The host adds five callable readers and one read-only selection getter. The boundary has zero host write commands. Only the coordinator shelf refresh needs the shelf renderer directly.
- Preserve ladder pad markup assertions through the shelf renderer and reps-only cue assertions through the deck renderer. Keep the global visual domain and fast/workout lane selection. Revision 911 covers both PWA scripts. Neither script is in the Studio inventory. Strict typing removes 17 TS7006 and five TS7031 diagnostics from the coordinator baseline.

**W16. Warm-up pad interaction.** Measured on `801024ec193c4052f066a878ea2461129a07f86a` with `node tools/app-coupling.mjs --range controls=9196-9243 --range pad=9196-9211 --range paint=9068-9075`. The full controls span has 48 lines, four functions, 20 outward functions and two shared state dependencies, including mutations of field selection. The selected pad and paint ranges have 24 lines, two functions, zero shared state writes and zero load-time statements.

- Move pad activation and ladder pad repaint to `focus-shelf-ui.js`. Reuse the live draft getter and ladder readers. Add two formatting and ladder helpers and one coordinator command, `editWarmupField`. Preserve value assignment, visible text update, pad repaint and draft dispatch order. Field selection, wheel opening, repeat scheduling, draft dispatch and persistence stay in the coordinator.
- Keep the existing global visual domain and fast/workout selection. The ladder audit uses the same coordinator binding. Revision 912 covers both PWA scripts. Neither script is in the Studio inventory. Strict typing removes two TS7005 and two TS7006 diagnostics from the coordinator baseline.

**W17. Focus ledger set readbacks.** Measured on `dae74cdac453ad0b643b212307f9c17cdcf922e6` with `node tools/app-coupling.mjs --range ledger=9754-9838 --range rows=9780-9821 --range readback=9662-9668 --range previous=9693-9717 --range target=9670-9692 --range disclosure=9741-9764`. The full rendering span has 85 lines, six functions, 28 external functions, four external state reads and two callable constants. Rows alone use 23 external functions and two external state values. Target calculation reads program and settings state. Disclosure state has four outside writes.

- Move the two set readbacks (32 lines, one caller each, zero shared writes or load-time statements) to `focus-shelf-ui.js`. The current readback reuses four host helpers. The previous readback uses 12 helpers and the per-side semantic set. The combined interface adds four readers (`effortStage`, `effortForRir`, `repsLeftChip`, `readLogRow`) and the read-only `PER_SIDE_LOAD_SEMANTICS`. Keep row selection, disclosure, draft and history lookup, target calculation and writes in the coordinator. Preserve call order, effort vocabulary, partial and per-side formatting, and translation keys.
- Preserve the coordinator binding used by the storage test and the deck's existing ledger callback. Keep the global visual domain and fast/workout selection. Revision 913 covers both PWA scripts. Neither script is in the Studio inventory. Strict typing removes 11 TS7006 diagnostics from the coordinator baseline.

**W18. Focus ledger markup.** Measured on `67ba6cdc35fa0eb53bb9f51aa12e22962431900c` with `node tools/app-coupling.mjs --range markup=9722-9804 --range rows=9746-9787 --range disclosure=9708-9721`. The 83-line markup span has six functions, 26 external function reads, four callable constants and four external state reads. The 42-line row renderer accounts for 21 external function reads, three callable constants and two state reads. The 14-line disclosure policy reads two coordinator state values. None of these ranges has writes to outside state or load-time statements.

- Move the disclosure label and button, header, rows and last-rep prompt together into `focus-shelf-ui.js`. The module already owns the set readbacks, folded count and warm-up summary. The boundary adds nine readers for disclosure decisions, effort wording, draft role, calibration markup and rest, plus live read-only access to the fresh set ordinal and slow-rep preference. It adds zero host commands. The coordinator retains disclosure policy and mutations, selection, draft lookup and writes, persistence, and the partial refresh and event bindings.
- Keep the row renderer available to the storage fixture and the coordinator's disclosure refresh. Retain the global visual mapping and fast/workout lanes. Revision 914 covers both PWA scripts. Neither script is in the Studio inventory. Strict typing removes 23 coordinator diagnostics (two TS2339, three TS7005 and 18 TS7006). The shelf module has zero diagnostics.

### Track F: explicit workflow states (changes behaviour; each needs the owner)

For each workflow: write down the states and transitions the code has today, show the owner where today's code allows a transition the table does not, and change only what is approved, with a failing test first. Candidates, in order: workout session lifecycle (start, edit, finish, settle, recover), draft recovery, program entry generation, install transfer. The first two already carry partial state (`WorkoutSession`, `ENTRY_GENERATION_STATUS`) and are consolidated rather than invented.

### Track K: CSS by owner (shipped, full-lane pixel proof, last)

After Track X and W fix the screen boundaries: order `styles.css` into one block per screen module with shared rules first, with no rule text changed, proved by an unchanged screen catalog. Whether the file is then split is a separate owner decision, because it changes the asset inventory.

### Order

C1, then C2 and C3 in parallel with everything. Track M and X1–X3 start together. X4–X8 follow as branches free up. Track W after M. Track F after W for the workout workflows. Track K last. Then Plan 059.

## 6. Gates

The ADR 0027 gates stay in force. For this plan the owner approved Track M on 2026-12-09 (now complete). Still explicitly owner-gated: **X4a.2 backup restore**, every **Track F** behaviour change, any packet that touches a file bundled into the install-transfer Workers (one batch, one redeploy), any visible change, **splitting `styles.css`**, and **RC cut timing** ([Plan 059](./059-public-launch-ui-validation.md)).

## 7. Defects found, not fixed here

A packet that confirms one files an issue and records it here; it does not widen.

Found by the member contract (packet C2). Each is a read in `app.js` of a member that no module exports. Every one sits behind a guard, so nothing throws: the code takes its fallback path on every run. They are baselined under `module-member-contract` and reported to the coordinator; none is confirmed against intent or filed yet. Each needs a decision: export the member (a behaviour change, with a failing test first) or delete the dead branch.

Origin, from `git log -S` on the owning modules: D1 to D4 were all exported until Plan 067's engine replacement (commit `962e33255`, 2026-10-07, pull request #312), which rewrote `program-transition.js`, `program-entry-adapter.js` and `program-compiler.js` without them while the guarded consumers stayed in `app.js`. `exerciseIdentity` survived as a function and lost only its export. None was removed by a Plan 087 dead-export packet. D5 never existed: `rest-timer.js` has never exported `KEY`, and the read arrived with pull request #925 (2026-12-07).

| # | Read | Where | Effect today |
| --- | --- | --- | --- |
| D1 | `RepForgeProgramTransition.validateRecoveryRecord`, `.approvedRecoveryPolicy` | `validateRecoveryCarrierRecord`, `validatedRecoveryRecordForSnapshot` | `program-transition.js` exports neither, and no other file defines them. The first function always returns `{kind:"unavailable"}` and the second always returns `null`, so a recovery record is never validated. |
| D2 | `RepForgeProgramEntryAdapter.exerciseIdentity`, `.SHARED_EQUIPMENT`, `.ENTRY_MUSCLES` | `entryAddedRowIds`, `entryPreviewAnswers` | `program-entry-adapter.js` defines `exerciseIdentity` but does not export it, so `entryAddedRowIds` always returns no rows and the review never marks an added row. It exports neither constant (`ENTRY_MUSCLES` is exported by `program-entry.js`), so the shared preview keeps the raw equipment and muscle values. |
| D3 | `RepForgeProgramCompiler.validateContext` | the entry proposal builder (`meta.compilerContext`), and `state-schema.js` `normalizeProgramMeta` through its own `programCompiler()` accessor, which the rule does not follow | `program-compiler.js` exports no `validateContext`. `app.js` copies the context unvalidated; `state-schema.js`, which the install-transfer Workers bundle, falls back to accepting any object whose `schemaVersion` is a number of at least 1. The page and the Workers take the same fallback, so they agree. `workout-draft.js` does not read it (`validateContextTouched` there is unrelated). |
| D4 | `RepForgeProgramCompiler.migrateLegacyStructure` | `withExplicitProgramStructure` | Not exported, so the function returns the program and meta it was given. |
| D5 | `RepForgeRestTimer.KEY` | the `restStorageKey` initializer | Not exported. The value starts empty and is learned from the record store's first access. Harmless; a dead read. |

Status after packet R2 (owner-approved deletion, behaviour-preserving, `app.js` only):

| # | Status |
| --- | --- |
| D1 | Removed in R2. `validateRecoveryCarrierRecord` returns `{kind:"unavailable"}` directly, so a stored shape-valid recovery record still lands on the blocked storage-recovery dialog (the owner decides that outcome separately). The projection cache, `activeRecoveryRecord`, the recovery-week receipt and their helpers are gone. |
| D2 | Removed in R2. The `SHARED_EQUIPMENT` and `ENTRY_MUSCLES` table reads are gone. The mapping branch is reachable: `program-entry.js` still accepts `sharedMeta.equipment` and `priorityMuscles` in a stored setup draft, so the raw fallback stays (equipment trimmed and lower-cased, muscles trimmed). The `exerciseIdentity` read went too, by owner decision: `entryAddedRowIds`, the `added` field of the entry change and the `is-new` rendering in `renderEntryWeek` (always empty, so only day 1 opened and no row was tagged), with the `.is-new`/`.entry__new` CSS and the `entry.preview.new` string. The Q637 tag has not rendered since Plan 070 moved the recommend/custom correction review to `program-review.js`, which never calls `renderEntryWeek`; restoring it is a design question in `docs/backlog.md`. `exerciseIdentity` stays private in `program-entry-adapter.js`. |
| D3 | Removed from `app.js` in R2. The inherited `compilerContext` is still copied, unvalidated, from the base proposal (`cloneSnapshot(state)` in `activateEntryPreview`, or the one passed through `__repforgeFinalizeProgramSetup`). |
| D4 | Removed from `app.js` in R2. `withExplicitProgramStructure` is the identity, kept only as the `state-schema.js` option; each local call site keeps its `programMeta` default. |
| D5 | Removed in R2: `restStorageKey` starts at `null`. |

Leftovers for a later gated batch (files R2 may not edit):

- `state-schema.js` 806-809: `normalizeProgramMeta` reads `ProgramCompiler.validateContext`, which no module exports.
- `state-schema.js` `normalizeProgramHistory` and `normalizeLoaded`: the `withExplicitProgramStructure` option (and its `freezeHistory` argument) is now always the identity; `test/state-schema.mjs` stubs it.
- `tools/audit-program-generation.mjs` 91 calls `C.validateContext`.
- Docs that describe removed mechanisms: `docs/recovery-week-policy.md`, `docs/block-transition-provenance.md`.

Found in the draft mirror work (Track M):

| # | Found by | Status | Defect |
| --- | --- | --- | --- |
| DM1 | M1 follow-up analysis | Reproduced by M0's test (#934): red on unchanged code in CI, for both the stale and the empty mirror. Fixed by M0. The substitution part does not hold, see D-M0a. | **Entry refreshes suggestions before the mirrors are hydrated.** `presentWorkoutEntry` (`app.js` 8388) adopts the stored draft through `startWorkoutDraft` → `initializeWorkoutDraft`, which assigns `activeWorkoutDraft` (2543), then awaits `refreshSuggestions` (8403) and only afterwards calls `hydrateDraftCollections` (8407). In between, `persistUntouchedSuggestions` (6413) reads the mirrors as they were at the previous hydrate: `sessionExercise` (3112, `substituted`), `hasCommittedSets` (6378, `committed`) and, when the refresh wrote nothing (an applied write hydrates), `applyAcknowledgedSuggestions` (6372, `committed` and `warmups`). When the adopted draft was changed by another tab since this tab last hydrated (two tabs open; the other one starts the workout and substitutes the first exercise), the suggestions written into the draft are computed for the programmed movement, not the one being performed. No storage or visibility handler hydrates the draft across tabs. The same holds for the other sites that assign the draft without a synchronous hydrate: the `null` paths of `initializeWorkoutDraft` (2510, 2541, 2546), `createWorkoutDraft` reached from the day change (3014) and the Today action sheet (11690), and `installTransferWriteDraft` (5171). Line numbers are for this packet's head. |
| D-M0a | M0 (#934) | Correction to DM1, no defect. | A stale `substituted`/`substitutedRef` mirror cannot change a refreshed value. `recommendation` uses only `ex.slotId\|\|ex.id` from the exercise it is given and reads the replacement from the draft (`exercises[id].substitution`, the replacement sets' `programmed.sourceLibraryId`). `engineSetSuggestion` uses only `ex.id`, and `setSuggestion` ignores `last(ex)`. The observable defect was the completed-set mirror (`hasCommittedSets`), which picks the exercises the refresh fills: a mirror left from an ended draft withheld the engine's loads from a new draft, and an unfilled one rewrote a logged exercise's pending loads. |
| D-M0b | M0 (#934) | Open, no issue filed. Not changed here (install transfer is owner-gated). | `installTransferWriteDraft(null)` removes the stored draft without clearing `activeWorkoutDraft`. All production calls run at boot, before `initializeWorkoutDraft({restoreDay:true})` re-reads the store, so nothing observes the stale value today. The test seam `__repforgeInstallTransferImport` can. |

Found by the shape contracts (packet C3). Each consumer reads a field or a value its producer never makes. Every read is guarded or sits in a `||`, so nothing throws: the branch is dead. None is fixed here, and no issue is filed yet. Line numbers are for main at `3b377c5` (after X2 moved the Why sheet to `why-sheet.js`).

| # | Read | Producer | Effect today |
| --- | --- | --- | --- |
| C3-a | `why-sheet.js` 140: Why sheet `reasonCodes` `anchor_jump_clamped` / `jump_clamped` | `recommendSets` never emits either (the anchor jump limit, `progression-engine.js` 464, is applied silently) | The `reason_clamped` Why row never shows. |
| C3-b | `why-sheet.js` 144: `reasonCodes` `rir_credit_capped` | never emitted | That half of the `\|\|` is dead. The row still shows through the other half (anchor set RIR above the cap). |
| C3-c | `progress-model.js` 917: `recommendation.reasonCodes` `manual_prescription` | `recommendation` is the raw engine entry (`app.js` 7355, 7374). `manual_prescription` is only `app.js` 6208's fallback for `rec.reason`. | That half of the condition is always false. |
| C3-d | `app.js` 8443, 8444, 14071: `rec.reason === "stalled"` / `"recover"`. Also 14070: `rec.stalled`. | `rec.reason` is `reasonCodes[0]` or `manual_prescription`. `rec.stalled` is hard-coded `false` (6213). | The stalled and recover branches are dead. |
| C3-e | `why-sheet.js` 63, 85: `rec.engineSets` | `recommendation()` never sets it | The cue's per-set reps branch is dead. |
| C3-f | `app.js` 6198: `newLift`'s `!reasonCodes.includes("configuration_required")` | The engine never puts that code together with `no_comparable_history`. Setup-blocked results use `status`. | The conjunct is always true. |
| C3-g | `app.js` 22452-22454 (22458-22460 before X3): entry conflict screen codes `no_eligible_exercise`, `time_ceiling_exceeded`, and `item.purposeId` | `generateProgram` emits neither code, and no conflict carries `purposeId` | The job list is always empty and the time branch is dead. `insufficient_candidates` falls through to the generic message. |
| C3-h | `app.js` 6128, 7350: `slot.equipmentId` | No definition slot has it (`SLOT_KEYS` would reject it) | Always undefined. The loading context uses the default grid. |
| C3-i | `program-review.js` 599: `jobLabel(slot.purposeId)` matches a `JOB_KEYS` suffix | Generated purpose ids end in `_<slotIndex>` (`program-compiler.js` 580). Manual slots use `manual_<id>`. | The job label is always empty. |
| C3-j | `program-compiler.js` 637, 641: `slot._setCount`, `slot._executionMode` | Only `test/program-compiler-plan067.mjs` writes them. No production producer. | A test-only input path in production code. |
| C3-k | First-run `normalizeLoaded(null)` and `normalizeProgramMeta` without a meta return `defaultProgramMeta`, which has no `blockPromptDismissedId` | `normalizeProgramMeta` writes it (`null` or a string) on every other path | The same result has two shapes. Boot re-normalizes the meta (`app.js` 26162 (27581 before X3)), so the live state carries the field. Asserted as today's behaviour in `test/state-schema-shape.mjs`. |

Produced and never read, for the owner to decide whether to keep:

- Recommendation: `prescriptionId`, `slotId`, `exerciseId`, `setIndex` (consumers read `item.prescription.*` instead), `reasons`, `formulaVersion`, `targetEffectiveLoadKg`, `predictedRir`, `expandedRepRange`, `calibration.version`, `.delta`, `.baseline`, `standing.version`, `standing.evidence.pairs`, `.agreement`, `.spread`, `.state`. The manual no-candidate result always carries the `expandedRepRange` key, set to `undefined` when the range was not expanded.
- Compiled program: `explanations`, `confirmationOffers[].dayId`, and provenance `goal`, `split`, `selection`, `approximations`, `generationBudgetMinutes`, `focusNotApplied`. `provenance.estimatedSessionSeconds` is keyed by day id, while `program-review.js` 416-420 and `studio/studio-model.js` 1043-1045 rewrite it keyed by day name. Nothing reads it by key today.
- Normalized state: `programMeta.completedAt` (only ever written `null`), `programMeta.entrySource`, `programMeta.compilerContext` (copied forward only).
- History rows: `restSeconds` and `metricOrigin` (validators only).

Unverified, for a later check: `install-transfer-contract.js` `validateCanonicalLogRow` (1047) refuses a row without metric fields as `UNSUPPORTED_LOG_SCHEMA_VERSION`, but `toHistoryRows` still has a branch for sets with no metrics. Whether a live draft can still produce such a set was not established.

## 8. Progress log

| Date | Packet | Pull request | Result |
| --- | --- | --- | --- |
| 2026-12-09 | Plan and C1 coupling report | this one | Written. Baseline in section 3. |
| 2026-12-09 | X1 Share | #931 | `TauriferShareCards.create(host)` holds the card row, the sheet and its editor (465 lines, moved unchanged). `app.js` 29,367 to 28,913 lines. Revision 854 (850 before #934, #933 merged). |
| 2026-12-09 | C2 module member contract | #932 | Rule `module-member-contract` in `tools/check-architecture.mjs`. 44 module globals, 43 with exports read from source, 1 skipped with a reason (`mountProgramEditor`, a function). About 1,400 member reads checked across root scripts, `test/`, `tools/`, `studio/` and `programlab/`. Baseline: 11 reads in `app.js` under 8 entries, all defect candidates D1 to D5 in section 7; none in tests or tools. |
| 2026-12-09 | M1 `touched` mirror | #930 | Dead-mirror deletion. The Set had no reader: its three references were the reset and the two writes in `hydrateDraftCollections`; every other `touched` in `app.js` is a local binding. Deleted with no accessor, since nothing would call one. Code that needs the data already reads the projection (`__touched`) or the DraftV2 set. `app.js` takes v849. |
| 2026-12-09 | M0 one draft assignment point | #934 | Behaviour change, owner-approved. Failing test first (section 1b2 of `workout-draft-storage.mjs`), red in CI on unchanged code for both scenarios. Then `setActiveWorkoutDraft` and the `draft-assignment-point` rule. The first CI run's hang was the test (an unanswered day-change discard sheet), not the app. The install-transfer draft write is routed through the assignment point: all its production calls run at boot and are re-read there. Stacks on #929 and #930. `app.js` takes v851. |
| 2026-12-09 | R2 dead consumers | #933 | D1, D3, D4, D5 removed from `app.js`; D2 table reads removed, reachable raw fallback kept; dead `is-new` tag path, its CSS and string removed (owner decision). All 8 `module-member-contract` entries pruned. |
| 2026-12-09 | C4 checks follow moved code | #931 | `test/i18n.mjs` read `t()`/`tp()` call sites only in six named modules, so `plural.workout.*` (read by Share in `share-cards.js`) looked unused. The set is now derived from `MODULE_LAYERS`. `ui-primitives` covers layer 3: three findings outside `app.js` baselined with reasons (`share-cards.js` `openShareSheet`, `history-ui.js` `historyConfirmDiscard` and `openHistoryCalendar`). `share-cards.js` gets its selection rows (session, today; PR lanes fast and workout), restoring the narrowing its `app.js` region had; rule 7 in section 4. Not fixed, for the coordinator: `app-source-scraping` sees only reads of `app.js` named by a literal, not reads of layer 3 module text. |
| 2026-12-09 | X2 Why this weight | #936 | `TauriferWhySheet.create(host)` in a new layer 3 `why-sheet.js` holds the Why sheet and the engine-fact readers it shares (`engineSetFacts`, `engineWhyRows`, `setsTargetLine`, `recCueLoad`, `whyList`), 244 lines (app.js 26447–26690 on `3b28a8a`) moved unchanged except three outside-state reads (`prog`, `committed`, `state`) that became host readers. Measured: reads only, 0 outside writes, 0 load-time statements, 0 private state; host 4 commands, 4 state readers, 33 pure helpers, 3 constants. The iOS install sheet that §3's row bundled (26691–26814: three private state names, writes `activeModal.onEscape`) stays in `app.js` for X8. Four browser tests that called moved functions as page globals now call `WhyUi.*`. `tools/check-production-syntax.mjs` read telemetry producers from `app.js` and `history-ui.js` only, so the moved `recommendation_explained` producer looked orphaned; producers now come from `MODULE_LAYERS` (layer 3 and 4). Selection: the region was `global`, so `why-sheet.js` maps to `global` and to the app shell's lanes. `app.js` 28,762 to 28,533 lines. Revision 855. |
| 2026-12-09 | C3 domain shape contracts | this branch | `test/lib/shape.mjs`: closed-object shape specs with abstract coverage paths and a mutation control. Four contracts, each executed by the module's existing fast owner (no new command): `progression-engine-shape.mjs` (recommendSets, every status) in `progression-engine-plan067.mjs`; `program-compiler-shape.mjs` (generateProgram on 55 of the 180 corpus requests, prescriptionsForCycle, and the compiler-to-engine boundary: 16,296 compiled prescriptions, none refused by the engine) in `program-compiler-plan067.mjs`; `workout-draft-shape.mjs` (toHistoryRows rows and session events) in `workout-draft.mjs`; `state-schema-shape.mjs` (normalizeLoaded) via `state-schema.mjs` in `durable-outcome-contract.mjs`. Each owner wraps its module, so every result its existing fixtures produce is checked, and fails if a declared field is reached by no fixture (reasoned exemptions listed per contract). Negative control: each contract rejects a list of mutations, and each owner command was shown to fail on a one-field producer change (reverted). Tests only. No shipped file and no Workers redeploy. Mismatches C3-a to C3-k are in section 7. `app.js`'s `workoutDraftProjection` is layer 4 and is not covered; its contract is owed by the Track W packet that moves it. Consumer side: a one-off manual audit of the readers, in the pull request body, not an automated scan of `app.js`. |
| 2026-12-09 | X3 Landing | #938 | `TauriferLandingUi.create(host)` in a new layer 3 `landing-ui.js` holds the landing page, the proof, the feature tabs and the first-run gate: `app.js` 25014–26444 at `3b377c5` (1,431 lines, 44 functions, 13 private state names), plus `renderLandingSavedSetup` (6 lines from the entry region; the landing was its only caller). Measured as the plan said: two outside writes (`firstRunActive`, `installPresentedDecision`), now the host commands `setFirstRunActive` and `clearInstallPresentedDecision`; the five load-time statements (three test hooks, `window.openFirstRun`/`closeFirstRun`) are `mount()`, called where they ran. Host: 9 commands, 13 state readers (`landingSavedSetup` among them), 25 pure helpers, 7 constants. Bodies unchanged except eight outside-state reads and writes. `test/landing-features.mjs` and `test/landing-variants.mjs` read `landing-ui.js` (their `app-source-scraping` entries pruned); `test/landing-demo-copy.mjs` reads both; the `landing-reshown` seed in `test/journeys-out.mjs` calls `LandingUi.*`. i18n families and five CSS dynamic prefixes name `landing-ui.js`. Selection: `entry`, `install`; lanes fast, state, entry, privacy. `app.js` 28,533 to 27,114 lines. Revision 856. |
| 2026-12-14 | X4a.1 free-form import | #943 (`b87189a9e`) | `TauriferFreeformImportUi.create(host)` in a new layer 3 `freeform-import-ui.js` (853 lines) with strict checkJs types in `tools/types/freeform-import-ui.d.ts`. Moves free-form program import and its controls behind `create(host)`; backup restoration stays in `app.js` as owner-gated X4a.2. Stale `app.js` architecture and typecheck baseline entries pruned. Selection: `entry`; lanes fast, state, entry, privacy. `app.js` 27,114 to 26,341 lines. Revision 862. |
| 2026-12-16 | M2 `substituted` and `substitutedRef` mirrors | #949 (`4b688684b`) | Deletes top-level `substituted` and `substitutedRef` Maps and their hydration/clear lines. `sessionExercise` reads the DraftV2 projection on demand through `draftSubstitution(id)` with the same known-exercise filter, 80-character name trim, and unambiguous library-name fallback. Characterization tests added in `test/workout-draft-storage.mjs`. `app.js` 26,345 to 26,335 lines. Revision 864. |
| 2026-12-16 | M3 `warmups` mirror | #961 (`99296ffc1`) | Deletes top-level `warmups` Set and its hydration/clear lines. Readers query `isDraftWarmupSet(key)` on the DraftV2 projection (`__warm`) filtered by `knownExerciseIds()`. Characterization tests added in `test/workout-draft-storage.mjs`. `app.js` 26,335 to 26,336 lines. Revision 865. |
| 2026-12-16 | M4 `skipped` mirror | #963 (`bc4657cb5`) | Deletes top-level `skipped` Set and `clearDraftCollections`. Readers query `draftSkippedExerciseIds()` on the DraftV2 projection (`__skipped`) filtered by `knownExerciseIds()`. Characterization tests added in `test/workout-draft-storage.mjs`. `app.js` 26,336 to 26,337 lines. Revision 866. |
| 2026-12-17 | M5 `committed` mirror and guard rule | #969 (`74d37c1a1`) | Deletes top-level `committed` Set (the last draft mirror), `deriveDraftCollections`, and `restoreDraftSession`. Readers query `draftCommittedSetKeys()` on the DraftV2 projection (`__done`) filtered by `knownExerciseIds()`, and `hydrateDraftCollections` restores only `sessionStartedAt` and optional selection. Adds checker rule `no-draft-mirror-collections` in `tools/check-architecture.mjs` with negative controls in `test/architecture-check.mjs`, plus characterization tests in `test/workout-draft-storage.mjs`. Completes Track M. `app.js` 26,337 to 26,333 lines. Revision 867. |
| 2026-12-17 | X5 Exercise library and custom editor | #972 (`aaa757de9`) | `TauriferExerciseLibraryUi.create(host)` in a new layer 3 `exercise-library-ui.js` (1,441 lines) with strict checkJs types in `tools/types/exercise-library-ui.d.ts`. Holds the exercise picker, custom exercise editor, full exercise library and preview; picker entry points become exports for the workout path. `test/i18n.mjs`, `test/ci.mjs`, and architecture/typecheck baselines updated. Selection: `library`, `program`, `entry`, `workout`; lanes fast, state, entry, workout. `app.js` 26,333 to 25,110 lines. Revision 868. |
| 2026-12-17 | X8a Device guides, iOS install, Privacy and SW banner | #975 (`ec06ea0e6`) | `TauriferDeviceGuidesUi.create(host)` in a new layer 3 `device-guides-ui.js` (363 lines) with strict checkJs types in `tools/types/device-guides-ui.d.ts`. Moves the iOS install sheet (left out of X2), Privacy sheet, contextual guides, build release info and service-worker update banner out of `app.js`. Selection: `install`, `settings`, `entry`, `workout`; lanes fast, state, entry, workout, privacy. `app.js` 25,110 to 24,847 lines. Revision 869. |
| 2026-12-17 | X8b Settings panel | #978 (`de1fc4a8a`) | `TauriferSettingsUi.create(host)` in a new layer 3 `settings-ui.js` (530 lines) with strict checkJs types in `tools/types/settings-ui.d.ts`. Moves the Settings panel, notifications, profile, guide replay, storage note and CSV/JSON export UI out of `app.js`. Selection: `settings`, `today`, `workout`, `history`; lanes fast, state, entry, workout, privacy. `app.js` 24,847 to 24,475 lines. Revision 870. |
| 2026-12-17 | X8c Device prefs, theme and install UI | #983 (`243113dfb`) | `TauriferDevicePrefsUi.create(host)` in a new layer 3 `device-prefs-ui.js` (556 lines) with strict checkJs types in `tools/types/device-prefs-ui.d.ts`. Moves device UI preferences (repair/stamp/sync), appearance/theme, and install policy/banner/prompt/first-run-install helpers out of `app.js`, keeping `repforge_ui_v1` `localStorage` ownership in `app.js` via `readUiPrefsRaw`/`writeUiPrefsRaw`. Completes Track X8. Selection: `global`; lanes fast, state, entry, workout, privacy. `app.js` 24,475 to 24,104 lines. Revision 871. |

## 9. Current state and handoff (2026-12-17)

Plan 088 is **in progress**: Track C, Track M, and Track X packets X1–X3, X4a.1, X5, and X8 (X8a–X8c) are complete on `main`.

### State of main (`243113dfb`)

- Measured with `node tools/app-coupling.mjs` on `243113dfb` (versus the `2904b21d4` baseline in section 3):
  - `app.js` lines: **24,104** (`wc -l`; `app-coupling.mjs` reports 24,105 lines including trailing newline), down from **29,367** (−5,263 lines, −17.9%).
  - Top-level functions: **1,873**, down from **2,186** (−313, −14.3%).
  - Top-level state names: **315**, down from **419** (−104, −24.8%).
  - Top-level `let` declarations: **147** (ratchet added in #948).
  - Top-level constants: **268** (206 at baseline).
- Revision 871, `CACHE` `repforge-v871`; Studio `REVISION` 21.
- Out of `app.js`, each as `create(host)` in a layer 3 module: Share (`share-cards.js`), Why this weight (`why-sheet.js`), Landing (`landing-ui.js`), Free-form import (`freeform-import-ui.js`), Exercise library and custom editor (`exercise-library-ui.js`), Device guides and iOS install/Privacy/SW banner (`device-guides-ui.js`), Settings (`settings-ui.js`), and Device prefs/theme/install (`device-prefs-ui.js`).
- Checker rules enforcing Plan 088 invariants: `module-member-contract` (baseline empty), `draft-assignment-point`, and `no-draft-mirror-collections` (plus the coordinator top-level mutable-state ratchet in #948). Checks that find UI code take their files from `MODULE_LAYERS`.
- Shape contracts run inside the existing fast owners for the progression recommendation, the compiled program, draft-to-History rows and the normalized state.
- Draft mirrors in `app.js`: **none remaining** (Track M complete). All workout readers query the DraftV2 projection through `draftSubstitution`, `isDraftWarmupSet`, `draftSkippedExerciseIds`, and `draftCommittedSetKeys`.

### Done and remaining

| Track | Done | Remaining |
| --- | --- | --- |
| C | C1, C2, C3, C4 | none |
| M | M0, M1 (`touched`), M2 (`substituted`/`substitutedRef`), M3 (`warmups`), M4 (`skipped`), M5 (`committed` + `no-draft-mirror-collections`) | none |
| X | X1, X2, X3, X4a.1, X5, X8 (X8a, X8b, X8c) | X4a.2 (backup restore, owner-gated), X4b, X4c, X6, X7 |
| W, F, K | none | all; W and F are defined after a fresh report |
| Cleanup | R2 | the dead reads C3-a to C3-k in section 7 |

### Next packets

1. **X4b / X4c (entry core):** route the 8 outside writes through named setters in `app.js` (X4b), then extract the remaining entry flow into `entry-ui.js` (X4c).
2. **X6 (installed-editor host and weekly volume):** split writes and move into `program-editor.js`.
3. **X7 (Progress):** extract in slices after the smaller shared-helper extractions.
4. **Triage of C3-a to C3-k.** Verify each against the code first. Delete what is plainly dead (C3-b to C3-f, C3-h, C3-j) in one `app.js` pull request. C3-a (clamped-jump Why row), C3-g (entry conflict job list) and C3-i (review job label) look like features that never show: each needs the owner to choose between deleting the dead path and making it work, which is a visible change.
5. **Track W (workout path):** re-run `tools/app-coupling.mjs` after remaining Track X packets to define each packet's measured interface.

### Waiting on the owner (owner-gated)

- **X4a.2 backup restore** (left in `app.js` when X4a.1 extracted `freeform-import-ui.js`).
- **Track F behaviour changes** (and any install-transfer Worker changes, including D-M0b).
- **Splitting `styles.css`** (Track K).
- **RC cut timing:** whether [Plan 059](./059-public-launch-ui-validation.md) starts after Track X, or waits for Track W and Track F.
- The three visible choices in item 4 (C3-a, C3-g, C3-i).
- The boot lockout for a stored recovery record (D1). The owner confirmed on 2026-12-09 that nobody else ran a build from before 2026-10-07, so it is low priority. A fix still needs approval and a failing test first.

### How the work was run

- A coordinator session writes briefs, reviews diffs and merges. Each packet is implemented by its own session, which reports by message and never merges. The owner chooses the model tier for implementation sessions; ask before starting one.
- **One `app.js` pull request at a time.** Every one takes a revision, so a merge forces any other open one through a main merge and another full CI round (about an hour). A second session is worth running only on work that touches no production file.
- Revisions are assigned by hand, next free number, in `index.html` and `sw.js` (URL and `CACHE`). A change to a file the trainer site precaches (`styles.css`, `i18n.js`, the generation modules) also moves `studio/studio-assets.js` `REVISION` and the hash in `studio/test/sw.test.mjs`.
- Each session measures with `tools/app-coupling.mjs` before writing code and stops if the numbers contradict this plan. X4 is the example: the measurement replaced one packet with three.
- Review before merge: the lines removed from `app.js` must reappear unchanged in the new module, apart from call sites that stay and outside state read through the host. Both lanes (`ci`, `ci-full`) green on the exact head merged.
- A run on a superseded head is cancelled and shows as a failure; it is not one. A job that fails in runner setup before any test may be re-run once.
- One full-lane failure stays unexplained: `test/motion-integration.mjs` "Focus carries off to the right as the reverse push" saw 2 frames where 5 are required, once, on #934's first head. It passed on replay and on every run since, and that code path does not assign the draft. If it recurs, treat it as a real timing problem in the check or the motion, not as noise.
