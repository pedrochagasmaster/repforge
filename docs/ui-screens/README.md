# UI screen catalog

Phone-frame captures of every user-visible Taurifer surface — 335 screens,
1888 frames. This folder is the visual reference for UI and Brand Designers.

The catalog is **mobile only**. Taurifer is a phone PWA and a desktop frame was
evidence nobody reviewed, so the manifest rejects non-phone viewports.

## Keeping it current

Whenever a change alters a user-visible surface (`index.html`, `styles.css`, `app.js`,
`program-entry-adapter.js`, on-screen copy in `i18n-*.json`, sheets, onboarding, or
install UI), regenerate before merging:

```bash
node tools/capture-ui-screens.mjs --affected --accept-visual-change
```

Pull-request CI checks catalog registration (`tools/check-ui-screens.mjs`) and compares
the critical matrix in `tools/critical-ui.mjs` with fresh production captures. The full
lane (`ci-full`, on every push to main and nightly) verifies every frame with
`tools/capture-ui-screens.mjs --verify`. A stale catalog fails main loudly.

Never hand-edit a PNG.

## Release matrix

Coverage is risk-based rather than a full language × theme × text-size
product ([ADR 0012](../adr/0012-ui-overhaul-canonical-reconciliation.md)).
Broad normal-size coverage stays in both languages for every screen; the
demanding surfaces named in ADR 0012 additionally capture PT-BR at 200% text
(`pt-text200`, added by Plan 050). Document and component overflow assertions
run across every catalog screen — image comparison alone cannot tell a
designed scroller from a failure — and contrast is audited per rendered role
under WCAG 2.2 AA.

## Contextual guides

A contextual guide is a modal dialog, and the rendered-role audits skip what a modal
makes inert. Every state is therefore drawn on a device whose guides have been read, so
each surface is audited whole, and each of the eight guides has its own state that
replays it over its real surface: the `*-guide` states and `settings/guides-replay`.

## Naming

```
screens/<flow>/<screen>__<viewport>-<theme>-<locale>[-text200][-reduced].png
```

No ordinal prefixes: they encoded a capture order that went stale the moment a screen
was inserted or removed. Flow order lives in the manifest and is reflected below.

## Screens

### Onboarding — first run and hub

| Screen | Frames | What it shows |
| --- | --- | --- |
| [One-time landing](screens/onboarding-start/first-run__phone-390-light-en.png) | 6 | First empty visit. The hero: headline, subtitle, the Build pill, the Track link, three chips and Privacy, with the device-local seen state. The bands below it have their own scrolled states. |
| [One-time landing — proof](screens/onboarding-start/first-run-proof__phone-390-light-en.png) | 3 | Scrolled to the five-chapter proof: Focus's Smith machine bench press, held with the first set logged and the rest tab risen. |
| [One-time landing — test set](screens/onboarding-start/first-run-proof-test__phone-390-light-en.png) | 3 | Scrolled to Test your guess: the last working set's computed guess, logged result and remaining checks. |
| [One-time landing — three ways](screens/onboarding-start/first-run-ways__phone-390-light-en.png) | 3 | Scrolled to the three ways to start your training: the orange, surface and ink stripes, with the paste hand-off closed. |
| [One-time landing — feature tabs](screens/onboarding-start/first-run-features__phone-390-light-en.png) | 3 | Scrolled to the five feature tabs, held on Progress: the Summary's block card and strength rows once a new session has landed. |
| [One-time landing — your data](screens/onboarding-start/first-run-data__phone-390-light-en.png) | 3 | Scrolled to the ink band: the history stays on the phone, in three rows. |
| [One-time landing — questions](screens/onboarding-start/first-run-faq-open__phone-390-light-en.png) | 3 | Scrolled to seven questions with the original third question, RIR, open and the two test-set questions closed below it. |
| [One-time landing — close](screens/onboarding-start/first-run-close__phone-390-light-en.png) | 3 | Scrolled to the closing orange band with the Build pill and the Track link; the persistent Build control has stepped aside. |
| [Entry hub](screens/onboarding-start/hub__phone-390-light-en.png) | 6 | B's hub: Recommend, Build and Import as choice cards, the setup-link note, Continue held until a choice. |
| [Entry hub — guide](screens/onboarding-start/hub-guide__phone-390-light-en.png) | 6 | The entry guide over the hub: the guide dialog, centred over the dimmed hub. |
| [Entry hub — existing program](screens/onboarding-start/hub-existing__phone-390-light-en.png) | 3 | Opened from Settings while a program is active, so replacement consequences are in view. |
| [One-time landing — test-set comparisons](screens/onboarding-start/first-run-check__phone-390-light-en.png) | 3 | Scrolled to the surface band: computed guess/result comparisons, safety ceilings, correction limits and excluded barbell movements. |

### Onboarding — Recommend one for me

| Screen | Frames | What it shows |
| --- | --- | --- |
| [Generate — goal](screens/onboarding-recommend/desired-result__phone-390-light-en.png) | 3 | Muscle growth, Strength and Both. |
| [Generate — lifting experience](screens/onboarding-recommend/background__phone-390-light-en.png) | 3 | None, Beginner, Intermediate and Advanced with the engine's bands; required, no Skip. |
| [Generate — days per week](screens/onboarding-recommend/days-per-week__phone-390-light-en.png) | 7 | Two to six days with four chosen. |
| [Generate — session length](screens/onboarding-recommend/session-length__phone-390-light-en.png) | 7 | Up to 20 to up to 150 minutes, with 60 shown as the default. |
| [Generate — where you train](screens/onboarding-recommend/environment__phone-390-light-en.png) | 3 | The six gym presets with Home chosen. |
| [Generate — equipment](screens/onboarding-recommend/equipment__phone-390-light-en.png) | 7 | Home's thirteen equipment groups with the preset's ticked and the reset link disabled. |
| [Generate — equipment adjusted](screens/onboarding-recommend/equipment-adjusted__phone-390-light-en.png) | 3 | Home with the bench ticked and the bands unticked, and the reset link enabled. |
| [Generate — weekly structure](screens/onboarding-recommend/split__phone-390-light-en.png) | 7 | Three days: the three authored weekly structures, the recommended one preselected and marked. |
| [Generate — muscle priorities](screens/onboarding-recommend/muscle-priorities__phone-390-light-en.png) | 7 | Twenty-two muscles, each Skip, Less, Normal or More; glutes set to More and calves to Less; Build my program skips the remaining optional questions. |
| [Generate — all twenty-two priorities](screens/onboarding-recommend/muscle-priorities-limit__phone-390-light-en.png) | 3 | All twenty-two muscles prioritized and accepted, with every More radio selected. |
| [Generate — a muscle skipped](screens/onboarding-recommend/muscle-priorities-skip__phone-390-light-en.png) | 7 | Calves set to Skip, the fourth choice, which gives the muscle no direct work. |
| [Generate — exercise preferences](screens/onboarding-recommend/exercise-preferences__phone-390-light-en.png) | 3 | Optional exercise preferences: the two questions with their searches, nothing chosen. |
| [Generate — exercise preferences chosen](screens/onboarding-recommend/exercise-preferences-chosen__phone-390-light-en.png) | 3 | One exercise left out and one kept in, each a removable chip over its search. |
| [Generate — deload](screens/onboarding-recommend/deload__phone-390-light-en.png) | 3 | The deload card switched on, marked Recommended, with When set to the preselected At the end. |
| [Generate — deload at the start](screens/onboarding-recommend/deload-start__phone-390-light-en.png) | 3 | The deload on, with At the start chosen over the preselected At the end. |
| [Generate — movement abilities](screens/onboarding-recommend/abilities__phone-390-light-en.png) | 3 | Seven yes, no or not sure questions in B's wording, with Skip pinned under Continue. |
| [Generate — weight](screens/onboarding-recommend/weight__phone-390-light-en.png) | 3 | The kilograms/pounds toggle over the ruler and its value; the note that weight sets bodyweight loads; Build my program skips the remaining optional questions. |
| [Generate — weight in pounds](screens/onboarding-recommend/weight-lb__phone-390-light-en.png) | 3 | The same screen with pounds chosen. |
| [Generate — sex](screens/onboarding-recommend/sex__phone-390-light-en.png) | 3 | Female, Male and Prefer not to say; the local-only note; Continue held until a choice; Build my program skips the remaining optional questions. |
| [Generate — birth date](screens/onboarding-recommend/birth-date__phone-390-light-en.png) | 3 | Day, month and year wheels at their starting date; the local-only note; Build my program skips the remaining optional questions. |
| [Generate — type a birth-date value](screens/onboarding-recommend/birth-date-typed__phone-390-light-en.png) | 3 | The year value opened for direct entry over the birth-date wheels. |
| [Generate — invalid typed year](screens/onboarding-recommend/birth-date-typed-invalid__phone-390-light-en.png) | 3 | The year field remains open with its validation message after an unsupported value. |
| [Generate — height](screens/onboarding-recommend/height__phone-390-light-en.png) | 3 | The centimeters/feet-and-inches toggle over the centimeter wheel; the local-only note; Build my program skips the remaining optional questions. |
| [Generate — height in feet and inches](screens/onboarding-recommend/height-ftin__phone-390-light-en.png) | 3 | The same screen with feet and inches chosen: two wheels. |
| [Generate — cardio experience](screens/onboarding-recommend/cardio-experience__phone-390-light-en.png) | 3 | Four cardio choices; the local-only note; Build my program skips the remaining optional questions. |
| [Generate — building](screens/onboarding-recommend/building__phone-390-light-en.png) | 3 | B's third checklist line is active after two lines complete, with generation still in the real worker and Show the program now available. |
| [Generate — waiting for generation](screens/onboarding-recommend/building-pending__phone-390-light-en.png) | 3 | With reduced motion, B's checklist is complete and the real worker request remains pending with its waiting label visible. |
| [Generate — recommendation and review](screens/onboarding-recommend/result__phone-390-light-en.png) | 7 | Onboarding B's review editor at rest: the source, the program name, four facts, the block row and its Change action, the day tabs with rest days and the first day's exercises with their sets, RIR and muscles; how it was built follows, with the pinned activation. |
| [Generate — offered movement](screens/onboarding-recommend/result-confirm-offer__phone-390-light-en.png) | 3 | A real Worker-verified movement offer under its current exercise row, with the approved advice and confirmation action. |
| [Generate — confirmed movement](screens/onboarding-recommend/result-confirmed__phone-390-light-en.png) | 3 | After confirming the offered movement: its row is marked Confirmed by you, Undo is available, and the changed rows are announced. |
| [Generate — block inputs](screens/onboarding-recommend/result-block-sheet__phone-390-light-en.png) | 3 | The result's block sheet with its length stepper at seven regular weeks and the undulating rep pattern selected; the additional deload is off after exercising its switch. |
| [Generate — five-week block](screens/onboarding-recommend/result-block-5__phone-390-light-en.png) | 3 | The result's block sheet with the length stepper stepped down to five regular weeks (Plan 076), before Apply. |
| [Generate — equipment conflict](screens/onboarding-recommend/result-equipment-conflict__phone-390-light-en.png) | 3 | The result explains that the available candidates cannot complete the program, says nothing was saved, and offers Back to equipment with the adjustment preserved. |
| [Generate — review with adjustments](screens/onboarding-recommend/result-changed__phone-390-light-en.png) | 3 | Three rows carry their marks (a set added, an engine swap, a movement added from the catalog) and the changes bar counts them with Undo and Restore. |
| [Generate — recommendation with a program active](screens/onboarding-recommend/result-existing__phone-390-light-en.png) | 3 | The merged candidate surface while the current program remains untouched. |
| [Generate — after a changed answer](screens/onboarding-recommend/result-corrected__phone-390-light-en.png) | 3 | A changed answer rebuilt the program in place: the change statement with Before and Now, an added exercise tagged new, and its day open. |
| [Generate — after avoiding an exercise](screens/onboarding-recommend/result-avoided__phone-390-light-en.png) | 3 | An exercise the program contained is avoided from the priorities editor: the statement, and the constraint line with Restore. |
| [Generate — exercise sheet](screens/onboarding-recommend/review-sheet__phone-390-light-en.png) | 6 | One exercise's sheet at its top: the movement, its role and job, the sets ledger with RIR per set, the set count, rep range and rest controls, and the day's time. |
| [Generate — execution mode](screens/onboarding-recommend/review-sheet-execution-mode__phone-390-light-en.png) | 6 | The exercise sheet asks how an ambiguous per-side movement is performed, with both approved answers and the unresolved Review cue. |
| [Generate — swap and alternates](screens/onboarding-recommend/review-sheet-swap__phone-390-light-en.png) | 3 | The exercise sheet scrolled to the engine's swap candidates, the catalog search and one in-session alternate with its suggestions. |
| [Generate — day actions](screens/onboarding-recommend/review-day-menu__phone-390-light-en.png) | 3 | The day menu sheet: rename the day, reorder its exercises, add an exercise. |
| [Generate — duplicate day name refused](screens/onboarding-recommend/review-day-name-refused__phone-390-light-en.png) | 3 | The day rename sheet keeps a duplicate name in the field and shows the existing linked alert. |
| [Generate — reorder a day](screens/onboarding-recommend/review-reorder__phone-390-light-en.png) | 3 | A day in reorder mode: each exercise with its handle and up and down arrows, and Done. |
| [Generate — an emptied day](screens/onboarding-recommend/review-empty-day__phone-390-light-en.png) | 3 | Every exercise of a training day removed: the tab's pip, the day's warning with Add exercise, and Activate disabled with its reason. |
| [Generate — rebuild asks first](screens/onboarding-recommend/review-rebuild-confirm__phone-390-light-en.png) | 3 | An answer chip would rebuild an adjusted program: the confirmation to rebuild or keep the adjustments. |
| [Generate — answer editor open](screens/onboarding-recommend/chip-editor-open__phone-390-light-en.png) | 3 | The review with the days-per-week chip open on its inline editor: the same numeric cards as the question, an Update program action, and the pinned activation set aside. |
| [Generate — confirm replacement](screens/onboarding-recommend/replacement-confirm__phone-390-light-en.png) | 3 | The explicit archive-and-replace confirmation. History is not changed. |
| [Generate — activation conflict](screens/onboarding-recommend/activation-conflict__phone-390-light-en.png) | 3 | Another tab changed the active program. The newer program stays active. |

### Onboarding — Build my own

| Screen | Frames | What it shows |
| --- | --- | --- |
| [Build 1 — name and days](screens/onboarding-build/setup__phone-390-light-en.png) | 6 | The build_setup step: program name and day count before the editor opens. |
| [Build — empty days](screens/onboarding-build/editor-empty__phone-390-light-en.png) | 7 | Real empty day containers, Add exercise, Save draft, activation disabled. |
| [Build — partial draft](screens/onboarding-build/editor-partial__phone-390-light-en.png) | 7 | One populated day and one incomplete day. Activation stays disabled. |
| [Build — activation ready](screens/onboarding-build/editor-ready__phone-390-light-en.png) | 7 | A complete manual draft with supported progression and activation enabled. |
| [Build — editor alternates](screens/onboarding-build/editor-alternates__phone-390-light-en.png) | 3 | The Build editor (the classic layout) with its first exercise's in-session alternates: two chosen movements in order, each with move and remove controls, and Add alternate. |

### Onboarding — Import a program file

| Screen | Frames | What it shows |
| --- | --- | --- |
| [Import — source](screens/onboarding-import/source__phone-390-light-en.png) | 3 | Import's first screen: Choose file and Paste a program, each with its explanation, and the way out to Build, before any mutation. |
| [Import — paste a program](screens/onboarding-import/freeform-empty__phone-390-light-en.png) | 3 | The free-form door as it opens: an empty field, and the hand-off to ChatGPT or Claude still unavailable. |
| [Import — paste ready to convert](screens/onboarding-import/freeform-filled__phone-390-light-en.png) | 6 | A pasted program with both app links live, the character counter, and the field the reply comes back into. |
| [Import — choose an assistant](screens/onboarding-import/freeform-stage2__phone-390-light-en.png) | 6 | Stage 2 with collapsed source summary, Edit button, ChatGPT and Claude buttons, and Preview prompt disclosure. |
| [Import — paste reply](screens/onboarding-import/freeform-stage3__phone-390-light-en.png) | 6 | Stage 3 with collapsed source summary, Import from clipboard, the "or paste" divider, reply textarea, Review CTA, Try another assistant, and Start over. |
| [Import — resolve gaps](screens/onboarding-import/freeform-gaps__phone-390-light-en.png) | 6 | Gap resolution screen with inputs for missing sets and reps, and the non-imported disclosure. |
| [Import — gap validation error](screens/onboarding-import/freeform-gaps-invalid__phone-390-light-en.png) | 3 | Gap resolution screen after submitting empty inputs, highlighting invalid fields with .is-invalid and aria-invalid. |
| [Import — unreadable reply](screens/onboarding-import/freeform-unreadable__phone-390-light-en.png) | 3 | Unreadable reply recovery block with Copy repair prompt and Try another assistant actions. |
| [Import — import with Taurifer](screens/onboarding-import/freeform-managed__phone-390-light-en.png) | 7 | Managed import available: a pasted program, one note that the text goes to Anthropic, the verification widget, Import with Taurifer, and the ChatGPT or Claude hand-off as a quiet alternative. |
| [Import — import limit reached](screens/onboarding-import/freeform-managed-limit__phone-390-light-en.png) | 3 | Managed import after the daily limit: the alert under Import, the pasted source kept, and the ChatGPT or Claude hand-off still available. |
| [Import — values Taurifer could not find](screens/onboarding-import/freeform-managed-gaps__phone-390-light-en.png) | 7 | Managed import that left values open: the gaps screen says Taurifer converted the program, and the missing sets and reps sit under one heading per training day. |
| [Import — exercise review](screens/onboarding-import/review__phone-390-light-en.png) | 6 | Reviewing candidate matches: collapsed candidate chips, disclosure expanded, and unmatched flat escape hatches. |
| [Import — use all suggestions](screens/onboarding-import/review-suggestions__phone-390-light-en.png) | 7 | Review after a managed import: Converted by Taurifer, three Likely rows with their suggestions, one name with no match, and Use all suggestions above the rows. |
| [Import — review](screens/onboarding-import/preview__phone-390-light-en.png) | 7 | A mapped exercise with manual progression ownership and provenance. |
| [Import — empty training day](screens/onboarding-import/editor-empty-day__phone-390-light-en.png) | 7 | An imported training day with its final exercise removed. Existing empty-day guidance blocks activation. |

### Onboarding — Shared setup link

| Screen | Frames | What it shows |
| --- | --- | --- |
| [Shared setup — adaptive landing](screens/onboarding-shared/gate__phone-390-light-en.png) | 7 | The received-program gate names its program and training days, shows the no-history/no-change disclosure, and offers See the program plus Create a program from scratch. |
| [Shared setup — invalid landing](screens/onboarding-shared/invalid__phone-390-light-en.png) | 3 | An invalid setup link explains that nothing was saved and keeps safe Build and Track actions available. |
| [Relay link — gate with the trainer's name](screens/onboarding-shared/relay-gate__phone-390-light-en.png) | 7 | A program handoff from a trainer at the first-run gate: the program and days, who it is from with their registration, their message, and the no-history/no-change disclosure. |
| [Relay link — opening](screens/onboarding-shared/relay-opening__phone-390-light-en.png) | 3 | The record is downloading and decrypting; the gate says a connection is needed once. |
| [Relay link — relay unavailable](screens/onboarding-shared/relay-unavailable__phone-390-light-en.png) | 3 | The relay cannot be reached: nothing was saved, Try again comes first, then Build and Track. |
| [Relay link — expired](screens/onboarding-shared/relay-expired__phone-390-light-en.png) | 3 | The link's seven days are over: nothing was saved; ask the person who sent it for a new link. |
| [Relay link — newer version](screens/onboarding-shared/relay-newer__phone-390-light-en.png) | 3 | The program was sent from a newer version: Reload Taurifer, then open the link again. |
| [Relay link — incomplete](screens/onboarding-shared/relay-incomplete__phone-390-light-en.png) | 3 | Part of the link is missing: nothing was saved and the relay is never asked. |
| [Shared setup — review](screens/onboarding-shared/preview__phone-390-light-en.png) | 6 | The received program in B's review with the Shared program source, Restore, and its block as received (no Change), before explicit activation. |

### Onboarding — resume and rule drift

| Screen | Frames | What it shows |
| --- | --- | --- |
| [Resume setup](screens/onboarding-recovery/resume__phone-390-light-en.png) | 6 | The resumable notice after reload: route, step, recency, Resume, Start over. |
| [Rules changed](screens/onboarding-recovery/rules-drift__phone-390-light-en.png) | 6 | A draft whose compiler rules are stale. Rebuild is required before activation. |
| [Cancel setup — keep or discard](screens/onboarding-recovery/cancel-confirm__phone-390-light-en.png) | 3 | Cancel pressed mid-flow. A dialog over the current step asks whether to keep the draft or discard it; Escape or Continue setup returns to the step. |
| [Start over — confirm](screens/onboarding-recovery/restart-confirm__phone-390-light-en.png) | 3 | Start over pressed on a review. A dialog asks before the answers and the unused program are discarded; the active program does not change. |

### Today

| Screen | Frames | What it shows |
| --- | --- | --- |
| [Today — no program](screens/today/no-program__phone-390-light-en.png) | 3 | A fresh device after leaving setup, with no program or workout controls. |
| [Today — ready to start](screens/today/ready__phone-390-light-en.png) | 15 | The Direction D lifter before Day 1 starts: the prescription table reads recommendation() for every exercise, with the verdict tally above it. |
| [Today — dock large-content viewer](screens/today/dock-viewer__phone-390-light-en.png) | 4 | A finger holds the dock's Progress tab. At 200% text the large-content viewer shows its icon and name large over Today, which keeps its one-row dock with capped labels; at the usual size (the canonical frame) the labels are whole, so the hold is only a press and no viewer is offered. |
| [Today — ready to start, scrolled](screens/today/ready-scrolled__phone-390-light-en.png) | 3 | Plan 075 phase 3: the same ready state, scrolled past the large title, so the scroll-edge bar's material and its mirrored inline title are showing. |
| [Today — running rest bar](screens/today/rest-bar__phone-390-light-en.png) | 8 | A rest running after leaving the workout: the live card's tag counts it down, and no rest pill floats above the dock. |
| [Today — choose another day](screens/today/day-picker__phone-390-light-en.png) | 7 | The day picker sheet open. |
| [Today — session complete](screens/today/done__phone-390-light-en.png) | 11 | The state after the day's session is logged. |
| [Today — deload week](screens/today/deload-week__phone-390-light-en.png) | 3 | The active program's deload cycle shows its recovery note. |
| [Resume saved draft](screens/today/draft-resume__phone-390-light-en.png) | 7 | Resume saved draft through production controls: the live card under the program block, one set filled. |
| [Workout in progress](screens/today/in-progress__phone-390-light-en.png) | 7 | Option A's live card while a session is open: one lift done, one part done, one skipped and the next one current, each with its status mark. |
| [Today — program update from a trainer](screens/today/relay-update__phone-390-light-en.png) | 7 | A related update in week 4 of 6, same length: one swap, one change, one removal, the trainer's message, and the line that the client stays in week 4 of 6. |
| [Today — new program from a trainer](screens/today/relay-update-new__phone-390-light-en.png) | 3 | A trainer's program that shares no exercise slot with the current one: titled New program and shown whole, then Use the update or Keep my current program. |
| [Today — program update that changes the block length](screens/today/relay-update-length__phone-390-light-en.png) | 3 | An update in week 4 that makes the block 9 weeks: the client stays in week 4 and the sheet says the block is now 9 weeks. |
| [Today — program update that moves the deload](screens/today/relay-update-deload__phone-390-light-en.png) | 3 | An update in week 4 that puts a deload in week 6: the client stays in week 4 and the sheet names the new deload week. |
| [Today — program update with no deload left](screens/today/relay-update-no-deload__phone-390-light-en.png) | 3 | An update in week 4 whose only deload is in week 2, already past: the sheet says there is no deload week left in this block. |
| [Today — program update shorter than the weeks done](screens/today/relay-update-shorter__phone-390-light-en.png) | 3 | A three-week update for a client in week 4: the sheet says it starts a new block at week 1. |
| [Today — program update during a workout](screens/today/relay-update-draft__phone-390-light-en.png) | 3 | The same update with a workout in progress: the note says the workout and history stay, and the client stays in week 4 of 6. |
| [Today — program update, relay unavailable](screens/today/relay-update-unavailable__phone-390-light-en.png) | 3 | The update cannot be opened: the relay is unavailable, nothing changes, and Try again stays. |
| [Today — program update, link expired](screens/today/relay-update-expired__phone-390-light-en.png) | 3 | The update link has expired: nothing changes, and the sheet only closes. |
| [Today — program update from a newer version](screens/today/relay-update-newer__phone-390-light-en.png) | 3 | The update needs a newer Taurifer: reload, then open the link again. |
| [Today — sessions waiting for the trainer](screens/today/relay-send-card__phone-390-light-en.png) | 7 | The Today card for a program that came from a trainer: the sessions since the last send, Send to Rafael and Not now, above last week's card. |
| [Today — send sessions, what goes and what stays](screens/today/relay-send__phone-390-light-en.png) | 7 | The send sheet: the sessions since the last send and the current program go; earlier programs, sessions already sent, body weight, setup answers and settings stay; the 7-day and bearer disclosure, then Send. |
| [Today — send sessions, link ready](screens/today/relay-send-ready__phone-390-light-en.png) | 7 | The link to the trainer site as a QR code, with its 7-day expiry, Copy link and Share link. |
| [Today — send sessions, more than 120](screens/today/relay-send-too-many__phone-390-light-en.png) | 7 | A first send with 134 sessions waiting: Send the first 120, and the other 14 go in the next send. |
| [Today — send sessions, relay unavailable](screens/today/relay-send-unavailable__phone-390-light-en.png) | 3 | The link could not be created: the trainer received nothing, and Try again is the only action. |
| [Today — send sessions, nothing new](screens/today/relay-send-nothing__phone-390-light-en.png) | 3 | Nothing new since the last send: its date, the line that a link was created, and Close. |
| [Today row actions](screens/today/context-menu__phone-390-light-en.png) | 8 | A Today exercise lifted above its context menu, opened through its visible actions button. |
| [Today — skipped exercise](screens/today/skipped__phone-390-light-en.png) | 7 | A context-menu skip acknowledged on Today, stored only in the workout draft: the skip opens today's session, so the live card leads and the row reads Skipped today. |
| [Today — last week](screens/today/week-card__phone-390-light-en.png) | 7 | Two sentences about last week with Review and Dismiss. |
| [Today — first profile evidence](screens/today/profile-first__phone-390-light-en.png) | 7 | An onboarded program before saved evidence: the empty ink ring and factual first-saved-set line. |
| [Today — well-tailored saved-evidence profile](screens/today/profile__phone-390-light-en.png) | 7 | Four comparable lifts after 48 saved dates and three agreeing checks per lift: earned well-tailored evidence, with the current session still dominant. |
| [Today — profile scope changed](screens/today/profile-scope__phone-390-light-en.png) | 7 | A factual two-new-lifts line opens the before/now explanation; the current ring already uses its new denominator. |
| [Today estimate explanation](screens/today/estimate-info__phone-390-light-en.png) | 11 | The estimate info control opens the existing sheet pattern with affected lifts and their evidence reason. |

### Workout logging

| Screen | Frames | What it shows |
| --- | --- | --- |
| [Workout — Prelude warm-up](screens/workout/prelude__phone-390-light-en.png) | 10 | The first suggested warm-up for 105 kg: the cue, the rail to the working load, the shelf and its Done button. |
| [Workout — Warm-up rest](screens/workout/prelude-rest__phone-390-light-en.png) | 10 | The first warm-up is logged and its one-minute Warm-up rest runs. |
| [Workout — Warm-ups logged](screens/workout/prelude-summary__phone-390-light-en.png) | 10 | One quiet W row above the work, and set 1 is next. |
| [Workout — Learned warm-up](screens/workout/prelude-learned__phone-390-light-en.png) | 10 | The lifter's own warm-up from recent sessions, scaled to today's load. |
| [Workout — Warm-ups paused](screens/workout/prelude-suppressed__phone-390-light-en.png) | 10 | No warm-ups suggested after three skips, with Why? and Add one. |
| [Workout — Already warm](screens/workout/prelude-warm__phone-390-light-en.png) | 10 | A leg press set ten minutes ago, so the squat gets one feeler set. |
| [Workout — Why this warm-up](screens/workout/prelude-why__phone-390-light-en.png) | 10 | The explanation sheet with where the sequence comes from and the reset. |
| [Workout — Prelude then Past zero tie](screens/workout/prelude-tie__phone-390-light-en.png) | 10 | The W row above a 6+3 tie logged against the prior 6+2. |
| [Workout — Past zero](screens/workout/past-zero__phone-390-light-en.png) | 10 | Numeric zero reveals the six partial-rep choices. |
| [Workout — Partials selected](screens/workout/past-zero-selected__phone-390-light-en.png) | 10 | Three partials on the effort field and the Log set button. |
| [Workout — Partial tie logged](screens/workout/past-zero-ledger__phone-390-light-en.png) | 10 | The first working set reads 6+3 against the prior 6+2. |
| [Workout — Why partials count](screens/workout/past-zero-why__phone-390-light-en.png) | 10 | The saved tie in the Focus explanation sheet. |
| [Workout — focus mode](screens/workout/focus__phone-390-light-en.png) | 7 | One exercise at a time. One prior session leaves the target still learning this lift. |
| [Workout — first-set guide](screens/workout/first-set-guide__phone-390-light-en.png) | 7 | The first-set guide, opened by the first tap on a shelf field: the guide dialog centred over the dimmed Focus, holding the tap until Got it. |
| [Workout — workout menu guide](screens/workout/focus-utilities-guide__phone-390-light-en.png) | 7 | The focus-utilities guide: the guide dialog centred over the dimmed Focus. |
| [Workout — Focus, per-side target](screens/workout/focus-per-side__phone-390-light-en.png) | 7 | A generated bilateral press shows its per-side load label and adaptive target prefilled in ordinary Focus. |
| [Workout — why this weight, per-side loading](screens/workout/why-per-side__phone-390-light-en.png) | 7 | The generated bilateral press's Why sheet explains the multiplier and enabled bodyweight contribution. |
| [Workout — deload week](screens/workout/deload-week__phone-390-light-en.png) | 3 | Focus shows the recovery note during the program's deload cycle. |
| [Workout — possible fatigue](screens/workout/fatigue__phone-390-light-en.png) | 3 | Two of the day's lifts did worse than the session before at the same effort, so Focus raises the fatigue banner with Trim. |
| [Workout — Focus glossary definition](screens/workout/focus-glossary__phone-390-light-en.png) | 7 | A definition is open after tapping a glossary term in Focus. |
| [Workout — stale draft recovery](screens/workout/stale-draft__phone-390-light-en.png) | 7 | A conflicting tab won while this tab retains a pending field value and offers Reload latest or Copy value. |
| [Workout — draft persistence retry](screens/workout/persist-retry__phone-390-light-en.png) | 7 | A field write was interrupted; the exact pending value remains visible beside Retry and Copy value actions. |
| [Workout — invalid draft recovery](screens/workout/invalid-draft__phone-390-light-en.png) | 7 | An unreadable local draft remains untouched and offers a non-destructive copy action. |
| [Workout — rest running](screens/workout/rest-running__phone-390-light-en.png) | 7 | A logged set has started the rest: no clock in the card or the header; the rest tab rises out of the shelf's top edge with its ring and 1:30, and the edge fills with the rest. |
| [Workout — rest done](screens/workout/rest-done__phone-390-light-en.png) | 7 | The rest has run out: the tab reads Rest done in accent with a check and counts the overrun up (+0:15); the cue and the shelf are as they were. |
| [Rest sheet](screens/workout/rest-sheet__phone-390-light-en.png) | 7 | The tab opens the rest sheet: the dial at 1:24 of 2:00 with the next set, Pause between -30s and +30s, the presets as the segmented control, and Restart and End rest. |
| [Rest sheet, no rest running](screens/workout/rest-sheet-idle__phone-390-light-en.png) | 3 | With no rest running the sheet opens from the actions sheet's Rest timer row: the dial at the default length and Start. |
| [Workout — test-set prompt](screens/workout/max-set-prompt__phone-390-light-en.png) | 7 | During the rest before a lift's last set, the prompt above the shelf offers to make it a test set: guess the reps at the load, then go to failure. Not now and × close it. The invite explains that the app is still learning this lift. |
| [Workout — test-set guess](screens/workout/max-set-guess__phone-390-light-en.png) | 7 | The guess sheet, still resting: How many reps at the load, prefilled from the set before (reps + reps left − 1) with − and +, the failure rule and the safety line, then Not now or Use as my last set. |
| [Workout — test set](screens/workout/max-set-active__phone-390-light-en.png) | 3 | The last set as a test set: the effort field reads Failure with one pad to make it a normal set again, and the row carries the guess. |
| [Workout — test-set result](screens/workout/max-set-result__phone-390-light-en.png) | 7 | The logged test set: under its row, the guess and the reps side by side and one line on the difference; nothing changes yet. |
| [Workout — exercise note on the card](screens/workout/exercise-note-line__phone-390-light-en.png) | 7 | The exercise's note as one quiet line under the prescription, in place of the note icon; the line opens it to edit. |
| [Workout — effort stage A, Easy / Hard / Max](screens/workout/effort-stage-a__phone-390-light-en.png) | 7 | The effort field selected in stage A: Easy, Hard and Max as chips under it, the offered word marked until the lifter chooses (Plan 077, OD-4). |
| [Workout — reps left](screens/workout/effort-stage-b__phone-390-light-en.png) | 7 | Numeric stage: the field reads Reps left, the column Left, and the chips 0 · 1 · 2 · 3 · 4 · 5+ with 2 chosen (Plan 077, OD-4). |
| [Workout — effort menu](screens/workout/effort-menu__phone-390-light-en.png) | 8 | The effort field's arrow opened: How you log effort, the two stages with the current one checked, and Not sure for this set under them (Plan 077, OD-2 and OD-4). |
| [Workout — the stage tip in the rest](screens/workout/stage-tip__phone-390-light-en.png) | 7 | During the rest after a set, after six workouts logged with chosen words: Try counting reps left?, with Not now, Try it and a close button, over the shelf with Log set live (Plan 077, OD-6). |
| [Workout — Last rep slow?](screens/workout/last-rep-slow__phone-390-light-en.png) | 7 | After an exercise's last set, during its rest: Last rep slow? with Yes and No under that set's row, off the shelf (Plan 077, OD-25). |
| [Workout — exercise note](screens/workout/exercise-note__phone-390-light-en.png) | 7 | The per-exercise note sheet. |
| [Workout — wheel picker, Load](screens/workout/wheel-load__phone-390-light-en.png) | 8 | A second tap on the selected Load field opens the wheel: the rail centred on its current value, with the keyboard button and Done in the sheet's bar. |
| [Workout — wheel picker, Reps](screens/workout/wheel-reps__phone-390-light-en.png) | 8 | A second tap on the selected Reps field opens the wheel, 1 to 30, with the prescription's target range marked on the rail. |
| [Workout — why this weight](screens/workout/why-this-weight__phone-390-light-en.png) | 7 | The recommendation inspector for a range lift: sentences first, each under a bold lead, the working behind See the working, the evidence footer. Estimate basis explains the target’s standing before the effort estimate. |
| [Workout — Why, effort estimate](screens/workout/why-calibration__phone-390-light-en.png) | 3 | The Why sheet for a lift with three on-target test sets: its effort-estimate line says the lifter's estimates have matched their test sets. |
| [Workout — why this weight, mid-session](screens/workout/why-in-session__phone-390-light-en.png) | 7 | Opened after set 1 is logged: what the set showed (the observed capacity) before the prediction for the next set. |
| [Workout — why this weight, manual](screens/workout/why-manual__phone-390-light-en.png) | 7 | A Build-backed manual range: Why says Taurifer does not suggest a load without saying who chose the range. |
| [Workout — why this weight, setup required](screens/workout/why-setup__phone-390-light-en.png) | 7 | A generated asymmetric per-side slot with no known execution mode: Why asks the lifter to specify how they do the movement. |
| [Session details and map](screens/workout/session__phone-390-light-en.png) | 7 | Session details and map through production controls. |
| [Early finish confirmation](screens/workout/early-finish__phone-390-light-en.png) | 7 | Early finish confirmation through production controls. |
| [Early finish after a rest past an hour](screens/workout/rest-overrun-finish__phone-390-light-en.png) | 7 | A logged set, then a rest carried past the one-hour cap by the live count-up: the Early finish question opens with its reason line. |
| [End without saving](screens/workout/abandon__phone-390-light-en.png) | 7 | End without saving, with a reason chip chosen, through production controls. |
| [Exercise actions](screens/workout/exercise-actions__phone-390-light-en.png) | 7 | Exercise actions through production controls. |
| [Warm-up role](screens/workout/warmup-actions__phone-390-light-en.png) | 7 | Warm-up role through production controls. |
| [Session reorder](screens/workout/reorder__phone-390-light-en.png) | 7 | Session reorder through production controls. |
| [Set correction](screens/workout/correction__phone-390-light-en.png) | 7 | Set correction through production controls. |
| [Workout — timed hold](screens/workout/focus-timed-hold__phone-390-light-en.png) | 7 | A timed hold with its first set logged: the set table reads Time and Effort. |
| [Workout — loaded carry](screens/workout/focus-carry__phone-390-light-en.png) | 7 | A carry with its first set logged: the set table reads load, Distance and Effort. |
| [Workout — time and distance](screens/workout/focus-time-distance__phone-390-light-en.png) | 7 | Rowing with its first set logged: the set table reads Time, Distance and Effort. |
| [Workout — mixed rows after a swap](screens/workout/focus-mixed-swap__phone-390-light-en.png) | 7 | A set logged with load and reps before a swap to a timed hold keeps its own words and names its movement. |
| [Logged sets](screens/workout/logged-sets__phone-390-light-en.png) | 7 | Two sets are logged and the rest runs; the logged rows show in place above the open set because they fit (#517). |
| [Logged sets, folded](screens/workout/logged-sets-folded__phone-390-light-en.png) | 7 | Two sets are logged and a save-retry banner shortens the window: the oldest logged set folds behind the disclosure that counts it (#517). |
| [Skipped exercise actions](screens/workout/skipped-actions__phone-390-light-en.png) | 7 | workout/skipped-actions |
| [Substituted exercise actions](screens/workout/substituted-actions__phone-390-light-en.png) | 7 | workout/substituted-actions |
| [Swap picker with alternates](screens/workout/swap-alternates__phone-390-light-en.png) | 3 | workout/swap-alternates |
| [Swap picker with a reason chosen](screens/workout/swap-reason__phone-390-light-en.png) | 3 | workout/swap-reason |
| [Workout — discomfort recorded](screens/workout/discomfort-mark__phone-390-light-en.png) | 7 | Exercise actions acknowledge a discomfort mark for this session. |
| [Workout — skip reason](screens/workout/skip-reason__phone-390-light-en.png) | 7 | Closed skip reasons, with no reason chosen before the tap. |
| [Finding an opening load](screens/workout/focus-ramp__phone-390-light-en.png) | 7 | A fresh generated program with bodyweight 80 kg offers the declared opening and the skip. |
| [After an Easy ramp set](screens/workout/focus-ramp-easy__phone-390-light-en.png) | 7 | A completed Easy set is a warm-up; the cue offers the next grid load before the working sets. |
| [Finding a weight without bodyweight](screens/workout/focus-ramp-floor__phone-390-light-en.png) | 7 | Without bodyweight the opening uses the equipment floor and offers the existing Session bodyweight field. |
| [Opening from a comparable movement](screens/workout/focus-ramp-ratio__phone-390-light-en.png) | 7 | A new lift opens at a logged working load from the same equipment class and table row. |
| [Opening after a substitution](screens/workout/focus-ramp-substitution__phone-390-light-en.png) | 7 | A fresh substitution offers the original movement's working load within the same equipment class and table row. |
| [New opening after a ramp and movement change](screens/workout/focus-ramp-changed-movement__phone-390-light-en.png) | 7 | After a machine squat ramp, a free-bar press opens from its own prior. The completed squat warm-up stays recorded. |
| [Workout — Why, standing](screens/workout/why-standing__phone-390-light-en.png) | 3 | The standing block for a learning lift after a 50-day break, with few sets and few sessions. |
| [Workout — test-set re-check](screens/workout/max-set-recheck__phone-390-light-en.png) | 7 | A solid calibrated lift, its last check 60 days ago with regular sessions since. The invite explains that it has been a while since the last check. |
| [Workout: immediate pain swap](screens/workout/pain-swap__phone-390-light-en.png) | 3 | Second marked session on the same movement and slot opens the dismissible swap picker, with different equipment classes first. |
| [Session with voice input](screens/workout/session-voice__phone-390-light-en.png) | 7 | workout/session-voice |
| [Suggested warm-ups pending](screens/workout/prelude-add-disabled__phone-390-light-en.png) | 7 | workout/prelude-add-disabled |
| [Warm-up limit reached](screens/workout/prelude-add-limit__phone-390-light-en.png) | 7 | workout/prelude-add-limit |

### Session summary

| Screen | Frames | What it shows |
| --- | --- | --- |
| [Session summary — Set with partials](screens/session/past-zero__phone-390-light-en.png) | 3 | The set list preserves the partial count and the totals use full reps. |
| [Session summary](screens/session/summary__phone-390-light-en.png) | 7 | The Direction D lifter's Day 1 finish screen (owner decisions, 2026-11-05): the card row opening on the squat record poster, then the stats card; the next finding's need above the three tiles (strength gained, records, kg moved). |
| [Session summary with a finding](screens/session/summary-finding__phone-390-light-en.png) | 7 | A first test set releases a finding on the finish screen, above three factual tiles. The line opens the profile. |
| [Profile from session summary](screens/session/summary-profile__phone-390-light-en.png) | 7 | The finish-screen finding opens the profile with Back returning to the same finished session. |
| [Session summary — maintained](screens/session/summary-maintained__phone-390-light-en.png) | 7 | A finished Day 2 whose Romanian deadlift is maintained, with its other lifts improved and an e1RM record leading the card row. |
| [Session summary — declined](screens/session/summary-declined__phone-390-light-en.png) | 7 | A finished Day 3 with no record and nothing improved: the stats card is the only card, and declined lifts read in ink without turning into a prescription. |
| [Session summary — records and every lift](screens/session/summary-lifts__phone-390-light-en.png) | 7 | The Day 1 finish screen scrolled past its card row and tiles: the record tiles, then every lift with its outcome word, sets, record and next target. |
| [Session summary — share sheet](screens/session/summary-share__phone-390-light-en.png) | 17 | Share on the Day 1 finish screen: Highlight, Story, dark, Background and Record choices, and Save and Share. The selected record also appears on the finish Highlight. |
| [Session summary — share over a photo](screens/session/summary-share-photo__phone-390-light-en.png) | 7 | The share sheet's Photo style after a picture is chosen: the record poster drawn over the dimmed photo, Change photo, the line that the photo isn't kept, and Share and Save. |
| [Session summary — share editor](screens/session/summary-share-edit__phone-390-light-en.png) | 7 | The share sheet's editor open on the Sticker over the chosen photo: the card in its frame with the drag and pinch hint, the size slider, Darken photo, Reset, and Cancel and Done. |
| [Session summary — Line sticker on clear](screens/session/summary-share-line__phone-390-light-en.png) | 7 | The share sheet on the Line sticker with the clear background: the transparent card over the preview's check, its formats and grounds, and Save and Share. |
| [Session summary — first session](screens/session/summary-first__phone-390-light-en.png) | 7 | Every lift is a first exposure: only the stats card, the fallback tiles (sets, total reps, kg moved), the baseline sentence, no outcome words, and the next targets from the engine. |
| [Session summary — backup due](screens/session/summary-backup__phone-390-light-en.png) | 7 | The Day 1 finish screen when three sessions and seven days have passed since the last backup: the quiet note that training history is saved only on this device, Save a backup copy and Not now, above Share and Done. |
| [Saved profile finish — first Solid](screens/session/profile-finish-solid__phone-390-light-en.png) | 7 | The final finish/finding slot after a successful saved session with first Solid; four real lift dates plus the stage transition, without duplicate finding credit. |
| [Saved profile finish — first valid test set](screens/session/profile-finish-checked__phone-390-light-en.png) | 7 | The final finish/finding slot after a successful saved session with first valid test set; four real lift dates plus the stage transition, without duplicate finding credit. |
| [Saved profile finish — third agreeing test set](screens/session/profile-finish-agreeing__phone-390-light-en.png) | 7 | The final finish/finding slot after a successful saved session with third agreeing test set; four real lift dates plus the stage transition, without duplicate finding credit. |

### Progress

| Screen | Frames | What it shows |
| --- | --- | --- |
| [Progress — Set with partials](screens/progress/past-zero__phone-390-light-en.png) | 3 | The reading annotates the reps while the chart keeps its full-rep coordinates. |
| [Progress — overview](screens/progress/overview__phone-390-light-en.png) | 7 | The Progress landing tab. |
| [Progress — profile](screens/progress/overview-profile__phone-390-light-en.png) | 7 | Two dated findings, newest first, and what the next needs, followed by active-program standing and counts. |
| [Progress — profile after two sessions](screens/progress/overview-profile-first__phone-390-light-en.png) | 7 | Two early sessions support one dated finding; the next need says which lifts still start from a guess. |
| [Mini bar on Progress](screens/progress/minibar__phone-390-light-en.png) | 7 | While a session is open, the frosted bar above the dock: a ring of the sets done, the session's name, the exercise and the time so far, and Resume. |
| [Progress — overview guide](screens/progress/overview-guide__phone-390-light-en.png) | 7 | The progress guide on arrival: the guide dialog centred over the dimmed Overview. |
| [Progress — baseline-building overview](screens/progress/overview-baseline__phone-390-light-en.png) | 7 | Sparse evidence remains neutral and contributes no Needs action items. |
| [Progress — actionable overview](screens/progress/overview-action__phone-390-light-en.png) | 7 | Sufficient evidence produces linked program-wide action items. |
| [Progress — exercise chart](screens/progress/exercise-chart__phone-390-light-en.png) | 7 | A per-side lift's e1RM chart and table in the logged unit. |
| [Progress — Strength](screens/progress/strength__phone-390-light-en.png) | 7 | The Strength sub-tab. |
| [Progress — Strength current block](screens/progress/strength-current-block__phone-390-light-en.png) | 7 | Current-block values, outcomes, and drill-in share one scope. |
| [Progress — Strength all history](screens/progress/strength-all-history__phone-390-light-en.png) | 7 | All-history scope explicitly includes archived observations. |
| [Progress — Strength comparison](screens/progress/strength-comparison__phone-390-light-en.png) | 7 | Two same-convention per-side points show labeled values, dates, comparison, and evidence. |
| [Progress — Strength sparse evidence](screens/progress/strength-sparse__phone-390-light-en.png) | 7 | Zero or one compatible point remains neutral baseline evidence. |
| [Progress — Volume](screens/progress/volume__phone-390-light-en.png) | 3 | The Volume sub-tab and its muscle rows. |
| [Progress — Volume block to date](screens/progress/volume-block__phone-390-light-en.png) | 3 | Block-to-date volume uses elapsed weekly prescriptions. |
| [Progress — Volume muscle detail](screens/progress/volume-drill-in__phone-390-light-en.png) | 7 | A primary muscle row expands to its scoped session evidence. |
| [Progress — PRs](screens/progress/prs__phone-390-light-en.png) | 3 | The personal-record list. |
| [Progress — PR detail](screens/progress/prs-drill-in__phone-390-light-en.png) | 3 | A personal record expands to locale-formatted evidence detail. |
| [Progress — Review](screens/progress/review__phone-390-light-en.png) | 7 | The mesocycle review surface. |
| [Progress — review guide](screens/progress/review-guide__phone-390-light-en.png) | 7 | The block-transition guide on the Review tab: the guide dialog centred over the dimmed review. |
| [Progress — active Review](screens/progress/review-active__phone-390-light-en.png) | 7 | Last week and this week so far, with sessions, improved and stalled lifts, discomfort and a skip reason before block evidence. |
| [Progress — completed-block Review](screens/progress/review-complete__phone-390-light-en.png) | 7 | A completed block exposes the evidence-valid structural routes. |
| [Progress — insufficient-evidence Review](screens/progress/review-insufficient__phone-390-light-en.png) | 7 | A completed block with sparse evidence excludes performance-derived actions. |
| [Progress — schedule diagnosis](screens/progress/schedule-diagnosis__phone-390-light-en.png) | 7 | The one-question choice between fewer days and shorter sessions. |
| [Progress — lower-frequency preview](screens/progress/sibling-lower-frequency__phone-390-light-en.png) | 7 | A provenance-backed lower-frequency sibling diff before confirmation, naming the block edit it keeps. |
| [Progress — shorter-session preview](screens/progress/sibling-shorter-session__phone-390-light-en.png) | 7 | A provenance-backed shorter-session sibling diff before confirmation, naming the block edits it clamps or cannot carry. |
| [Progress — guided repair staged](screens/progress/guided-repair__phone-390-light-en.png) | 7 | The exact current program is staged for explicit guided editing. |
| [Progress — volume-reduction preview](screens/progress/volume-reduction-preview__phone-390-light-en.png) | 7 | The protected permanent-volume reduction diff before confirmation. |
| [Progress — recovery eligibility](screens/progress/recovery-ineligible__phone-390-light-en.png) | 7 | Recovery stays unavailable without sufficient qualifying pattern evidence. |
| [Progress — recovery readiness question](screens/progress/recovery-questions__phone-390-light-en.png) | 7 | Eligible pattern evidence still requires the explicit local readiness answer. |
| [Progress — recovery preview](screens/progress/recovery-preview__phone-390-light-en.png) | 7 | The policy-versioned week-one prescription diff before confirmation. |
| [Progress — active recovery week](screens/progress/recovery-active__phone-390-light-en.png) | 7 | The confirmed recovery overlay is visible during week one. |
| [Progress — recovery reassessment](screens/progress/recovery-reassessment__phone-390-light-en.png) | 7 | Canonical week two asks Better, About the same, or Worse. |
| [Review with a proposed change](screens/progress/review-proposal__phone-390-light-en.png) | 7 | Recurring skips, an equipment cause and an alternate, with four explicit actions. |
| [Review of an accepted change](screens/progress/review-evaluated__phone-390-light-en.png) | 7 | An accepted removal and the following week’s observed outcome. |
| [Profile — per-lift stages](screens/progress/profile-reader__phone-390-light-en.png) | 7 | The attained evidence stages, current standing, weighted older saved history and optional check/history routes for one comparable lift. |
| [Profile — changed scope](screens/progress/profile-scope__phone-390-light-en.png) | 7 | Static before/now scope rings retain saved evidence and explain two newly included comparable lifts, with explicit acknowledgment. |

### History

| Screen | Frames | What it shows |
| --- | --- | --- |
| [History — Set with partials](screens/history/past-zero__phone-390-light-en.png) | 3 | The saved squat reads as six full reps plus three partials. |
| [History](screens/history/list__phone-390-light-en.png) | 7 | The logged session list. |
| [History — nothing saved yet](screens/history/empty__phone-390-light-en.png) | 3 | No session saved: one grouped note says where sessions come from; search, calendar, Every set and Export are hidden. |
| [Mini bar on History, rest running](screens/history/minibar-rest__phone-390-light-en.png) | 3 | A rest running while a session is open: the bar is the rest timer, Rest 1:24 with the next set, +30s and Resume, and no separate rest pill. |
| [History — list, scrolled](screens/history/list-scrolled__phone-390-light-en.png) | 3 | Plan 075 phase 3: the same session list, scrolled past the large title, so the scroll-edge bar's material and its mirrored inline title are showing. |
| [History — expanded session](screens/history/session__phone-390-light-en.png) | 11 | One session expanded in place. |
| [History metric overflow boundary](screens/history/metric-overflow__phone-390-light-en.png) | 7 | Accepted numeric boundary values exceed the ledger width at 200% text. The horizontal overflow cue and named scroll region preserve the complete values. |
| [History — share a past session](screens/history/session-share__phone-390-light-en.png) | 7 | Share on a past session's page: the finish screen's share sheet over History, on that session's record poster, with its card, format and style choices, and Share and Save. |
| [History — per-side session](screens/history/per-side-session__phone-390-light-en.png) | 7 | A saved unilateral and bilateral per-side session shows physical tonnage and a per-side personal record. |
| [History — dirty edit](screens/history/edit-dirty__phone-390-light-en.png) | 7 | A session edit with an unsaved canonical change and its destructive actions still visible. |
| [History — invalid edit](screens/history/edit-invalid__phone-390-light-en.png) | 7 | An invalid set value is held at the field boundary with the editor's validation state visible. |
| [History — confirmed delete](screens/history/delete-confirm__phone-390-light-en.png) | 7 | The explicit delete confirmation surface for one selected session. |
| [History — edit conflict](screens/history/conflict__phone-390-light-en.png) | 7 | A stale session edit refuses to overwrite a newer durable change and offers recovery actions. |
| [Saved ramp rows](screens/history/ramp-rows__phone-390-light-en.png) | 7 | Two warm-up ramp rows precede the first working row, whose opening provenance survives saving. |

### Exercise library

| Screen | Frames | What it shows |
| --- | --- | --- |
| [Exercise library](screens/library/list__phone-390-light-en.png) | 7 | The searchable movement library. |
| [Exercise library — selected movement](screens/library/list-selected__phone-390-light-en.png) | 7 | One movement is selected and the persistent add bar is visible. |
| [Exercise library — preview](screens/library/exercise-preview__phone-390-light-en.png) | 3 | An illustrated movement preview. |
| [Exercise library — detail](screens/library/exercise-detail__phone-390-light-en.png) | 3 | The full movement detail surface. |
| [Exercise library — detail with a suggestion](screens/library/exercise-detail-suggested__phone-390-light-en.png) | 3 | An adaptive lift, scrolled to its recommendation and the profile section immediately below it: standing, first reason, test sets and opening load when recorded. |
| [Exercise library — detail glossary definition](screens/library/exercise-detail-glossary__phone-390-light-en.png) | 7 | A definition is open after tapping a term in movement detail. |

### Program

| Screen | Frames | What it shows |
| --- | --- | --- |
| [Program — no program](screens/program/no-program__phone-390-light-en.png) | 3 | A fresh device's Program tab, with setup as the only action. |
| [Program](screens/program/overview__phone-390-light-en.png) | 7 | The current program and its days. |
| [Mini bar on Program, rest done](screens/program/minibar-rest-done__phone-390-light-en.png) | 3 | Just after the bell: the bar says Rest done with the set coming up, then returns to the session. |
| [Program — editor](screens/program/progression-editor__phone-390-light-en.png) | 3 | The installed Program editor as a page sheet (Plan 075 phase 2B): Cancel and Done in its bar over a pushed-back copy of the Program view, the program name, its days and current week, the day tabs, and the first day's exercises with one line per set. |
| [Program — editor alternates](screens/program/editor-alternates__phone-390-light-en.png) | 3 | The installed Program editor with an exercise's sheet scrolled to its in-session alternates: two chosen movements in order, each with reorder and remove controls, and Add alternate. |
| [Program — Suggest loads](screens/program/editor-suggest-loads__phone-390-light-en.png) | 3 | The installed Program editor's sheet for a dumbbell renegade row with Suggest loads switched on (an ink switch): the current rep target, the RIR on every set, the smallest load change, and the question of how the lifter does the exercise. |
| [Program — refused day rename](screens/program/editor-day-name-refused__phone-390-light-en.png) | 3 | The installed Program editor's rename sheet after a day was given a name another day already uses: the field keeps the typed name, is marked invalid, and the reason sits under it; the day keeps its own name. |
| [Program — Apply refused, problems listed](screens/program/editor-issues__phone-390-light-en.png) | 3 | The installed Program editor after Done is pressed with Suggest loads on but no RIR target: a modal names the exercise and what it needs, with Go to on its row and Keep editing below; nothing has opened behind it. |
| [Program — the field a refused Apply needs](screens/program/editor-issue-field__phone-390-light-en.png) | 3 | The exercise sheet after Go to in the refused-Apply modal: the empty RIR value is outlined and the reason sits under its row. |
| [Program — exercise picker](screens/program/exercise-picker__phone-390-light-en.png) | 3 | The picker sheet. |
| [Program — custom exercise](screens/program/custom-exercise__phone-390-light-en.png) | 3 | The custom movement sheet. |
| [Program — saving a custom exercise](screens/program/custom-exercise-saving__phone-390-light-en.png) | 3 | A new custom movement is saving; its actions stay unavailable until the durable write settles. |
| [Program — deleting a custom exercise](screens/program/custom-exercise-deleting__phone-390-light-en.png) | 3 | A custom movement is deleting; the action names deletion and all competing actions stay unavailable until the durable write settles. |
| [Program — archiving a custom exercise](screens/program/custom-exercise-archiving__phone-390-light-en.png) | 3 | A custom movement referenced by a performedMovementId-only history row is archiving; the action names archive and preserves its history identity. |
| [Program — recovering a custom exercise change](screens/program/custom-exercise-recovery__phone-390-light-en.png) | 3 | A partial archive stays visibly unresolved with recovery status, Retry recovery, and Reload actions. |
| [Program — share setup link](screens/program/share-setup__phone-390-light-en.png) | 7 | The setup-link share sheet. |
| [Program — share link ready](screens/program/share-ready__phone-390-light-en.png) | 7 | A valid setup link is ready for copy or system sharing. |
| [Program — share as file](screens/program/share-too-large__phone-390-light-en.png) | 7 | An edited generated program is too large for a setup link; the sheet offers sharing it as a program file. |
| [Program — share through the relay](screens/program/share-relay__phone-390-light-en.png) | 7 | Plan 086 slice 2: one tap on Create link shares the program; who it's from waits behind one collapsed row. |
| [Program — share, who it's from](screens/program/share-relay-who__phone-390-light-en.png) | 7 | The collapsed row opened: an optional name, registration and message, encrypted into the handoff. |
| [Program — relay link ready](screens/program/share-relay-ready__phone-390-light-en.png) | 7 | The encrypted relay link as a QR code, with the camera hint, its 7-day expiry and Copy and Share. |
| [Program — relay down, setup link](screens/program/share-relay-fallback__phone-390-light-en.png) | 3 | The relay is unavailable: the sheet falls back to the setup link, says what it loses, and offers Try again. |
| [Program — send your sessions row](screens/program/relay-send-row__phone-390-light-en.png) | 7 | The permanent row above Share setup link, with the count since the last send. |
| [Program — text export](screens/program/text-export__phone-390-light-en.png) | 3 | The plain-text program export sheet. |
| [Program — planned weekly volume](screens/program/volume-audit__phone-390-light-en.png) | 3 | See audit opens the read-only planned weekly volume sheet, its first muscle open. |
| [Program row actions](screens/program/editor-context-menu__phone-390-light-en.png) | 8 | An installed editor exercise lifted above Move, Day and Remove actions. |
| [Alternate row actions](screens/program/editor-alternate-context-menu__phone-390-light-en.png) | 3 | An alternate context menu above the still-open exercise editor sheet. |

### Settings

| Screen | Frames | What it shows |
| --- | --- | --- |
| [Settings](screens/settings/main__phone-390-light-en.png) | 3 | The settings list. |
| [Settings — Appearance](screens/settings/appearance__phone-390-light-en.png) | 3 | The appearance/theme row. |
| [Settings language menu](screens/settings/language-menu__phone-390-light-en.png) | 8 | Language opened as a native pull-down anchored to its row: English and Português, the current one checked. |
| [Settings effort logging menu](screens/settings/effort-menu__phone-390-light-en.png) | 8 | Effort logging opened as a native pull-down anchored to its row: Easy / Hard / Max, Reps left and RIR (a number), the current one checked. |
| [Settings — contextual guides](screens/settings/guides__phone-390-light-en.png) | 3 | The per-guide replay controls; replay changes presentation state only. |
| [Settings — replayed guide](screens/settings/guides-replay__phone-390-light-en.png) | 3 | A real contextual guide replayed from Settings: the privacy guide dialog, centred over the dimmed list. |
| [Settings — backup guide](screens/settings/backup-guide__phone-390-light-en.png) | 3 | The backup guide in the open backup group: the guide dialog centred over the dimmed Settings. |
| [Settings — install guide](screens/settings/install-guide__phone-390-light-en.png) | 3 | The install guide where Settings offers Install (iOS Safari): the guide dialog centred over the dimmed Settings. |
| [Settings — privacy and analytics](screens/settings/privacy__phone-390-light-en.png) | 3 | The privacy and analytics section. |
| [Privacy — temporary install transfer](screens/settings/privacy-disclosure__phone-390-light-en.png) | 7 | The cached ADR 0013 disclosure reached from Settings. |
| [Rest timer controls](screens/settings/rest-controls__phone-390-light-en.png) | 7 | Rest timer stepper and its typed field in the open Settings disclosure. |
| [Load change controls](screens/settings/load-controls__phone-390-light-en.png) | 7 | Smallest load change stepper and its typed field in the open progression controls. |

### Install

| Screen | Frames | What it shows |
| --- | --- | --- |
| [Install banner](screens/install/banner__phone-390-light-en.png) | 3 | The install prompt banner. |
| [iOS install sheet](screens/install/ios-sheet__phone-390-light-en.png) | 3 | The iOS add-to-home-screen instructions. |
| [Install transfer — informed action](screens/install/transfer-eligible__phone-390-light-en.png) | 7 | The pre-action transfer explanation and explicit consent. |
| [Install transfer — creating](screens/install/transfer-creating__phone-390-light-en.png) | 7 | Transfer creation in progress. |
| [Install transfer — ready to install](screens/install/transfer-ready__phone-390-light-en.png) | 7 | Successful creation followed by Safari installation instructions. |
| [Install transfer — retryable creation failure](screens/install/transfer-retryable__phone-390-light-en.png) | 7 | A definitive pre-create failure with retry and install-without-transfer actions. |
| [Install transfer — claiming](screens/install/transfer-claiming__phone-390-light-en.png) | 7 | The installed app is claiming its one-time transfer. |
| [Install transfer — importing](screens/install/transfer-importing__phone-390-light-en.png) | 7 | The installed app is atomically importing the clone. |
| [Install transfer — complete](screens/install/transfer-success__phone-390-light-en.png) | 7 | Verified local import and remote deletion are complete. |
| [Install transfer — cleanup retry](screens/install/transfer-cleanup__phone-390-light-en.png) | 7 | Local import succeeded while verified remote deletion still needs retry. |
| [Install transfer — unavailable](screens/install/transfer-terminal__phone-390-light-en.png) | 7 | The transfer is definitively unavailable and the installed app can continue safely. |
| [Install transfer — destination protected](screens/install/transfer-destination__phone-390-light-en.png) | 7 | Existing installed-app data prevents replacement by a transfer. |
| [Install transfer — interrupted import](screens/install/transfer-interrupted__phone-390-light-en.png) | 7 | A recoverable installed import failure offers an explicit retry. |
| [Install transfer — unknown outcome](screens/install/transfer-unknown__phone-390-light-en.png) | 7 | An indeterminate source outcome remains frozen until explicit divergence confirmation. |
| [Install transfer — claimed then expired](screens/install/transfer-claimed-expired__phone-390-light-en.png) | 7 | Claimed-expired recovery remains frozen until explicit divergence confirmation. |

### Exercise catalog recovery

| Screen | Frames | What it shows |
| --- | --- | --- |
| [Exercise catalog unavailable](screens/catalog-recovery/unavailable__phone-390-light-en.png) | 3 | The required offline exercise catalog fails to load. Saved data remains in place and a blocking retry dialog explains what happened. |
| [Exercise catalog retry failed](screens/catalog-recovery/retry-failed__phone-390-light-en.png) | 3 | The lifter retries while the catalog remains unavailable; the dialog reports the failed retry and keeps the retry action available. |

### Program Lab — isolated standalone artifact

| Screen | Frames | What it shows |
| --- | --- | --- |
| [Program Lab scenario editor](screens/programlab/editor__phone-390-light-en.png) | 4 | Separate packaged artifact origin, verified catalog, current four-day fixture and two-set low-RIR policy. Stable scenario editor subject. |
| [Program Lab candidate prescriptions](screens/programlab/comparison__phone-390-light-en.png) | 4 | Actual dedicated worker runs bundled default and low-RIR candidate; frame the resulting candidate prescriptions on the isolated artifact origin. |
