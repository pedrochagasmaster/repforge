# Program entry flow

The production flow follows the owner's 2026-11-28 direction c decision in
[ADR 0020](adr/0020-onboarding-candidate-b.md). `program-entry.js` owns the
semantic route order; `app.js` renders it and commits activation.

## Entry routes

Landing's primary action opens Generate at `desired_result`. It does not open
the chooser, an entry guide or an intro screen. Other ways to start opens the
chooser, whose Generate, Build and Import buttons enter their routes immediately.
Settings and the no-program surfaces can also open that chooser. A saved setup
keeps its resume or recovery decision; choosing the primary landing action must
not reset an existing route or its result.

| Route | Authorship | Production destination |
|---|---|---|
| Recommend (Generate) | Taurifer chooses the prescription from the lifter's answers. | Questions, then the editable result. |
| Build | The lifter writes days, exercises and prescriptions. | Name and day count, then the editor. |
| Import | The lifter brings a program file or uses the free-form handoff. | Source, validated import review, then the editable preview. |
| Shared | A setup link carries another person's program and allowlisted settings. | Consent gate, then the editable preview. |

Custom and Browse remain internal contract vocabulary for retained data and
callers. The production chooser does not offer them.

## Generate questions

The required six, in order, are `desired_result`, `background`, `days_per_week`,
`session_length`, `environment`, `equipment`. Single-choice answers advance on
the tap. Equipment is a multi-choice screen with Continue.

Then come `split`, `muscle_priorities`, `exercise_preferences`, `deload`,
`abilities`, `weight`, `sex`, `birth_date`, `height`, `cardio_experience`.
The split screen asks only when the day count offers two or more weekly
structures; otherwise `auto` stands and the step is passed. Build my program is
on every optional screen, so the fast path is the six required questions, the
first optional screen, Build my program, the result and Use this program. Build
keeps the answers already given and applies the defaults the skipped screens
would have shown (the recommended split, the deload on), so it generates the
program the earlier flow produced when every optional screen was passed
unchanged. Building leads to result, where the lifter reviews and edits before
Use this program.

Back preserves answers and follows that order. On a first open, Back from the
first Generate question returns to landing; opened from Settings it returns to
the chooser. A saved draft resumes on its step with its answers kept. A saved
`intro` resumes at `desired_result`, and a draft saved after a required question
it never answered (the earlier order asked the Basics first) resumes on the
first unanswered required question. No activation route asks how to log
effort. A new device keeps its words default, and a shared program keeps its
validated shared setting.

## Other route transitions

| Route | Forward path | Back from the editing surface |
|---|---|---|
| Build | `entry -> build_setup -> editor` | `editor -> build_setup` |
| Import | `entry -> import_source -> preview` | `preview -> import_source` |
| Shared | Consent gate, then `preview` | Keeps the shared proposal's consent boundary. |

Cancel, replace and start over use the existing confirmation dialogs. Setup
answers and edits stay in the draft until explicit activation. The generator,
setup-link format and import eligibility do not change with this screen order.

## Context and draft ownership

Reusable programming context and the setup draft are different records.

- Reusable context belongs to the user, is included in full backup, and is
  omitted from program export and setup sharing.
- The setup draft snapshots route answers, service versions, result selection,
  preview, timestamps, and the active-program revision observed at start.
- A later setup may prefill reusable context, but the UI must require review of
  result, schedule, environment, consistency, and constraints before compiling.
- Starting over deletes only the setup draft.
- Corrupt, oversized, too-deep, or unsupported drafts fail closed and leave the
  active program, reusable context, history, and import source unchanged.
- A saved old-version preview stays readable. The application must not silently
  regenerate it under new rules.

The pure module normalizes these records. The production entry adapter owns the
`repforge_program_setup_draft_v1` key and persists the owned draft through the
existing storage lock. Activation remains a separate explicit transaction; no
draft edit changes the active program.

## Service boundary

The original Wave 1 tests state-machine behavior with injected fixture
services. Those services document the historical compiler and catalogue
contract; the shipped production route now uses the Plan 047 compiler and
catalogue through `program-entry-adapter.js`.

- The compiler receives normalized answers and an explicit version set. It
  returns candidates, diagnostics, a complete preview snapshot, and a stable
  fingerprint.
- The split service returns zero to two compatible choices and identifies its
  deterministic default.
- The catalogue returns only complete, executable, tested versions marked for
  browsing. It owns card facts and mismatch explanations.
- Import and shared adapters return validated preview handoffs. The state
  machine never reads a file, URL, fragment, cookie, DOM node, or global.

The same normalized inputs and versions must produce the same semantic result.
Changing a named input permits recompilation. Calling the same service again is
not a reroll.

## Activation boundary

The state machine reports readiness; it does not activate a program. Before a
production adapter commits activation, it must compare the draft's
`activeProgramRevisionAtStart` with live durable state.

- Equal revisions allow the existing activation transaction to proceed.
- Different revisions move the setup to `activation_conflict` and require a
  fresh review.
- Cancel, Back, preview edits, route switches, reload, resume, and start-over
  never archive or replace the active program.
- First-run activation uses **Use this program**. Existing-program activation
  uses **Archive current program and use this one**.

This boundary preserves Taurifer's current transition and workout-draft
protections instead of introducing a second commit path.

## Legacy answers

Legacy answers are reviewable hints, not new factual claims.

| Old answer | Prefill or hint |
|---|---|
| Goal `hypertrophy` | Prefill desired result `muscle_growth`; require review. |
| Goal `strength_hypertrophy` or `strength` | Prefill `balanced`; require review. |
| Goal `beginner_consistency` | Leave desired result unanswered. Preserve a legacy hint. |
| Self-rating `beginner`, `intermediate`, or `advanced` | Preserve a legacy hint. Ask structured-program time. |
| `daysPerWeek` from 2 through 6 | Prefill days and require schedule review. |
| Vague `sessionLength` | Preserve a hint. Ask for 30/45/60/75/90+ minutes. |
| Exact known equipment semantics | Prefill a reviewable environment mapping. Unknown values remain hints. |
| `splitType` | Keep only for Custom and only if the injected split service still accepts it. |
| More than two priorities | Preserve the whole legacy hint and require a new choice. Never truncate it. |

Historical `programMeta` is unchanged. New provenance begins only when a new
draft is created.

## Historical production integration gates

The following list records the historical gates that governed the transition
from the Wave 1 fixture handoff to production. Plans 045, 046, and 047 have
landed, and the Plan 048 production route now consumes those contracts:

1. Merge Plan 045 before adding semantic telemetry calls.
2. Merge Plan 046 before exposing progression choices in the manual editor.
3. Merge Plan 047 before connecting Recommend, Custom, Browse, or Build to real
   program output.
4. Replace the legacy DOM only after pure, browser, accessibility, privacy,
   screenshot, and physical-device gates cover the new route.

The production adapter must continue to honor the local-first and shared-setup
rules in [AGENTS.md](../AGENTS.md), the owner decisions in the
[decision register](product-grilling-decision-register.md), and the strategy in
[the business and product thesis](business-product-thesis.md).

## Production UI integration handoff (historical Wave 1 contract)

Wave 1 is complete. This section preserves the contract that the production
slices consumed; its runtime implementation now lives in the shipped entry
adapter and application. Editing this section alone adds no runtime code.

### What Wave 1 delivered

- `program-entry.js` — the dependency-free `RepForgeProgramEntry` module. It
  exposes `SCHEMA_VERSION`, `CONTEXT_SCHEMA_VERSION`, `MAX_CONTEXT_BYTES`,
  `MAX_DRAFT_BYTES`, `ROUTES`, `ROUTE_STEPS`, and the pure functions
  `createState`, `selectRoute`, `setAnswers`, `setResult`,
  `normalizeProgrammingContext`, `normalizeSetupDraft`, `migrateLegacyAnswers`,
  `validationIssues`, `advance`, `back`, `resumeSetupDraft`, `updateTimestamp`,
  `startOver`, and `activationReadiness`. Every function is pure: it clones its
  input, never reads a global, DOM node, file, URL, or clock, and returns a new
  frozen-shape value or a typed failure.
- `test/fixtures/program-entry-services.mjs` — `createFixtureServices()`
  returning `splitChoices`, `compile`, and `browseCatalogue`. It is a
  test-only description of the future service contract, never a shipped
  generator.
- Coverage: `test/program-entry.mjs` covers the pure graph, schemas,
  migration, resume, switching, and stale drafts; production service behavior is
  covered by `test/program-entry-production-adapter.mjs` and
  `test/program-entry-browser.mjs`. The test-only fixture remains only as a
  deterministic generator/model input for
  `test/generative/properties/program-entry.mjs` with
  `test/generative/model/program-entry.mjs` (seeded route/switch/resume/
  restart/conflict journeys with active-program byte-equivalence invariants).

### Fixture service to production service swap

A production service must return the same shapes the fixture returns. Only the
source of the data changes.

| Service | Fixture stand-in | Production source | Invariant that must hold |
|---|---|---|---|
| `compile(mode, answers, versions)` | Deterministic FNV fingerprint over sorted inputs | Plan 047 family selection plus the Plan 047 compiler through the Plan 046 engine | Same normalized answers and version set produce the same candidates, diagnostics, preview snapshot, and fingerprint. |
| `splitChoices(answers)` | Static frequency map, first choice is default | Plan 047 recipe metadata for the resolved family and frequency | Zero to two choices, exactly one default, and every returned split is compiler-approved for that frequency. |
| `browseCatalogue(context)` | Three hand-authored entries, one disabled | Plan 047 compiled catalogue metadata | Only `browse && complete && executable && tested` versions appear; card facts and mismatch text come from Plan 047, not a second UI algorithm. |
| Import handoff | `{ importReady: true }` answer plus a `setResult` snapshot | The existing import review/mapping adapter | `program-entry.js` still never reads a file or decodes a payload; it receives a validated preview handoff. |
| Shared handoff | `{ sharedReady: true }` answer plus a `setResult` snapshot | The released [ADR 0007](adr/0007-shared-setup-links.md) shared-setup adapter | First-run precedence and consent are unchanged; personal context never enters a shared or exported payload. |

### Ordered production slice consumption

The production slices map to
[Plan 048](../plans/048-program-entry-onboarding-redesign.md) Slices 2–7. Each
slice consumes Wave 1 as follows and must not point a public route at a
partially built next slice.

1. **Entry hub and shared context (Slice 2).** Render `entry` plus the
   `desired_result`, `background`, `schedule`, `environment`, and `priorities`
   steps against `ROUTE_STEPS`, `validationIssues`, `advance`, and `back`. Own
   the `repforge_program_setup_draft_v1` key and call `normalizeSetupDraft`,
   `resumeSetupDraft`, `startOver`, and `updateTimestamp` for durable state.
   Prefill from `migrateLegacyAnswers`; use the Plan 048 compiler path for
   every supported setup route.
2. **Recommend and common preview (Slice 3).** Swap the fixture `compile` for
   the real Plan 047 + Plan 046 path. Feed `setResult` with the compiled
   snapshot. Activate through the existing transition journal after
   `activationReadiness` returns `ok`; route a revision mismatch to
   `activation_conflict`.
3. **Custom (Slice 4).** Add the `custom_shape` step backed by the real
   `splitChoices`. Prove no reroll: calling `compile` again with unchanged
   inputs must not change the fingerprint. Never surface set-volume, RIR,
   rep-range, or deload math.
4. **Browse (Slice 5).** Render `schedule`, `environment`, `catalogue`, and
   `preview` using the real `browseCatalogue`. Disabled and future entries must
   never reach the step.
5. **Build, Import, and shared convergence (Slice 6).** Build uses
   `build_setup` then `editor` with real empty day containers from Plan 047
   structure; the manual editor offers only Plan 046 strategies. Route Import
   and shared setup through the same `preview` and activation path without
   changing released payload handling.
6. **Legacy removal and hardening (Slice 7).** The obsolete `onbStep`,
   `onbAnswers`, and embedded generator APIs are removed; retain only the
   migration and import compatibility needed for existing data.

### Gates before legacy DOM removal

- Plans 045, 046, and 047 are merged to `main`; this branch has merged current
  `origin/main` with an explicit merge commit.
- The pure entry suite, production adapter suite, `program-entry`
  generative suites, and production-backed browser journeys pass, including
  first-run, install modes, shared setup, and session summary ownership.
- Accessibility, privacy/leakage, and full light/dark screenshot catalogue
  regenerated for every route at 320 px and representative phone/tablet/desktop
  widths, in PT-BR and English.
- iOS Safari/VoiceOver and Android Chrome/TalkBack manual checks on the exact
  release build for first run, returning user with an active program, valid
  shared link, and invalid shared link.
- Service-worker `CACHE` bumped and `?v=NN` revisions moved in lockstep for any
  newly precached module.

### Historical Wave 1 non-deliverables

- No second temporary production generator was part of the Wave 1 handoff.
- Wave 1 changed no `app.js`, `index.html`, `styles.css`, `i18n`, `sw.js`, or
  telemetry file; the later Plan 048 production integration does ship changes
  in those surfaces.
- No public route pointing at a placeholder or unbuilt slice.
- No Pro, paywall, participant-only flow, or future-family teaser.

## UI overhaul reconciliation (Plan 049)

The route, step-ID, draft-ownership, and activation contracts above stand.
Four refinements are specified by later overhaul plans, not here: the merged
recommendation result and editable preview (G-79, Plan 054), the adaptive
shared-link landing (G-37, Plan 054), the install timing and contextual-guide
registry (G-39–G-40, G-48–G-49, Plans 053–054), and the per-row Share repair
routing (G-45, Plan 057). Until those plans land, this document remains the
accurate description of the shipped entry flow.
