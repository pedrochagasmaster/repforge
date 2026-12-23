# Plan 088: Coordinator decomposition

Status: **in progress (Tracks C and M complete; Track W: W1–W18 merged, W19 in #1036, W20 to W22 done on their branches; complete once those merge; Track X: X6b, X7b and X9 left)** (updated 2026-12-23 on `16159d6c`; started 2026-12-09). Owner-gated items (X4a.2 backup restore, Track F behaviour changes, splitting `styles.css`, and RC cut timing) remain explicitly owner-gated. Decision: [ADR 0027](../docs/adr/0027-incremental-architecture-convergence.md), which this plan continues; no new ADR. Predecessor: [Plan 087](./087-architecture-entropy-reduction.md). This file is the packet list, the approval register and the progress log.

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
| X4 | Entry, onboarding, free-form import | new layer 3 modules, by concept (X4a–X4c) | X4a.1, X4b and the presentation part of X4c are merged; X4d is defined at the end of Track W. Sliced by concept, not by line range (measured 2026-12-09, below). Starts only when no onboarding pull request is open. |
| X5 | Exercise library and custom editor | new layer 3 module | The picker is also opened from the workout path; its entry points become exports. |
| X6 | Installed-editor host and weekly volume | `program-editor.js` | Presentation merged; X6b is defined at the end of Track W. Writes 17 outside state names: split first. |
| X7 | Progress | new layer 3 module, in slices | Presentation merged; X7b is defined at the end of Track W. Highest outward coupling; after X1–X5 have moved the helpers it shares. |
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

### Track W: what is left, and where it stops (measured 2026-12-23 on `4dda8dbb9`, revision 914)

`app.js` has 21,811 lines. The table covers all of them, from `node tools/app-coupling.mjs`. "Host" is outside functions called. "Writes" is outside state names written. "In" is functions used from outside. Verdict (a) stays by design, (b) can move now, (c) needs the named preparation.

| # | Range | Region | Lines | Fns | State (private) | Host | Writes | In | Verdict |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | 1–1106 | boot shims, storage delegates, toasts, modals, routes | 1,106 | 136 | 32 (17) | 21 | 5 | 101 | (a) shared shell and durable gate |
| 2 | 1107–1774 | formatting, units, effort words, log readers | 668 | 130 | 9 (3) | 27 | 5 | 118 | (a) read by every screen; a move only lengthens reader lists |
| 3 | 1775–2848 | program model, draft lifecycle and recovery | 1,074 | 89 | 24 (5) | 59 | 1 | 65 | (a) draft storage |
| 4 | 2849–3478 | day change, substitution, custom-exercise writes | 630 | 81 | 29 (1) | 73 | 1 | 59 | (a) shared state block and draft writes |
| 5 | 3479–4066 | block review, week card, weekly adaptation | 588 | 38 | 7 (5) | 72 | 2 | 10 | (c) named commands for `day`, `programEditMode` and the adaptation commit; still 15 or more commands, so not worth it |
| 6 | 4067–4386 | block transition commit | 320 | 30 | 3 (1) | 36 | 1 | 18 | (a) durable commit |
| 7 | 4387–5235 | install transfer client | 849 | 63 | 3 (3) | 39 | 4 | 18 | (a) owner-gated transfer |
| 8 | 5236–5829 | program selectors, comparison, Progress nav, dock | 594 | 55 | 3 (3) | 62 | 4 | 34 | (a) shared selectors and navigation |
| 9 | 5830–6271 | progression engine adapter | 442 | 38 | 0 | 32 | 1 | 28 | (a) one adapter for all screens |
| 10 | 6272–6735 | rest clock, tips, presets | 464 | 55 | 13 (12) | 38 | 3 | 18 | (b) the clock and sheet, W20; tips stay |
| 11 | 6736–6862 | wake lock, workout shell | 127 | 9 | 1 (1) | 20 | 1 | 7 | (a) shell |
| 12 | 6863–7496 | calibration profile, test set | 634 | 57 | 7 (4) | 65 | 0 | 33 | (b) W19 |
| 13 | 7497–8008 | note and day sheets, swipe, workout entry | 512 | 41 | 9 (6) | 34 | 5 | 27 | (a) entry and draft lifecycle |
| 14 | 8009–8498 | Today, live card, mini bar | 490 | 37 | 5 (5) | 57 | 0 | 13 | (b) W21 |
| 15 | 8499–8815 | sheet lifecycle, `render`, set fields | 317 | 22 | 3 (1) | 73 | 5 | 16 | (a) coordinator |
| 16 | 8816–9355 | warm-ups | 540 | 49 | 6 (5) | 53 | 2 | 14 | (b) the model, W22; draft commands stay |
| 17 | 9356–9773 | Focus ramp, cue, evidence, slot, ledger policy | 418 | 34 | 1 (0) | 59 | 3 | 29 | (a) only looks separable, see below |
| 18 | 9774–10747 | shelf and wheel lifecycle, `renderWorkout`, input | 974 | 57 | 9 (9) | 150 | 6 | 24 | (a) Focus controller |
| 19 | 10748–10944 | finish model | 197 | 11 | 2 (2) | 28 | 0 | 7 | (b) W22 |
| 20 | 10945–11406 | `WorkoutSession`, save, summary lifecycle | 462 | 17 | 2 (1) | 90 | 4 | 9 | (a) session state machine (Track F) |
| 21 | 11407–11557 | Progress overview | 151 | 19 | 1 (1) | 32 | 1 | 10 | (b) X7b |
| 22 | 11558–12197 | test seams, transition adapter, voice | 640 | 22 | 3 (1) | 88 | 1 | 6 | (a) its natural owner is bundled into the Workers |
| 23 | 12198–12917 | Progress projections, chart, History host | 720 | 41 | 5 (4) | 126 | 7 | 19 | (b) projections and chart, X7b; hosts stay |
| 24 | 12918–13508 | installed-editor document translation | 591 | 28 | 0 | 28 | 0 | 15 | (b) X6b |
| 25 | 13509–14530 | editor session, commit, Program header | 1,022 | 44 | 8 (8) | 99 | 8 | 22 | (a) program commit and draft effects |
| 26 | 14531–14934 | Settings host, share setup sheet | 404 | 38 | 11 (10) | 96 | 1 | 14 | (c) the 292-line sheet needs an editor-finish command first; low value |
| 27 | 14935–15640 | artwork, import review, restore | 706 | 45 | 7 (5) | 96 | 2 | 22 | (a) X4a.2, owner-gated |
| 28 | 15641–16395 | entry state, setup draft, navigation | 755 | 68 | 31 (5) | 43 | 8 | 55 | (a) entry controller |
| 29 | 16396–17443 | entry questionnaire | 1,048 | 106 | 8 (3) | 21 | 8 | 60 | (c) X4d, preparation below |
| 30 | 17444–19910 | generation, answer editor, dialogs, activation | 2,467 | 123 | 19 (14) | 173 | 24 | 19 | (a) entry controller; 30 to 45 commands |
| 31 | 19911–21003 | module hosts, navigation, `init`, recovery | 1,093 | 42 | 5 (1) | 237 | 14 | 21 | (a) composition |
| 32 | 21004–21506 | trainer relay update and send | 503 | 44 | 9 (7) | 37 | 1 | 7 | (b) X9 |
| 33 | 21507–21811 | boot, splash | 305 | 11 | 3 (3) | 58 | 8 | 5 | (a) boot |

The provisional next packet, "Focus cue and slot presentation", is dropped. The cue, evidence and slot span (9461–9773) is 313 lines, but a module would take 43 readers and hand back 23 functions, and it owns no state. That adds an interface without moving any behaviour.

**Packets that finish Track W, in order.** One `app.js` pull request each. "Net" allows for the host wiring that stays; the sizes after W19 are estimates. W20 to W22 were measured again on W19's head, `869d7e5ba`; their definitions follow W19's below.

| Packet | Owner | Moves | Net | `app.js` after |
| --- | --- | ---: | ---: | ---: |
| W19 calibration profile and test set | new `profile-ui.js`, new `max-set-ui.js` | 588 | −562 | 21,249 (done) |
| W20 rest clock and rest sheet state | existing `rest-dial-ui.js` | 402 | −408 | 20,841 (done) |
| W21 Today, live card, mini bar | new `today-ui.js` | 437 | −418 | 20,423 (done) |
| W22 warm-up model and finish model | new `warmup-ui.js`; existing `session-summary-ui.js` | 496 | −480 | 19,942 (done) |

- **W20**, 12 commands. Main hazard: 13 guarded test calls that would pass without doing anything. The packet also adds the static rule that catches this.
- **W21**, 12 commands. Main hazard: tests replace `enterWorkout`, `todayRowContext` and `days` on the page, so the host must take them as arrows. The three shared verdict functions stay.
- **W22**, four commands for the warm-up model and none new for the finish model. Main hazard: the Focus shelf takes seven warm-up functions by value at creation. `liftPR` and `sessionPRs` stay, because Progress shares them.

**Stop condition.** Track W ends when W22 merges, at about 19,975 lines. What then stays of the workout path is the draft lifecycle, `WorkoutSession` and save, workout entry, and the Focus controller (`renderWorkout`, input binding, shelf editing). They write the draft, order durable commits, or connect every other module. The input region alone needs 150 host functions. Do not cut them further for line count. If the session states need clearer structure, that is Track F work with owner approval.

**After Track W: the rest of Track X.** Track X is not finished. #990 to #994 moved the entry previews, projections and transitions, but about 4,270 entry lines remain. These packets move more code per pull request than another Focus slice would. Their line ranges, like the section table above, are from before W19.

| Packet | Owner | Moves | `app.js` after | Interface |
| --- | --- | ---: | ---: | --- |
| X6b installed-editor document translation (12918–13508) | `program-editor.js` | 591 | 19,480 | 28 functions, no state, no writes, two commands. `installedEditorImpact` (13509–13567) stays: it composes draft effects. |
| X7b Progress projections and chart (11407–11557, 12227–12567, 12716–12917) | `progress-ui.js` | 694 | 18,830 | 49 functions, about eight commands. The four names it writes (`chartLive`, `strengthScope`, `volumeScope`, `volumeDrillMuscle`) move in with it. `P-progress-projections` in `docs/measurement/performance-decision.md` waits for this. |
| X9 trainer relay sheets (21004–21506) | new `trainer-relay-ui.js` | 503 | 18,365 | 44 functions, seven private state names, about 11 commands, one write (`day`) that becomes a command. |
| X4d entry questionnaire (16396–17443), optional | `entry-ui.js` | 1,048 | 17,380 | Needs its own preparation first: named setters for the answer writes (16981–16995), the search and picker state (`entryPendingAvoid`, `entryAvoidQuery`, `entryMustQuery`, `entryExerciseQuery`, `entryPickerInput`) with one owner and one reset command, a dialog-opener command, and one step dispatcher in place of about 60 names. |

Value falls off after X9. X4d is worth its preparation only if onboarding is going to change again. The remaining 18,000 or so lines are the coordinator, storage, transfer, the engine adapter, the Focus controller and the entry controller. Moving the entry controller would need an explicit exception to rule 4.

**W19. Calibration profile and test set.** Base `4dda8dbb9005e2aea27bb28e0559815865217bc4`. Command: `node tools/app-coupling.mjs --range section=6863-7496 --range gauge=6863-6913 --range profile=6947-7295 --range declined=7296-7298 --range testset=7312-7496`. The section has 634 lines, 57 functions, seven state names (four private), 65 host functions, zero outside writes and zero load-time statements. Revision **916** (915 went to #1034, an unrelated fix).

**Done.** `app.js` 21,811 to 21,249 lines (−562), top-level functions 1,680 to 1,628, state names 278 to 271, `let` declarations 132 to 127. `profile-ui.js` is 462 lines and `max-set-ui.js` 241, host wiring and type annotations included. A token comparison with the base shows the 60 moved declarations unchanged, apart from `openProfileOverview` (`openProfileTab`), `resetLiftCalibration` (`saveCalibrationReset`), `declineMaxSet` (`syncRestTab`), `startMaxSetFromSheet` and `cancelMaxSet` (`dispatchWorkout`). The new files read the engine, compiler and motion globals through a type cast, because declaring them on `Window` changes unrelated `app.js` diagnostics.

What moves, 588 lines, bodies unchanged:

- **`profile-ui.js`** (`window.TauriferProfileUi`), 6863–6913 and 6947–7295, 400 lines, 34 functions: `programGaugeKey`, `gaugeHits`, `calibrationGauge`, `profileLiftHtml`, `profileEffortCounts`, `findingReadings`, `profileFindings`, `findingText`, `findingNeedText`, `profileFindingsHtml`, `savedProfileLoadingContext`, `savedProfile`, `validProfileScope`, `saveProfileScope`, `observeProfileScope`, `profileRingHtml`, `profileTotals`, `profileReadingHtml`, `profileStageName`, `profileStandingReason`, `profileNextLine`, `openTodayEstimateInfo`, `renderTodayProfile`, `openProfileOverview`, `profileLiftName`, `profileLiftButtonHtml`, `openProfilePage`, `closeProfilePage`, `profileCheckReading`, `profileStageReaderHtml`, `profileScopeHtml`, `resetLiftCalibration`, `renderProfilePage`, `renderOverviewProfile`. Private state: `gaugeCache`, `findingsCache`, `savedProfileCache`, `profilePageState`, `todayEstimateNotice`.
- **`max-set-ui.js`** (`window.TauriferMaxSetUi`), the comment at 6855–6860, 7296–7298 and 7312–7496, 188 lines of code, 19 functions: `maxSetRowKey`, `maxSetDraftKey`, `maxSetEligibility`, `maxSetPainAllows`, `maxSetCandidate`, `maxSetOffer`, `fitMaxSetBar`, `maxSetTipHtml`, `maxSetBarHtml`, `declineMaxSet`, `bindMaxSetTip`, `paintMaxSetGuess`, `maxSetInviteText`, `openMaxSetSheet`, `closeMaxSetSheet`, `stepMaxSetGuess`, `startMaxSetFromSheet`, `cancelMaxSet`, `maxSetResultHtml`. Private state: `maxSetDeclined`, `maxSetUi`.

Two modules, because they share only `maxSetRowKey` and because one host would need about 20 commands. Neither fits an existing owner: Today, Progress, the finish summary, the exercise page and the transfer check all read the profile, and `ProgressUi` is created after `SessionSummaryUi` needs it.

What stays in `app.js`: `confirmInAppDialog` (6914–6946, also used by the program save), `draftSetAt`, `draftSetReps` and `draftSetRir` (7299–7311, general draft readers), the engine and calibration adapter, `sessionPRs`, and the durable part of a calibration reset. `EffortCalibration` and `CalibrationGauge` (6861–6862) stay too, but move up above the first `create` call.

Exports:

- `ProfileUi`: `savedProfile`, `findingNeedText`, `findingText`, `findingReadings`, `profileFindings`, `validProfileScope`, `observeProfileScope`, `renderTodayProfile`, `openTodayEstimateInfo`, `renderProfilePage`, `renderOverviewProfile`, `openProfilePage`, `profileReadingHtml`, `profileLiftName`, `profileStageName`, `profileRingHtml`, `profileNextLine`, `profileLiftHtml`. Three replace outside reads of private state: `todayEstimateNotice()` (8411, 8418), `hasProfilePage()` (8719) and `clearProfilePage()` (20710).
- `MaxSetUi`: `maxSetRowKey`, `maxSetOffer`, `maxSetTipHtml`, `bindMaxSetTip`, `maxSetBarHtml`, `maxSetInviteText`, `fitMaxSetBar`, `maxSetResultHtml`, `cancelMaxSet`, `declineMaxSet`, and `maxSetDraftKey` and `maxSetEligibility` for tests. `bindMaxSetSheet()` holds the five `init` lines 20391–20395 unchanged and is called at the same place; it removes the outside read of `maxSetUi`.

Host of `ProfileUi`:

- Readers: `$`, `$$`, `t`, `tp`, `tOne`, `esc`, `fmt`, `fmtLoad`, `unitLabel`, `shortDate`, `today`, `days`, `effortStage`, `STAGE_LABEL`, `I18N`, `capE1rm`, `readLogRow`, `readLogRows`, `compareLogChronology`, `exerciseDisplayName`, `localizedMovementName`, `hasProgramContent`, `isPlainStateObject`, `rawExercise`, `rawCatalogObject`, `mesocycleLifecycle`, `canonicalPrescriptionSlot`, `slotLoadingProjection`, `slotLoadingContext`, `materialBodyweightCoefficient`, `availableLoadsKg`, `enginePerformedRow`, `progressionHistoryFor`, `calibrationResetAt`, `calibrationResetExcludes`, `liftCalibration`, `recommendation`, `targetStanding`, `standingWord`, `compareProjectedSessionOutcome`, `sessionPRs`, `maxSetRowKey`, `interpretedProfile`, `loadUiPrefs`, `GuideRegistry`, `EffortCalibration`, `CalibrationGauge`, and getters for `state` and `sessionSummaryProfileReturn`.
- Commands, 12: `focusRoute`, `routePushBegin`, `syncRouteHistory`, `render`, `openSheet`, `closeModal`, `openProfileTab` (the present `navTo` and `setStatsSeg` pair), `confirmInAppDialog`, `saveCalibrationReset` (the present clone and `commitProposedState` pair, returning its result), `toast`, `returnFromSummaryProfile`, `updateUiPrefs`. This is slightly over rule 4's "about ten". Four are the route and page plumbing every pushed page uses, and no state is shared.

Host of `MaxSetUi`:

- Readers: `$`, `t`, `esc`, `fmt`, `unitLabel`, `today`, `localIsoDate`, `parseDec`, `parseCalendarDate`, `rawExercise`, `rawCatalogObject`, `draftSetAt`, `draftSetReps`, `draftSetRir`, `sessionExercise`, `sessionTimingRecord`, `isProgramDeloadWeek`, `recommendation`, `last`, `focusActiveSet`, `focusCard`, `reducedMotion`, `modalShown`, `liftCalibration`, `WorkoutDraft`, `EffortCalibration`, and getters for `activeWorkoutDraft`, `state` and `prog`.
- Commands, nine: `renderWorkout`, `dispatchWorkout` (`WorkoutSession.dispatch`), `hydrateWorkoutDraft`, `setFieldVals`, `quietFocus`, `openModal`, `closeModal`, `sizeFocusCard`, `syncRestTab` (`RestDialUi.syncRestTab`).

Order hazards:

1. Create `MaxSetUi` before line 6300. `restTips` (6307) reads `bindMaxSetTip` by value and `RestDialUi.create` (6569) takes `fitMaxSetBar` by value. The moved functions stop being hoisted, so a later creation throws at load. Create `ProfileUi` where the region was: before `SessionSummaryUi.create` (11321), `HistoryUi` and `LandingUi`.
2. Pass as arrows or getters what is declared later or reassigned: `reducedMotion` (7840), `sizeFocusCard` (9891), `WorkoutSession` (10970), `sessionSummaryProfileReturn` (11239), `interpretedProfile` (14556), `loadUiPrefs` and `updateUiPrefs` (19935), and `RestDialUi`. Also pass `recommendation` as an arrow, because `test/max-set-browser.mjs` replaces the page global.
3. `renderTodayProfile` sets the notice that `renderToday` then reads. Keep that order.
4. `resetLiftCalibration` clears the caches in a fixed order around the save. Keep it.
5. Keep `window.RepForgeProgression`, `window.RepForgeProgramCompiler`, `RepForgeProgressModel` and `window.RepForgeMotion` read at call time.

Tests and tools that reach the moved code:

- `test/max-set-browser.mjs`: calls became `MaxSetUi.*`. The cases that replaced the page global `calibrationGauge` stay. The gauge is now private to `ProfileUi`, and `CalibrationGauge` is frozen and taken once at load, so an init script installs a wrapper whose `compute` answers from `window.__gaugeStub`. Each stub (0 percent, 100 percent, throwing) renders Progress › Overview through `ProfileUi.renderOverviewProfile`, asserts that the stub was reached, and then asserts the offer. The declined case calls `MaxSetUi.declineMaxSet` on a copy of the draft with its own id, then repaints the tip with `RestDialUi.syncRestTab`.
- `test/profile-browser.mjs` 210, 220, 231: `ProfileUi.profileFindings` and `ProfileUi.findingReadings`.
- `tools/ui-screens/screens-app.mjs` 1804: `MaxSetUi.maxSetEligibility`. Editing this file selects the complete catalog lane.
- `test/workout-finish-boundary.mjs` 1055 builds a `FocusShelfUi` host by hand; it uses neither module, so it needs no change. `openMaxSetSheet` in `test/focus-pending-field.mjs` is that file's own helper.
- `test/i18n.mjs` key families: 183 (`profile.stage_name.`), 185 (`finding.need.`) and 340 (`finding.*`) name `profile-ui.js` instead of `app.js`; 203 (`why.standing.`) becomes `["profile-ui.js","why-sheet.js"]`.

CI mapping and shipping: add `profile-ui` and `max-set-ui` to layer 3 in `MODULE_LAYERS`. In `tools/visual-domains.mjs`, both map to `["global"]`, the region they left. In `tools/test-selection.mjs`, `profile-ui.js` takes `["fast","state","entry","workout","privacy"]` like the Why sheet, and `max-set-ui.js` takes `["fast","entry","workout"]` (Landing draws its bar). Add the matching assertions in `test/ci.mjs`. Add both scripts to `index.html` before `app.js` and to `sw.js`, plain and versioned, with `CACHE` `repforge-v916`. Add strict types in `tools/types/`.

Neither the Studio inventory nor a Worker bundle is touched, and no string changes. In `tools/architecture-baseline.json`, `app.js` top-level `let` declarations fall from 132 to 127. One silent catch and two conditional empty spreads move with their functions, as does the `ui-primitives` entry for `openMaxSetSheet`; record each in its new file as moved unchanged. The `ui-primitives` entry's match in `max-set-ui.js` is `is-sheet-open`, because the rule names only unindented functions. `tools/typecheck-baseline.json` shrinks for `app.js` only; take the counts from `--prune`. Both new modules must have zero diagnostics.

**Common to W20, W21 and W22.** All three were measured on `869d7e5ba` (W19's head, #1036, not merged when this was written). Names decide what moves; line numbers are an aid and shift with every packet. One pull request each, in this order. Each takes the next free revision for every versioned file it changes and for `CACHE`. For each packet:

- Function bodies move unchanged, apart from the call sites and host reads listed for the packet.
- Module constants in `app.js` (`RestDialUi`, `TodayUi`, `WarmupUi`, `SessionSummaryUi`) are lexical. They are not on `window`. A test calls bare `RestDialUi.stopRest()`; `window.RestDialUi?.stopRest?.()` would be silent again.
- A moved function is no longer hoisted. Anything an earlier `create` call takes by value must exist before that line.
- No i18n key family (`test/i18n.mjs`) has its source in the moved code, so that file needs no change. No string changes. No file is in the Studio inventory or a Worker bundle.
- Types are strict, in `tools/types/`, with zero diagnostics in the module. `tools/typecheck-baseline.json` shrinks through `--prune`. Record a debt row that moves with its function in the new file as moved unchanged.
- Run the reference scan again on the base commit before writing code: search `test/` and `tools/` for every moved name, bare and behind `window.`. A line that is not in the lists below is new and needs the same treatment.

**W20. Rest clock and rest sheet state.** Base `caa0344f7`. Into the existing `rest-dial-ui.js`. Command: `node tools/app-coupling.mjs --range clock=6272-6283 --range core=6398-6573 --range sheet=6574-6748`; the smaller pieces are listed below.

What moves, about 402 lines, 42 functions, bodies unchanged:

- The clock and its record (2050–2063, 2068–2072): `restClock`, `restIntervalId`, `restStorageKey`, `restRecords`, `restDraftId`, `announceRestDone`. The comments at 2064–2067 describe state that no longer exists; delete them.
- Painting (6273–6283) and the redesign comment and frame state (6285–6299): `paintRest`, `updateRestChrome`, `restFrameId`, `restFrameLast`, `restLastLeft`, `restFlickArmed`, `REST_TAB_SHARE`, `REST_FILLET`.
- Transitions and effects (6398–6507): `stopRestFrames`, `startRestFrames`, `restFrame`, `stopRest`, `endWorkoutRest`, `REST_OVERTIME_MAX`, `restState`, `restLeftMs`, `restTimeLeftSec`, `restAudioCtx`, `unlockRestAudio`, `playRestChime`, `ringRest`, `applyRest`, `restoreRest`.
- The ticker and start (6523–6572): `clearRestNotices`, `restReconcileTicker`, `tickRest`, `syncRest`, `startRest`, `announceRestStart`, and the `window.__repforgeRest` seam.
- The sheet (6574–6583, 6592–6747): `REST_PRESETS`, `REST_NUDGE`, `REST_MIN_SEC`, `REST_MAX_SEC`, `restSheetReturn`, `restExercise`, `restSlotOf`, `exerciseStoredRest`, `exerciseRestSec`, `restPlanSec`, `clampRestSec`, `restPresetSecs`, `renderRestPresets`, `saveExerciseRest`, `restPresetRequest`, `restPresetUndoSlot`, `chooseRestPreset`, `restNextLine`, `openRestSheet`, `closeRestSheet`, `setRestLength`, `nudgeRest`, `setRestLeftMs`, `setIdleRestLength`, `toggleActiveRestHold`.
- `restOverSec` (8959–8960) and `reconcileCrossTabRest` (19392–19409).
- The seven `init` lines from `restHold` to `restStop` (19823–19829), as `bindRestSheet()`, called at the same place.

What stays in `app.js`: `fmtClock` (6272, also used by the mini bar, Settings and Landing); the rest tips and stage tip (6315–6397); the overrun offer (6508–6522: `restOverrunReasonPending`, `restOverrunFinishOfferable`, `offerRestOverrunFinish`), which reads navigation, recovery and session state; `settleFocusContext`, the wake lock and `onAppVisible`. `rest-timer.js` keeps every transition and the storage key.

Creation point: unchanged (6584), after `MaxSetUi`. Call `RestDialUi.mount()` on the next line. It holds the one load-time statement, the `window.__repforgeRest` assignment, so the seam exists where it did. Creating the clock and the record store inside `create` is safe: neither touches storage until its first operation.

Exports:

| Export | Replaces in `app.js` |
| --- | --- |
| `endWorkoutRest` | 1419, 4994, 5007, 10622 |
| `dropRestForAbsentDraft()`: `restRecords.remove(restDraftId);if(restClock.kind!=="idle")stopRest()` | the same two statements at 2458, after `abandonVoiceOp()` |
| `catchUpRest()`: the present `restState()` test, then `tickRest()` or `restRecords.retry(…)` | 6775–6777 in `onAppVisible` |
| `startRestAfterSet(sec,exId,restKind)`: `applyRest(setLength(restClock,0));startRest(sec,exId,restKind)` | the pairs at 8560 (`"warmup"`), 8898 and 10012; the callers keep their own conditions |
| `exerciseRestSec` | the same three lines |
| `restState` | 6325, 7759, 7800, 7812, 9353 |
| `restClock()` (reader), `applyRest`, `unlockRestAudio` | `SettingsUi` host at 13975, 13980, 13984; `settings-ui.js` does not change |
| `nudgeRest`; `openRestSheet`; `restoreRest` | 7736; 19866; 21143 |
| `handleStorageEvent(event)`: true when the key is the rest record's | the `restStorageKey` test and call at 19412–19414; the `storageArea` guard before it stays |
| `syncRestTab` | 6312, 6868, 8653, 9469, 9633 (some call `updateRestChrome` today) |
| `layoutRestContour`; `restContourPaths`; `REST_TAB_SHARE`, `REST_FILLET` | 6341; 19574; 19578 (Landing) |
| `bindRestSheet`, `mount` | `init` and load |

For tests only: `startRest`, `stopRest`, `syncRest`, `tickRest`, `restLeftMs`, `restPlanSec`, `closeRestSheet`, `exerciseStoredRest`, `restExercise`, `restSlotOf`, and the present `toggleRestHold`, `resetRest` and `playRestFlick`. `paintRestSheet`, `paintRestDialSlider`, `bindRestDial`, `releaseRestDialDrag`, `endRestFromSheet`, `paintRestTab`, `paintRestVisuals`, `flicks` and `isDragging` have no reader left outside the module and become private.

Host. Nine commands and most readers of the present host disappear, because their bodies move in.

- Readers: `$`, `$$`, `t`, `tp`, `esc`, `fmt`, `fmtClock`, `unitLabel`, `parseDec`, `last`, `focusCard`, `sessionExercise`, `focusActiveSet`, `setFieldVals`, `recommendation`, `hydrateWorkoutDraft`, `mesocycleLifecycle`, `normalizeRestSec`, `cloneSnapshot`, `storageIO`, `routeInvokerControl`, `modalShown`, `reducedMotion`, `isWorkoutActive`, and getters for `state`, `prog` and `activeWorkoutDraft`.
- Commands, 12: `paintSessionRest`, `offerRestOverrunFinish`, `syncRestTip`, `refitFocusSoon`, `fitMaxSetBar`, `toast`, `showUndoToast`, `hideUndoToast`, `commitProposedState`, `flushStorage` (`DurableState.flushStorage`), `openModal`, `closeModal`. This is over rule 4's "about ten". Seven are shared toast, save and modal plumbing, and no state is shared.

Order hazards:

1. Pass as arrows or getters: `reducedMotion` (declared at 7282), `refitFocusSoon` (9333), `DurableState`, `paintSessionRest` (W21 moves it), `recommendation` (`test/max-set-browser.mjs` 242–262 replaces the page global), and the reassigned `state` and `prog` (2048), `activeWorkoutDraft` (2136) and `workoutActive` (3123).
2. `restClock` and `restDraftId` are reassigned. Outside code must get them through a call, never as a value taken at creation.
3. `applyRest` sets `restDraftId` before the cap check, then assigns the clock, saves the record, runs the effects in order, reconciles the ticker and only then offers the finish. Keep that order: it is the notification order.
4. `startRest` unlocks audio first, inside the user's tap. `stopRest` applies, removes the record, then paints. `paintRest` paints the sheet, the tab, the session rest and the visuals. `updateRestChrome` only calls `syncRestTab`: write that call in its place, and keep the second tab sync after `paintRest`.
5. Keep the 250 ms interval, the two-frame announcements, and `restStorageKey` learned from the first store operation.
6. Read `window.RepForgeNotify`, `window.RepForgeMotion` and `RepForgeRestTimer.reconcileRemoteRest` at call time.
7. `endWorkoutRest`, `dropRestForAbsentDraft` and `restoreRest` are called from functions declared above the creation line. They run after load, so an ordinary `RestDialUi.x()` in the body is safe. A direct value capture above line 6584 is not.

**Silent test calls.** These 13 lines are guarded, so after the move they would pass and do nothing. Each becomes an unguarded bare call.

| Now | Lines | Becomes |
| --- | --- | --- |
| `window.stopRest?.()` | `profile-browser.mjs` 49, `sheet-swipe-dismiss.mjs` 761, `focus-pending-field.mjs` 192, `focus-only-parity.mjs` 104, `effort-stages.mjs` 44, `workout-draft-parity.mjs` 45, `simulation.mjs` 4193 | `RestDialUi.stopRest()` |
| `if (window.stopRest) window.stopRest()` | `focus-mode.mjs` 70, `focus-shots.mjs` 42, `focus-pending-field.mjs` 67 | `RestDialUi.stopRest()` |
| `window.tickRest?.()` | `program-editor-a.mjs` 628 | `RestDialUi.tickRest()` |
| `window.stopRest?.()` in a boot helper that also boots the old release `3fbae92f` | `workout-draft-sw-upgrade.mjs` 58 (`boot`), `workout-draft-storage.mjs` 169 (`waitForBoot`, also called by `openOldApp`) | `if (typeof RestDialUi !== "undefined" && RestDialUi.stopRest) RestDialUi.stopRest(); else window.stopRest();` |

The last form stays loud on both releases: `app.js` at `3fbae92f` has a top-level `stopRest` (line 3657) and no `RestDialUi`.

**Loud test and tool calls.** Bare or as an unguarded `window.name()`, these would throw. Replace `window.name` or `name` with `RestDialUi.name`:

- `accessibility.mjs`: 986, 999 `startRest`; 998, 1012 `stopRest`.
- `focus-geometry.mjs` 670 `startRest`. `focus-hero.mjs` 122 `stopRest` (105 and 119 are an option of that name; leave them).
- `focus-mode.mjs`: 220 `stopRest`; 591, 1412 `startRest`. `focus-shots.mjs`: 211, 287 `startRest`; 213, 289 `stopRest`.
- `focus-pending-field.mjs` 523 `openRestSheet`.
- `minibar.mjs`: 218 `startRest`; 239, 241, 324 `restLeftMs`; 245, 249, 324 `syncRest`; 253 `stopRest`.
- `motion-integration.mjs`: 690, 890 `stopRest`; 828 `startRest`.
- `program-editor-a.mjs`: 602 `startRest`; 625 `syncRest`.
- `rest-record.mjs` 23 `startRest`. The other `startRest(page)` calls there are the file's own helper.
- `session-zero-browser.mjs`: 148, 426, 446, 489 `stopRest`. Line 489 runs after the previous release is unrouted and the page reloaded, so it is on the current release.
- `sheet-swipe-dismiss.mjs`: 416, 693 `stopRest`; 664 `startRest`.
- `simulation.mjs` 843, `why-sheet.mjs` 246 and 924, `why-verb-locale.mjs` 108: `stopRest`. `workout-day-context-discard.mjs` 187 `startRest`.
- `workout-finish-boundary.mjs`: 156, 241, 266, 279, 323, 336 `startRest`; 821, 822 `restClock` becomes `RestDialUi.restClock()`.
- `rest-timer.mjs`:
  - `startRest` 254, 431, 437, 447, 833, 854, 858, 884; `stopRest` 431, 437, 447, 884, 972.
  - `syncRest` 163, 282, 322, 328, 402, 407, 496, 497, 580, 626, 710, 728, 738, 764, 775, 884, 951.
  - `restLeftMs` 105, 402, 496, 552, 721, 771, 783, 787, 843, 853; `restPlanSec` 162, 282, 322.
  - `exerciseStoredRest` 525, 541, 605, 622, 677; `restExercise` 525, 605, 622, 677, 681; `restSlotOf` 543, 681; `closeRestSheet` 466; `nudgeRest` 841.
- `tools/ui-screens/screens-app.mjs`: 2457, 2463 `stopRest`; 2848, 3001, 3006 `startRest`; 2852 `tickRest`; 3006 `syncRest`; 3111, 3118 `nudgeRest`. Editing this file selects the complete catalog lane.

No change is needed for `window.__repforgeRest` readers or for calls that already use `RestDialUi`. No test assigns a replacement to a moved name, reads this source text or builds a `RestDialUi` host by hand. Update `docs/design/direction-d-implementation-spec.md` and `docs/design/interaction-runtime-audit.md` where they place these functions in `app.js`.

**Static guard: yes, it fits.** Add a rule `page-global-contract` to `tools/check-architecture.mjs`, beside `module-member-contract`: that rule checks members of a module global, this one checks that the global exists.

- It reads `test/` and `tools/` for `window.name(`, `window.name?.(`, `if (window.name)` and `typeof window.name`. Each name must be a top-level function or `var` of a root script, a property a root script assigns to the global object, a name the same file assigns, or an entry in a short platform allowlist.
- It skips `__` names, which `test-seams` owns. A bare call already throws, so it is out of scope. The two boot helpers above that serve an old release need a named exemption for `stopRest` with the reason. The exemption covers only the line that also calls `RestDialUi.stopRest()`, so the old guarded form in those two files is still reported.
- The need is real today. `closeTour` was removed in `dfca62330`, but 73 lines in 57 files still name it, most of them behind a guard, so they pass and do nothing. Three files also still name `startTour` (`entry-guides.mjs` 740, `entry-landing.mjs` 1034, `simulation.mjs` 7393). A prototype of the rule found only those two names. Record them once with `--record`; the baseline can only shrink. Removing them is a separate cleanup.
- Add failing and passing cases to `test/architecture-check.mjs` and a row to the rule table in `tools/README.md`. Prove it in this packet: before the 13 lines are migrated, the rule must report every one of them.

CI mapping: `rest-dial-ui.js` stays `["global"]` in `tools/visual-domains.mjs`. In `tools/test-selection.mjs` its lanes become `["fast","state","entry","workout"]`, because it now owns the rest record, the boot restore and a program write (`program-editor-a.mjs` runs in the entry lane). Add the assertion to `test/ci.mjs`, which has none for this file.

Baselines: top-level `let` 127 to 120, state names 271 to 258. Empty catches: `app.js` 101 to 98, `rest-dial-ui.js` 2 to 5. Thin wrappers 74 to 73. The `ui-primitives` entry for `openRestSheet` moves to `rest-dial-ui.js`; its match stays `is-sheet-open in openRestSheet`. In `tools/test-seams.json` the file for `__repforgeRest` becomes `rest-dial-ui.js`. Expected net −380: `app.js` near 20,870 lines, `rest-dial-ui.js` near 700.

**Done (W20).** `app.js` 21,249 to 20,841 lines (−408), top-level functions 1,628 to 1,586, state names 271 to 258, `let` declarations 127 to 120. `rest-dial-ui.js` is 761 lines, type annotations included, with zero strict diagnostics. A token comparison with the base shows 55 of 61 moved declarations unchanged. The six others: `stopRest`, `syncRest` and `startRest` call `syncRestTab` where they called `updateRestChrome`; `chooseRestPreset` calls the `flushStorage` command; `unlockRestAudio` and `playRestChime` differ only by a type cast. The `__repforgeRest` seam and the seven `init` lines are unchanged apart from the wiring.

- `page-global-contract` reported all 13 guarded lines before they were migrated, along with every loud call. Its baseline is 94 calls of `closeTour` (91) and `startTour` (3); no other name remains.
- The module reads `RepForgeRestTimer` once at creation through a typed cast, and `RepForgeNotify` through `window`. Declaring either name globally changes which unrelated `app.js` diagnostics TypeScript reports.
- `tools/typecheck-baseline.json` shrinks for `app.js` only. Revision **918** (917 went to #1035).

**W21. Today, live card and mini bar.** Into a new `today-ui.js` (`window.TauriferTodayUi`, constant `TodayUi`). Command: `node tools/app-coupling.mjs --range today=7447-7939`. Zero outside writes and zero load-time statements.

What moves, about 437 lines, 29 functions, bodies unchanged:

- The finished day: `sessionsToday`, `todayRecap`, `dayAfterTrainedToday`, `todayDoneHtml`, `todayPrimaryControl`, `openTodaySessionInHistory`.
- The prescription table: `TODAY_TALLY_ORDER`, `TODAY_TALLY_KEYS`, `rxTargetText`, `todayRxModel`, `todayLiveRowStatus`, `todayLiveMarkHtml`, `todayTallyHtml`, `todayRxRowHtml`, `todayRxHtml`.
- The live card: `draftResumeWhere`, `todayLiveSession`, `todayLiveElapsed`, `todayLiveHost`, `todayLiveTimer`, `renderTodayLive`.
- The mini bar: `MINI_BAR_TABS`, `REST_DONE_HOLD_SEC`, `miniBarTimer`, `miniBarEl`, `miniBarWanted`, `sessionNextSet`, `sessionRestPhase`, `paintMiniBar`, `syncMiniBar`, `miniBarReserve`, `paintSessionRest`.
- The screen: `renderTodayNoProgram`, `parkDayAction`, `renderToday`.

What stays in `app.js`, although it is inside the range:

- `dayMuscles` (7451): Today does not use it.
- `formatLongDate` and `weekdayLetters`: History and the summary use them too.
- `nextDayAfter` and `defaultPlannedDay`: program selectors; boot and relay updates use them.
- `rxVerdict`, `verdictMarkHtml` and `rxSetsLine`: Focus, the summary, the Why sheet and Landing share them. Moving them would add five readers and three exports to remove three readers.

Creation point: where the region was, just before `SessionSheetUi.create` (7941).

Exports and their readers in `app.js`:

- `renderToday`: 2602, 2613, 2981, 2998, 3010, 7060, 7084, 7434, 7448, 7992, 8158, 8166, 9770, 9797.
- `syncMiniBar`: 819, in `syncEdgeSwipe`, which runs from a frame after load.
- `paintSessionRest`: the `RestDialUi` host arrow becomes `()=>TodayUi.paintSessionRest()`.
- `todayPrimaryControl`: 6860, 10760, 20281. `openTodaySessionInHistory`: 19861. `dayAfterTrainedToday`: 19864.
- For tests only: `sessionRestPhase` and `rxTargetText`.

Host:

- Readers: `$`, `$$`, `t`, `tp`, `tOne`, `esc`, `fmt`, `kfmt`, `fmtLoad`, `fmtClock`, `toDisplay`, `unitLabel`, `today`, `localIsoDate`, `isWork`, `rowMuscles`, `movedTonnage`, `liftKey`, `nextDayAfter`, `sessionOutcomeGroups`, `summaryGroupHtml`, `canTakeFocus`, `programPrescriptionSummary`, `setSuggestion`, `sessionExercise`, `recommendation`, `rxVerdict`, `rxSetsLine`, `verdictMarkHtml`, `last`, `exerciseDisplayName`, `partialMarkup`, `dayLabel`, `days`, `exercises`, `hasProgramContent`, `draftHasProgress`, `restState`, `formatLongDate`, `weekdayLetters`, `weeklySnapshot`, `mesocycleWeek`, `mesocycleWeekCopy`, `isProgramDeloadWeek`, `weekRange`, `programWeekContext`, `DraftStore`, `todayEstimateNotice`, `findingNeedText`, `isWorkoutActive`, and getters for `state`, `day`, `prog` and `activeWorkoutDraft`. `workoutActive` is a call, not a getter: `todayLiveHost` and `renderTodayLive` have a local named `host`, so `host.workoutActive` inside the card would read the element.
- Commands, 12: `enterWorkout`, `navTo`, `setStatsSeg`, `openHistorySession` (`HistoryUi.startReading(sid);navTo("history");HistoryUi.focusRead(sid)`), `nudgeRest`, `startOnboarding`, `renderTodayCards` (`renderSendCard();renderWeekCard()`), `todayRowContext`, `openExerciseView`, `renderFocusDeloadLine`, `renderTodayProfile`, `openTodayEstimateInfo`. All 12 are one-way: the module reads nothing back and no state is shared.

Order hazards:

1. Pass as arrows what is created later: `summaryGroupHtml` (`SessionSummaryUi`, 10763) and `openHistorySession` (`HistoryUi`, 12040).
2. Pass as arrows what tests replace on `window`: `enterWorkout` (`today-done.mjs` 435, `today-live-card.mjs` 202), `todayRowContext` (`today-live-card.mjs` 396), `days` (`today-day-picker.mjs` 705) and `recommendation` (`max-set-browser.mjs`). By value, those replacements would not be seen. In `today-done.mjs` and `today-live-card.mjs` the call would go unrecorded and the wait would time out.
3. `renderToday` calls `renderTodayProfile` first, because it sets the notice that `renderToday` then reads.
4. `parkDayAction` runs before each redraw of the session card, and `renderTodayLive` after the buttons exist. Keep both.
5. Keep the two 30,000 ms timers separate, and each owned by its own start and stop.

Tests and tools that reach the moved code:

- `program-editor-a.mjs` 610: `TodayUi.sessionRestPhase()`.
- `why-sheet.mjs` 367: `TodayUi.rxTargetText`.
- `minibar.mjs` 324: `TodayUi.paintSessionRest()`.
- `test/ci.mjs` 1143, `AREA_CASES`: `["Today", "today-ui.js", "  function renderToday(", ["today"], ["progress", "settings", "install", "library", "onboarding-start"]]`.
- `docs/design/interaction-runtime-audit.md` 439 names these functions in `app.js`.
- Nothing calls them behind a guard, replaces one, reads their source, or builds this host by hand.

CI mapping: the regions left are `today` and `today,workout,session`. In `tools/visual-domains.mjs` map the file to `["today","workout","session","history"]`. The first three keep the present narrowing; `history` adds the frame `history/minibar-rest`, which draws the bar. Do not add `progress` or `global`: `AREA_CASES` forbids `progress` for Today. In `tools/test-selection.mjs` use `["fast","entry","workout"]`, because `program-editor-a-days.mjs` and `program-entry-s4.mjs` cover Today in the entry lane. Add the assertion to `test/ci.mjs`, `today-ui` to layer 3 in `MODULE_LAYERS`, and the script to `index.html` before `app.js` and to `sw.js`, plain and versioned.

Baselines: `let` 120 to 118, state names about −5. One silent catch (`sessionNextSet`) and the `max-function-lines` row for `renderToday` move to `today-ui.js`. Expected net −405: `app.js` near 20,465 lines.

**Done (W21).** `app.js` 20,841 to 20,423 lines (−418), top-level functions 1,586 to 1,557, state names 258 to 253, `let` declarations 120 to 118. `today-ui.js` is 470 lines, type annotations included, with zero strict diagnostics. A token comparison with the base, after removing the `host.` prefix and applying the host substitutions, finds 34 of 35 moved declarations identical; `renderTodayLive` differs only by the parentheses of a type cast on `window`. The substitutions: `RestDialUi`, `ProfileUi` and `SessionSummaryUi` members are called by name, `HistoryUi` with `navTo` is `openHistorySession`, `renderSendCard` and `renderWeekCard` are `renderTodayCards`, and `workoutActive` is `isWorkoutActive()`.

- `tools/types/rest-dial-ui.d.ts` gains `leftSec` and `overSec` on `RestView`, which `restState()` already returns.
- `tools/typecheck-baseline.json` shrinks for `app.js` only. The silent catch and the `max-function-lines` row moved to `today-ui.js`. Revision **919**.

**W22. Warm-up model and finish model.** Two independent moves in one pull request. Command: `node tools/app-coupling.mjs --range warm=8267-8446 --range plates=8458-8489 --range toast=8568-8585 --range why=8662-8710 --range save=8759-8796 --range finish=10240-10386 --range profile=10672-10680 --range share=10794-10821`. If review finds it too large, split it at this line: (a) and (b) touch no common function.

**(a) `warmup-ui.js`** (`window.TauriferWarmupUi`, constant `WarmupUi`), new, about 317 lines, 35 functions. What moves, bodies unchanged:

- The model (8267–8446): `warmupOn`, `WARMUP_LOAD_SEMANTICS`, `WARMUP_MAX_STEPS`, `WARMUP_BODYWEIGHT_COEFFICIENT`, `warmupMaterialBodyweight`, `warmupStepMovement`, `warmupStepsFor`, `warmupPending`, `warmupMuscleKey`, `warmupLift`, `warmupCompletedLifts`, `warmupObservationMemo`, `warmupSavedObservations`, `warmupResetGeneration`, `warmupWorkLoadKg`, `warmupRoom`, `warmupLadder`, `warmupEquipment`, `warmupPreempted`, `warmupSuggest`, `warmupFirstSetTouched`, `warmupPlanOf`, `warmupKg`, `warmupMetricOf`, `warmupStepFacts`, `preludeMemo`, `preludeView`, `computePreludeView`, `warmupSuggestedIndex`, `warmupCompositionFor`, `warmupLoadText`.
- Plates and the earlier lift (8458–8489): `focusPlateBarKg`, `focusPlateText`, `syncFocusPlates`, `warmupEarlierLiftInfo`.
- `warmupEditToast` (8568–8585), `warmupSequenceText`, `warmupWhyModel`, `openWarmupWhySheet` (8662–8710), `warmupObservationsForSave` (8759–8796).

What stays: `WarmupPolicy` (passed in; `app.js` uses it at 8605–8609), `WARMUP_REST_SEC`, the command handlers, `warmupExerciseById`, `renderPreludeActions` and `openWarmupCorrection`. With the handlers the module would need about 18 commands. `warmupFieldText` stays with `warmupPendingFields`, `warmupInit` and `warmupUi`: it reads the held-value map that the handlers write, and moving it would share that map in both directions.

Creation point: where the region was (about 8258), before `FocusShelfUi.create` (9333).

Exports and their readers in `app.js`: `warmupLift` (5986, 8600, 8623, 8718), `preludeView` (8499, 8515, 8534, 8540, 8649, 8717, 9339), `warmupPlanOf` (8502, 8611), `warmupPending` (8509, 8562, 8716, 8718, 8729), `warmupStepFacts` (8548, 8723, 8742, 9345), `warmupEditToast` (8563), `warmupSuggest` (8601), `warmupCompositionFor` and `warmupMetricOf` (8602), `openWarmupWhySheet` (8633), `warmupLadder` (8658, 9348), `warmupOn` (8714), `warmupLoadText` (8724, 9345), `focusPlateBarKg` and `focusPlateText` (9345), `warmupEarlierLiftInfo` (9348), `syncFocusPlates` (9470, 9577), `warmupObservationsForSave` (10556). For tests only: `warmupMaterialBodyweight`, `WARMUP_BODYWEIGHT_COEFFICIENT`, `warmupRoom`, `warmupSuggestedIndex`, `warmupStepsFor`, `warmupEquipment`, `warmupWorkLoadKg`.

Host:

- Readers: `$`, `t`, `esc`, `fmt`, `fmtLoad`, `unitLabel`, `shortDate`, `exerciseDisplayName`, `muscleListLabel`, `executionModeForLogRow`, `hydrateWorkoutDraft`, `loadDraft`, `last`, `fromDisplay`, `parseDec`, `isLb`, `setFieldVals`, `recommendation`, `dumbbellLadderKg`, `rawExercise`, `rawCatalogObject`, `focusActiveSet`, `focusRamp`, `availableLoadsKg`, `draftSetTouched`, `hasPendingField`, `cloneSnapshot`, `focusCard`, `sessionExercise`, `warmupExerciseById`, `WorkoutDraft`, `WarmupPolicy`, and getters for `state`, `activeWorkoutDraft`, `prog`, `focusEdit` and `ProgramEntry`.
- Commands, four: `resetWarmupLearning`, `renderWorkout`, `openSheet`, `closeWhySheet`.

**(b) `session-summary-ui.js`**, existing, about 179 lines more. What moves, bodies unchanged: `sessionMuscleWork`, `summaryReadbackSets`, `sessionOutcomeGroups`, `SUMMARY_TILES`, `SUMMARY_TILE_FALLBACKS`, `strengthKey`, `strengthGainedThisBlock`, `summaryTiles`, `summaryLeadCard`, `sessionFinding`, `buildSessionSummary` (10240–10386), and two that the outline did not list: `sessionProfileChange` (10672–10680, its only caller moves) and `historyShareSummary` (10794–10821, assigned to this module by X1).

**Changed from the outline: `liftPR` and `sessionPRs` (10199–10238) stay**, beside `detectPRs`. They are the shared record rule, not finish presentation. `ProfileUi` takes `sessionPRs` by value at 6917, before `SessionSummaryUi` exists. Moving a rule that Progress reads would also force this file to `global` or `progress` in the CI map, which the `AREA_CASES` "Summary" row forbids. The summary takes `sessionPRs` as a reader.

What else stays: `updateSaveMeta`, the save, `sessionSummaryCurrent` and `sessionSummaryProfileReturn`, `closeSessionSummary`, and the `window.__repforgeSessionSummary` seam, whose `build` calls the export.

Creation point: unchanged (10763). Exports: `buildSessionSummary` (10642 and the seam at 10825), `sessionOutcomeGroups` (the `TodayUi` host arrow), `summaryLeadCard` (`ShareUi` host at 10791, created just after, so by value is safe), `historyShareSummary` (`HistoryUi` host at 12057), and `summaryReadbackSets` for tests.

New host readers: `sessionPRs`, `sameLoad`, `savedPartialWin`, `performedWorkingRows`, `liftKey`, `displayName`, `isHardWorkingRow`, `normHardRir`, `muscles`, `rowMuscles`, `addVol`, `strengthEvidenceRecords`, `currentExerciseForLiftKey`, `recommendation`, `compareLogChronology`, `rxVerdict`, `mesocycleWeek`, `weeklySnapshot`, `readLogRows`, `days`, `exercises`, `sum`, `isWork`, `movedTonnage`, `today`, `historySessionOutcome`, `EVIDENCE_OUTCOME_KEYS`, `setsTargetLine`, `ProfileUi`'s `findingReadings`, `findingText`, `findingNeedText` and `savedProfile`, and a getter for `state`. No new command.

Order hazards:

1. Pass as arrows or getters what is declared later: in (a) `closeWhySheet` (`WhyUi`, 19584) and `ProgramEntry` (15083); in (b) `EVIDENCE_OUTCOME_KEYS` (11638) and `setsTargetLine` (`WhyUi`). `focusEdit` (3112), `activeWorkoutDraft`, `state` and `prog` are reassigned. `recommendation` and `days` are replaced by tests.
2. `FocusShelfUi.create` (9333–9357) takes seven of the moved names by value: `preludeView`, `focusPlateBarKg`, `focusPlateText`, `warmupStepFacts`, `warmupLoadText`, `warmupEarlierLiftInfo` and `warmupLadder`. A `WarmupUi` created after it throws at load.
3. `preludeMemo` and `warmupObservationMemo` are keyed on the values they read. Keep the keys and the read order, or the cue goes stale.
4. `warmupOn` reads `window.RepForgeStartingLoads` and `window.__repforgePreludeOff` at call time. `test/browser.mjs` sets the second; reading it at creation would turn warm-ups on or off for a whole suite.
5. `buildSessionSummary` checks `window.__repforgeSummaryFault` first, deletes it and throws. Keep it first and at call time. `sessionFinding` runs before `sessionProfileChange`. The save has already settled when either runs. Read `RepForgeProgressModel` at call time.

Tests and tools that reach the moved code:

- (a), prefix with `WarmupUi.`:
  - `prelude-state.mjs` 33 `warmupSuggest`, 35 `warmupPlanOf`.
  - `install-transfer-import.mjs` 333, 429 `warmupPlanOf`, `warmupSuggest`.
  - `fixtures/prelude-sessions.mjs` 18, 76 `warmupSuggest`; 22, 79 `warmupPlanOf`; 43, 88 `warmupObservationsForSave`; 76 `warmupLift`.
  - `workout-finish-boundary.mjs` 1039 `WARMUP_BODYWEIGHT_COEFFICIENT`; 1040, 1041 `warmupMaterialBodyweight`; 1047 `warmupRoom`; 1053, 1097 `preludeView`; 1085 `warmupSuggestedIndex`; 1098 `warmupStepsFor`, `warmupLift`; 1132 `warmupLift`; 1133 `warmupEquipment`, `warmupLadder`, `warmupWorkLoadKg`.
  - `tools/ui-screens/screens-app.mjs` 893 `warmupSuggest`. Editing this file selects the complete catalog lane.
- `workout-finish-boundary.mjs` 1055–1067 builds a `FocusShelfUi` host by hand from page globals. Write `warmupLoadText:WarmupUi.warmupLoadText`, `warmupEarlierLiftInfo:WarmupUi.warmupEarlierLiftInfo` and `warmupLadder:WarmupUi.warmupLadder`. Its other names, `warmupFieldText`, `warmupUi` and `warmupLoadExerciseId` included, stay page globals.
- (b): `progress-lifecycle.mjs` 219 becomes `SessionSummaryUi.summaryReadbackSets`; `workout-finish-boundary.mjs` 674 becomes `SessionSummaryUi.historyShareSummary`. The `liftPR` calls next to the first, and `sessionPRs` at `profile-browser.mjs` 222, need no change because those functions stay.
- Nothing reaches this code behind a guard, by an assigned replacement or by source text.

CI mapping: `warmup-ui.js` maps to `["global"]`, the region it left, with lanes `["fast","state","workout"]`: `workout-draft-storage.mjs` (state) runs `prelude-state.mjs`, and `install-transfer-import.mjs` is in the fast lane. `session-summary-ui.js` becomes `["session","today","history"]` for the shared History summary; its lanes stay `["fast","workout"]`, and the `AREA_CASES` "Summary" row still holds. Add the assertions to `test/ci.mjs`, `warmup-ui` to layer 3 in `MODULE_LAYERS`, and the script to `index.html` before `app.js` and to `sw.js`, plain and versioned.

Baselines: `let` 118 to 116. One silent catch (`focusPlateBarKg`) moves to `warmup-ui.js`. Conditional empty spreads in `app.js` fall from 56 to 50: one goes to `warmup-ui.js`, five to `session-summary-ui.js`, and the one in `liftPR` stays. Expected net −450: `app.js` near 20,015 lines.

**Done (W22).** `app.js` 20,423 to 19,942 lines (−481), top-level functions 1,557 to 1,511, state names 253 to 248, `let` declarations 118 to 116. `warmup-ui.js` is 340 lines and `session-summary-ui.js` 444, type annotations included, both with zero strict diagnostics. A token comparison with the base, after removing the `host.` prefix, finds 39 of 40 moved warm-up declarations and 10 of 13 finish declarations identical. The four others differ only by a call that is now a host member: `openWarmupWhySheet` calls `closeWhySheet`, and `sessionOutcomeGroups`, `sessionFinding` and `sessionProfileChange` call `setsTargetLine` and the `ProfileUi` members by name. One addition to the plan: `TodayUi` took `sessionOutcomeGroups` by value before `SessionSummaryUi` exists, so it is now an arrow.

### Track F: explicit workflow states (changes behaviour; each needs the owner)

For each workflow: write down the states and transitions the code has today, show the owner where today's code allows a transition the table does not, and change only what is approved, with a failing test first. Candidates, in order: workout session lifecycle (start, edit, finish, settle, recover), draft recovery, program entry generation, install transfer. The first two already carry partial state (`WorkoutSession`, `ENTRY_GENERATION_STATUS`) and are consolidated rather than invented.

### Track K: CSS by owner (shipped, full-lane pixel proof, last)

After Track X and W fix the screen boundaries: order `styles.css` into one block per screen module with shared rules first, with no rule text changed, proved by an unchanged screen catalog. Whether the file is then split is a separate owner decision, because it changes the asset inventory.

### Order

C1, then C2 and C3 in parallel with everything. Track M and X1–X3 start together. X4–X8 follow as branches free up. Track W after M, then the rest of Track X (X6b, X7b, X9). Track F after W for the workout workflows. Track K last. Then Plan 059.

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

Outcome of the dead-read cleanup (2026-12-23, revision 921). The owner decided on 2026-12-23 to delete C3-a, C3-g and C3-i.

| # | Outcome | Proof |
| --- | --- | --- |
| C3-a | deleted, with `why.engine.reason_clamped` | `progression-engine.js` is the only producer of `reasonCodes`, computes them live, and never emits either code. |
| C3-b | deleted | Same producer, never emits `rir_credit_capped`. |
| C3-c | deleted | The finding reads the raw engine result; `manual_prescription` exists only as `app.js`'s `rec.reason` fallback. |
| C3-d | deleted, with the recover mark, its CSS and four `today.tally.*` strings | `rec.reason` is an engine code or `manual_prescription`, `rec.stalled` was the literal `false`, and neither is stored. |
| C3-e | deleted | `recommendation()` is the only producer of `rec`, and never sets `engineSets`. |
| C3-f | deleted | `no_comparable_history` comes only from parsed history rows, which never carry `configuration_required`. The same conjunct in the `planned` check was out of scope and stays. |
| C3-g | deleted, with `JOB_KEYS` from the `entry-ui` host, `purposeId` from the conflict type and two strings | No current producer emits either code or a conflict with `purposeId`, and conflicts are never stored. |
| C3-h | deleted | `SLOT_KEYS` never had `equipmentId`, and every load and import boundary rejects unknown slot keys. |
| C3-i | **kept: reachable**, by owner decision (2026-12-23) | The compiler of 2026-10-07 (`962e33255`) made ids such as `upper_a_horizontal_push`, which end in a `JOB_KEYS` entry, and today's validator accepts its output. A program saved then can still show the label. |
| C3-j | not touched | Owner-gated: `program-compiler.js` is bundled into the install-transfer Workers. |
| C3-k | not touched | Owner-gated for the same reason; two shapes, not a dead read. |

Found during the cleanup, both fixed on 2026-12-23 (revision 922):

| # | Defect | Outcome |
| --- | --- | --- |
| P1 | Progress Overview threw on a test-set row without reps (`result.error` on a `null` `EffortCalibration.result`). | **Fixed.** `calibrationGauge` skips such a row: it is not listed and not counted as a test set, as `liftCalibration` already drops it. |
| P2 | Swapping to a movement without reps (timed, carry) was refused. | **Fixed.** `substitutionProgram` leaves `minReps` and `maxReps` out without a rep target. 67 catalog movements were affected. The test-set offer is not made on such a set, and a stored guess is cancelled by the swap. No Worker-bundled file changed. |

Found while following the journey after the swap, open for the owner:

- Three catalog movements have no metric at all (Arm-supported weighted wrist radial deviation, Landmine anti-rotation, Landmine rotation). Swapping to them is still refused: the draft validator wants at least one metric from a catalog movement. Fixing it needs a decision on what they record, or a validator change (Worker batch).
- A swapped or native slot without a rep target still shows a rep range in the Focus cue (the slot's own range, or the 4–8 default). A wording or layout choice.
- A test-set guess also stays on a pending set when the swap is from one rep movement to another. Unchanged.

Produced and never read, for the owner to decide whether to keep:

- Recommendation: `prescriptionId`, `slotId`, `exerciseId`, `setIndex` (consumers read `item.prescription.*` instead), `reasons`, `formulaVersion`, `targetEffectiveLoadKg`, `predictedRir`, `expandedRepRange`, `calibration.version`, `.delta`, `.baseline`, `standing.version`, `standing.evidence.pairs`, `.agreement`, `.spread`, `.state`. The manual no-candidate result always carries the `expandedRepRange` key, set to `undefined` when the range was not expanded.
- Compiled program: `explanations`, `confirmationOffers[].dayId`, and provenance `goal`, `split`, `selection`, `approximations`, `generationBudgetMinutes`, `focusNotApplied`. `provenance.estimatedSessionSeconds` is keyed by day id, while `program-review.js` 416-420 and `studio/studio-model.js` 1043-1045 rewrite it keyed by day name. Nothing reads it by key today.
- Normalized state: `programMeta.completedAt` (only ever written `null`), `programMeta.entrySource`, `programMeta.compilerContext` (copied forward only).
- History rows: `restSeconds` and `metricOrigin` (validators only).

Unverified, for a later check: `install-transfer-contract.js` `validateCanonicalLogRow` (1047) refuses a row without metric fields as `UNSUPPORTED_LOG_SCHEMA_VERSION`, but `toHistoryRows` still has a branch for sets with no metrics. Whether a live draft can still produce such a set was not established.

Found by review after P1 and P2 (owner-approved fixes, 2026-12-23):

| # | Status | Defect |
| --- | --- | --- |
| SW1 | Fixed in `fix/swap-coaching`. | After a logged set and a swap, the remaining sets were coached as the replaced movement: `recommendation` switched only when every non-ramp set belonged to the replacement, and `lastSetCarry`, `engineSetSuggestion`'s previous-load read and `progressionCurrentSession` did not ask which movement a logged set was performed as. An untyped Save then wrote the old movement's load and reps to History. |
| SW2 | Fixed in `fix/swap-coaching`. | A movement without reps, or a rep movement swapped into a slot without a rep range, was cued with the slot's rep range in the Focus cue, the line under the name and Today's prescription cell. |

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
| 2026-12-17 | X4b entry setters | #985, #986 | Outside writes of the entry core go through named setters. #986 clears strict diagnostics in eight root modules. `app.js` 24,104 to 24,158 lines. Revisions 872 and 873. |
| 2026-12-19 to 2026-12-20 | X4c entry projections | #987, #989 to #992, #994 | Two typing packets, then the import route (`freeform-import-ui.js`), entry previews, page transitions and generation projections (new `entry-ui.js`, 583 lines). The entry controller, questionnaire and dialogs stay in `app.js` (about 4,270 lines). `app.js` 24,158 to 24,179 lines; typing added 668 of them. Revisions 874 to 879. |
| 2026-12-20 | X6 installed-editor presentation | #995 to #999 | Volume audit, overview, legacy day markup, text export and the editor page sheet move to `program-editor.js`. Document translation and commit stay. `app.js` 24,179 to 23,870 lines. Revisions 880 to 884. |
| 2026-12-20 | X7 Progress presentation | #1000 to #1002, #1004 to #1012 | Records, Overview, Hero, Attention, Volume, Strength, Review details, the chart and exercise detail move to the new `progress-ui.js` (641 lines). Projections and chart interaction stay. `app.js` 23,870 to 23,478 lines. Revisions 885 to 896. |
| 2026-12-20 | W1 to W8 | #1013 to #1020 | Session sheet, rest hand-dial, completed-session summary, Focus motion, wheel, shelf, card and geometry. `app.js` 23,478 to 22,313 lines. Revisions 897 to 904. |
| 2026-12-21 | W9 to W18 | #1022 to #1024, #1026 to #1032 | Exercise actions, Focus rest, rest sheet paint, finish prompts, warm-up rows, shelf, cue and pad, ledger readbacks and markup. `app.js` 22,313 to 21,811 lines. Revisions 905 to 914. |
| 2026-12-23 | W19 calibration profile and test set | #1036 | The gauge, saved-evidence profile and findings move to `profile-ui.js`; the max set offer, guess sheet and result to `max-set-ui.js`. The durable half of a calibration reset stays as `saveCalibrationReset`. `app.js` 21,811 to 21,249 lines. Revision 916. |
| 2026-12-23 | W20 rest clock and rest sheet state | its own | The clock, its record, ticker, effects and sheet move to `rest-dial-ui.js`; the rest tips and the overrun finish offer stay. New rule `page-global-contract` stops a test from calling, behind a guard, a page global that no longer exists. `app.js` 21,249 to 20,841 lines. Revision 918. |
| 2026-12-23 | W21 Today, live card and mini bar | this one | The finished day, the prescription table, the live card, the mini bar and `renderToday` move to a new `today-ui.js`; the shared verdict functions and the program selectors stay. `app.js` 20,841 to 20,423 lines. Revision 919. |
| 2026-12-23 | W22 warm-up model and finish model | this one | The warm-up model moves to a new `warmup-ui.js` and the finish model to `session-summary-ui.js`; the warm-up commands, `liftPR` and `sessionPRs` stay. `app.js` 20,423 to 19,942 lines. Revision 920. Last packet of Track W. |
| 2026-12-23 | Dead-read cleanup | `t3/plan-088-c3-dead-reads` | C3-a to C3-h deleted with what only they reached; C3-i kept as reachable. Seven EN and PT strings and the recover mark's CSS removed. `app.js` 19,942 to 19,930 lines. Revision 921, `CACHE` `repforge-v921`, Studio revision 24. No Worker-bundled file. Outcomes and two defects found (P1, P2) are in section 7. |
| 2026-12-23 | P1 and P2 fixes | `fix/swap-without-reps` | Owner-approved (2026-12-23). Failing tests first in `test/app-audit-fixes.mjs`, one browser journey in `test/focus-exercise-actions.mjs`. Revision 922, `CACHE` `repforge-v922`. No Worker-bundled file. C3-i kept by owner decision. |
| 2026-12-23 | Swap coaching (SW1) | `fix/swap-coaching` | Owner-approved. A swapped slot is coached from the movement performed; logged sets of the replaced movement are not evidence. Failing tests first in `test/app-audit-fixes.mjs`. Revision 930, `CACHE` `repforge-v930` (929 is held by another open pull request). No Worker-bundled file. |
| 2026-12-23 | Cue without reps (SW2) | `fix/swap-coaching` | Owner-approved wording, three new EN and PT strings. The cue, the line under the name and Today's cell read the set's own metrics and targets. Revision 930, `CACHE` `repforge-v930`, Studio revision 26 (`styles.css`). A line with targets that cannot sit beside its buttons takes its own row. No Worker-bundled file. |

## 9. Current state and handoff (2026-12-23)

Plan 088 is **in progress**. Tracks C and M are complete, W1 to W18 are merged, W19 is reviewed in #1036, and W20, W21 and W22 are done on their branches, each stacked on the one before. W22 is the last Track W packet: Track W is complete once they merge. On top of them are the dead-read cleanup (revision 921) and the P1 and P2 fixes (revision 922, `CACHE` `repforge-v922`).

### State after W22 (base `16159d6c`)

| `app.js` | Baseline (`2904b21d4`) | Now | Change |
| --- | ---: | ---: | ---: |
| Lines | 29,367 | 19,942 | −9,425 (−32.1%) |
| Top-level functions | 2,186 | 1,511 | −675 |
| Top-level state names | 419 | 248 | −171 |
| Top-level constants | 206 | 325 | +119 (module wiring) |

- 116 top-level `let` declarations, held by a ratchet. Revision 920, `CACHE` `repforge-v920`.
- Layer 3 modules made by this plan: `share-cards.js`, `why-sheet.js`, `landing-ui.js`, `freeform-import-ui.js`, `entry-ui.js`, `exercise-library-ui.js`, `device-guides-ui.js`, `settings-ui.js`, `device-prefs-ui.js`, `progress-ui.js`, `session-sheet-ui.js`, `session-summary-ui.js`, `rest-dial-ui.js`, `exercise-actions-ui.js`, `focus-motion-ui.js`, `focus-shelf-ui.js`, `profile-ui.js`, `max-set-ui.js`, `today-ui.js` and `warmup-ui.js`. `program-editor.js` took the installed-editor presentation.
- Checker rules that hold the result: `module-member-contract` (baseline empty), `draft-assignment-point`, `no-draft-mirror-collections`, `page-global-contract` and the top-level state ratchet. Checks that look for UI code take their files from `MODULE_LAYERS`.

### Done and remaining

| Track | Done | Remaining |
| --- | --- | --- |
| C, M | all | none |
| W | W1 to W22 (W19 to W22 wait to merge) | none |
| X | X1 to X3, X4a.1, X4b, X5, X8; presentation parts of X4c, X6 and X7 | X6b, X7b, X9; X4d optional; X4a.2 owner-gated |
| F, K | none | all; F needs the owner for each change |
| Cleanup | R2; C3-a to C3-h; P1 and P2 | C3-i kept (owner, 2026-12-23); C3-j and C3-k wait for a Worker batch |

### Next packets

1. **Merge W19 to W22**, in order. No Track W packet follows.
2. **X6b, X7b, X9**, in that order. Decide on X4d after them.

### Waiting on the owner (owner-gated)

- **X4a.2 backup restore.**
- **Track F behaviour changes**, and any change to a file in the install-transfer Workers. That includes D-M0b, C3-j (`program-compiler.js`) and C3-k (`state-schema.js`).
- **Splitting `styles.css`** (Track K).
- **RC cut timing:** whether [Plan 059](./059-public-launch-ui-validation.md) starts after Track W, or waits for the rest of Track X and Track F.
- The boot lockout for a stored recovery record (D1). The owner confirmed on 2026-12-09 that nobody else ran a build from before 2026-10-07, so it is low priority. A fix still needs approval and a failing test first.

### How the work was run

- A coordinator session writes briefs, reviews diffs and merges. Each packet is implemented by its own session, which reports by message and never merges. The owner chooses the model tier for implementation sessions; ask before starting one.
- **One `app.js` pull request at a time.** Every one takes a revision, so a merge forces any other open one through a main merge and another full CI round (about an hour). A second session is worth running only on work that touches no production file.
- Revisions are assigned by hand, next free number, in `index.html` and `sw.js` (URL and `CACHE`). A change to a file the trainer site precaches (`styles.css`, `i18n.js`, the generation modules) also moves `studio/studio-assets.js` `REVISION` and the hash in `studio/test/sw.test.mjs`.
- Each session measures with `tools/app-coupling.mjs` before writing code and stops if the numbers contradict this plan. X4 is the example: the measurement replaced one packet with three.
- Review before merge: the lines removed from `app.js` must reappear unchanged in the new module, apart from call sites that stay and outside state read through the host. Both lanes (`ci`, `ci-full`) green on the exact head merged.
- A run on a superseded head is cancelled and shows as a failure; it is not one. A job that fails in runner setup before any test may be re-run once.
- One full-lane failure stays unexplained: `test/motion-integration.mjs` "Focus carries off to the right as the reverse push" saw 2 frames where 5 are required, once, on #934's first head. It passed on replay and on every run since, and that code path does not assign the draft. If it recurs, treat it as a real timing problem in the check or the motion, not as noise.
