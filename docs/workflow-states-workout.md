# Workout and draft recovery: observed workflow states

Verified against `b935fe90890d5474c17bc01cd8b5aa73de3e3124` (main). This is a characterization, not an approved replacement machine. The labels in the tables that are not quoted code values are analytical groupings, not new stored enums. In particular, save phase, durable draft, visibility and recovery are independent axes; their Cartesian product is not currently validated. The earlier [durable model](durable-state-reconstructed-model.md) is background, not the evidence for this head.

## 1. Workout session lifecycle

### State set and owners

| Axis | Actual values and backing | Source and meaning |
| --- | --- | --- |
| Save | `editing`, `early-confirmation`, `draining`, `validating`, `committing`, `recovery`, `saved` in closure-local `saveState.phase` | `app.js` `WorkoutSession`, `transitions` and `move`; busy means `draining`, `validating` or `committing`. `operation` carries prepared rows, raw draft and result; early confirmation carries draft id/revision. |
| Draft | absent (`activeWorkoutDraft === null`), or DraftV2 with `session.status` `active` / `finishing`; `activeWorkoutDraftRaw` is its raw snapshot | `app.js` `setActiveWorkoutDraft`, `initializeWorkoutDraft`; `workout-draft.js` `create`, `validate`, `reduce`. Canonical bytes and checkpoint are owned by `durable-state.js` `DraftStore`. `finishing` is produced temporarily by save for validation/projection, not normally persisted by that path. |
| Presentation | `workoutActive`, `workoutLeft` booleans | `app.js` `setWorkoutActive`, `presentWorkoutEntry`, `leaveWorkout`, `render`. A left workout may still have a durable draft. |
| Recovery | `draftUiRecovery === null` or a recovery object with `status`, optional `attempt`, retry and copy fields | `app.js` `showDraftCommandRecovery`, `showDraftInitializationRecovery`, `saveWorkoutV2`. Details below. |
| Durable settlement | `DurableOutcome` `kind`: `committed`, `already_committed`, `rejected_conflict`, `rejected_failure`, `deferred_pending`, `degraded_committed`; independent `committed` and `settled` flags | `durable-state.js` `normalizeDurableOutcome`, `executeDraftTransaction`; `state-schema.js` `draftEffectOutcome`, `pendingDraftTransaction`. Only both flags true finish the session in `WorkoutSession.finish`. |

### Transitions observed

Each row assumes the named axis; other axes can remain unchanged. No implied transition exists merely because a UI is visible.

| Current | Trigger and guard | Next | Side effects / evidence |
| --- | --- | --- | --- |
| absent or existing draft | start/enter; `presentWorkoutEntry` waits for prior starts, optional day switch; `WorkoutSession.start` drains writes | ready existing or new active draft, or initialization recovery | `createWorkoutDraft` initializes first; only absent creates with CAS expecting null. Entry refreshes suggestions, sets `workoutLeft=false`, `workoutActive=true`, restores selection. Cancelled pending entry returns before presentation. `startWorkoutDraft`, `presentWorkoutEntry`. |
| active draft | edit command; draft present, identity matches if provided, no blocking recovery/freeze; reducer and CAS accept | active draft at new revision | `enqueueDraftCommand` serializes on `draftWriteTail`, `WorkoutDraft.reduce` checks operation id, expected revision, writer and command; CAS persists, assignment derives mirrors and restores session. Reducer may return unchanged or an error; failed CAS opens recovery. |
| active, visible | leave; pending work drains and `WorkoutSession.leave` accepts | active, left | `leaveWorkout` hides focus, preserves draft; a recovery status/attempt blocks this route. |
| any selected day | request another day; progress requires confirmation; pristine different-day draft is removed without prompt | new day's active draft or recovery | `requestWorkoutDay` calls `clearDraft`, changes `day`, then starts; failed creation leaves the day selection changed. Undo checks `ofDraft`; Undo's progress predicate differs from normal change. |
| editing | early-finish preview with draft | early-confirmation | `WorkoutSession.captureEarlyFinish` captures id/revision; `refreshEarlyFinish` can replace it; `cancelEarlyFinish` returns to editing. |
| editing or early-confirmation | normal save, or matching explicit early confirmation | draining | `canBeginSave` / `beginSave` create one operation; form becomes inert. Other phases reject new save, except safe total failure can reopen editing. |
| draining | queued draft work has drained and operation still matches | validating | `WorkoutSession.finish`; stale early confirmation, missing draft, pending command recovery or invalid/incomplete input returns to editing. |
| validating | validation and `toHistoryRows` succeed | committing | `beginFinish` creates an in-memory finishing copy; `validateForSave` requires finishing and saveable work. The captured original raw and exact destructive clear effect are attached to the operation. |
| committing | durable result has `committed === true` and `settled === true` | saved, draft identity cleared | `commitProposedState` records rows, events, timing and observations; exact draft effect participates in transaction. `finish` resets identity; `saveWorkoutV2` ends rest and shows summary or fallback. `closeSessionSummary` exits to Today. |
| draining / validating / committing | failure with captured raw | recovery | `saveWorkoutV2` calls `WorkoutSession.recover`, exposes copy and retry except on draft conflict. Without captured raw it returns to editing. Accepted partial or unsettled results do not finish presentation. |
| recovery | retry | draining | `retrySave` reuses the same operation, prepared rows and captured bytes; `finish` rejects a changed live draft/raw as stale. `reopenAfterTotalFailure` permits a fresh save only for its explicit safe failure checks. |
| active or recovery | end without saving / discard | absent if removal succeeds | `abandonWorkout` flushes, `clearDraft` uses id/revision CAS and resets identity, presentation and rest. Undo uses CAS expecting null then re-enters (`undoAbandonWorkout`). `discardRecoveredWorkoutDraft` confirms and uses exact identity or legacy raw. |
| saved | next successful start | editing | `WorkoutSession.start` resets saved phase only when creation/initialization returns ready. |
| any open tab | another tab changes canonical draft | local in-memory draft remains until a read or write | `app.js` storage listener handles rest and UI preferences, not draft; next CAS detects stale identity/revision. `initializeWorkoutDraft` / `reloadLatestWorkoutDraft` can adopt current storage. |

### Gaps and candidate section-7 rows

These are observable code paths or permitted combinations, not claims of owner intent. Each proposed restriction, automatic reconciliation, or visible recovery change needs Track F owner approval and a failing test before implementation.

| ID | Concrete current path / gap | Owner decision for later work |
| --- | --- | --- |
| WF1 | `WorkoutSession.dispatch` directly exposes `enqueueDraftCommand`, which checks neither `saveState.phase` nor `workoutActive`. `WorkoutDraft.reduce` guards the draft's `finishing` status, but save's finishing copy is not installed as the active draft. A dispatch can therefore edit an active draft during draining, validation or committing; the form's inert state is a UI control, not a domain guard. CAS and transaction conflict handling still apply. | Whether to forbid/queue commands during save and which inputs survive. |
| WF2 | `clearDraft` and `requestWorkoutDay` do not guard busy save phases. `resetDraftSessionState` clears identity before calling `WorkoutSession.resetAfterDraftRemoval`, whose busy-phase refusal is ignored. An overlapping removal can leave a busy save operation with no active draft; durable CAS/effect guards decide the eventual outcome. `abandonWorkout` calls the same removal after flushing draft writes, not the save operation. | Whether removal/day change must wait for or cancel save, and how to present conflicts. |
| WF3 | `clearDraftUiRecovery` unconditionally invokes `WorkoutSession.clearRecovery`, which moves save recovery to editing; `enqueueDraftCommand` invokes it after any applied command. Only recovery objects with an `attempt` or `refresh-failed` block command dispatch. Thus a save-failed recovery object with no attempt can be cleared by a later successful edit, including after an unsettled save. | Whether edits must remain blocked until settlement or an explicitly safe abandonment of the save operation. |
| WF4 | `render` can set `workoutActive=true` based on raw `draftHasProgress()` without checking `activeWorkoutDraft` or `draftUiRecovery`; `setWorkoutActive` itself has no draft/phase guard. Navigation's click handler also directly sets visibility false without `WorkoutSession.leave`. Presentation can therefore diverge from session/recovery state and bypass leave's recovery check. | Which presentation transitions require a ready draft or recovery resolution. |
| WF5 | `requestWorkoutDay` sets `day` before awaiting `startWorkoutDraft`; if creation fails it returns false with the new day selected and a recovery object, after any old draft was already removed. | Whether day change should be atomic or restore the prior selection, and what to do with the removed draft. |
| WF6 | The storage listener in `app.js` does not adopt draft changes. A tab can show and edit an outdated local projection until CAS detects a conflict; `hydrateWorkoutDraft` uses `loadDraft`, which prefers the in-memory draft. | Whether and when cross-tab changes should refresh the UI or explicitly interrupt editing. |
| WF7 | `WorkoutDraft.reduce` accepts `cancelFinish` on an already `active` draft, incrementing revision, because only the `finishing` case is guarded. The idempotent operation-id check precedes revision and status checks. | Whether to reject redundant cancellation and change replay semantics. |

## 2. Draft recovery

### State set and owners

| Axis | Actual states / backing | Source |
| --- | --- | --- |
| Initialization result | `ready`, `absent`, `module-unavailable`, plus read, parse, migration, CAS and checkpoint failure statuses; parser kinds include `valid`, `stale`, `legacy`, `invalid`, `absent` | `app.js` `initializeWorkoutDraft`, `createWorkoutDraft`; `workout-draft.js` `parse`, `migrateLegacy`; `durable-state.js` `reconcileV2Checkpoint`. Status is returned, not one stored state enum. |
| UI | no object, or `draftUiRecovery` with `kind`, `status`, `attempt`, `retry`, optional `retryAction` / `retryMode` / `retryKind`, copy data and optional discard identity/raw | `app.js` `showDraftCommandRecovery`, `showDraftInitializationRecovery`, `saveWorkoutV2`, `renderDraftRecovery`. Stale command recovery disables retry; initialization enables retry and offers discard only for program kind with identity/raw. |
| Draft checkpoint | absent, invalid/read-failed, or valid `committed`, `pending`, `pending-removal`, `tombstone` | `durable-state.js` `reconcileV2Checkpoint`, `reconcileActiveV2Checkpoint`, `DraftStore.readV2Checkpoint`. These are durable records, distinct from UI and session save phases. |
| State journal / replicas | chosen, first-run, unresolved; journal records and optional `_storageDraftTransaction`, sidecars and closing markers | `durable-state.js` `chooseSnapshot`, `resolveBootReplicasLocked`, `classifyBootJournalAction`, `settlePendingDraftRecord`; `state-schema.js` `pendingDraftTransaction`. Unresolved opens `app.js` `presentStorageRecovery` during boot. |

### Transitions observed

| Current | Trigger and guard | Next | Side effects / evidence |
| --- | --- | --- | --- |
| canonical read | `initializeWorkoutDraft`; canonical or checkpoint unreadable | blocked result | Raw may be retained by `DraftStore.retainRecovery`; caller shows initialization recovery. No active draft is adopted on that failure path. |
| valid pristine stale draft | initialization finds context mismatch and `isDisposableDraft` | absent on successful identity/revision removal; otherwise normal reconciliation/recovery | Early check precedes checkpoint reconciliation; a later stale check repeats the disposal after reconciliation. `initializeWorkoutDraft`. |
| valid draft | context matches, or only durable revision differs and parsing without that field succeeds | ready | `setActiveWorkoutDraft` adopts draft/raw; optional day restore. Otherwise raw is retained and stale/invalid returned. Legacy is migrated and CAS-installed before adoption. |
| checkpoint absent | canonical valid V2 | checkpoint-missing | Retains canonical raw; it is not silently accepted. An absent checkpoint with non-V2 canonical passes through. `reconcileV2Checkpoint`. |
| pending checkpoint | canonical equals new raw | committed checkpoint | `reconcileActiveV2Checkpoint` validates and commits checkpoint under lock. If canonical equals base, it restores previous checkpoint, or completes initial creation when no previous value. |
| pending-removal checkpoint | canonical equals old raw or null | committed checkpoint or tombstone | Under lock it rolls back removal in first case, commits removal in second; write failures return explicit blocked status. |
| tombstone or already saved checkpoint | canonical has bytes | absent canonical if protected cleanup succeeds | `reconcileV2Checkpoint` retains foreign bytes before publishing null; checks saved session against current state log. Failures remain recovery results. |
| command CAS failure | `enqueueDraftCommand` | command recovery | `showDraftCommandRecovery` keeps attempted raw/value and focus. Retry repeats exact CAS via `runDraftRetry`; applied retry adopts draft and clears recovery; stale requires reload rather than retry. |
| initialization recovery | retry | enter/initialize or create again | `runDraftRetry` calls `enterWorkout` with recovery context. `reloadLatestWorkoutDraft` adopts only `ready`, restores selection and clears recovery; other results replace the panel. Copy has no state transition. |
| program recovery with discard identity/raw | user confirms | absent on successful removal | `discardRecoveredWorkoutDraft` uses exact V2 identity/revision or exact legacy raw; failure returns to initialization recovery. |
| journal / prepared transaction at boot | `resolveBootReplicasLocked` under lock | chosen replayed head, compensated/discarded head, or unresolved | Stored transaction is finalized; `classifyBootJournalAction` chooses custom intent, discard, finish successor or replay based on ownership, preconditions and head. `executeDraftTransaction` coordinates effect and snapshots; orphan artifacts must settle. Nonterminal work returns unresolved. Invalid journal entries are cleared. |
| prepared state and draft effect cannot settle | `settleAppliedDraftTransaction` | compensated or pending | `compensatePendingDraftTransaction` writes previous snapshot at next revision and restores draft effect; unsuccessful compensation/finalization leaves recovery pending. `settlePendingDraftRecord` promotes/restores sidecars and clears journal/closing markers only when settlement succeeds. |
| unresolved replicas | `presentStorageRecovery` retry / explicit valid copy choice / confirmed overwrite or start fresh | re-resolve candidate, or first-run after both replicas absent | `resolveBootReplicasLocked` revalidates a selected candidate against the current valid replica; dialog can export raw. Start fresh clears primary replicas and then pending journals; failure stays unresolved. |
| loaded draft | `hydrateWorkoutDraft` | same active identity | `loadDraft` prefers active projection, otherwise parses raw JSON; hydration rebuilds collections/session selection/context and optional day, but does not run initialization or reconcile checkpoint. |

### Gaps and candidate section-7 rows

| ID | Concrete current path / gap | Owner decision for later work |
| --- | --- | --- |
| DR1 | `initializeWorkoutDraft` returns early on read failure, checkpoint failure, stale/invalid or migration failure without clearing a previously active in-memory draft. Callers such as `reloadDraftAfterEffect` do nothing on non-ready results. An old projection can coexist with blocked current storage; `hydrateWorkoutDraft` then prefers that projection. | Whether failed reinitialization invalidates the live draft and how to preserve unsaved input. |
| DR2 | `showDraftInitializationRecovery` computes `discardRaw` for any non-valid parsed raw, but exposes discard only when `kind === "program"`. Other malformed or checkpoint-blocked data can remain retry/copy-only even when raw is available; retry can reproduce the same result. | Which blocked cases may be discarded and what confirmation/data retention is required. |
| DR3 | `presentStorageRecovery` resolves `first-run` immediately if its dialog element is missing, even for unresolved replicas. The boot loop passes that candidate to `resolveBootReplicas`, which only accepts a matching chosen candidate for unresolved state, so it can repeatedly return unresolved rather than progress. | Whether to provide a separate blocked fallback; no silent overwrite should be assumed. |
| DR4 | `resolveBootReplicasLocked` calls `clearPendingJournal` for invalid journal entries without checking its return before continuing. A failed cleanup can leave an invalid journal while boot continues. | Whether unresolved cleanup should block boot or surface a recovery action. |
| DR5 | `presentWorkoutEntry` clears UI recovery immediately after a ready initialization and before awaiting suggestion refresh; a cancelled pending entry can then return without opening the workout. The recovery panel and navigation are not one atomic transition. | Whether recovery should remain until entry and refresh have completed, and how refresh errors should be presented. |

These rows do not establish that every combination is reachable through every UI route. They identify the specific unchecked boundaries for F0c characterization and owner review; no behavior is changed by this document.
