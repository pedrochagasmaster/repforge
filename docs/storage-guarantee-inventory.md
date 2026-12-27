# Storage guarantee inventory

**Plan 089, Track D, Packet D1.** This is a study of the implementation at `32bdc6e34`; Track D stops at a proposed ADR in D3. This packet makes no storage code changes.

The main training-state snapshot is replicated in localStorage and IndexedDB; the workout draft, checkpoint, transaction journal and coordination records are in localStorage. They are not two independent backups of the draft. The guarantees below describe the implemented protocol and its tested conditions, not an unconditional promise that a browser has flushed bytes to physical media. Browser eviction, loss of both stores, unavailable storage, and arbitrary older writers are outside a two-replica guarantee. A successful API write cannot prove survival of every Safari/iOS partial flush or device failure. The [reconstructed model](durable-state-reconstructed-model.md) describes the outcome contract in more detail.

Tests cited are evidence for exercised cases, not proofs of all possible schedules. The [generative model](../test/generative/model/draft-store-model.mjs) checks DS0–DS8 over bounded generated traces; its [known failures](../test/generative/regressions/draft-store-known-failures.mjs) deliberately record specific counterexamples instead of failing the run. The [backlog](backlog.md) records the open defects. Where a target invariant has a known exception, it is stated below rather than presented as unconditional.

## G1 — Replica selection and repair

- **Guarantee:** On boot, two valid snapshots of different `_storageRevision` select the higher revision; a valid snapshot with an absent peer is selected; repair of the peer is attempted. Equal-revision divergent content, a valid peer paired with a failed or invalid read, and no valid snapshot require resolution instead of silently selecting a winner. Two absent replicas mean first run.
- **Protects against:** An interrupted or partially flushed snapshot write, a missing replica, and silently overwriting a conflicting or unreadable replica.
- **Mechanism:** `readLocalStatus`, `readIdbStatus`, `chooseSnapshot`, `resolveBootReplicasLocked` and `writeSnapshot` in [durable-state.js](../durable-state.js); snapshot shape validation in [state-schema.js](../state-schema.js).
- **Evidence:** [durable-outcome-contract.mjs](../test/durable-outcome-contract.mjs) and [persistence-race.mjs](../test/persistence-race.mjs) exercise replica and persistence outcomes.
- **Gap:** Healing is attempted, not guaranteed when writes continue to fail. A higher revision is not proof against correlated loss or arbitrary writes by older software.

## G2 — Honest settlement and recoverable failure

- **Guarantee:** A normal `committed` outcome requires both snapshot writes and completed transaction settlement. A one-replica write is not fully committed; explicit degraded acceptance remains `committed: false` and recovery pending. Total write failure does not accept the proposed state, and neither does a journal failure that the save cannot go on without. When the journal does not fit localStorage's quota but the new state does, the save goes ahead without a journal (G3); it is committed only on the same terms as any other. When neither fits, or the journal fails for any other reason, the save is refused and nothing changes. Workout finish and activation wait for committed and settled outcomes before completing their presentation workflows.
- **Protects against:** Quota, failed storage writes, a crash between replica writes, and acknowledging incomplete draft or journal cleanup as complete.
- **Mechanism:** `writeSnapshot`, `normalizeDurableOutcome`, `executeDraftTransaction`, `localStorageHasRoom`, `noteWriteHealth` in [durable-state.js](../durable-state.js); host adoption and workflow gating in [app.js](../app.js). A journal that fitted can still leave no room for the state (a large restore): once the journal is removed, the localStorage write is tried once more.
- **Evidence:** [durable-outcome-contract.mjs](../test/durable-outcome-contract.mjs); [adversarial-draft-transactions.mjs](../test/adversarial-draft-transactions.mjs).
- **Gap:** The next limit is the state itself ([#1060](https://github.com/pedrochagasmaster/repforge/issues/1060)): once it no longer fits localStorage, saves are refused again. That is about 215 sessions of 18 sets in Chromium, and by WebKit's counting about 105 once any stored character is above U+00FF. Known compensation and checkpoint exceptions #890 and #889 are described in G7.

## G3 — Journaled replay and stale-proposal rejection

- **Guarantee:** A state proposal is journaled before its locked execution when the journal fits. The journal holds three copies of the state. When it does not fit localStorage's quota and the new state does, the save runs without a journal, whether the quota refuses the first journal write or a rewrite under the lock ([#859](https://github.com/pedrochagasmaster/repforge/issues/859)). Such a save, cut off before its first replica write, is lost and is not replayed. It was never reported as saved, and an open workout stays open. This includes a custom exercise delete: without its intent journal, one that reached a single replica is not kept pending for boot to replay; the open sheet's recovery or the next boot brings both replicas to the higher revision. After a replica write, boot selects the higher revision (G1) and settles the transaction the snapshot records (G6). Boot decodes and examines pending records, finishes a recognizable successor or replays an eligible proposal against the current head; stale program, fingerprint, block, revision or first-run preconditions cause discard. An unfinishable transaction remains unresolved rather than being reported settled.
- **Protects against:** Interruption between proposal, replica writes, draft effect and cleanup; stale journal replay after a later transition.
- **Mechanism:** `writePendingJournal`, `localStorageHasRoom`, `armPendingJournalRollback`, `rewritePreflightJournal`, `decodePendingJournal`, `classifyBootJournalAction`, `resolveBootReplicasLocked`, `stateSnapshotForHead` and `clearPendingJournal` in [durable-state.js](../durable-state.js); `pendingDraftTransaction` in [state-schema.js](../state-schema.js).
- **Evidence:** [durable-outcome-contract.mjs](../test/durable-outcome-contract.mjs), [adversarial-draft-transactions.mjs](../test/adversarial-draft-transactions.mjs), and the #944 journal-read regression in [generative/self-test.mjs](../test/generative/self-test.mjs).
- **Gap:** Replay depends on readable journal and storage and on successful cleanup, and a save that ran without a journal has none. Invalid or ambiguous records are not a guarantee that an interrupted proposal will be recovered.

## G4 — Coordinated state writes across tabs

- **Guarantee:** In a browser providing Web Locks, participating state writes and boot resolution serialize under the state lock; a tab refreshes the durable head, checks preconditions and rebases the proposal under that lock. Writes in one module instance also queue in order.
- **Protects against:** Concurrent participating tabs overwriting changes from stale snapshots or racing boot recovery.
- **Mechanism:** `withStorageLock`, `enqueueWrite`, `refreshPersistenceHead`, `runLockedEnqueue`, `rebaseStateChange` and `resolveBootReplicas` in [durable-state.js](../durable-state.js); host preflight and state adapters in [app.js](../app.js).
- **Evidence:** [persistence-race.mjs](../test/persistence-race.mjs), [adversarial-draft-transactions.mjs](../test/adversarial-draft-transactions.mjs).
- **Gap:** `withStorageLock` falls back to executing without a cross-tab lock when Web Locks are unavailable; old or foreign writers that do not participate cannot be serialized by this protocol. The backlog records stale retry issue #692.

## G5 — Draft checkpoint and compare-and-swap

- **Guarantee:** A successful DraftV2 save publishes the checked aggregate; identity and revision preconditions refuse stale or wrong-identity writes. The checkpoint records pending, committed, pending-removal or tombstone state so reconciliation can recognize an interrupted publication. A settled boot has the checkpoint/canonical relationship described by DS1.
- **Protects against:** Same-base draft edits from two participating tabs, interruption between checkpoint and canonical writes, and partially completed draft removal.
- **Mechanism:** `DraftStore.compareAndSwapV2`, `DraftStore.removeV2`, `writeCanonicalV2WithCheckpoint`, `reconcileV2Checkpoint`, `withDraftWriteLock` in [durable-state.js](../durable-state.js); draft parsing in [workout-draft.js](../workout-draft.js).
- **Evidence:** [generative model](../test/generative/model/draft-store-model.mjs) DS1, DS2, DS3a and DS6; [generative self-test](../test/generative/self-test.mjs) tests both same-base lock orders; [workout-draft-storage.mjs](../test/workout-draft-storage.mjs).
- **Gap:** The cross-tab lock has a no-Web-Locks fallback. In #886 a sidecar can land despite a `stale` result after read-back fails and later be promoted; DS3a and DS2 have this recorded exception.

## G6 — State and draft transaction coordination

- **Guarantee:** A finish or destructive program change coordinates its state snapshot with the required draft effect through a prepared transaction and closing/sidecar records. Participating draft writes during a close are staged or refused; an accepted staged value can be promoted during settlement or recovery. Completion waits for required finalization. The prepared snapshot holds the state twice. When it leaves localStorage no room for the draft checkpoint, and this call saw both replicas accept it, localStorage returns to the single earlier copy while IndexedDB keeps the prepared one, and the draft step runs once more. Boot does not do this when it finishes a stored transaction, because localStorage may then hold the only prepared copy; a replayed journal writes its own prepared snapshot, so there the step can run. A transaction without a journal names the draft it leaves behind in its closing marker, so another tab's write on top of that draft is refused until the transaction settles, as it is with a journal. The marker of a discarded save names no draft.
- **Protects against:** A crash between saving history or a program change and clearing its draft, and a concurrent draft edit disappearing during transaction close.
- **Mechanism:** `preparePendingDraftTransaction`, `executeDraftTransaction`, `settleAppliedDraftTransaction`, `settlePendingDraftRecord`, `DraftStore.promoteUnlocked` and `settleOrphanDraftArtifacts` in [durable-state.js](../durable-state.js); `draftEffectRequiresCoordination` and `pendingDraftTransaction` in [state-schema.js](../state-schema.js).
- **Evidence:** [adversarial-draft-transactions.mjs](../test/adversarial-draft-transactions.mjs); [generative self-test](../test/generative/self-test.mjs) covers #888 and a one-replica finish concurrent with a new draft; model DS2, DS6 and DS8.
- **Gap:** #886 affects staged writes. The [backlog](backlog.md) also documents that a stale tab can finish an already discarded draft, and an unsettled finish can be followed by a duplicate session; discard-wins is not implemented.

## G7 — Rejection and compensation

- **Guarantee:** When a coordinated state transaction is rejected after preparing a snapshot, compensation attempts to restore prior state content at a new revision and preserve or restore the acknowledged draft; incomplete compensation or journal cleanup is normally exposed as unsettled. Draft bytes and checkpoint may be rewritten to protect the acknowledged value.
- **Protects against:** A failed draft precondition or concurrent draft change after a provisional state write; interruption during rollback.
- **Mechanism:** `compensatePendingDraftTransaction`, `DraftStore.restoreEffect`, `DraftStore.promoteUnlocked`, `clearPendingJournal` and `normalizeDurableOutcome` in [durable-state.js](../durable-state.js).
- **Evidence:** Model DS3b in [draft-store-model.mjs](../test/generative/model/draft-store-model.mjs); [adversarial-draft-transactions.mjs](../test/adversarial-draft-transactions.mjs); [generative self-test](../test/generative/self-test.mjs) replays known defects.
- **Gap:** #890 reports settled despite a failed compensation replica write; #889 reports settled with a pending-removal checkpoint after canonical removal throws. #886 also affects DS3b. These are explicit exceptions to the target invariant.

## G8 — Removal tombstones and surviving journals

- **Guarantee:** A committed removal records a draft identity and revision in a tombstone. For the specific surviving committed-journal successor case fixed in #945, boot checks the matching tombstone, retains unexpected canonical bytes before removing them, and will not declare repair complete if retention fails. Journal deletion is read back before cleanup is considered successful; sidecars can be retained as rollback evidence.
- **Protects against:** An interrupted cleanup, a surviving journal replaying over a committed draft removal, and unexpected legacy bytes appearing before recovery.
- **Mechanism:** `DraftStore.readV2Checkpoint`, `DraftStore.promoteUnlocked`, `clearPendingJournal` and the `finish-successor` branch of `resolveBootReplicasLocked` in [durable-state.js](../durable-state.js); commit `a75a19bdb` (#945, fixes #944).
- **Evidence:** The three #944 tests in [generative/self-test.mjs](../test/generative/self-test.mjs); model DS4 in [draft-store-model.mjs](../test/generative/model/draft-store-model.mjs).
- **Gap:** DS4 is not universal: #885 and #901 reproduce stale rejected transactions republishing a removed draft. The separate discard-wins gap in G6 also remains.

## G9 — Retention of unexpected draft bytes

- **Guarantee:** The protocol attempts to retain foreign or superseded canonical draft bytes in the recovery record before replacing them during reconciliation or rollback. Draft parsing and checkpoint validation prevent malformed values from being treated as an ordinary valid DraftV2 aggregate.
- **Protects against:** Older service-worker releases writing legacy draft bytes, foreign writes during rollback, and invalid or interrupted draft publication.
- **Mechanism:** `retainDraftRecovery`, `DraftStore.restoreEffect`, `DraftStore.promoteUnlocked`, `reconcileV2Checkpoint` in [durable-state.js](../durable-state.js); parser in [workout-draft.js](../workout-draft.js).
- **Evidence:** Model DS5 and DS7; [workout-draft-storage.mjs](../test/workout-draft-storage.mjs) runs an actual older release; [generative self-test](../test/generative/self-test.mjs) tests the model's retention oracle.
- **Gap:** #887 documents boot promotion over legacy bytes without retaining them. Retention itself can fail under storage faults or quota; the recovery record is not an independent replica.

## G10 — Cleanup and idempotent settlement

- **Guarantee:** Once a fault-free model boot settles, transaction journals, draft sidecars and closing markers belonging to the modeled store are gone (DS8). Recognized setup, history and transition receipts can settle already committed work without applying it again, subject to their verification checks.
- **Protects against:** Repeated replay, duplicate activation or history/transition settlement, and unbounded accumulation of completed transaction markers.
- **Mechanism:** `settleOrphanDraftArtifacts`, `settlePendingDraftRecord`, `settleCommittedSetupActivation`, `settleHistoryAlreadyCommitted`, `settleProgramTransitionAlreadyCommitted` and `ensureBothReplicasHold` in [durable-state.js](../durable-state.js).
- **Evidence:** Model DS8 and the staged-save/settled-boot test in [generative/self-test.mjs](../test/generative/self-test.mjs); [durable-outcome-contract.mjs](../test/durable-outcome-contract.mjs).
- **Gap:** Cleanup may remain pending if reads or deletions fail. DS8 is scoped to the model's fixed keys and fault-free settled boot, not a bound on all application storage. Idempotent receipts do not eliminate the duplicate-finish case in G6.

## G11 — Transfer freeze at storage boundaries

- **Guarantee:** During an active install-transfer freeze, participating state and draft mutations reject or defer; the state writer rechecks after awaits and between replica writes. A partial write or a journal with dependent draft sidecars remains available for recovery rather than being reported as a fully settled write.
- **Protects against:** A concurrent local write mixing with an imported snapshot or proceeding halfway through a freeze transition.
- **Mechanism:** `isMutationFrozen`, `withStorageLock`, `writeSnapshot`, `enqueueStateChange` and `DraftStore` mutation guards in [durable-state.js](../durable-state.js); transfer orchestration in [app.js](../app.js).
- **Evidence:** [durable-outcome-contract.mjs](../test/durable-outcome-contract.mjs) and [install-transfer-client.mjs](../test/install-transfer-client.mjs).
- **Gap:** This applies to participating current code, not arbitrary older or foreign writers; a frozen partial transaction still needs a later successful recovery.
