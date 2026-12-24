# Interaction audit — Motion, @dnd-kit, and native `<dialog>`

This is the record of one pass over Taurifer's whole interaction surface, and of
what each interaction was decided to be. It sits on top of the motion discipline
pass (PR #231), which narrowed motion in the high-frequency training loop; that
work is the baseline here, not something to be revisited.

> **Partly superseded.** `interaction-runtime-audit-apple-followup.md` records a
> later pass that changed three of the decisions below: the focus deck's drag and
> its carry to the next card are now driven by the Motion layer with momentum
> projection and retargeting rather than left to app.js and CSS, and the sheet
> re-grab listed under Known residuals is implemented. Read that note alongside
> the rows marked here, which describe the state before it.

Plan 055 replaces listener takeover with an explicit, idempotent controller
mounted by application boot. The controller owns its listeners and disposal;
Focus navigation calls its handle. Disposing cancels queued navigation, and
pointer cancellation never commits a swipe. The fallback has the same lifetime
when Motion or the whole layer is unavailable. Gesture physics and vendored
exports are unchanged. `test/focus-geometry.mjs` exercises all three runtime
configurations with and without reduced motion.

Three questions were asked of every interaction, in this order:

1. **Does it deserve motion at all?** Emil Kowalski's `emil-design-eng`
   checklist decides this: the more often a lifter triggers something, the less
   motion it may carry. Hundreds of times a session is instant; once per
   workout can be moderate; a rare milestone may have character.
2. **If it moves, is the current implementation the right one?** CSS keeps
   everything simple and frequent. A runtime earns its place only where the
   interaction has physics or state a stylesheet cannot express: a velocity
   handed over at release, a height nobody can know until it is measured, an
   animation that must retarget rather than restart, a gesture that has to be
   interruptible.
3. **If a library is the right answer, which one?** Motion for animation and
   gesture physics; @dnd-kit for drag and drop; the platform's own `<dialog>`
   for a modal, in preference to either.

The decision column reads:

- **Motion** — moved to the vendored Motion runtime via `motion-layer.js`.
- **@dnd-kit** — moved to the vendored @dnd-kit/dom runtime.
- **Native `<dialog>`** — moved from a hand-rolled `div[role="dialog"]`.
- **CSS retained** — deliberately left in the stylesheet.
- **Unchanged** — left exactly as it was, including its JavaScript.

---

## Runtimes added, and why each is there

| Runtime | Version | Bundle | What only it can do |
| --- | --- | --- | --- |
| Motion | 13.2.0 | `vendor/motion/motion.js`, 65KB min / 23KB gz | Springs that carry a gesture's release velocity, retarget mid-flight, and animate a measured height |
| @dnd-kit/dom | 0.5.0 | `vendor/dnd-kit/dnd-kit.js`, 107KB min / 36KB gz | Drag collision detection, a keyboard drag, live-region announcements, auto-scroll |

Both are bundled offline by `tools/build-vendor-runtimes.mjs` from
`tools/vendor-runtimes/`, tree-shaken to the exports actually used, committed,
pinned by version and content hash, and precached by the service worker. The
browser resolves no package and reaches no CDN, so the app behaves identically
offline. `--check` re-hashes the committed bundles with no network and no
`node_modules`, which is what CI runs.

Both are optional by construction. Without Motion every caller keeps its
stylesheet path; without @dnd-kit the editor still mounts and every reorder
stays reachable through the Move controls.

---

## The training loop — where restraint matters most

| Interaction | Current implementation | Decision | Technique | Reason |
| --- | --- | --- | --- | --- |
| Saving a set (the Focus ledger row, `.ledgerline.is-fresh`) | `styles.css` keyframe `setland-row`, 160ms, a 4px rise while fading in, written into the markup of the one render that logs the set | **CSS retained** | — | Dozens of times a session. PR #231 cut this to one short acknowledgement on purpose; a runtime here would add payload and main-thread work to an interaction that must feel instant. The shelf's first version played it over 340ms from 10px; R3e brought it back inside the budget (see [Focus after the input well](#focus-after-the-input-well)) |
| Set counter increment | CSS keyframe, 140ms | **CSS retained** | — | Same frequency, same argument |
| Arming the next set (cue + current-set well) | — | **Removed** (R3e) | — | The input well it armed is gone. The next set's cue and shelf are drawn at rest in the render that logs the set, and the only beat on a save is the ledger row above, so nothing follows every save that the lifter has to wait on |
| Completing an exercise (`focus-done__mark`) | — | **Removed** (R3e) | — | The 280ms mark beat belonged to the input well and went with it; the shelf's completion state is drawn at rest |
| Effort/RIR explainer popover | CSS keyframes with a trigger-anchored origin: `revealIn` (200ms `cubic-bezier(.2,.7,.2,1)`), 6px and 0.94 to rest, no overshoot or blur (2026-11-01) | **CSS retained** | — | Frequent, small, and already correct: it emerges from the value rather than growing from nothing. A tap gives a spring no momentum to spend, so it does not overshoot |
| Effort value swap (`is-bump`) | CSS keyframe, 150ms `cubic-bezier(.2,.7,.2,1)`: 4px down into place with a fade, no growth (the `restRoll` beat, 2026-11-01) | **CSS retained** | — | High frequency; a keyframe restarting is acceptable because the value it decorates has already changed |
| Rest-timer depletion (the tab's ring, the light along the shelf's contour, the sheet's dial) | 250ms interval writing a CSS-transitioned arc | **Hand-rolled `requestAnimationFrame`** (rest timer redesign, owner 2026-10-23) | — | The owner asked for continuous depletion with a glow at its head. The frame loop writes dash lengths per frame and runs only while a rest has time left, the clock runs and the page is visible; the 250ms tick still owns the clock, its words and the bell. See [Rest tab and sheet](#rest-tab-and-sheet) |
| Save-workout button stamp | CSS keyframe, once per session | **CSS retained** | — | Once per session, no gesture, no state to interrupt |

## Gestures — where physics is the whole point

| Interaction | Current implementation | Decision | Technique | Reason |
| --- | --- | --- | --- | --- |
| Bottom-sheet swipe: following the thumb | Inline transform per pointer event | **Motion** | Motion value painted per change | Position has to live somewhere a spring can pick it up from. The axis lock, scroller yield, flick threshold and "a swipe closes exactly what a tap closes" rule are untouched |
| Bottom-sheet swipe: release | Fixed 260ms CSS transition back to rest | **Motion** | `gestureSettle` spring seeded with the measured velocity | A sheet nudged 20px and one hurled halfway down used to arrive at the same speed. Measured, a sheet released at 900px/s now travels ~7px further before it is caught |
| Bottom-sheet swipe: committed dismiss | The sheet's CSS close, from wherever the thumb left it | **Motion** | `gestureExit` spring, critically damped | The thumb's velocity carries the sheet all the way offscreen **before** its existing Escape-equivalent close; a second grab can reverse the exit. The completed gesture skips the modal's redundant delay-hide and releases the inline transform/scrim with no visual jump. |
| Bottom-sheet swipe: cancelled by the browser | Same path as a release | **Motion** | `gestureSettle` spring, seeded at rest | `pointercancel` means a native pan claimed the pointer, not that the lifter let go. Running the release arithmetic anyway projected a stale velocity into a commitment, so a 40px push could dismiss a sheet nobody released. The gesture is abandoned and the sheet returns to rest; the focus deck does the same |
| Bottom-sheet open/close by tap, scrim or Escape | CSS transition on `.is-open` | **CSS retained** | — | No gesture, no velocity, nothing to interrupt. The transition is already interruptible |
| Focus deck: following the thumb | Inline transform on the track, with edge damping | **Unchanged** | — | Direct manipulation; the damping at the ends is a product decision the library has no opinion about |
| Focus deck: abandoned swipe | 210ms CSS transition plus a matching `setTimeout` | **Motion** | `gestureSettle` spring from the released offset | The distance is whatever the thumb chose and the speed whatever it had. That is a catch, and a catch is a spring |
| Focus deck: carrying to the next card | 210ms CSS transition, `setTimeout` completion | **CSS retained** | — | Tried as a spring and taken back out. The card is delivered to a fixed slot with the deck locked, so there is nothing to interrupt, and the spring's tail pushed the index change — which waits on the animation — from 210ms past 300ms. Motion cost responsiveness and bought nothing |
| Focus deck: chevrons and arrow keys | The same 210ms slide | **Unchanged** | — | Keyboard-initiated, so the checklist argues for less motion, not more; the slide is what makes the deck legible and it is already short |
| Load and reps wheel picker (Focus shelf, ADR 0023 choice 8) | Was a native `scroll-snap` column read 120ms after scrolling stopped. Now `RepForgeMotion.mountWheel` drives it with Pointer Events and each frame recomputes the nearby rows' `translateY`, `rotateX`, scale and opacity from one position; `app.js` reports the centred value (the spinbutton's aria) and commits it once the wheel is still | **Hand-rolled in the layer** | Vocabulary springs integrated in closed form on `requestAnimationFrame` (no Motion runtime needed): `projectMomentum` to the nearest row; a ratchet (notch depth 0.16, faded out by 0.6px/ms of finger speed); the release coasts critically damped at a frequency matched to the release, so the motion is the projection's own decay, and a flick (≥0.25px/ms) is caught for its last half row on `gestureSettle`; every other settle (slow release, tap, key, mouse wheel) runs on `layoutShift`; the layer's `rubberband` past either end | The owner found native momentum glitchy and flicks unpredictable (2026-10-23). The wheel needs the finger's velocity, an interruptible coast and a value that commits only once it is still. Keys step one value and announce only where they land; reduced motion drops momentum, springs and tilt (a release steps to the nearest value), keeping scale and fade as static hierarchy. Without the layer `app.js` places the rows statically and keys and the keyboard button still set the value. Proved by `test/native-feel.mjs` (`wheelPhysics`) with dispatched touch pointer events; feel on an iPhone is the owner's device check |

## Program editor — reordering

| Interaction | Current implementation | Decision | Technique | Reason |
| --- | --- | --- | --- | --- |
| Dragging an exercise | Hand-rolled: pickup timer, pointer capture, `elementFromPoint` per move, hand-computed drop index | **@dnd-kit** | `Sortable` per row, `Droppable` per day | It was a drag-and-drop library written by hand, and the parts it lacked were the expensive ones |
| Reordering by keyboard | Not possible — only the explicit Move controls | **@dnd-kit** | `KeyboardSensor`, Space/arrows/Escape | A real keyboard drag, which no amount of animation work would have produced |
| Announcing a drag to a screen reader | Nothing was announced | **@dnd-kit** | `Accessibility` plugin with Taurifer's own EN/PT copy | The library's English defaults would have been the only untranslated copy in the app |
| Scrolling a long day list while dragging | Not possible | **@dnd-kit** | `AutoScroller` from the default preset | — |
| Pickup delay (drag vs. tap) | 90ms timer | **@dnd-kit** | `PointerActivationConstraints.Delay` for touch; none for a mouse on the handle | The 90ms is preserved for a thumb. A mouse on a dedicated handle drags immediately: a delay with a movement tolerance would have cancelled exactly the fast, deliberate drags a mouse is good at |
| Opening a collapsed day by holding over it | 450ms timer on `dragover` | **Unchanged** | — | The library reports what is under the pointer; the timing is a product decision and stays the editor's |
| The lift and drop animation | CSS `is-dragging` plus a FLIP keyframe | **@dnd-kit** | `Feedback` drop animation, 200ms | `feedback: "move"` looked closer to the old drag, but it removes the row from the layout the collision detection measures against and no drop target is ever found. The stylesheet gives the carried copy and the gap it left the same language the old drag had |
| Move up / Move down / Move to another day | Buttons calling `moveExercise` | **Motion** | `layoutShift` spring FLIP | No gesture, so nothing animates the jump. A CSS keyframe restarts from zero, so nudging a row up three times flickered on the second and third taps; a spring retargets from where the row currently is |
| Undo after a move | Status line with an inline Undo | **Unchanged** (bug fixed) | — | The control was only live if something else happened to redraw the editor; it is now bound at the moment it is offered |

## Session details — reordering (UI kit, owner 2026-10-24)

The session map in Session details reorders the open session as the editor does, and its ↑ ↓ buttons are gone.

| Interaction | Owner | Technique | Reduced-motion path | Notes |
| --- | --- | --- | --- | --- |
| Dragging a row by its grip | `app.js` (`mountSessionSorting`, `moveSessionExercise`) | **@dnd-kit**, as the editor: one `Sortable` per row with the 44px grip as its handle, the 90ms touch pickup with a 10px slop and none for a mouse on the grip, the `Feedback` drop animation (200ms) and the `Accessibility` plugin with Taurifer's EN/PT copy | No drop glide: the row follows the pointer and lands at once | The grip carries `data-sheet-hold`, so the sheet's swipe-to-dismiss does not follow a drag that starts on it. The drop is one `reorderExercises` dispatch; the draft, not the DOM, decides the order the redraw shows. Without the runtime the grip does not drag and the row menu carries the reorder |
| Reordering by keyboard | same | @dnd-kit's keyboard drag on the grip (Space, arrows, Space or Escape), and the row's menu button (Move up, Move down) | Same | Focus returns to the moved exercise's menu (or grip) by identity, and the new position is announced |
| Long-press on a row | `motion-layer.js` (`rowcontext`, 450ms, 10px slop) and `app.js` (`sessionRowContext`) | The shared row context menu (`openRowContextMenu`) with Move up and Move down, their `chev-up` and `chev-down` icons | The menu's own reduced-motion path | The same menu Today's rows use; a long-press never also opens the exercise |


## Onboarding B's review editor (Plan 070)

Generate's result screen is the program editor ADR 0020 chose. It adds no
runtime and no vocabulary: everything below reuses an owner already in this
audit.

| Interaction | Current implementation | Decision | Technique | Reason |
| --- | --- | --- | --- | --- |
| The exercise, day-menu and rename sheet (`#reviewSheet`) | The shared sheet path: `.is-open` transition, gesture controller | **Unchanged** (reused) | Sheet swipe as above | One more of the bottom sheets, so it opens, closes and follows the thumb exactly as they do |
| A row moving after Move up/down, a move to another day, a removal, an add, an undo | `animateExerciseReorder` from the measured rects before the edit | **Motion** | `layoutShift` spring FLIP | The same reason as the program editor's Move buttons: no gesture, and a second tap must retarget from where the row is |
| The day tabs' selection | The selected tab's own boundary, as every `.tabrow` | **None** | — | The prototype's travelling orange underline is not used: a selected tab carries `--boundary-selected-quiet`, never orange, and the rendered-role audit measures it on the tab itself |
| Switching days by tab or a horizontal swipe on the day | The panel is replaced at once | **None** | — | N3: tab panels switch without a slide. The swipe only chooses the tab |
| Dragging an exercise by its handle in reorder mode | Pointer capture on the handle; the row follows the pointer and the rows it passes step aside by one row height; the drop is one reorder edit | **Hand-rolled** | Inline transforms while dragging, then the `layoutShift` FLIP of the repaint | @dnd-kit is not loaded for Onboarding B's review editor (it stays limited to `program-editor.js` and `app.js`'s `mountSessionSorting`). This list is one day, never collapsed, with the arrows beside every row as the keyboard and screen-reader path, so collision detection, auto-scroll and the keyboard sensor buy nothing here |
| The notice with Undo after a removal, swap, move or add | `.review-toast`, the app toast's `toastin` keyframe | **CSS retained** | — | The app's toast with one action; the same entrance, `animation: none` under reduced motion |

## Onboarding B's question screens (Plan 072)

B's one-question screens add no runtime and no vocabulary.

| Interaction | Current implementation | Decision | Technique | Reason |
| --- | --- | --- | --- | --- |
| Continue and Back through B's hub, questions and result | The incoming page pushes in with `RepForgeMotion.animatePush` on `navPush`; Back carries the outgoing page off with the same spring. The outgoing copy stays visible beneath or above the live page as required, and is inert and `aria-hidden` until the run ends | `app.js` (`entrySetState`, the B page snapshot and edge registration); `motion-layer.js` (`animatePush`, `registerEdgeSwipeBack`); `motion-polish.css` (page layers and `#onboarding.entry-edge-swipe-active`) | Reduced motion and a missing Motion layer change the state at rest with no transform or gesture classes. In standalone B, the shell uses `touch-action: pan-y pinch-zoom` before pointerdown so the left-edge hit in its padding can be tracked; the nested weight ruler remains horizontally scrollable. The edge swipe reveals the prior B page and commits through the visible Back control | `test/generate-program-browser.mjs` (`onboardingBNavigation`): production Continue/Back pushes, live-ID and accessibility isolation, settling, CDP edge touch, weight-ruler touch scroll, reduced motion and no-Motion fallback |
| The birth-date and height wheels | Native `scroll-snap-type: y mandatory`; the settled row is read 90ms after scrolling stops | **None** | — | A wheel is a list the lifter scrolls. Native snapping already has the platform's momentum, and keys set it at once |
| The weight ruler | Native horizontal scroll; the value follows the scroll and settles 110ms after it stops | **None** | — | Same reason as the wheels; the needle is static |
| The deload switch | The shared `.toggle` transition | **Unchanged** (reused) | — | The Settings switch |
| Choice cards, segmented priorities and unit toggles | `.radio-card` and a flat segmented control | **None** | — | O2: a quiet ring, no growth |

The pickers never animate, so reduced motion changes nothing here.

## Onboarding B's building step (Plan 072 S3)

The building step is a bounded checklist around the real generation request. It
does not make the compiler appear to be working: the result opens only after
both the checklist (or Skip) and the worker or main-thread request have
settled.

| Interaction | Current implementation | Decision | Technique | Reason |
| --- | --- | --- | --- | --- |
| Four checklist lines and the progress rule | `app.js` (`mountEntryBuilding`); each line settles 260ms after it starts, and the retained `.entry-building` styles draw the rule | **CSS retained** | Timed line states and the existing bar; Skip completes the same checklist | The prototype gives the lifter a short, legible account of what the generator is doing without delaying a faster result beyond the checklist |
| The worker is still running after the checklist or Skip | `#entryBuildingWait.motion-hairline.is-pending` in `app.js`; the shared pseudo-element in `motion-polish.css` | **CSS retained** | The shared 1px hairline repeats only while the request remains unsettled; its status label is exposed under reduced motion | The two clocks meet at the result. Skip ends the checklist, never the request; Motion is optional and does not own this wait |
| Reduced motion or no Worker | `beatsOn()` finishes all four lines at rest; the program engine runs the same request on the main thread when Worker is unavailable | **None** | No checklist sweep; the pending label replaces the hairline when generation outlasts the checklist | The information and settlement gate stay the same without motion or a worker |
| An equipment request has no eligible movement, or another request conflicts | `renderBConflict()` shows the conflict at the result step; its one action returns to the answer that caused it | **None** | No loading state for a conflict already known by the compiler | The lifter sees the reason and “Nothing was saved”; Back to equipment retains the adjustment, and no program is activated |

`test/generate-program-browser.mjs` holds a real worker message to measure the
checklist/request join, Skip, Back plus changed answers, stale reply rejection,
reduced motion and the main-thread fallback. The same production journey proves
an equipment conflict returns in under a second and survives reload. The three
catalog states (`building`, `building-pending`, and `result-equipment-conflict`)
exercise the live role checker in English and Portuguese, light and dark.

## Panels, lists and dialogs

| Interaction | Current implementation | Decision | Technique | Reason |
| --- | --- | --- | --- | --- |
| Settings disclosures (rest, RIR mode, progression, notifications, backup, import) | `display:none` ↔ `display:block` | **Motion** | Measured height, 200ms in / 150ms out | The one place in the app where the target value cannot be known until the interaction happens. Rare enough to afford animating a layout property, and toggling twice quickly now reverses from the current height |
| Block review panel | `div[role="dialog"]`, class-toggled | **Native `<dialog>`** | `showModal()`, `::backdrop` | The platform gives the top layer, the focus trap, inertness and Escape; the app's own focus lifecycle is kept on top of it, exactly as the two dialogs that were already native |
| Restore-backup chooser | `div[role="dialog"]`, class-toggled | **Native `<dialog>`** | Same | Same |
| End-training-block confirm | `div[role="dialog"]`, class-toggled | **Native `<dialog>`** | Same | Same |
| Contextual guides (the eight first-use tips) | Inline `aside.guide-cue` in the flow beside its control, with a × | **Native `<dialog>`** (owner decision, 2026-10-17; presentation chosen by the 2026-10-21 comparison, [guide-presentation-comparison.md](guide-presentation-comparison.md)) | `showModal()` through `openModal`, the entry dialog's own panel centred over the whole `--scrim`, one "Got it" | A tip read once does not need to sit in the training surface's flow, where on Focus it took the shelf's room. One modal presentation for all eight tips. A cut-out around the explained control was built and compared; the centred dialog scored higher and needs no placement, listeners or fallback. No motion beyond the platform's own `showModal()` |
| The scrim behind those three | none — they were the only modals that did not dim the page | **Native `<dialog>`** | `::backdrop` on the shared `--scrim` token | A div has no backdrop to draw, which is the only reason these three were the exception. Moving to the element that has one made the app's modals agree; the sheets, the storage-recovery dialog and the leave-editor dialog were all already drawing it |
| The nine bottom sheets | `div[role="dialog"]` + a separate scrim element | **Unchanged** | — | Not an appropriate substitute: the top layer would break the sheet/scrim pair, the `--kb` and `--vvh` sizing that keeps a sheet above the software keyboard, and the swipe gesture that dismisses it |
| Session summary | `div[role="dialog"]`, full-bleed | **Unchanged** | — | The dialog keeps its element, focus and `delayHide` `transitionend` contract. It no longer plays a staged `is-played` choreography: every block is present and opaque on the first frame (Direction D spec section 8, 2026-10-01 owner decision on #295). The one thing that moves is the totals' count ramp, restored by the owner's motion amendment M2 (next rows) |
| First-run gate | `div[role="dialog"]`, full-screen | **Unchanged** (the gate); the page inside it adds the motion recorded in [The landing's playing proof](#the-landings-playing-proof) | — | A boot gate rather than a dialog over content; its class semantics are what the install-mode matrix is written against |
| Tour | `div[role="dialog"]` overlay | **Unchanged** | — | A coach mark pinned over live UI, with PR #231's interruptible enter/exit. The top layer would sever it from the page it is pointing at |
| Install banner | `div[role="dialog"]` | **Unchanged** | — | Not modal at all. Its `role` is arguably wrong, but changing what it announces is a separate decision from this one |
| Glossary popover | Class toggle with an outside-click listener | **Unchanged** | — | Anchored to the term that opened it and non-modal; `showModal` would be the wrong element and a scrim the wrong behaviour |
| Session summary number ramp | Hand-rolled `requestAnimationFrame` with an easing and a background-tab fallback | **Restored** (was removed on 2026-10-01, then kept by the owner's motion amendment M2, #295 comment 5941747309) | — | The stat row's totals count up over **600 ms** with a cubic ease-out, started as the summary opens, and land on exactly the figure the markup already carries. It rewrites the figure's text only: no overshoot, no odometer digits, no transform, no change of the other blocks. The reduced-motion decision comes from `RepForgeMotion.reducedMotion()`: under it, or in a hidden tab, the final figures are printed and never repainted, and a 1 s timer lands the final figures if rAF is throttled. Closing or re-rendering the summary cancels a running ramp. `test/session-summary.mjs` records every paint and proves the figures count up, never exceed or step back from the final value, take about 600 ms, land and stay stable; with `prefers-reduced-motion: reduce` the first read is the final figures and nothing lower is ever painted. `test/vendor-runtimes.mjs` pins the 600 ms duration, the ease-out and clamp, the reduced-motion path and the text-only rewrite |
| Session summary block stagger | CSS `animation-delay: calc(var(--i) * 55ms)` | **Removed** | — | Unchanged by M2, which keeps only the count ramp: the blocks do not settle in behind a strike. `.sumsheet.is-played`, the `--i` index, the `sum-settle` keyframes and the dead crest strike rules are deleted; `test/vendor-runtimes.mjs` asserts none remain in CSS or the app, and `test/session-summary.mjs` asserts every block is fully opaque from the first frame and no CSS animation runs on the summary |
| History list, exercise picker, library list | Re-rendered wholesale | **Unchanged** | — | These re-render on a navigation or a search keystroke. Animating a filtered list either lags the typing or animates the wrong rows; no spatial continuity is lost because the whole surface changed |
| Focus-mode ledger fold | Full re-render of the workout | **Unchanged** | — | A candidate for a FLIP, but it sits inside the training loop and would put a layout animation on the path of a mid-session tap. Left for evidence that it is wanted |
| View navigation | CSS keyframe, 140ms | **CSS retained** | — | The highest-frequency transition in the app, already shortened by PR #231 |
| Toasts, tour, install banner transitions | CSS transitions with `@starting-style` | **CSS retained** | — | PR #231 converted these from one-way keyframes to interruptible transitions. That is exactly the right implementation; Motion would only add weight |
| Button, dock and toggle press feedback | CSS transitions, 100–240ms, on `:active` | **One delegated press module** (ADR 0023, Plan 075 phase 1) | `motion-layer.js` sets `.is-pressed`; the stylesheets draw it | Hundreds of times a session, so the drawing stays CSS. `:active` can't show a press at touch-down or take it back on slide-off, so the module owns the state: pressed at touch-down with no transition in, after 60ms for a touch in a scroller (a scroll that starts on a row never flashes it; `.is-press-pending` marks the wait), cleared beyond 10px off the control and restored on sliding back, cleared on release, cancel and scroll; Space and Enter press too. A primary takes `--control-primary-pressed-bg` and a 0.97 scale. `.btn` and the dock's buttons return on `pressRelease`. Under reduced motion a primary keeps its tone and drops the scale. Form fields keep `:active`. Proved by `test/native-feel.mjs` |

---

## The landing's playing proof

The owner chose the landing-anim prototype's direction A on 2026-10-29: the scroll
walkthrough (a pinned phone, a lens and a seven-detent rail driven by the scroll
position) is replaced by a phone that plays one set of the bench press session by
itself, in four chapters of four seconds, with no scroll-jacking. It adds no runtime:
the vendored Motion bundle is not involved.

| What moves | How | Duration |
| --- | --- | --- |
| The camera: the whole phone, then the cue, then the screen's foot, then back out to the whole phone (polish brief, 2026-10-30) | one `transform` (translate and scale) on the rig, the phone drawn at its screen's own size; `landingCameraAt`/`landingCameraFrame` ease between regions, the size by its logarithm | 0.6s moves from 0.45s, 2.7s and 17.35s |
| The cue is already there; its evidence line arrives as the camera settles on it | `opacity` from the timeline | 0.6s from 1.3s |
| The finger taps Reps (the selected outline slides to it) and taps it again; Focus's wheel sheet rises, the finger drags the drum one rep on and it settles past and back; Done closes it with the turned count in the field | the stage kit's touch (`landingTouchAt`: a disc that arrives, presses in to 0.9 and leaves a release ring), the outline and the sheet translate; each wheel row is placed, tilted, shrunk and faded as `RepForgeMotion.mountWheel` paints it; the field's two counts cross-fade | 3.3–5.9s |
| The finger presses Log set; the row checks; the open-row ring moves to set 2; the shelf takes set 2 (the outline back on Load, the target count back in Reps) | `transform` and `opacity` (the ring is Focus's own `.ledgerline__ring`, translated by the row step) | about 0.6s from 6.95s |
| The rest tab rises out of the shelf; its light draws out from the tab, then retreats into it as the rest runs, the shelf's edge carrying the first 70% and the tab's outline the last 30% | the tab and its raised part translate; each half of the light is a static blurred path in a window that slides (`transform` on the window, the inverse on the path) with a feathered leading edge | rise 0.75s; the rest is compressed into 10.0–12.6s |
| "Rest done", one soft flick out along the edge, settling to a faint rim | the same windows and their `opacity` | 0.6s |
| The next-session sheet rises over the session it came from | `transform` and `opacity` | 0.55s from 14.05s |
| The loop closes: every part that changed runs home (the sheet sinks, the tab drops, the checks and the light fade) while the camera pulls out, so the loop's last frame is its first, never an empty screen | the same `transform` and `opacity` | 0.5s from 17.35s |
| The chapter's progress line | `transform` (`scaleX`, `scaleY` from 900px) from `--chapter-progress` | the chapter's length: 6s, then 4s each |

Every frame is a pure function of the timeline (`paintLandingDemo`), so a chapter
can be jumped to; a frame writes `transform` and `opacity` only, and the rest tab's
words only when its clock ticks over a second (`test/motion-integration.mjs` records
every style the phone writes while it plays). The screen is Focus's own markup and
classes under the app's light tokens (`.theme-light`, whatever the page's appearance),
and its contour is Focus's own `restContourPaths`.

The clock is the demo's own: seconds summed from the frames' `requestAnimationFrame`
timestamps, each step clamped to 0–50ms and the first frame after a start counted as 0,
folded into the 18s loop. It never reads `performance.now()` or any other clock, so it
cannot run backwards, and the chapters and the screen are painted from the same instant.
A value that is not a finite number never reaches a style (`test/landing-variants.mjs`
samples the whole loop for NaN, `undefined` and Infinity, and checks the chips, the frame
and its state at every chapter's edge, by the clock, by a tap and across the wrap).

One `requestAnimationFrame` loop runs only while the phone is at least a quarter on
screen (an `IntersectionObserver` rooted on `#firstRun`), the page is visible and
motion is welcome; a `ResizeObserver` on the camera's frame lays the shots out again
for its size. A zoomed shot frames 378px of the screen, fewer in a narrower frame (down
to 366px), so at 390 the screen's body text renders at 13px or more
(`test/landing-variants.mjs` reads every zoomed frame). The Build control steps aside for
any `data-landing-stage` (this stage, chips and captions included, and the feature
panel): one `IntersectionObserver` whose root box is the control's band at the foot of
the screen, rebuilt on a resize. With the dock's three observers and the status-bar
band's one, all of it lives in the
one controller that `openFirstRun` mounts and `suspendFirstRun`/`closeFirstRun`
dispose; `window.__repforgeLandingProof()` reports what it holds and
`test/landing-variants.mjs` proves it is nothing once the gate is closed, that it
pauses off screen and when the page is hidden, and that the phone and its chapter
chips fit a 390 x 844 or 375 x 667 viewport above the Build control.

Reduced motion is an alternate state, not a slower one. The controller reads the
single decision in `motion-layer.js` (`RepForgeMotion.reducedMotion`, with the media
query as the fallback) at mount and again when the preference changes, and under
reduced motion no clock runs: each chapter is a still (5s, 9.2s, 13.6s and 16.6s of the
timeline, each a zoomed shot; the first holds the wheel turned, before Done), and the
chapters switch it. The chapter captions say everything the
phone shows; nothing depends on the motion to say it.


Plan 083 PR 1 extends this same player to 24 seconds, with chapters at 0, 6,
10, 14 and 20 seconds. Smith machine bench press replaces the free-barbell
example so its last working set can take a test set. Between rest and the next
session, the invitation, prefilled guess sheet, failure cue and result appear
in order. Each uses the Focus classes and strings, with 200ms opacity and 12px
translate transitions; no runtime is added. Reduced motion holds the result
at 19 seconds. The next-session sheet starts at 20.05s, closes at 22.9s, and
the reset and camera pull-back start at 23.4s and 23.6s. The inert phone
keeps its authored text scale, as the adjacent captured image does; chapter
controls and captions outside it follow the visitor's text size. The fourth
caption also exposes the computed guess, performed reps, comparison and remaining
checks through the existing maxset strings, using the same result as the phone.
The chapter controls reflow to two columns on narrow screens and one at large
text, using font-relative container queries. The shared caption row stays below
all controls and reserves its longest caption's height; no motion is added.

## The landing's feature tabs

The owner replaced the outcomes section ("Your next target follows what you did", its
three example rows and the strength-trend image) with five feature tabs on 2026-10-30,
from the landing-features prototype: each tab plays a short scene on the app's own
screens in a soft tinted panel. It adds no runtime: the vendored Motion bundle is not
involved.

| What moves | How | Duration |
| --- | --- | --- |
| Progress: the strength trend draws in, its points land, a record lands with its PR tag and figures, the week's hard sets by muscle rise in a sheet and fill | the line sits in a window that slides (`transform` on the window, the inverse on the line); points, tag and sheet `transform` and `opacity`; bars `scaleX` | 6.8s |
| The program editor: a tap opens an exercise's actions, Replace exercise raises the picker, a search is typed, a result is tapped, the card cross-fades to the new exercise | `transform` and `opacity`; the typed query is text written from the scene's time | 6.4s |
| The Library: a search for "press" is typed, results land with their illustrations, the equipment chips slide to Dumbbell, which selects and narrows the list | `transform` and `opacity`; the chip's selected face is a second chip cross-faded | 6.6s |
| A setup link: the share sheet rises, the link replaces "Preparing link…", Copy link is tapped and its toast drops; then a pasted message's lines slide into the import review's rows with their matches | `transform` and `opacity` | 8s |
| The gym floor: the app grows out of its Home Screen icon, airplane mode comes on, the rest timer counts in the mini bar while History scrolls, then large text | `transform` and `opacity`; the clock is text written from the scene's time, whole seconds | 7.6s |
| The playing tab's progress line; the panel's tint and the screen window between tabs | `transform` (`scaleX`, `scaleY` from 900px) from `--feature-progress`; the tint's and window's `opacity` and `transform` through a CSS transition | the scene's length; 0.3–0.6s |

Every frame is a pure function of its scene's time (`paintLandingFeature`), so a tab can
be jumped to. The clock is the tabs' own: seconds summed from the frames'
`requestAnimationFrame` timestamps, each step clamped to 0–50ms; a frame that brings no
finite timestamp counts as one 60 Hz frame. It never reads `performance.now()` for time.
`test/landing-features.mjs` samples every scene every 0.2s in both languages for NaN,
`undefined`, `null`, Infinity and unfilled placeholders, and runs the tabs with a
platform that hands frames no timestamp and `performance.now()` that returns NaN.

The loop runs only while the panel is at least a quarter on screen (an
`IntersectionObserver` rooted on `#firstRun`), the page is visible and motion is welcome;
a `ResizeObserver` scales each 390-wide screen into its window, whose size the panel's
fixed height bounds, so nothing on the page moves. It lives in the landing controller
beside the proof and is disposed with it. A tab tap reports nothing (the telemetry list
is frozen). Under reduced motion no clock runs: each tab is a still at its scene's end
state, and the tabs switch it.

## The motion vocabulary

Ten named settings in `motion-layer.js`, and nothing else. A spring literal at a
call site is how a codebase ends up with four slightly different settles nobody
chose, so the runtime contract test fails if one appears.

| Name | Setting | Where |
| --- | --- | --- |
| `gestureSettle` | spring, k=600, c=40, ζ≈0.82 | A surface the thumb released, returning to rest; the wheel's notch catching a flick |
| `gestureExit` | spring, k=700, c=53, ζ≈1.0 | A surface leaving because the gesture asked it to |
| `layoutShift` | spring, k=600, c=48, ζ≈0.98 | Rows trading places with no gesture behind them, and one indicator travelling between two places; the wheel settling on a value after a slow release, a tap or a key |
| `navPush` | spring, k=700, c=53, ζ≈1.0 | A page pushed in by a tap, or carried off by a committed back swipe. `gestureExit`'s constants under its own name, because no gesture drives a tapped push |
| `pressRelease` | spring, k=900, c=42, ζ≈0.7 | A pressed control returning to rest. Never handed to Motion: the press module samples it into a CSS `linear()` curve (`--ease-press-release`, `--press-release-duration`, about 400ms), so a release costs no JavaScript per frame. The one spring below ζ 0.75, on purpose (ADR 0023): its overshoot on a 3% scale is under a fifth of a pixel. Where `linear()` is unsupported the stylesheet's `cubic-bezier(.2,.7,.2,1)` stands in |
| `revealIn` | 200ms `cubic-bezier(.2,.7,.2,1)` | Content measuring itself open |
| `revealOut` | 150ms `cubic-bezier(.4,0,.8,.2)` | The same content closing — faster, because the system is responding rather than offering |
| `restRoll` | 150ms `cubic-bezier(.2,.7,.2,1)` | The rest clock's new second settling up into place (the tab's time and the dial's) |
| `profileFill` | 500ms linear | One successful save changes the profile arc, Plan 084; no run on unchanged evidence, return, reduced motion or failed/cancelled save |
| `restFlick` | 600ms; on the dial `cubic-bezier(.16,.84,.3,1)`; along the shelf's edge a 260ms ease-out-cubic sweep, a 140ms rise and a ^2.2 decay, settling from 300ms into the 0.2 rim | The bell's one soft light flick: along the shelf's contour, out from the clock (the rest-glow prototype, owner 2026-10-28), or on the dial when the sheet is open. One of two owner-approved tweens over 300ms (500–700ms) |

Two findings shaped these:

- **Duration-parameterised springs ignore velocity.** Motion's
  `visualDuration`/`bounce` shorthand solves for an arrival time, so a sheet
  thrown at 900px/s and one released at rest travelled the same distance.
  Carrying that velocity is the entire reason any of this is Motion rather than
  a CSS transition, so every spring here is written as physics.
- **Sub-pixel settling is a delay you can feel.** Motion's default `restDelta`
  kept a 350px spring running ~200ms after it had visually arrived, which
  delayed the state change waiting on it. Every spring here sets a pixel-scale
  `restDelta` and `restSpeed`.

## Plan 064 rule 11 vocabulary (R1c)

Plan 064 section 8 rule 11 was amended by the owner on 2026-10-01 (#295, comment
5941747309; the decision record is
[`motion-rule-11-amendment.md`](motion-rule-11-amendment.md)). R1c builds the
shared vocabulary and nothing that uses it: every row below has an owner, a
reduced-motion path and the slice where its first consumer lands, and none has
a consumer yet. Everything is transform, opacity, clip or a measured height; no
spring literal is written at a call site; `window.Motion` stays unreachable from
application code and the vendored entry does not widen.

| Addition | Owner | Trigger | Reduced-motion path | Consumer |
| --- | --- | --- | --- | --- |
| One indicator travelling between two places: `RepForgeMotion.animateIndicator(el, fromRect)`, a single-element FLIP on `layoutShift` | `motion-layer.js` | The caller moves the element to its new place, then passes the rect it measured before moving it. The element is painted at that rect at once, and the spring's clock starts on the next animation frame, so work the caller does before that frame (a tab change rendering its view) is not spent as travel and the first frame painted shows it where it was (#404). Runs asked for before the same frame start on it together, on one clock. A second call mid-run starts from the element's live position, not from where the first began | Clears any run and leaves the element at its end state; no transform, origin or layer hint is set | consumers: T1 field outline and L2 open-row outline landed in R3e (see [Focus after the input well](#focus-after-the-input-well)); N3 Progress tab indicator and D4 chart marker landed in R3 (see [Progress chart and tabs](#progress-chart-and-tabs)); N1 dock lens landed in R6 (see [Dock lens (R6)](#dock-lens-r6)) |
| Coordinate travel: `RepForgeMotion.animateCoordinates(host, from, to, paint)`, a set of coordinates moving from one layout to another on `layoutShift`, painted by the caller on every frame | `motion-layer.js` | The caller renders the end state, then hands over the layout it came from. One motion value counts the largest displacement down in pixels; every coordinate moves by the same fraction of its own distance. `paint` gets the start layout before the call returns and the end layout on arrival. A second call on the same `host` supersedes the first, which is never painted again; the caller starts the new run from the layout it last painted | Nothing is painted and nothing runs: the caller's end state stands | consumer: C2 chart scope change landed in R3 (see [Progress chart and tabs](#progress-chart-and-tabs)). Added by R3 beside `animateIndicator`; the amendment's section 4 names it as "a small interpolation helper over `layoutShift`" |
| Page push: `RepForgeMotion.animatePush(page, { direction, velocity })`, the `navPush` spring on one page's offset | `motion-layer.js` | A tapped push (N4 drill-downs, N5 Today to Focus) brings the page in from the right edge to rest, and its reverse carries it back off. A second call on the same page starts from where the page is on screen now, and `velocity` (px/ms) seeds the spring. The edge-swipe commit uses the same spring from inside the layer | Jumps to the end state: no transform is ever set and the promise is already resolved | consumers: N4 drill-downs and N5 Today to Focus landed in R5 (see [Page push and edge swipe](#page-push-and-edge-swipe-r5)) |
| Edge-swipe back: `RepForgeMotion.registerEdgeSwipeBack({ page, onCommit })`, the third gesture owner in `mountGestureController()` beside the sheet and Focus owners | `motion-layer.js` | A touch or pen pointer that goes down within 24 px of the left edge on a registered page, then moves right past the 10 px lock. Inert until a page registers; never in Focus; only while `display-mode: standalone` matches, since in a browser tab the left edge belongs to the browser and the visible back control stays the primary route. Release picks home or off-screen from `projectMomentum` and `nearestSnap`; home settles on `gestureSettle`, off-screen commits on `navPush` seeded with the release velocity (zeroed if the thumb stopped for 100 ms), then calls `onCommit`. `pointercancel` never commits. Same lifecycle as the other owners: mounting is idempotent, disposal and Escape cancel any run and hand the page back. While it runs the page carries `is-edge-swiping` so its own CSS can stand down; the consuming page must carry `touch-action: pan-y` or the browser may claim the horizontal drag | Dragging still follows the thumb; a settle or a commit jumps to its end state, and `onCommit` runs on release | consumers: the N4 pages landed in R5 (see [Page push and edge swipe](#page-push-and-edge-swipe-r5)) |
| Measured slot height: `RepForgeMotion.animateSlot(slot, swap)`, the disclosure height run (`revealIn` growing, `revealOut` shrinking) generalised from open and close to swapping one content for another | `motion-layer.js` | `swap` runs exactly once, whichever path is taken; the slot measures its height before and after and animates between them, reversing from the live height if called again mid-run. The slot's minimum height and the content crossfade are the caller's CSS | `swap` runs and the slot is at its new height on the next frame | consumers: the logged sets' disclosure (Layout D). The L3 inline rest that first used it (R3f) retired with the rest timer redesign (see [Rest tab and sheet](#rest-tab-and-sheet)) |
| Rise: `.motion-rise`, at most 12 px while fading in, 160 ms | `motion-polish.css` | The class is added when the shelf changes job or the completion actions arrive | `animation: none`; the element is at its end state | consumer: L4 exercise-complete shelf landed in R3e (see [Focus after the input well](#focus-after-the-input-well)); the shelf changing job lands in R3 |
| Directional value change: `.motion-value-up` and `.motion-value-down`, 6 px in the direction the value moved, 120 ms; `.motion-value-fade`, an 80 ms crossfade with no travel, is the fallback if the travel reads as busy | `motion-polish.css` | The class is set on the selected field's value when it changes. M1 is conditional on a physical phone check at logging frequency, to be recorded in the device matrix | `animation: none` on all three | consumer: M1 shelf value on a pad tap landed in R3e, pending the device check (see [Focus after the input well](#focus-after-the-input-well)) |
| Clip reveal: `.motion-clip-reveal`, a left-to-right wipe, 360 ms | `motion-polish.css` | Added to the chart line on open, or to only the new segment when a session is added | `animation: none`; the line is fully shown | consumer: C1 chart line landed in R3 (see [Progress chart and tabs](#progress-chart-and-tabs)) |
| Build stagger: `.motion-build > .motion-build-item`, an 8 px rise with a fade, 200 ms, each item delayed by `--build-i` times 55 ms | `motion-polish.css` | Set once per generation by the caller; the summary's removed row stagger used the same arithmetic and stays removed | `animation: none` | consumer: O3 generated program landed in R3s (see [System and first-run motion](#system-and-first-run-motion)) |
| Indeterminate hairline: `.motion-hairline.is-pending`, a 1 px sweep along the bottom of the host | `motion-polish.css` | Runs only while `.is-pending` is on the host, so it is never a loop at rest; the caller removes the class on settlement or failure. Besides Today's live dot (S2b), it is the only continuous loop outside the rest timer's depletion | The sweep is removed and `.motion-hairline__label` is shown in its place | consumer: S1 persist-retry banner landed in R3s (see [System and first-run motion](#system-and-first-run-motion)) |

Two things in the run helpers are not obvious from the call sites. Motion's own
`then` discards what its callbacks return, and a stopped or replaced run never
settles on its own, so "did this run arrive" is resolved by the layer (`false`
the moment a run is superseded) rather than read back from the animation. And
`animateIndicator` scales as well as translates, so a bordered indicator changes
thickness while it travels between different sizes; a consumer that cannot
accept that draws its indicator as a fill or a hairline.

Measured disclosure and slot runs hold their starting height synchronously while
Motion schedules the first keyframe. This prevents swapped content from exposing
its natural destination height before the run begins; timing and curves stay the same.

## Focus after the input well

Plan 064 R3e (Plan 063 P5c) removes the input well that the shelf replaced in
R3c: `focusWellHtml`, `cursetHtml` and their helpers, every `.focus-well`,
`.focus-cue` and `.curset` rule, and the well's three motion-polish beats
(the cue and numbers arming, and the exercise-complete mark with its text). What
remains of the set-logging loop is recorded here, one row per beat, with the
rule 11 additions recorded by the later rows of this section.

| Addition | Owner | Trigger | Reduced-motion path | Notes |
| --- | --- | --- | --- | --- |
| Set landing: `.ledgerline.is-fresh`, a 4px rise from 68% opacity, 160ms | `styles.css` (the Focus section) | `app.js` writes `is-fresh` into the one render that logs a set (`focusLogged`); every later render draws the card at rest, and a peek copy never carries it | `animation: none`; the row is at rest on the first frame | Closes RF-11. The shelf's first version played this over 340ms from 10px, outside the training loop's 160ms acknowledgement budget; R3e brought it inside. Nothing in the shelf, the cue or the CTA waits on it. Layout D (2026-10-17): while the table is collapsed the logged row leaves it on that same render, so the beat plays on the disclosure that takes the set (`.ledger__more.is-fresh`, the same keyframe and timing); with the table open it stays on the row. Opening the disclosure drops the class |
| Shelf field, pad and action press: the pressed compression (`--control-pressed-transform`) on `.shelf__fieldbtn`, `.shelf__pad` and `.saveset`, no rebound | `styles.css` (the Focus section) and the shared `.btn` transition in `motion-polish.css` | The control's pressed state (`.is-pressed`, the press module) | The compression is a transform on a held press; there is no timed animation to remove | Owner pick T2, in scope of rule 11. Swapping a field for its input on the second tap is a state change, not motion: the shelf is rebuilt at rest. Selecting another field and stepping a value are the T1 and M1 rows below |
| T1, the shelf field outline travels: `travelOutline(host, fromRect, "shelf")` in `app.js` draws a separate `.shelf__ring` (a 2px inset ring, no fill) in the newly selected `.shelf__field` and hands it to `RepForgeMotion.animateIndicator` | `app.js` (`refreshShelf`) for the trigger and the element; `motion-layer.js` for the spring (`layoutShift`) | The lifter selects a different field on the same set (Carga, Reps, RIR). A selection made while an outline is in flight starts from where that outline is on screen. A second tap on the same field (opening its input) does not travel. A new set rebuilds the whole card and does not travel | `focusMotion()` is null under reduced motion or without the runtime, so no ring is created: the field wears its own outline on the first frame, with the same `aria-pressed` and focus | A ring and a 2px border would scale differently, so the field's own border is never animated: the ring is the traveller, and the destination's outline is set aside (`.is-ring-travel`) only while it is in the air. The ring is `pointer-events: none` and the shelf action is never disabled or delayed by it (`test/motion-integration.mjs`) |
| L2, the ledger open-row outline travels on advance and on correction: `travelOutline(host, fromRect, "ledgerline")` draws a `.ledgerline__ring` in the new `.ledgerline--open` row | `app.js` (`renderWorkout`, `focusOpenRow`); `motion-layer.js` for the spring | The render after a set is logged (the open row advances) or after a logged row is tapped, saved or cancelled (it goes to the corrected row and back). Same exercise, a different open row; it measures where the outline was drawn, or where an outline still in flight is, before the render replaces the card | As T1: no ring, the open row wears its 2px ring on the first frame | Logging during a travel commits at once and starts the next one from the live position; nothing queues. The ring is a hairline ring without fill so the row's scaling between one-line and two-line heights stays invisible. The open row's well fill and the 160ms `.ledgerline.is-fresh` landing are unchanged. Layout D: in the collapsed table the next set opens where the logged one stood, so an advance has no distance to cover and draws no ring; correction (table open) still travels |
| L4, the completion actions rise: `.motion-rise` (12px, 160ms) on the shelf's `.focus-done` block and its action (Next exercise or Finish) | `app.js` (`focusShelfHtml`, `settleBeats`) for the class; `motion-polish.css` for the beat | The one render that logs the last set of an exercise (`focusLogged`); the class comes off when the animation ends, so a later render of the finished exercise is at rest and the action's press compression is not held by the beat's end keyframe | `focusShelfHtml` does not write the class, and the stylesheet sets `animation: none`; the actions are there on the first frame | The action is enabled and takes a tap from the first frame (the animation changes opacity and transform only, never `pointer-events`). A tap during the rise moves to the next exercise |
| M1, the shelf value on a pad tap: `.motion-value-up` or `.motion-value-down` (6px, 120ms) on the selected `.shelf__val`, in the direction of the tap; `.motion-value-fade` (80ms crossfade, no travel) as the fallback; one switch, `shelfValueBeat` in `app.js` (`window.__repforgeShelfValueBeat("directional" \| "fade" \| "off")`) | `app.js` (`shelfValueMove`, `playBeat`); `motion-polish.css` for the beats | A pad tap that changes the value: `+` and `-` on load and reps (through the same input handler as a typed value), and the effort pads (through `setEffortPick`). A typed value and an unchanged value (a pad at its floor) play nothing | `playBeat` adds no class under reduced motion, and the stylesheet sets `animation: none` for all three beats; the value text changes on the first frame | **Pending device check.** The owner's pick is conditional on a physical phone at logging frequency; if the travel reads as busy after thirty taps, set the switch to "fade". The outcome goes in the device matrix. The class is removed on `animationend`, and thirty taps in a row each land (`test/motion-integration.mjs`) |
| Layout D, the logged sets' disclosure: `.ledger__more` above the open set opens and closes the table's logged rows in place, through `RepForgeMotion.animateSlot` on `.ledger__rows` (`revealIn` growing, `revealOut` shrinking) | `app.js` (`toggleFocusLedger`, `focusLedgerRowsHtml`); `motion-layer.js` for the measured height | A tap on the disclosure; it is not rebuilt, so it keeps focus. It closes without motion when a correction is saved or cancelled and when the lifter moves to another exercise (those are full renders) | `animateSlot` swaps the rows at once: the table is at its end height on the first frame | Owner decision of 2026-10-17 (Q4(a)). No new vocabulary: the measured slot run (`animateSlot`). Closing brings the open set back into the window (`settleFocusContext`); opening leaves the window where it is, so the logged rows appear under the disclosure the lifter tapped |

## Rest tab and sheet

While a test-set invitation is available (#750), its bar and the existing rest
control share one docked row above the shelf's fields. The clock comes first
and shows time only, with its full existing accessible label and rest-sheet
action. The shelf's light follows its flat edge using the timer's existing
70% shelf / 30% tab reach calculation and the actual contour lengths, without
a synthetic tab length. Its frame loop, numeral roll, bell and reduced-motion
paths are unchanged. The clock keeps its original transparent, dim-only press
feedback; the invitation actions alone take the quiet-control press fill. The headline keeps its place and size
when the bar appears. Only on a screen too short or narrow for it, or at large
text, does it move to a compact fixed line above the scrolling context. No new
animation accompanies the bar.

The rest timer redesign (owner direction, 2026-10-23: "a subtle, tasteful glow
that ends in one soft lighting flick at zero. Classy, not flashy, and honouring
reduced motion") retires Plan 064 R3f's inline rest: the clock in the cue slot,
its drain bar, the rest pads in the shelf and the header's rest pill. A rest tab
rises out of the shelf's top edge during and after a rest, light along the
shelf's edge carries the rest (since 2026-10-28, the light behind the panel
below), and the tab opens the rest sheet (dial, Pause and
Resume, -30s and +30s, presets, Restart and End rest). With no rest, the actions
sheet's Rest timer row opens the same sheet on Start. It reads the existing
timer (`restEnd`, `restPaused`, `restLength`, the 250ms tick): no second clock,
no stored state, and neither when a rest starts nor how it is announced or
notified changes. The L3 slot run and the pad crossfade retired with the inline
rest. What moves, one row per beat.

| Addition | Owner | Trigger | Reduced-motion path | Notes |
| --- | --- | --- | --- | --- |
| The countdown depletion: `.restring__arc` and `.restdial__arc` (`stroke-dasharray` on a `pathLength` circle) and the light's mask halves `.restlight__half` (`stroke-dasharray`, the reach from the clock) | `app.js` (`startRestFrames`, `restFrame`, `paintRestVisuals`) | A `requestAnimationFrame` loop while a rest has time left, the clock is not held and the page is visible. It stops at the bell, on a hold, when the rest ends and when the page is hidden; `onAppVisible` starts it again | No loop: the 250ms tick repaints the same arc and edge once a tick, so the ring steps, which says the same thing | The one continuous motion a running timer has. No layout runs per frame: dash lengths only (the contour is laid out when the shelf or the tab resizes). The live region is silent while it runs: it says "Rest started" once and "Rest done" once. `test/rest-timer.mjs` proves two frames 100 ms apart differ |
| The dial turned by hand (owner, 2026-11-04): a drag around `#restDial` sets the time left, like a volume dial | `app.js` (`bindRestDial`, `setRestFromDial`, `setRestLeftMs`); `styles.css` (`.restdial`: `touch-action:none`, so the dial keeps its touches and the sheet's swipe works everywhere else) | A pointer drag on the dial (it is a `[data-sheet-hold]`, so the sheet never takes it). Clockwise adds and counter-clockwise takes away; one turn is the rest's full length as the drag began, so a quarter-turn is a quarter of it; the grab keeps its offset; the value snaps to 15-second detents between 0:15 and 10:00, with a 4 ms vibration per detent where the hardware has one | The same: the drag is direct, with no momentum or settle to reduce. The numeral does not roll while the dial turns | Nothing animates: the arc and the figures follow the finger detent by detent. For the keyboard and assistive technology the dial is a `role="slider"` with its time in words (`aria-valuetext`); the arrows step 15 seconds, Page Up and Down a minute, Home and End go to the bounds. `test/rest-timer.mjs` proves the mapping, the snapping, the clamps, that a drag on the ring leaves the sheet open, and the keys |
| The numeral roll: `RepForgeMotion.rollValue` on the tab's and the dial's time when the second changes (an up-settle from 35% with a fade), `restRoll`, 150ms | `motion-layer.js` (`rollValue`); `app.js` (`paintRestTab`, `paintRestSheet`) | A new second on a visible time | None: the figures change in place | A Web Animations run on a text element: no layout, no loop |
| The light behind the panel (owner, 2026-10-28, the rest-glow prototype's direction A): the tab and the shelf are one contour, one SVG shape (`.restlight__shape`, with concave 10px shoulder fillets, one upward shadow and one hairline) under the shelf's content; the rest is light along it, a 1.25px core and two blooms (5px at σ3, 16px at σ9), painted behind the shape and masked (σ7 taper) to the reach from the tab's top centre out along both halves | `app.js` (`layoutRestContour`, `restReach`, `paintRestVisuals`); `styles.css` (`.restlight`, the `--rest-light-*` tokens) | The rest's frames, as the depletion above. Held: it keeps its length and turns `--ink-faint` at 55%. Past the bell: a steady rim at 0.2 the whole way round | The tick repaints the reach; no sweep. Under `prefers-reduced-transparency: reduce` the blooms go and the core stays | It never pulses or loops, and nothing falls on the panel: `test/rest-timer.mjs` samples the pixels just inside the contour during a rest and mid-flick, and checks the reach against the prototype's reach() at six shares. Light mode is quieter (`--rest-light-gain` 0.62); dark's core is a light tint over the accent bloom |
| The zero flick: along the shelf's contour, `RepForgeMotion.flickRestLight` on the light (`.restlight__lit`, animation id `rest-flick`) with its sweep out along both halves (`rest-flick-sweep`),, also when the sheet is open (the dial has no light of its own, owner 2026-11-04); `restFlick`, 600ms | `motion-layer.js` (`flickRestLight`); `app.js` (`restFrame`, `playRestFlick`) | Once per rest, on the frame that sees the time left cross zero live (the previous frame had time left and came under a second before). A nudge that gives time back re-arms it | None, and no loop runs to see the bell: the tab goes to Rest done with its check at once and the light stands as the rim | The light's flick is sampled into linear keyframes over the rim the bell's frame already drew, and fills nothing, so the rim stands when it ends. A bell that passes while the page is hidden or while nothing was drawing (Focus closed) is not seen live: the loop reads the clock as it stands when it starts, so the done state is shown on return with no flick. `test/rest-timer.mjs` proves one flick, no repeat, none under reduced motion and none after a hidden bell; `test/motion-integration.mjs` (R1, R2) measures the roll and the flick and proves no loop is left |

## System and first-run motion

Plan 064 R3s builds the owner-approved S1, O1 and O3 picks (rule 11 as amended,
[`motion-rule-11-amendment.md`](motion-rule-11-amendment.md) sections 2 to 5) on the
R1c vocabulary above, and records S2, which R3b2 later built with the unfinished-session band, and O2, which R3b2 built as the quiet outline. Nothing here adds a
runtime or a spring: S1, O1 and O3 are the stylesheet beats, and the classes are
written by `app.js` and taken off again, so no state depends on an animation
finishing. All of it is transform, opacity or a 1px sweep.

| Addition | Owner | Trigger | Reduced-motion path | Notes |
| --- | --- | --- | --- | --- |
| S1, the persist-retry banner's hairline: `.motion-hairline.is-pending` on `#draftRecovery`, a 1px sweep along its bottom edge, with a `.motion-hairline__label` ("Saving…", `custom.saving`) that is hidden while the sweep runs | `app.js` (`retryDraftRecovery`, `paintDraftRetryPending`) for the class and the label; `motion-polish.css` for the sweep; `styles.css` (`.draft-recovery__saving`) for the label's type | A retry whose action is a durable write is in flight: Retry on a failed set, a failed suggestion refresh, a failed finish or a failed workout create. The count goes up when the retry starts and down when its promise settles, applied or not. Re-reading a draft that could not be read (`retryMode` initialize) is not a write and does not sweep | The sweep is removed (`animation: none`, no pseudo-element) and the label is shown in its place. The banner is an assertive live region, so the label is announced as the retry starts | **With Today's live dot (S2b), one of the two continuous loops outside the rest timer, and the only proof it matters is that it stops.** It reads the retry's own promise and nothing in `durable-state.js`: no persistence, journal or lock logic changed. `test/motion-integration.mjs` holds the storage lock so the write is genuinely in flight, then proves one infinite animation exists, that it animates a transform only, that no control on the banner is disabled, and that after the write is applied, and after it is refused as stale, no class, label or looping animation remains |
| S2, the restored draft on Today: the live card measures in; the floating Start leaves at once (option A, owner 2026-10-23) | `today-ui.js` (`renderToday`, `renderTodayLive`, `todayLiveHost`, `todayLiveSession`) for the card and its trigger; `motion-layer.js` (`animateDisclosure`) for the height run; `styles.css` (`.today-live`) for the card | A render of Today that finds the draft holding logged or filled sets (`draftHasProgress`) and Today in view adds the card to the empty `#todayLive` host under the program block: the render that returns from the session, which is the one that finds the card absent. The host is made by `today-ui.js` and is empty (zero height) whenever no card is drawn, so `animateDisclosure(host, true, draw)` measures from nothing to the card's own height on `revealIn` and clears its inline height and overflow when it lands. While the session is open (`workoutActive`) the card is not drawn, so the next return measures in again | `animateDisclosure` draws the card at once under reduced motion or without the runtime: the host is at its natural height on the first frame, with no inline height, overflow or layer hint | The card is a named group: the session's name, `today.live.where` (exercise position and sets done) and Resume workout, read from the draft and never written. A render that finds the card there keeps it and rewrites only its words, so its live dot keeps its phase. The floating `#startWorkout` is hidden in the same render, with no motion of its own. No persistence, journal or lock logic and no stored state changed (`test/motion-integration.mjs`, `S2` phases: absent while the draft holds nothing, measured height on the render that adds the card, the same card on a later render, gone inside the session and measured in again on the next return, and the end state on the first frame under reduced motion) |
| S2b, the live card's dot: `.today-live__dot::after`, an accent ring that spreads 9 px out from the dot and fades (an animated shadow, `--live-dot-pulse-from` to `--live-dot-pulse-to`), 1.8 s ease-out, repeating | `motion-polish.css` for the loop; `styles.css` (`.today-live__dot`) for the dot and its still halo | Runs while the live card is drawn, which is only while a session is open and Today is in view: inside the session, on another tab, or with no session, Today draws no card and nothing loops | The pseudo-element is removed (`animation: none; display: none`): the dot and its still halo stay | **A second continuous loop outside the rest timer, owner-approved with option A (2026-10-23).** It animates a shadow on the dot's own pseudo-element: it moves nothing else and adds no scrollable overflow (a scaled layer did, which the Direction D overflow gate caught at 360 px). The catalog's settle holds it at its first beat so frames are reproducible. `test/today-live-card.mjs` proves it runs with a session open and is `none` under reduced motion |
| O1, the landing proof's stepped reveal: retired on 2026-10-29 with the scroll walkthrough it revealed; the proof is now a phone that plays itself (see [The landing's playing proof](#the-landings-playing-proof)) | — | — | — | `.motion-step`, `.motion-steps-ready` and the reveal's observer are gone from `motion-polish.css` and `app.js`; `test/motion-integration.mjs` proves the phone's own motion instead |
| O3, the generated program is built in reading order: `.motion-build > .motion-build-item`, an 8px rise with a fade over 200ms, `--build-i` times 55ms apart | `app.js` (`ensureGeneratorResult` arms, `playEntryBuild` plays, called from `renderOnboarding`); `motion-polish.css` for the beat | A fresh generation of a Recommend or Custom result: the first render of the result step after `ensureGeneratorResult` compiled it. The blocks are the source line, the four facts, the block row, the tap hint and then the shown day's exercise rows (Plan 070); the program name, the changes bar, the tabs and the day's head hold controls and stay out | Nothing is armed to play: the whole program is drawn at once with no class. | Once per generation, in memory only. Going back and forward over an existing result, a render after the build, reopening a saved setup draft after a reload and a rebuild from an answer chip all draw the program at rest. The answers, the reasons, the constraints and every button stay out of the build, so Activate is enabled and takes a tap from the first frame, and a day's tab opens it on the first press. The classes come off when the last block lands, with a timer for a block the page never animates |
| O2, onboarding choice cards: the quiet ink outline arrives on the card's own transition. **Outline only: no check beat exists on a choice card, so none is built** | `styles.css` (the entry choice surfaces and the `#onbBody.entry-body` Q-E layer) for the selected recipe and the transition; `motion-polish.css` for the selected card's hover edge | A choice is made in the entry questions: a `.radio-card` gains `.is-selected` (a re-render of the step draws it selected). The card's `box-shadow` is now in the card's existing 150ms transition beside `border-color` and `background-color`, so the 2px inset ink ring (`--elevation-selected-quiet-shadow`, `--boundary-selected-quiet`) fades in and out with the edge and the wash | `transition: none` on `.entry-body .radio-card` (the existing reduced-motion rule): the ring is on the first frame | Owner decision Q-E: every entry selection is the quiet ink ring and the orange budget holds, so a selected card, its mark and its icon paint ink, never the accent: the radio mark is an ink ring with an ink dot, the checkbox mark is an ink box with the tick cut out of it (`--check` mask), the grouped list row and the numeric card take the ring and `--well`, and no copper wash is left. Nothing is lifted or resized (no transform, same border and padding), the pressed feedback is the existing `--control-pressed-transform`, and no check growth, spring or loop is added. `test/motion-integration.mjs` (`O2` phases) proves the ring, the absence of any accent paint on the card, mark and icon, an unchanged box size, the 160ms ceiling, and no transition under reduced motion, in the light and dark themes |

The negative controls the board rejected stay rejected, and none is built here: no
lifted choice cards, no celebration, no extra loop. O2 (the onboarding choice cards'
outline) is the last row above, built by R3b2 as the outline alone; the check growth the pick
names has nothing to grow from on a choice card and is not invented.

## Progress chart and tabs

Plan 064 R3 builds the owner-approved Progress picks of rule 11 as amended
([`motion-rule-11-amendment.md`](motion-rule-11-amendment.md) sections 3 to 5):
N3 the tab underline, C1 the chart line, C2 the chart scope change and D4 chart
scrubbing. Every pick is built only on the R1c vocabulary: `animateIndicator`,
the new `animateCoordinates` (`layoutShift`, no spring literal at a call site)
and the stylesheet beats `.motion-clip-reveal`, `.motion-fade-in` and
`.motion-fade-out`. Transform, opacity and clip only; no overshoot. The data table
is the accessible alternative: it, the readout and the figures are written at
once whatever the plot is doing, and no tap waits on any of it. The negative
controls stay rejected: no full-width tab slide, no metric morph, no inertial
scrubbing. Under reduced motion the layer's single decision (`focusMotion()`,
`beatsOn()`) keeps every row below off, and the end state is drawn on the first
frame with the same information.

| Addition | Owner | Trigger | Reduced-motion path | Notes |
| --- | --- | --- | --- | --- |
| N3, the Progress tab indicator travels: `travelTabIndicator(tab, fromRect)` in `app.js` draws a separate `.tabrow__ring` (the 2px indicator, no fill of its own) in the newly selected `.tabrow__tab` and hands it to `RepForgeMotion.animateIndicator` | `app.js` (`paintStatsTabs`) for the trigger and the element; `motion-layer.js` for the spring (`layoutShift`); `styles.css` (`.tabrow__ring`) for the drawing | A different tab becomes the selected one: a tap, a keyboard activation, or a call to `setStatsSeg` or `setEvidenceView`, while the tab row is on screen. It measures the 2px border along the foot of the tab it left (or, if an indicator is still in the air, where that is on screen, corrected for any scroll the row did to keep the new tab in view) before the new state is painted | `focusMotion()` is null, so no ring is created: the tab wears its own 2px border on the first frame, with the same `aria-selected` and focus | Only the underline moves. The tab change, its panel switch (instant; the existing 140ms view fade is the only fade), focus, ARIA and telemetry are exactly what they were, and the ring is `pointer-events: none`. The ring is a 2px line that only changes width, so the scaling `animateIndicator` applies is invisible. The destination tab sets its own border aside (`.is-ring-travel`) only while the ring is in the air, so there is one indicator on screen |
| C1, the chart line wipes in on open: `.motion-clip-reveal` on the first `.ch-trace` (the line, its ticks and its points) of `.exchart__svg` | `app.js` (`chartMotionIntent`, `chartSeriesSvg`, `settleBeat`) for the class; `motion-polish.css` for the beat (`clip-path` only, 360ms) | The exercise chart renders for a lift it was not already showing in this open of the page (`exView` identity), that is, when it opens from Progress. Never on a re-render of an unchanged chart (a language, unit or other repaint), on selecting a session, or on a scope or metric change | The class is not written and the stylesheet sets `animation: none`: the line is fully drawn on the first frame | The clip is on the line's own stroke box. The axes, the cursor, the readout and the table are never covered by it. The class comes off when the animation ends (`animationend`, `animationcancel`, or a 700ms timer for a page that never animated) so a later render draws the line at rest |
| C1, extension: the same beat on only the stretch to a session added while the chart is open | `app.js` (`chartMotionIntent`, `chartSeriesSvg`); `motion-polish.css` | A render of the same chart, scope and metric whose session list is the previous one plus new sessions at the end (`render()` after the log changes while the page is open). The line up to the last known session is drawn at rest in its own `.ch-trace`; the new stretch and its points are a second `.ch-trace` wearing the class | One whole `.ch-trace`, drawn on the first frame | Sessions already known are drawn in their new coordinates at once, since adding a session respaces the axis; only the new stretch reveals |
| C2, a scope change: sessions in both scopes travel: `RepForgeMotion.animateCoordinates(#exDetail, from, to, paint)` with `paint` rebuilding the series (`chartSeriesSvg`) from the interpolated points on every frame, so the step stays a step all the way | `app.js` (`chartScopeTravel`, `chartItems`) for the drawing and the layouts; `motion-layer.js` for the clock (`layoutShift`) | The Current block and All history toggle. The page is rendered at rest first; the plot is then carried from the coordinates it was last drawn at (the live ones if a previous travel was still in the air) to the new rest layout. One scope must sit inside the other (the block inside all history); otherwise nothing travels | `focusMotion()` is null: every session is at its new place on the first frame | The table, figures, readout and toggles change at once. A scope change while a travel is in the air supersedes it and carries on from where the sessions are drawn. At arrival the series is rebuilt at rest (one line, no faded elements) |
| C2, sessions entering or leaving, and the axes: the elements for sessions only one scope has fade in (`opacity` 0 to 1) or out, together with their stretch of the line; the old axes (`.exchart__ghost`, a copy of the old drawing without its series) fade out over the new `.ch-axes` fading in, both `.motion-fade-out` / `.motion-fade-in` (160ms linear) | `app.js` (`chartScopeTravel`, `chartGhost`, `settleBeat`); `motion-polish.css` for the crossfade | The same scope change. The fade of the sessions follows the travel's progress | No ghost is made and the stylesheet turns the crossfade off | The ghost is `aria-hidden`, inert, and not `.exchart__svg`, so a selector for the live plot finds one copy of anything; it is removed at the end of its beat |
| C2, a metric change crossfades and never travels: the old drawing (`.exchart__ghost`, `.motion-fade-out`) over the new `.exchart__svg` (`.motion-fade-in`), 160ms | `app.js` (`chartMotionPlay`, `chartGhost`); `motion-polish.css` | The Top load and Best e1RM toggle (two different quantities on two different axes, Direction D section 1.6). No point moves: the new metric is drawn at its own coordinates from the first frame | No ghost is made and the stylesheet turns the crossfade off | A scope change travels; a metric change never does. Selecting a session is neither |
| D4, the chart marker snaps to the nearest session and travels: `moveChartMarker` draws a separate `.exchart__marker` dot and a `.exchart__scrub` cursor line over the plot and hands both to `RepForgeMotion.animateIndicator` | `app.js` (`selectChartPoint`, `moveChartMarker`); `motion-layer.js` for the spring (`layoutShift`); `styles.css` (`.exchart__marker`, `.exchart__scrub`) for the drawing | A tap or a drag on the plot (it snaps to the nearest session), or a table row. A second snap while the marker is in the air carries on from where it is on screen, reusing the same two elements. The plot's own selected point and cursor are set aside (`.is-marker-travel`) only until it arrives | `focusMotion()` is null: the selected point and the cursor are on the new session on the first frame | The selection itself (the points, the cursor, the readout, the table row, `aria-pressed`) changes in the same call and updates the plot in place, so scrubbing never waits and a reveal or a travel in the air is not cut short. The marker is critically damped: it never overshoots and never carries on past the session, so scrubbing is not inertial. Both elements are `pointer-events: none` and `aria-hidden` |

Two measurements to keep in mind. The tab indicator and the marker both take
about 300ms to come fully to rest on `layoutShift`'s pixel-scale threshold,
though most of the distance is covered in the first 150ms. And on a lift with
many sessions the scope change repaints the series on every frame by
replacing one SVG group's markup; the chart's size is bounded by the sessions
of one lift.

## Page push and edge swipe (R5)

Plan 064 amendment picks N4 (drill-downs: History, a Today row, Program), N5 (Today to
Focus) and the interactive edge swipe back, built only on the R1c vocabulary:
`RepForgeMotion.animatePush` (the `navPush` spring), `registerEdgeSwipeBack`
and the stylesheet classes `is-push-under` / `is-push-over` in `motion-polish.css`.
The top-level view fade (N2, 140 ms) is untouched and still serves the dock.
No spring literal exists at a call site. Transform only, no opacity; the one elevation is the
soft edge shadow the moving page casts on the page beneath (`--push-edge-shadow`, Plan 075 phase 3).

A push keeps both pages mounted for its whole run. The page that moves rides above
(`is-push-over`) and the other is held still beneath it (`is-push-under`); both are
pinned to the screen so they overlap, and the page under keeps the scroll offset it
had. `app.js` (`routePushBegin`, `pushRoute`) writes and removes the classes around
the route change, which has already happened, focus and scroll reset included, when
the run starts. Back is the same push the other way, on the page being left.
Interrupting a push reverses the page from where it is on screen. The push is simply
not played, and the route simply changes, under reduced motion, before boot, without
the runtime, when the page underneath would be Focus (its layout belongs to body
classes the route has just changed), and when an edge swipe has already carried the
page off screen.

| Addition | Owner | Trigger | Reduced-motion path | Notes |
| --- | --- | --- | --- | --- |
| N4, a drill-down pushes in from the right and Back pushes it out: the exercise page (`#exercise`) from a Today prescription row (`#todayExList [data-exopen]`), a Progress strength row or attention lift, and a Program overview row; the library (`#library`) from Program; the exercise preview (`#exercisePreview`) from the library | `app.js` (`openExerciseView`, `closeExerciseView`, `openLibrary`, `closeLibrary`, `openExercisePreview`, `closeExercisePreview`) for the trigger; `motion-layer.js` for the spring (`navPush`); `motion-polish.css` for the layers | The route function changes the active view exactly as before, then hands the two pages to `routePushBegin`. Focus lands on the new page's heading (the exercise page) or its documented target (the library search, the preview Back control); Back puts focus on the row that opened it | The route changes, no class is written, no transform is set | Opened from Focus's exercise name the page changes instantly, as does returning to a Focus that is still open: Focus's layout belongs to body classes the route changes. The import review and Settings are not drill-downs and keep their instant route |
| N4, History: a session (or a calendar day) opens as a page that pushes in over the list, and its Back carries it out | `app.js` (`watchRouteSurfaces`, the History snapshot) for the trigger; `motion-layer.js` for the spring | History swaps its list for the session page inside one view, so no second page exists to keep mounted. A still copy of the view, taken as the lifter presses the control that changes it (`[data-edit]`, `[data-history-back]`, the calendar sheet), is the page under the session page as it pushes in, and the page that rides out on Back. The copy is inert, `aria-hidden`, has its ids stripped and is removed when the run ends | No copy is used and the route changes | A snapshot older than 1.5 s is discarded, so a Back that waits on the discard sheet simply changes |
| N5, Today to Focus pushes Focus in like a drill-down, and Back from Focus is the reverse push | `app.js` (`setWorkoutActive`) for the trigger; `motion-layer.js`; `motion-polish.css` (the layers, and Focus keeping its own layout while it rides out) | `setWorkoutActive` flips after boot: Start workout, Up next, Log another session, and Back from Focus. Focus lands on its day title (`#woDayTitle`); Back lands on Today's leading control. The draft is untouched either way (G-43) | The route changes; the old `wo-anim-enter` and `wo-anim-leave` keyframes still play where the runtime is missing and are `animation: none` under reduced motion | Finishing a session clears the draft first, so that exit stays instant; a resumed session at boot is the page itself, not a hand-off |
| Edge swipe back on the pushed pages: `registerEdgeSwipeBack({ page, onCommit })` for `#exercise`, `#library`, `#exercisePreview` and History's session page (`#history.is-session-page`); `touch-action: pan-y` on each | `app.js` (`syncEdgeSwipe`) registers the one page on screen and disposes it when the page goes; `motion-layer.js` for the gesture | The page is registered while it is the active page and Focus is not open; the layer then needs a touch or pen pointer down within 24 px of the left edge and `display-mode: standalone`. Committing runs the visible Back control's own handler (`#exBack`, `#libBack`, `#previewBack`, `[data-history-back]`), so the route, focus and telemetry are the tap's; the page is already off screen, so the route does not push it again | The pull still follows the thumb; settle and commit jump, and `onCommit` runs on release | While a pull is live the page it returns to is mounted, shown and inert beneath it. History has no page to mount (the list is drawn over the session page), so its pull shows the paper beneath. Focus is never registered |

`registerEdgeSwipeBack` is the third gesture owner in `mountGestureController()`, beside
the sheet and Focus owners (for `AGENTS.md`, whose gesture paragraph names two): it is
inert until a page registers, only runs in standalone, never in Focus, binds and
removes its own listeners, mounts idempotently and is cancelled by disposal and
`pointercancel`. A page registers by being the page on screen, not by a call in its
route function.

Measured on `navPush` (390 px page, headless Chromium, 60 Hz frames, five runs): the
page is half way in at about 78 ms, 90% at about 160 ms, 95% at about 195 ms and 99%
at about 262 ms, and Motion's rest test (1 px, 40 px/s) hands the page back at about
360 ms. The "roughly 220 ms feel" is therefore the 95 to 99% band; the last 100 ms is
a sub-pixel tail the eye does not read. The constants are `gestureExit`'s and were not
retuned.

### Plan 075 phase 3 amendments (ADR 0023)

| Change | Owner | Notes |
| --- | --- | --- |
| The page under a push or a back swipe sits up to 30% to the left and dims by about a tenth while the page above covers it | `motion-layer.js` writes how much it is covered (`--push-cover`, 0–1) on the `.is-push-under` page from the push spring and the swipe; `motion-polish.css` draws it (`--push-dim` scales `--scrim`) | Only the page under restyles each frame. Absent at rest |
| Back swipe in Auto (choice 2) | `motion-layer.js` (`edgePointerDown`) | In the Home Screen app it starts at the left edge as before. In a Safari tab, where the edge is the browser's history swipe, it starts anywhere right of it and claims only a clearly sideways drag (1.2× the vertical). A text field, a slider, the chart's scrub plot, `[data-hscroll]` or a sideways scroller keeps its own drag. Scrollers inside pushed pages say `pan-y` so a sideways drag reaches the swipe |
| Browser history for pushed pages | `app.js` (`syncRouteHistory`, `onRoutePopState`) | Each pushed page on screen (library, preview, exercise, a History session) holds one history entry, read from the route after every change. An in-app Back gives it back with `history.go`, whose popstate is skipped. A browser popstate runs the page's visible Back; within 900ms of a touch at the left edge it is Safari's own swipe, already animated, so the route just changes. A reload clears a stale entry. Safari's own swipe can't be detected for certain; 900ms is the heuristic the prototype used |
| Reduced motion | `app.js` (`routePushBegin`), `motion-layer.js` (`crossFadeIn`) | A push or pop cross-fades the arriving page over 170ms (Web Animations, so the global reduced-motion kill doesn't cancel it), with no travel. Amends the "alternate state" rule for pushes as phase 2 did for sheets |
| Keyboard Tab stays inside the editor's page sheet (#480) | `app.js` | While the sheet is the screen, Tab and Shift+Tab move through its controls only, as `openModal` does for the other modals |

## Dock lens (R6)

Plan 064 amendment pick N1 (the selected lens travels, dock structure unchanged),
built only on the R1c vocabulary: `RepForgeMotion.animateIndicator` (`layoutShift`).
Transform only; no opacity, no new elevation, no overshoot. The dock itself, its
four buttons, its handler and the 140 ms view fade (N2) are exactly what they were.

| Addition | Owner | Trigger | Reduced-motion path | Notes |
| --- | --- | --- | --- | --- |
| N1, the dock lens travels: one `aria-hidden` `.dock-lens` element inside `nav`, placed on the active button and handed to `RepForgeMotion.animateIndicator` when the active tab changes | `app.js` (`mountDockLens`) for the element, the placement and the trigger; `motion-layer.js` for the spring (`layoutShift`); `styles.css` (`.dock-lens`, `nav[data-lens]`) for the drawing | A `MutationObserver` on the buttons' `class` and `aria-current`, so the dock handler, `navTo`, `returnToTab` and `showSettings` are not touched. A tab change in a dock that was on screen, whose box is unchanged, measures the lens's rect, moves the lens to the new button and travels it. A second change mid-flight starts from where the lens is on screen | `animateIndicator` jumps: the lens is on the new tab on the first frame, with the same `aria-current` and focus. Without the runtime it jumps the same way | Snaps with no travel: a tab change while the dock is hidden (Focus, Settings, a pushed page, the first-run gate), a resize or orientation change, a text-size change and the program editor bar swapping in for the floating dock (a `ResizeObserver` on the dock and its buttons, plus `resize`, re-place it). A snap that lands while a lens is in flight drops that lens and mounts a new one, so there is never more than one |
| N1, the fallback and the rest paint: what the button paints and what the lens paints | `styles.css` (`nav button.active`, `.dock-lens`, `nav[data-lens]`) | `nav[data-lens]` is set when the lens is first placed; until then (before boot, with the script not run, a dock that has never been on screen) the active button paints the whole lens itself, as it always could. Once it is set the button paints no pill or shadow. Floating dock: the lens is the pill (`--dock-pill`, `--elevation-nav-indicator-shadow`) and the button keeps its own 1px selected ring at rest; while the lens is in the air (`data-lens="travel"`) the ring rides on the lens (`.dock-lens::after`) and the destination button sets its own aside, so there is one ring on screen, as N3 does for its indicator. Program editor bar: the button keeps painting its whole selected paint at rest (fill, `--elevation-selected-shadow` inset ring and 1px border are one box there) and the lens is hidden; the lens (`--control-selection-active-bg`, the inset ring and the 1px selected border) is visible only while it is in the air, and the destination button sets its own aside for that time | n/a: with no travel the button's ring is its own on every frame | Both themes are a token swap. The old `nav::before` pill that slid on a CSS transition (`--dock-i`, `--dock-col`, `--dock-row`) is gone, so the stylesheet no longer moves anything |

The lens is placed on the active button's border box, read from layout (`--lens-x`, `--lens-y`, `--lens-w`,
`--lens-h`), so it follows the grid at four columns at every text size and in the editor bar alike. A
pressed button is scaled (`nav button.is-pressed`); the placement divides that scale back out so a tap never mounts
the lens on a shrunken box. The floating dock offsets the lens with `translate`, as the pill was offset with a
transform, so the pill is painted where it always was (a fractional column is not pixel-snapped the way the
button's own box is; the editor bar offsets with `left` and `top`, so it snaps as the button did). The proof is the
`N1` sections of `test/motion-integration.mjs` (`REPFORGE_MOTION_ONLY=dock`).

The large-content viewer (ADR 0023 choice 10) has no motion of its own. In the dock's large-text state a touch held
450 ms (`DOCK_VIEWER_HOLD_MS`) on a tab shows `.dock-viewer` at once; a touch that moves more than 10 px first is not a
hold. While it is up, the touch's moves are the viewer's (`touchmove` is not passive, so the page does not pan), it
follows the tab under the finger, and lifting is that tab's own click, so the lens travels as for a tap. A lift off
the dock or `touchcancel` removes it and selects nothing. Under reduced motion it is the same. The proof is phase 5
of `test/native-feel.mjs`.

## Scroll-edge bar and tab re-tap (Plan 075 phase 3)

ADR 0023 resolves the audit's navigation findings (F-9, F-11) in the existing
root pages. No runtime or vocabulary is added; one `IntersectionObserver` per
page replaces a per-frame scroll handler, and the dock's own click handler
gains one early branch.

| Addition | Owner | Trigger | Reduced-motion/transparency path | Notes |
| --- | --- | --- | --- | --- |
| The scroll-edge bar: a transparent `.topbar` overlay on Today, Progress, History's list and Program's ledger, each holding an `aria-hidden` mirror of that page's own `h2.page-title` | `index.html` for the markup; `app.js` (`mountTopBars`) for the one `IntersectionObserver` per page; `styles.css` (`.topbar`, `.topbar__bg`, `.topbar__title`) for the drawing | Each observer watches its page's `h2.page-title` with a `rootMargin` shrunk by the bar's own measured box (read once, from Today's bar, which is the active page at boot), so the callback fires only when the title's bottom edge crosses under the bar, not on every scroll frame | `prefers-reduced-motion` drops the 160ms opacity fade to a toggle (`transition:none` on `.topbar__bg`/`.topbar__title`); `prefers-reduced-transparency` swaps `--bar-glass` for `--bg` and removes the blur, in the same injected style as the dock's own override (`motion-layer.js`, `installPreferenceStyles`) | The page's trailing actions are the bar's buttons (owner-approved bar-actions mock, 2026-10-23): pinned (`position:fixed`) in the bar's trailing slot above its material, in the same place large or collapsed, and on a moving page they move with it; the large title starts below the bar's 44px row. No bar under a sheet (`body.is-sheet-open`), on a pushed-over or pushed-under page, once the Program editor replaces the ledger, or on History's session page, which hides its own pagehead the same way. The title caps at 21px under large text (`font-size:min(var(--font-size-body),21px)`), as iOS bars do |
| Tab re-tap: tapping the dock's own current tab is not a navigation | `app.js` (`dockRetap`, called from the dock's click handler before its ordinary tab-switch branch) | The tapped button already carries `.active`. A History session page (`#history.is-session-page`) returns to the list through its own `[data-history-back]` control, exactly as its Back does; any other root page scrolls to its top (`scrollBehavior()`) | Instant under reduced motion, because `scrollBehavior()` reads the same live preference every other scroll-into-view call in `app.js` does | Switching to a different tab is untouched: `dockRetap` returns `false` and the existing branch runs exactly as before. The dock itself, its buttons, the 140ms view fade (N2) and the N1 lens are unaffected |

## Reduced motion

`prefers-reduced-motion` is read live in one place and honoured on every path.
It is an alternate state, not a slower animation: the sheet returns to rest
immediately, the deck snaps, a disclosure is fully open on the next frame, rows
do not slide into place, and the drag library's drop, keyboard and reorder
animations are switched off rather than shortened. In every case the state
change and the information it carries are identical — nothing in the app depends
on an animation to say what happened.

**Amended by ADR 0023 (2026-10-22, audit F-18).** Cutting a sheet in and out in
one frame proved harsher than reduced motion asks for. Under reduced motion a
sheet and its scrim now cross-fade in place over 170ms: opacity only, no travel,
on opening and on closing (the close waits for the fade before the sheet is
hidden). It is the one exception to the global reduced-motion kill in
`styles.css`, so it is written `!important` against it. Pushed pages take the
same cross-fade since Plan 075 phase 3 (Page push section). A drag still places a sheet under the thumb
and the release still jumps to rest. Everything else in this section is
unchanged: no spring, deck slide, slot or reorder runs.

## Sheets (Plan 075 phase 2)

ADR 0023 resolves the audit's sheet findings (F-8, F-18) in the existing sheet
owner. No runtime or vocabulary is added.

| Behaviour | Owner | Notes |
| --- | --- | --- |
| Detents: a sheet with `data-detents="medium large"` (Why, Privacy) rests at medium, with 52% of the visible band showing, and a drag takes it to large and back | `styles.css` draws both rests (`.sheet[data-detents~="medium"]`, `[data-detent="large"]`); the gesture owner in `motion-layer.js` (`sheetDetents`, `sheetPointerEnd`) chooses one and names it | Medium is the sheet's height less 52% of `--vvh`, never below zero, so a sheet whose content is shorter has one rest and doesn't open half-empty. The release is projected (`projectMomentum`) and snaps to the nearest detent on `gestureSettle`; the stylesheet's rest equals the spring's target, so the hand-off doesn't move it. Below large the sheet's scroller (`[data-sheet-scroll]`) is held, so a drag in the body moves the sheet. Opening clears the detent |
| Rubber-band above the highest rest | `motion-layer.js` (`trackSheetGesture` `top`, the layer's `rubberband`) | On every sheet. An upward drag is the sheet's on its rail, or below its highest detent; elsewhere it stays the content's scroll |
| A flick down from the lowest detent dismisses | `motion-layer.js` (`SHEET_FLICK`, 1.1px/ms) | Beside the existing projection to the commitment distance |
| The stylesheet fallback (no runtime) | `app.js` (`sheetDragMove`) | Pushes from the resting detent and returns to it; it doesn't change detent |
| Reduced motion | `styles.css`, `app.js` (`SHEET_FADE_MS`) | The 170ms cross-fade recorded above |

## Gesture interruption follow-up (2026-11-08)

The release path now drops velocity once a pointer has been still for 100ms
for both sheets and Focus, matching the interactive back-swipe's existing rule:
a paused short flick cannot silently commit. Sheet actions no longer double as
drag rails; the note textarea's intentional touch swipe remains available.
A rest dial whose sheet closes or whose pointer capture is lost clears its
turning state, so its next gesture works. Gesture-committed sheet exits stay
mounted until the velocity spring reaches the edge and are re-grabbable;
tap/scrim/Escape closes retain the established stylesheet transition.
Browser coverage: `test/sheet-swipe-dismiss.mjs`, `test/focus-navigation.mjs`,
and `test/rest-timer.mjs`. Physical iOS/Android feel remains an owner gate
in `docs/design/interaction-runtime-device-matrix.md`.

## Focus swipe claims the touch (2026-11-19)

Owner report from an iPhone: the swipe between exercises sprang back to the
same exercise unless it ran in one particular way. The card's content
(`.fcard__context`) is a vertical scroller with `touch-action: pan-y`, which
stops only a sideways native pan. A vertical one could still start at any point
of the touch, and on iOS it did so partway through a sideways drag that
wandered off level: the pointer was cancelled after the deck had already locked
and moved, and `pointercancel` correctly settles home. The deck now takes the
touch when it takes the drag: `motion-layer.js` listens to `touchmove` on
`#workout` (not passive) and, from the 10px horizontal lock on, prevents every
move of that touch, so no native pan can start wherever the swipe began. A tap's
wobble stays under the lock and a vertical drag is never claimed, so the content
still scrolls and controls still tap. Thresholds, physics, reduced motion and the
`pointercancel` rule are unchanged; the no-Motion fallback is unchanged.
Browser coverage: `test/focus-navigation.mjs` (CDP touch at 390 and 320 from the
prescription, hero, reason copy and set table; a vertical drag; a wobbly tap).
Chromium never cancels a sideways drag under `pan-y`, so the proof is the claim;
feel on an iPhone remains the owner's device check.

## Known residuals

- ~~**Re-grabbing a sheet mid-settle starts from rest.**~~ Implemented by the
  Apple follow-up: `takeover()` stops the spring without clearing its
  presentation value, and the next tracker adopts that pixel as its origin.
## How the Motion guidance was obtained

`motion.dev` is unreachable from this environment (blocked by the egress
policy), so the official **Motion AI Kit** was taken from its published package,
`motion-ai@14.1.0` — the same skills the kit installs: the animation
best-practices set including the vanilla-JS rules, the CSS spring/bounce
guidance, and the MotionScore audit procedure. The API surface was checked
against the pinned `motion@13.2.0` package's own types and dist rather than from
memory.

Two things the kit gates behind Motion+ were not available and are not
guessed at: the MotionScore methodology resource and a runtime `npx motionscore`
audit both need the Motion+ MCP server, which is not connected here. No
MotionScore grade is claimed anywhere in this PR. The timings quoted above are
measured in `test/motion-integration.mjs` against the real runtime.

## What is not covered by an automated test

Contract tests cover the pins, the offline shell, the load order, the layer
boundary, reduced motion, interruption and every reorder path. Four things are
left to a person on a real device:

- Whether the spring settings *feel* right on a low-end Android phone under
  load, as opposed to settling within the times measured here.
- Whether the drag's auto-scroll picks up at a comfortable distance from the
  edge of a long day list held in one hand.
- Whether the drop animation reads correctly against a screen reader's own
  pacing when both are running.
- Whether M1, the shelf value moving with a pad tap, reads as busy after thirty
  taps on a phone held in one hand (pending device check). If it does, the one
  switch moves to the 80ms crossfade; record the outcome in the device matrix.

Plan 055 compact-screen correction: the card context (exercise heading and ledger)
can scroll above the fixed active-set controls. The ledger retains a 112px
minimum, enough for its column heading and one complete previous-set row. Both
gesture owners yield vertical movement when either context or ledger scrolls;
horizontal paging retains its existing physics. The context is a named keyboard
region, and inert peeks have no tab stop. Safe-area browser emulation is automated
evidence; physical one-handed review remains an owner gate.

## ADR 0023 phase 4 controls

| Owner | Interaction | Decision |
| --- | --- | --- |
| `styles.css` | Switch off track and pressed knob | Light track and required inset ring; the existing press-release path stretches the knob, with no stretch under reduced motion. |
| `motion-layer.js` | Settings segmented thumb | Existing `animateIndicator` and `layoutShift`, including live retargeting; tap and arrows share the same selection path as drag. Without Motion the choice and thumb update immediately. |
| `motion-layer.js` | Rest and smallest-load-change buttons | No value animation. Hold after 400ms, then repeat every 90ms and every 45ms after twelve steps. Release, leaving, cancellation, scroll, blur and visibility changes stop the hold. |
| `app.js`, `motion-layer.js` | Focus action sheet | Grouped session actions and separate Cancel. `navPush` opens and closes it; the stylesheet remains the runtime fallback. Reduced motion uses the shared 170ms sheet cross-fade without travel. End without saving opens the existing confirmation. |
| `app.js`, `program-editor.js`, `motion-layer.js` | Row context menu | 450ms hold cancelled by 10px movement. The inert preview lifts to 1.03 on `gestureSettle` while the menu grows from scale .6 under the row's centre, over a 25% paper wash and 12px blur rather than a dimming scrim (the prototype's `N.menu`), and the held finger can slide onto an item and release to select (`trackContextSlide` in the motion layer; `app.js` supplies the items and handles the chosen value). Right click, Shift+F10 and the actions button share the same menu; on Today and editor exercise rows that button shows only to keyboard focus, as the prototype's rows have no ⋯. Native dialog owns focus and inertness, including over the editor sheet. Reduced motion omits the lift and travel. |

If the motion layer itself cannot load, Settings keeps the native selects and
typed numeric fields; it hides the enhanced controls.

The two vendored runtimes and their bundled exports stay unchanged. The PR-lane journeys live in
`test/native-feel.mjs`. Chromium only, not device evidence.

### Fidelity pass (owner gate, 2026-10-23)

Pressed rows, pads and menu items wash with `--row-pressed-bg` (ink 6% light,
white 7% dark), the approved ADR 0023 token, in place of `--well`, which
lightened a pressed row in light. The day picker's check lands with an opacity
fade and a `--ease-press-release` scale from .6, as the prototype's does; reduced
motion shows it at once.


## Plan 084 profile navigation

The Today ring and per-lift rows open saved evidence through the existing
page push and Back owners. The stage reader registers its Back control with
the shared history/edge-swipe path; reduced motion keeps the existing page
cross-fade. Scope comparisons live inside Overview’s tab panel, so Strength
and Review remain reachable without acknowledgment. The two static rings
acknowledge only the displayed identity set. Today and Overview paint the new reading directly;
there is no fill tween or backward drain in PR 2. Finish motion stays in PR 3.


## Plan 084 saved-profile finish

The existing #736 finish/finding slot adds the same saved-profile projection on
both sides of the acknowledged save. Its arc moves once, linearly over 500ms,
through `RepForgeMotion.fillSavedProfile`, with the saved evidence reason beside
it. The final arc is already in markup; Web Animations only overlays the old
reading while it moves forward. This is evidence continuity, without a colour
reward, overshoot, sound, or another block reveal. The totals keep their existing
separate 600ms ramp. No vendored runtime export changes.

Reduced motion, an unavailable layer, a hidden document, unchanged evidence and
a return from Overview show the final arc immediately. Closing or redrawing the
summary cancels its run and reveals that final arc. A WeakSet of in-memory summary
objects prevents return-path replay; no preference or durable record is added.
The only motion trigger is a successful save receipt. Findings remain adjacent
and never enter the projection. The production-save proofs live in
`test/profile-finish-browser.mjs`, composed into the existing profile owner.

### Past zero

Focus swaps the Reps left chips for partial-rep chips after a confirmed zero.
The entering group fades and translates 24 px over 240 ms on the approved
curve. The shelf stays in place and the chips accept taps during the animation.
Reduced motion swaps the group immediately. Focus transfers to the selected
chip or to zero. DraftV2 stores the count with the set and the chip page stays
in presentation state.
