# Storage, state and device preferences

Owners: `durable-state.js`, `workout-draft.js`, `warmup-suggestions.js`, `rest-timer.js`, `app.js`, `index.html`, and `styles.css`.

## Durable state, journals and DraftV2

Durable state is mirrored in `localStorage` (`repforge_v1`) and IndexedDB (`repforge` / `kv`). While state writes wait on the cross-tab lock, immutable unversioned write-ahead entries under the `repforge_pending_v1:` key prefix preserve their order for boot-time replay without claiming durable revisions. The un-suffixed `repforge_pending_v1` key is read only for legacy-journal migration.

An in-progress DraftV2 workout lives in `localStorage` under the historical `repforge_draft_v1` key and is acknowledged by `repforge_draft_v1:v2-checkpoint`; the checkpoint records a pending publication, committed aggregate, pending removal, or tombstone. `repforge_draft_v1:recovery` retains raw bytes when canonical storage or its checkpoint cannot be trusted. Draft commands use the cross-tab lock and compare-and-swap on draft identity plus revision; the whole aggregate is the durable value, and the checkpoint is authoritative during rollback or legacy-writer races.

Legacy flat drafts remain readable for the cache-upgrade window and are migrated once, while an older worker's later overwrite is retained for recovery and cannot displace an acknowledged V2 value. Compatibility across releases is about stored data, not markup. A release's `app.js` boots only against its own `index.html` shell (Plan 064 changed the shell's markup and ids), so a legacy-writer fixture that runs an older `app.js` serves that release's shell with it. Destructive program changes use a provisional `_storageDraftTransaction` marker plus queued `repforge_draft_v1:pending:` writes and short-lived `repforge_draft_v1:closing:` ownership markers, so a newer draft either survives with the old program or the exact captured draft is cleared/replaced atomically. While such a transaction's `repforge_draft_v1:closing:` marker exists and its journal or `_storageDraftTransaction` marker names it, its clear or replacement of the captured draft is provisional, and the captured draft is still the acknowledged value for every draft write: a draft write compared against the cleared or replaced bytes, such as a workout started because no draft was visible, is refused as `stale`, and the transaction settles on its own (#888). Other state transactions still read the clear as done.

A workout discarded in one tab must not be finishable from another tab that still shows it (owner ruling, 2026-11-29: discard wins). That tab's finish is refused, logs nothing, and the tab is told the workout is gone. **Not yet implemented:** the code treats a `clear-draft` whose draft is already absent as satisfied, so the stale tab's finish still commits and logs the session (`docs/backlog.md`, Bugs after alpha).

For the reconstructed write-path inventory and result-state table, see [`docs/durable-state-reconstructed-model.md`](../durable-state-reconstructed-model.md).

## Appearance and device UI preferences

Appearance (System/Light/Dark) is the one visible setting that is not a setting: it lives in the device-only UI prefs (`repforge_ui_v1`, key `theme`), so ordinary backup import excludes it and it never enters a state proposal or the setup-link allowlist. The approved one-hour install transfer is the single exception that includes UI preferences (`docs/adr/0013-temporary-install-transfer.md`). `app.js` resolves it to `<html data-theme>`, an inline snippet in `index.html` replays it before the first paint, and `styles.css` reads nothing else — dark is a `:root[data-theme="dark"]` token swap, so a new rule must name tokens rather than colours. See `docs/adr/0009-appearance-setting-dark-theme.md`.

When adding or changing device UI preferences, check both install-transfer clone fidelity and destination eligibility. Automatic presentation metadata must not make an otherwise fresh destination ineligible for transfer; explicit user choices and unknown or malformed records must remain protected. Exercise both acceptance after normal boot and reload and refusal through the production import path.

## Suggested warm-ups (Prelude)

Suggested warm-ups (Plan 085, "Prelude") live in the DraftV2 exercise's versioned `warmupPrelude`, outside `setOrder` and `sets`, so they take no working ordinal and reach no total, record, completion or progression input. Completed steps project into History as warm-up rows (`origin: "suggested-warmup"`, `set: 0`, `warmupOrdinal` 1–6).

What a saved session taught the suggestion lives in two optional durable maps: `warmupObservations`, keyed by saved session id and naming rows by natural selectors (never row ids), and `warmupPreferences`, one reset token per comparable lift. Both are the lifter's own record: backups and the install transfer carry them, a present nonempty or malformed map protects a transfer destination, history delete and edit prune them with their rows, and `warmup-suggestions.js` (pure) is the only policy. `WorkoutDraft` owns their validators and resolver; the transfer contract and the Worker call the same functions.

## Armed rest clock

The armed rest clock is kept on the device so it survives the app being killed: `localStorage` (`repforge_rest_v1`: the draft id it started in, a rest id, its deadline or held remainder, its length, exercise and whether its bell has rung, and an expiry at the moment its count-up would pass the one-hour cap). Only that draft restores it, and an expired record is dropped at restore. It is never exported, transferred, logged or put in a setup link, and a fresh destination holding only it stays eligible for transfer (`test/install-transfer-import.mjs`).

Ending the rest removes it; ending the workout or its draft, and replacing the state it belongs to (discard, clear, delete log, backup replace, transfer, activation), removes it for the device. Tabs share one rest: the bell rings once across them, and a rest ended in one tab ends in the others. `rest-timer.js` owns the record format and store and receives its storage objects from `app.js`.
