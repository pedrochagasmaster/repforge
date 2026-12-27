#!/usr/bin/env node
/**
 * Negative fault-injection and contract test suite for the normalized durable outcome contract.
 *
 * Verifies:
 * 1. The normalized durable outcome contract accurately distinguishes:
 *    - committed (both replicas settled)
 *    - already_committed (idempotent duplicate)
 *    - rejected / conflict (precondition, lock, stale revision, or transfer freeze)
 *    - deferred (partial writes or finalization pending; NEVER flattened to committed)
 *    - failed (storage IO error)
 * 2. Fault injection under simulated storage faults:
 *    - localStorage failure
 *    - IndexedDB failure
 *    - Install transfer mutation freeze
 *    - Concurrent draft conflict
 *    - Interrupted / deferred settlement
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { isDeepStrictEqual } from "node:util";
import DurableState from "../durable-state.js";

const require = createRequire(import.meta.url);
const WorkoutDraft = require("../workout-draft.js");

DurableState.configureHost({
  normalizeRecoveryCarrierSnapshot(snapshot) { return { kind: "known", snapshot }; },
  workoutDraft: WorkoutDraft,
  rebaseSharedSetupSnapshot() {},
  applyAcceptedSnapshot() {},
});

const failures = [];

function freezeDraftRaw() {
  const draft = WorkoutDraft.create({
    programId: "freeze-program",
    programFingerprint: "freeze-sidecar-context",
    durableRevision: 4,
    dayId: "freeze-day",
    dayLabel: "Day 1",
    scheduleDate: "2026-09-12",
    unit: "kg",
    rirMode: "numeric",
    exercises: [{
      exerciseInstanceId: "freeze-slot",
      sourceExerciseId: "freeze-source",
      displayName: "Freeze proof",
      sets: 1,
      setIds: ["freeze-set"],
      minReps: 6,
      maxReps: 10,
      targetRir: 2,
      notes: "",
      primary: "Quads",
      secondary: "",
      movementPattern: "squat",
      progressionStrategy: "double_progression",
      sourceFingerprint: "freeze-source-fingerprint",
      programmedSets: [{ suggestedLoad: 20, suggestedReps: 8, targetRir: 2 }],
    }],
  }, {
    draftId: "freeze-draft",
    writer: { installationId: "freeze-install", tabId: "freeze-tab", operationId: "freeze-create" },
    startedAt: "2026-09-12T10:00:00.000Z",
    updatedAt: "2026-09-12T10:00:00.000Z",
    scheduleDate: "2026-09-12",
    selectedExerciseId: "freeze-slot",
    bodyweight: "",
    notes: "",
  }, {});
  return JSON.stringify(draft);
}

function check(condition, message, detail) {
  if (condition) {
    console.log(`  ✓ ${message}`);
    return;
  }
  failures.push(message);
  console.error(`  ✗ ${message}`);
  if (detail !== undefined) console.error(`    ${JSON.stringify(detail)}`);
}

function minimalState(revision) {
  return { program: [], log: [], _storageRevision: revision };
}

console.log("\nChange rebase");
{
  const base = { ...minimalState(1), settings: { unit: "kg", theme: "auto", guide: true } };
  const proposal = { ...base, settings: { unit: "lb", theme: "dark" } };
  const target = { ...base, _storageRevision: 2, settings: { ...base.settings, theme: "light", language: "pt" } };
  const expected = { program: [], log: [], settings: { unit: "lb", theme: "dark", language: "pt" } };
  assert.deepEqual(DurableState.rebaseStateChange(base, proposal, target, { preferProposal: true }), expected,
    "rebase merges independent settings, omits the revision and deleted key, and takes the proposal on conflict");
  assert.deepEqual(DurableState.rebaseStateChange(base, proposal, target), expected,
    "rebase prefers the proposal by default");
  assert.deepEqual(DurableState.rebaseStateChange(base, proposal, target, { preferProposal: false }),
    { ...expected, settings: { ...expected.settings, theme: "light" } },
    "rebase can keep the target's conflicting edit while applying independent proposal changes");
}

{
  const base = { ...minimalState(1), settings: { unit: "kg", theme: "auto" } };
  const proposal = { settings: { theme: "auto", unit: "kg" }, log: [], _storageRevision: 1, program: [] };
  const target = { ...base, _storageRevision: 2, settings: { ...base.settings, theme: "dark" } };
  assert.deepEqual(DurableState.rebaseStateChange(base, proposal, target), target,
    "key order alone is a no-op and leaves the target and its revision intact");
}

{
  const base = { program: [], log: [], settings: {} };
  const target = { ...base, settings: { unit: "lb", optional: undefined } };
  assert.deepEqual(DurableState.rebaseStateChange(base, base, target),
    { ...base, settings: { unit: "lb" } }, "rebase retains JSON clone semantics for optional fields");
}

{
  const base = { log: [{ session: "same", reps: 5 }, { session: "same", reps: 6 }] };
  const proposal = { log: [{ session: "same", reps: 7 }, { session: "new", reps: 8 }] };
  const target = { log: [{ session: "same", reps: 5 }, { session: "other", reps: 9 }, { session: "same", reps: 6 }] };
  assert.deepEqual(DurableState.rebaseStateChange(base, proposal, target),
    { log: [proposal.log[0], target.log[1], proposal.log[1]] },
    "rebase replaces a whole session and appends a new session after the target's sessions");
}

{
  const base = { program: [{ id: "shared", sets: 3, reps: 8 }, { id: "deleted" }] };
  const proposal = { program: [{ id: "shared", sets: 4, reps: 8 }] };
  const target = { program: [{ id: "shared", sets: 3, reps: 10 }, { id: "deleted" }, { id: "new" }] };
  assert.deepEqual(DurableState.rebaseStateChange(base, proposal, target),
    { program: [{ id: "shared", sets: 4, reps: 10 }, { id: "new" }] },
    "rebase merges fields within a shared program row and removes an unchanged row deleted by the proposal");
}

for (const field of ["programHistory", "customExercises"]) {
  const base = { [field]: [{ id: "shared", name: "Original", notes: "" }, { id: "deleted" }] };
  const proposal = { [field]: [{ id: "shared", name: "Proposal", notes: "" }] };
  const target = { [field]: [{ id: "shared", name: "Original", notes: "Target" }, { id: "deleted" }, { id: "new" }] };
  assert.deepEqual(DurableState.rebaseStateChange(base, proposal, target),
    { [field]: [proposal[field][0], target[field][2]] }, `rebase merges ${field} by ID and treats entries as a whole`);
}

{
  const row = session => ({ session, exerciseId: "slot", performedLibraryId: "lift", set: 1 });
  const observation = savedAt => ({
    v: 1,
    observations: [{
      v: 1, liftKey: "lift", exerciseId: "slot", performedKey: "lift", workingOrdinal: 1,
      warmupOrdinals: [], savedAt, resetGeneration: null, decision: "skipped",
      workLoadKg: 100, barKg: null, earlierLift: null, stepGrid: [],
    }],
  });
  const reset = resetGeneration => ({ v: 1, resetGeneration, resetAt: "2026-08-01T00:00:00.000Z" });
  const base = { log: [row("shared"), row("deleted"), row("orphan")] };
  const proposal = {
    log: [...base.log, row("proposal")],
    warmupObservations: { shared: observation(1), deleted: observation(1), orphan: observation(1), proposal: observation(1) },
    warmupPreferences: { shared: reset("proposal"), deleted: reset("proposal"), proposal: reset("new") },
  };
  const target = {
    log: [row("shared"), row("deleted"), row("target")],
    warmupObservations: { shared: observation(2), target: observation(2) },
    warmupPreferences: { shared: reset("target"), target: reset("new") },
  };
  const first = DurableState.rebaseStateChange(base, proposal, target);
  assert.deepEqual(first.warmupObservations,
    { shared: observation(2), deleted: observation(1), proposal: observation(1), target: observation(2) },
    "rebase merges first observations, keeps the committed conflict winner, and prunes an observation whose row disappeared");
  assert.deepEqual(first.warmupPreferences, { ...proposal.warmupPreferences, ...target.warmupPreferences },
    "rebase merges first preferences and keeps the committed conflict winner");

  const deletionBase = {
    ...first,
    warmupObservations: { deleted: observation(1) },
    warmupPreferences: { deleted: reset("original") },
  };
  const changed = { ...deletionBase, warmupObservations: { deleted: observation(2) }, warmupPreferences: { deleted: reset("changed") } };
  const deleted = { log: first.log };
  for (const [proposal, target] of [[changed, deleted], [deleted, changed]]) {
    assert.deepEqual(DurableState.rebaseStateChange(deletionBase, proposal, target), deleted,
      "a concurrent deletion on either side wins and empty warm-up maps are omitted");
  }
}

console.log("\n1. Pure outcome contract normalizer");

// Case 1: Committed dual-replica write
{
  const outcome = DurableState.normalizeDurableOutcome({
    localOk: true,
    idbOk: true,
    revision: 12,
    accepted: true,
  });
  check(outcome.status === "committed", "Committed status is 'committed'");
  check(outcome.kind === "committed", "Committed maps to the committed workflow kind");
  check(outcome.committed === true, "Committed is true when both replicas succeed");
  check(outcome.settled === true, "Settled is true for committed outcome");
  check(outcome.rejected === false, "Rejected is false for committed outcome");
  check(outcome.deferred === false, "Deferred is false for committed outcome");
  check(outcome.conflict === false, "Conflict is false for committed outcome");
  check(outcome.revision === 12, "Revision is preserved");
  check(outcome.localOk === true && outcome.idbOk === true, "Both replica flags are true");
}

// Case 2: Already committed / Idempotent
{
  const outcome = DurableState.normalizeDurableOutcome({
    localOk: true,
    idbOk: true,
    revision: 15,
    alreadyCommitted: true,
    accepted: true,
  });
  check(outcome.status === "already_committed", "Idempotent duplicate status is 'already_committed'");
  check(outcome.kind === "already_committed", "Idempotent duplicate maps to already_committed");
  check(outcome.committed === true, "Idempotent duplicate reports committed: true");
  check(outcome.alreadyCommitted === true, "alreadyCommitted flag is preserved");
  check(outcome.settled === true, "Settled is true for already-committed");
  check(outcome.rejected === false, "Rejected is false for already-committed");
}

// Case 3: Precondition / Stale revision conflict
{
  const outcome = DurableState.normalizeDurableOutcome({
    localOk: false,
    idbOk: false,
    conflict: true,
    staleRevision: true,
    revision: 10,
  });
  check(outcome.status === "rejected", "Stale revision status is 'rejected'");
  check(outcome.kind === "rejected_conflict", "Stale revision maps to rejected_conflict");
  check(outcome.committed === false, "Stale revision is NOT committed");
  check(outcome.rejected === true, "Rejected is true for stale revision");
  check(outcome.conflict === true, "Conflict is true for stale revision");
  check(outcome.staleRevision === true, "staleRevision flag is preserved");
  check(outcome.code === "stale_proposal", "Code is 'stale_proposal'");
}

// Case 4: Install transfer mutation freeze
{
  const outcome = DurableState.normalizeDurableOutcome({
    localOk: false,
    idbOk: false,
    conflict: true,
    transferFrozen: true,
  });
  check(outcome.status === "rejected", "Transfer frozen status is 'rejected'");
  check(outcome.committed === false, "Transfer frozen is NOT committed");
  check(outcome.transferFrozen === true, "transferFrozen flag is preserved");
  check(outcome.code === "install-transfer-frozen", "Code is 'install-transfer-frozen'");
}

// A transfer freeze can begin between the two replica writes. The first
// accepted replica is a recoverable partial result, not a settled rejection.
{
  const outcome = DurableState.normalizeDurableOutcome({
    localOk: true,
    idbOk: false,
    conflict: true,
    transferFrozen: true,
  });
  check(outcome.status === "partial" && outcome.kind === "deferred_pending",
    "A mid-write install-transfer freeze remains a recoverable partial result");
  check(outcome.committed === false && outcome.settled === false && outcome.recoveryPending === true,
    "A mid-write freeze cannot claim durable completion", outcome);
}

// Case 5: Draft conflict
{
  const outcome = DurableState.normalizeDurableOutcome({
    localOk: false,
    idbOk: false,
    draftConflict: true,
    revision: 8,
  });
  check(outcome.status === "rejected", "Draft conflict status is 'rejected'");
  check(outcome.committed === false, "Draft conflict is NOT committed");
  check(outcome.draftConflict === true, "draftConflict flag is preserved");
  check(outcome.code === "draft_conflict", "Code is 'draft_conflict'");
}

// Logical duplicate/ineligibility is a conflict, not a storage failure.
{
  const outcome = DurableState.normalizeDurableOutcome({
    localOk: false,
    idbOk: false,
    duplicate: true,
    ineligible: true,
    revision: 9,
  });
  check(outcome.kind === "rejected_conflict", "Duplicate/ineligible result maps to rejected_conflict");
  check(outcome.status === "rejected" && outcome.conflict === true,
    "Duplicate/ineligible result retains logical conflict semantics");
}

// A WAL failure is an operational failure even when a required draft effect
// also reports draftConflict to preserve the legacy caller signal.
{
  const outcome = DurableState.normalizeDurableOutcome({
    localOk: false,
    idbOk: false,
    journalFailed: true,
    draftConflict: true,
    revision: 9,
  });
  check(outcome.kind === "rejected_failure", "Journal failure maps to rejected_failure");
  check(outcome.status === "failed" && outcome.code === "journal_failed",
    "Journal failure preserves its operational failure code");
}

// A failed journal write with unfinished cleanup is recoverable work, not a
// settled storage rejection. A retained WAL may still be replayed at boot.
{
  const outcome = DurableState.normalizeDurableOutcome({
    localOk: false,
    idbOk: false,
    journalFailed: true,
    pendingJournalCleanup: true,
  });
  check(outcome.kind === "deferred_pending" && outcome.committed === false,
    "Journal failure with pending cleanup remains deferred", outcome);
  check(outcome.recoveryPending === true && outcome.code === "journal_cleanup_pending",
    "Journal failure with pending cleanup exposes recovery work", outcome);
}

// Idempotent durable state can coexist with unfinished journal cleanup. The
// operation is committed, but the workflow is not yet settled.
{
  const outcome = DurableState.normalizeDurableOutcome({
    localOk: true,
    idbOk: true,
    alreadyCommitted: true,
    pendingJournalCleanup: true,
  });
  check(outcome.committed === true && outcome.alreadyCommitted === true,
    "Already-committed retry preserves idempotent commit truth while cleanup is pending");
  check(outcome.settled === false && outcome.deferred === true && outcome.recoveryPending === true,
    "Pending journal cleanup cannot report a settled workflow");
  check(outcome.code === "journal_cleanup_pending",
    "Pending journal cleanup has an actionable machine-readable code");
}

// A rejected draft transaction stays rejected while durable compensation remains.
{
  const outcome = DurableState.normalizeDurableOutcome({
    localOk: false,
    idbOk: false,
    draftConflict: true,
    compensationPending: true,
    revision: 9,
  });
  check(outcome.kind === "rejected_conflict", "Draft conflict stays rejected while compensation is pending");
  check(outcome.rejected === true && outcome.conflict === true,
    "Pending compensation preserves conflict and rejection semantics");
  check(outcome.deferred === true && outcome.recoveryPending === true && outcome.settled === false,
    "Pending compensation exposes unfinished recovery without accepting the action");
}

// Case 6: Settlement deferred / Close deferred - MUST NEVER flatten to committed
{
  const outcome = DurableState.normalizeDurableOutcome({
    localOk: true,
    idbOk: true,
    revision: 20,
    accepted: true,
    deferred: true,
    finalizationPending: true,
  });
  check(outcome.status === "deferred", "Deferred write status is 'deferred'");
  check(outcome.kind === "deferred_pending", "Deferred settlement maps to deferred_pending");
  check(outcome.committed === false, "CRITICAL: Deferred write is NOT flattened to committed: true");
  check(outcome.deferred === true, "Deferred flag is true");
  check(outcome.finalizationPending === true, "finalizationPending is true");
  check(outcome.settled === false, "Settled is false for deferred write");
  check(outcome.accepted === true, "Accepted is preserved for deferred write");
}

// Case 7: One-replica write without explicit allowDegradedCommit
{
  const outcome = DurableState.normalizeDurableOutcome({
    localOk: true,
    idbOk: false,
    revision: 5,
  });
  check(outcome.status === "partial", "Partial write status is 'partial' by default");
  check(outcome.kind === "deferred_pending", "Unaccepted partial write maps to deferred_pending");
  check(outcome.committed === false, "Partial one-replica write is NOT committed by default");
  check(outcome.settled === false, "Partial one-replica write is NOT settled");
  check(outcome.localOk === true, "localOk is true");
  check(outcome.idbOk === false, "idbOk is false");
}

// Case 8: A workflow that permits one-replica acceptance remains explicit.
{
  const outcome = DurableState.normalizeDurableOutcome({
    localOk: true,
    idbOk: false,
    revision: 6,
    accepted: true,
  });
  check(outcome.status === "partial", "Accepted one-replica write remains partial");
  check(outcome.kind === "degraded_committed", "Accepted one-replica write maps to degraded_committed");
  check(outcome.accepted === true, "Degraded committed workflow remains accepted");
  check(outcome.committed === false, "Degraded committed does not claim both replicas settled");
  check(outcome.recoveryPending === true, "Degraded committed exposes replica recovery work");
}

// Case 9: Fatal storage failure (both replicas failed)
{
  const outcome = DurableState.normalizeDurableOutcome({
    localOk: false,
    idbOk: false,
    revision: 0,
  });
  check(outcome.status === "failed", "Total storage failure status is 'failed'");
  check(outcome.kind === "rejected_failure", "Total storage failure maps to rejected_failure");
  check(outcome.committed === false, "Total failure is NOT committed");
  check(outcome.settled === false, "Total failure is NOT settled");
  check(outcome.rejected === false, "Total failure is not a logical rejection");
}

console.log("\n2. Fault-injection under simulated storage faults");

{
  let rejected = false;
  try { await DurableState.readAuxiliaryIdbValue("repforge_v1"); } catch { rejected = true; }
  check(rejected, "Auxiliary IndexedDB access rejects the primary state key");
}

// Mock LocalStorage and IndexedDB environment for node test
const mockLocalStorage = (() => {
  const store = new Map();
  return {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
    clear() { store.clear(); },
    get length() { return store.size; },
    key(i) { return [...store.keys()][i] || null; },
  };
})();

globalThis.localStorage = mockLocalStorage;

function installReplicaHarness(base) {
  const idbValues = new Map([["repforge_v1", base]]);
  let opened = 0, closed = 0;
  const database = {
    objectStoreNames: { contains: () => true }, createObjectStore() {}, close() { closed++; },
    transaction() {
      const transaction = {
        oncomplete: null, onerror: null, error: null,
        objectStore() {
          return {
            get(key) {
              const request = { onsuccess: null, onerror: null, error: null, result: undefined };
              queueMicrotask(() => { request.result = idbValues.get(key); request.onsuccess?.(); });
              return request;
            },
            put(value, key) {
              idbValues.set(key, value);
              queueMicrotask(() => transaction.oncomplete?.());
            },
            delete(key) {
              idbValues.delete(key);
              queueMicrotask(() => transaction.oncomplete?.());
            },
          };
        },
      };
      return transaction;
    },
  };
  const indexedDbDescriptor = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "indexedDB", {
    configurable: true,
    value: {
      open() {
        opened++;
        const request = { result: database, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
        queueMicrotask(() => request.onsuccess?.());
        return request;
      },
    },
  });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { locks: { request: async (_name, callback) => callback() } },
  });
  return {
    idbValues,
    database,
    connections: () => ({ opened, closed }),
    restore() {
      if (indexedDbDescriptor) Object.defineProperty(globalThis, "indexedDB", indexedDbDescriptor);
      else delete globalThis.indexedDB;
      if (navigatorDescriptor) Object.defineProperty(globalThis, "navigator", navigatorDescriptor);
      else delete globalThis.navigator;
    },
  };
}

// F0a recovery transitions use the same public boot and checkpoint interfaces as production.
{
  const absent = { status: "absent" };
  const a = { status: "valid", parsed: minimalState(1) };
  const b = { status: "valid", parsed: minimalState(2) };
  assert.equal(DurableState.chooseSnapshot(absent, absent).kind, "first-run");
  assert.equal(DurableState.chooseSnapshot(a, b).source, "idb");
  assert.equal(DurableState.chooseSnapshot(a, { status: "invalid" }).kind, "unresolved");
  assert.equal(DurableState.chooseSnapshot(a, { status: "valid", parsed: { ...minimalState(1), log: [{ session: "other" }] } }).reason, "divergent");
}
{
  const replica = installReplicaHarness(null);
  try {
    mockLocalStorage.clear();
    const raw = freezeDraftRaw();
    assert.equal((await DurableState.reconcileV2Checkpoint({ status: "ok", raw }, "Day 1")).status, "checkpoint-missing");
    const draft = WorkoutDraft.parse(raw).draft;
    mockLocalStorage.setItem(DurableState.DRAFT, raw);
    const checkpoint = { version: 1, kind: "pending-removal", draftId: draft.draftId, revision: draft.revision,
      operationId: "remove-test", programFingerprint: draft.program.programFingerprint, raw, baseRaw: raw };
    DurableState.DraftStore.writeV2Checkpoint(checkpoint);
    assert.equal((await DurableState.reconcileV2Checkpoint({ status: "ok", raw }, "Day 1")).status, "ok");
    assert.equal(DurableState.DraftStore.readV2Checkpoint().value.kind, "committed");
    DurableState.DraftStore.writeV2Checkpoint(checkpoint);
    mockLocalStorage.removeItem(DurableState.DRAFT);
    assert.equal((await DurableState.reconcileV2Checkpoint({ status: "ok", raw: null }, "Day 1")).status, "ok");
    assert.equal(DurableState.DraftStore.readV2Checkpoint().value.kind, "tombstone");
  } finally { mockLocalStorage.clear(); replica.restore(); }
}
{
  const replica = installReplicaHarness(null);
  const originalRemove = mockLocalStorage.removeItem;
  try {
    mockLocalStorage.clear();
    mockLocalStorage.setItem(DurableState.PENDING, "invalid journal");
    mockLocalStorage.removeItem = (key) => { if (key === DurableState.PENDING) throw new Error("cleanup failed"); originalRemove(key); };
    const decision = await DurableState.resolveBootReplicas();
    assert.equal(decision.kind, "first-run", "F0a DR4 gap: boot continues despite invalid journal cleanup failure");
    assert.equal(mockLocalStorage.getItem(DurableState.PENDING), "invalid journal", "F0a DR4 gap: invalid journal remains");
  } finally { mockLocalStorage.removeItem = originalRemove; mockLocalStorage.clear(); replica.restore(); }
}
// F0a journal classification is internal; boot resolution drives it through journal records.

{
  const replica = installReplicaHarness(null);
  try {
    const key = "auxiliary-connection-proof";
    await Promise.all([
      DurableState.readAuxiliaryIdbValue(key),
      DurableState.readAuxiliaryIdbValue(key),
    ]);
    await DurableState.writeAuxiliaryIdbValue(key, "saved");
    assert.equal(await DurableState.readAuxiliaryIdbValue(key), "saved");
    assert.deepEqual(replica.connections(), { opened: 1, closed: 0 });
    replica.database.onversionchange();
    assert.deepEqual(replica.connections(), { opened: 1, closed: 1 });
    await DurableState.deleteAuxiliaryIdbValue(key);
    assert.equal(await DurableState.readAuxiliaryIdbValue(key), undefined);
    assert.deepEqual(replica.connections(), { opened: 2, closed: 1 });
  } finally {
    replica.restore();
  }
}

// Fault Test A: writeSnapshot with failing adapter
{
  const failingIdbAdapter = {
    async writeLocal(snapshot) { return true; },
    async writeIdb(snapshot) { throw new Error("Disk quota exceeded"); },
  };
  const res = await DurableState.writeSnapshot(minimalState(1), failingIdbAdapter);
  check(res.localOk === true, "Local write succeeded");
  check(res.idbOk === false, "IDB write failed cleanly without unhandled rejection");

  const health = DurableState.getStorageHealth();
  check(health.degraded === true, "Health is marked degraded after IDB write failure");
  check(health.idbFailed === true, "Health notes idbFailed");
}

// Fault Test B: writeSnapshot with totally failing adapter
{
  const totalFailAdapter = {
    async writeLocal(snapshot) { return false; },
    async writeIdb(snapshot) { return false; },
  };
  const res = await DurableState.writeSnapshot(minimalState(2), totalFailAdapter);
  check(res.localOk === false && res.idbOk === false, "Both replicas fail");
  const health = DurableState.getStorageHealth();
  check(health.localFailed === true && health.idbFailed === true, "Health notes dual failure");
}

// Fault Test C: Successful dual write heals degraded health
{
  const healthyAdapter = {
    async writeLocal(snapshot) { return true; },
    async writeIdb(snapshot) { return true; },
  };
  const res = await DurableState.writeSnapshot(minimalState(3), healthyAdapter);
  check(res.localOk === true && res.idbOk === true, "Both replicas succeed");
  const health = DurableState.getStorageHealth();
  check(health.degraded === false, "Health is no longer degraded after successful dual write");
  check(health.localFailed === false && health.idbFailed === false, "Failure flags cleared");
}

// Fault Test D: Mutation freeze check blocks writes immediately
{
  DurableState.setMutationFreezeCheck(() => true);
  const lockOutcome = await DurableState.withStorageLock(DurableState.storageIO, async () => {
    return { ok: true };
  });
  check(lockOutcome.status === "rejected", "withStorageLock rejected under transfer freeze");
  check(lockOutcome.transferFrozen === true, "transferFrozen flag set");
  check(lockOutcome.code === "install-transfer-frozen", "code is 'install-transfer-frozen'");

  DurableState.setMutationFreezeCheck(null);
}

// Fault Test D2: A transfer freeze can begin after WAL publication while the
// writer waits for the shared lock. If a DraftV2 command staged behind that
// journal, cancellation must retain their shared recovery witness.
{
  mockLocalStorage.clear();
  const base={program:[],log:[],programHistory:[],settings:{},programMeta:{},_storageRevision:4};
  const proposal={...base,settings:{units:"kg"}};
  mockLocalStorage.setItem("repforge_v1",JSON.stringify(base));
  DurableState.setPersistHead(base);
  const idbValues=new Map([["repforge_v1",base]]);
  const database={
    objectStoreNames:{contains:()=>true},createObjectStore(){},close(){},
    transaction(_store,mode){
      const transaction={oncomplete:null,onerror:null,error:null,objectStore(){return{
        get(key){const request={onsuccess:null,onerror:null,error:null,result:undefined};
          queueMicrotask(()=>{request.result=idbValues.get(key);request.onsuccess?.()});return request},
        put(value,key){idbValues.set(key,value);queueMicrotask(()=>transaction.oncomplete?.())},
        delete(key){idbValues.delete(key);queueMicrotask(()=>transaction.oncomplete?.())}
      }}};
      return transaction}
  };
  let frozen=false;
  DurableState.setMutationFreezeCheck(()=>frozen);
  const indexedDbDescriptor=Object.getOwnPropertyDescriptor(globalThis,"indexedDB");
  const navigatorDescriptor=Object.getOwnPropertyDescriptor(globalThis,"navigator");
  Object.defineProperty(globalThis,"indexedDB",{configurable:true,value:{open(){
    const request={result:database,error:null,onupgradeneeded:null,onsuccess:null,onerror:null};
    queueMicrotask(()=>request.onsuccess?.());return request
  }}});
  let firstLock=true;
  Object.defineProperty(globalThis,"navigator",{configurable:true,value:{locks:{
    request:async(_name,callback)=>{
      if(firstLock){
        firstLock=false;
        const pendingKey=[...Array(mockLocalStorage.length)].map((_,i)=>mockLocalStorage.key(i))
          .find(key=>key?.startsWith("repforge_pending_v1:"));
        const transactionId=pendingKey?.slice("repforge_pending_v1:".length);
        const writer="freeze-sidecar-writer";
        mockLocalStorage.setItem(`repforge_draft_v1:pending:${transactionId}:${writer}`,JSON.stringify({
          version:1,transactionId,writer,order:{at:1,writer,seq:1},
          raw:freezeDraftRaw(),programFingerprint:"freeze-sidecar-context",
        }));
        frozen=true;
      }
      return callback()}
  }}});
  try{
    const outcome=await DurableState.enqueueStateChange(base,proposal);
    const pending=[],sidecars=[];
    for(let i=0;i<mockLocalStorage.length;i++){
      const key=mockLocalStorage.key(i);
      if(key?.startsWith("repforge_pending_v1:"))pending.push(key);
      if(key?.startsWith("repforge_draft_v1:pending:"))sidecars.push(key)}
    check(outcome.kind==="deferred_pending"&&outcome.settled===false&&outcome.recoveryPending===true,
      "Freeze cancellation stays deferred when a DraftV2 sidecar depends on its WAL",outcome);
    check(pending.length===1&&sidecars.length===1,
      "Freeze cancellation retains the journal and its staged DraftV2 command",{pending,sidecars});
    frozen=false;
    const recovered=await DurableState.resolveBootReplicas();
    const artifacts=[];
    for(let i=0;i<mockLocalStorage.length;i++){
      const key=mockLocalStorage.key(i);
      if(key?.startsWith("repforge_pending_v1:")||key?.startsWith("repforge_draft_v1:pending:")||
        key?.startsWith("repforge_draft_v1:closing:"))artifacts.push(key)}
    check(recovered.kind==="chosen"&&recovered.draftConflict===true,
      "Unfreeze boot recovery rejects the stale state proposal after preserving the draft",recovered);
    const recoveredDraft=WorkoutDraft.parse(mockLocalStorage.getItem("repforge_draft_v1"));
    const checkpoint=DurableState.DraftStore.readV2Checkpoint();
    check(recoveredDraft.kind==="valid"&&recoveredDraft.draft.draftId==="freeze-draft"&&
      checkpoint.status==="valid"&&checkpoint.value.draftId==="freeze-draft"&&artifacts.length===0,
      "Unfreeze recovery promotes the staged draft and drains its artifacts",artifacts);
  }finally{
    DurableState.setMutationFreezeCheck(null);
    if(indexedDbDescriptor)Object.defineProperty(globalThis,"indexedDB",indexedDbDescriptor);
    else delete globalThis.indexedDB;
    if(navigatorDescriptor)Object.defineProperty(globalThis,"navigator",navigatorDescriptor);
    else delete globalThis.navigator;
  }
}

// Fault Test D2b: A foreign freeze can start while replica refresh is waiting
// on IndexedDB. No proposal write may start after that awaited boundary.
{
  mockLocalStorage.clear();
  const base={program:[],log:[],programHistory:[],settings:{},programMeta:{},_storageRevision:4};
  const proposal={...base,settings:{units:"lb"}};
  mockLocalStorage.setItem("repforge_v1",JSON.stringify(base));
  DurableState.setPersistHead(base);
  const idbValues=new Map([["repforge_v1",base]]);
  let frozen=false,putCount=0,freezeOnGet=true;
  const database={
    objectStoreNames:{contains:()=>true},createObjectStore(){},close(){},
    transaction(_store,mode){
      const transaction={oncomplete:null,onerror:null,error:null,objectStore(){return{
        get(key){const request={onsuccess:null,onerror:null,error:null,result:undefined};
          queueMicrotask(()=>{if(freezeOnGet)frozen=true;request.result=idbValues.get(key);request.onsuccess?.()});return request},
        put(value,key){putCount++;idbValues.set(key,value);queueMicrotask(()=>transaction.oncomplete?.())},
        delete(key){idbValues.delete(key);queueMicrotask(()=>transaction.oncomplete?.())}
      }}};
      return transaction}
  };
  const indexedDbDescriptor=Object.getOwnPropertyDescriptor(globalThis,"indexedDB");
  const navigatorDescriptor=Object.getOwnPropertyDescriptor(globalThis,"navigator");
  Object.defineProperty(globalThis,"indexedDB",{configurable:true,value:{open(){
    const request={result:database,error:null,onupgradeneeded:null,onsuccess:null,onerror:null};
    queueMicrotask(()=>request.onsuccess?.());return request
  }}});
  Object.defineProperty(globalThis,"navigator",{configurable:true,value:{locks:{request:async(_name,callback)=>callback()}}});
  DurableState.setMutationFreezeCheck(()=>frozen);
  try{
    const outcome=await DurableState.enqueueStateChange(base,proposal);
    const local=JSON.parse(mockLocalStorage.getItem("repforge_v1"));
    check(outcome.kind==="rejected_conflict"&&outcome.transferFrozen===true&&outcome.settled===true,
      "Freeze detected after replica refresh returns a settled rejection",outcome);
    check(local._storageRevision===4&&idbValues.get("repforge_v1")._storageRevision===4&&putCount===0,
      "Freeze during replica refresh prevents both proposal writes",{local,idb:idbValues.get("repforge_v1"),putCount});
    frozen=false;
    freezeOnGet=false;
    const preflightOutcome=await DurableState.enqueueStateChange(base,proposal,DurableState.storageIO,{
      preflight:async()=>{await Promise.resolve();frozen=true;return null},
    });
    const afterPreflight=JSON.parse(mockLocalStorage.getItem("repforge_v1"));
    check(preflightOutcome.kind==="rejected_conflict"&&preflightOutcome.transferFrozen===true&&
      afterPreflight._storageRevision===4&&idbValues.get("repforge_v1")._storageRevision===4&&putCount===0,
      "Freeze during asynchronous preflight prevents both proposal writes",preflightOutcome);
    frozen=false;
    const originalWriteLocal=DurableState.storageIO.writeLocal;
    try{
      DurableState.storageIO.writeLocal=async snapshot=>{
        mockLocalStorage.setItem("repforge_v1",JSON.stringify(snapshot));
        frozen=true;
        return true};
      const midWriteOutcome=await DurableState.enqueueStateChange(base,proposal);
      const afterLocalWrite=JSON.parse(mockLocalStorage.getItem("repforge_v1"));
      check(midWriteOutcome.kind==="deferred_pending"&&midWriteOutcome.settled===false&&
        midWriteOutcome.recoveryPending===true&&midWriteOutcome.transferFrozen===true,
        "Freeze after the local write leaves an unsettled recoverable transaction",midWriteOutcome);
      check(afterLocalWrite._storageRevision===5&&idbValues.get("repforge_v1")._storageRevision===4&&putCount===0,
        "Freeze after the local write prevents the IndexedDB write from starting",
        {local:afterLocalWrite,idb:idbValues.get("repforge_v1"),putCount});
    }finally{
      DurableState.storageIO.writeLocal=originalWriteLocal;
    }
    frozen=false;
    DurableState.clearAllPendingJournal();
    for(const key of [...Array(mockLocalStorage.length)].map((_,i)=>mockLocalStorage.key(i))){
      if(key?.startsWith("repforge_draft_v1:"))mockLocalStorage.removeItem(key)}
    mockLocalStorage.removeItem("repforge_draft_v1");
    mockLocalStorage.setItem("repforge_v1",JSON.stringify(base));
    idbValues.set("repforge_v1",base);
    DurableState.setPersistHead(base);
    const orphanId="orphan-promotion-retry";
    const orphanWriter="orphan-writer";
    mockLocalStorage.setItem(`repforge_draft_v1:closing:${orphanId}`,JSON.stringify({
      version:1,transactionId:orphanId,writer:orphanWriter,
    }));
    mockLocalStorage.setItem(`repforge_draft_v1:pending:${orphanId}:${orphanWriter}`,JSON.stringify({
      version:1,transactionId:orphanId,writer:orphanWriter,
      order:{at:2,writer:orphanWriter,seq:2},raw:freezeDraftRaw(),
      programFingerprint:"freeze-sidecar-context",
    }));
    const originalSetItem=mockLocalStorage.setItem;
    let failCanonicalOnce=true;
    mockLocalStorage.setItem=(key,value)=>{
      if(key==="repforge_draft_v1"&&failCanonicalOnce){
        failCanonicalOnce=false;
        throw new Error("injected orphan promotion failure")}
      return originalSetItem(key,value)};
    let firstRecovery;
    try{firstRecovery=await DurableState.resolveBootReplicas()}
    finally{mockLocalStorage.setItem=originalSetItem}
    const secondRecovery=await DurableState.resolveBootReplicas();
    const recoveredOrphan=WorkoutDraft.parse(mockLocalStorage.getItem("repforge_draft_v1"));
    const orphanCheckpoint=DurableState.DraftStore.readV2Checkpoint();
    const orphanArtifacts=[...Array(mockLocalStorage.length)].map((_,i)=>mockLocalStorage.key(i)).filter(key=>
      key?.startsWith("repforge_draft_v1:closing:")||key?.startsWith("repforge_draft_v1:pending:"));
    check(firstRecovery.kind==="unresolved"&&firstRecovery.reason==="pending-transaction",
      "Failed orphan-sidecar promotion keeps boot unresolved",firstRecovery);
    check(secondRecovery.kind==="chosen"&&recoveredOrphan.kind==="valid"&&
      orphanCheckpoint.status==="valid"&&orphanArtifacts.length===0,
      "The next boot retries ownerless sidecar promotion and drains its artifacts",
      {secondRecovery,recoveredOrphan:recoveredOrphan.kind,checkpoint:orphanCheckpoint.status,orphanArtifacts});
  }finally{
    DurableState.setMutationFreezeCheck(null);
    if(indexedDbDescriptor)Object.defineProperty(globalThis,"indexedDB",indexedDbDescriptor);
    else delete globalThis.indexedDB;
    if(navigatorDescriptor)Object.defineProperty(globalThis,"navigator",navigatorDescriptor);
    else delete globalThis.navigator;
  }
}

// Fault Test D3: A lock-held semantic race can reject a proposal after another
// tab wins. If WAL removal then fails, the result must remain deferred because
// the retained journal is still recovery work.
{
  mockLocalStorage.clear();
  const base={program:[],log:[],programHistory:[],settings:{},programMeta:{},_storageRevision:7};
  const proposal={...base,settings:{units:"lb"}};
  mockLocalStorage.setItem("repforge_v1",JSON.stringify(base));
  DurableState.setPersistHead(base);
  const idbValues=new Map([["repforge_v1",base]]);
  const database={
    objectStoreNames:{contains:()=>true},createObjectStore(){},close(){},
    transaction(_store,mode){
      const transaction={oncomplete:null,onerror:null,error:null,objectStore(){return{
        get(key){const request={onsuccess:null,onerror:null,error:null,result:undefined};
          queueMicrotask(()=>{request.result=idbValues.get(key);request.onsuccess?.()});return request},
        put(value,key){idbValues.set(key,value);queueMicrotask(()=>transaction.oncomplete?.())},
        delete(key){idbValues.delete(key);queueMicrotask(()=>transaction.oncomplete?.())}
      }}};
      return transaction}
  };
  const indexedDbDescriptor=Object.getOwnPropertyDescriptor(globalThis,"indexedDB");
  const navigatorDescriptor=Object.getOwnPropertyDescriptor(globalThis,"navigator");
  Object.defineProperty(globalThis,"indexedDB",{configurable:true,value:{open(){
    const request={result:database,error:null,onupgradeneeded:null,onsuccess:null,onerror:null};
    queueMicrotask(()=>request.onsuccess?.());return request
  }}});
  Object.defineProperty(globalThis,"navigator",{configurable:true,value:{locks:{request:async(_name,callback)=>callback()}}});
  const removeItem=mockLocalStorage.removeItem;
  mockLocalStorage.removeItem=(key)=>{
    if(key.startsWith("repforge_pending_v1:"))throw new Error("injected WAL cleanup failure");
    return removeItem(key)};
  try{
    const localRead=DurableState.readLocalStatus();
    const idbRead=await DurableState.readIdbStatus();
    check(localRead.status==="valid"&&idbRead.status==="valid"&&DurableState.snapshotsEqual(localRead.parsed,idbRead.parsed),
      "Transition-race fixture begins from equal valid replicas",{local:localRead.status,idb:idbRead.status});
    let preflightRan=false;
    const outcome=await DurableState.enqueueStateChange(base,proposal,DurableState.storageIO,{
      preflight:()=>{preflightRan=true;return{reject:true,result:{conflict:true,reason:"transition-race"}}}
    });
    check(preflightRan,"Transition-race fault reaches the lock-held semantic preflight");
    check(outcome.kind==="deferred_pending"&&outcome.settled===false&&outcome.rejected===false,
      "Rejected transition race remains deferred when WAL cleanup fails",outcome);
    check(outcome.pendingJournalCleanup===true&&outcome.recoveryPending===true,
      "Transition race exposes pending journal cleanup as recovery work",outcome);
  }finally{
    mockLocalStorage.removeItem=removeItem;
    DurableState.clearAllPendingJournal();
    if(indexedDbDescriptor)Object.defineProperty(globalThis,"indexedDB",indexedDbDescriptor);
    else delete globalThis.indexedDB;
    if(navigatorDescriptor)Object.defineProperty(globalThis,"navigator",navigatorDescriptor);
    else delete globalThis.navigator;
  }
}

// Fault Test D4: A rebased proposal must not commit when its WAL rewrite fails.
{
  mockLocalStorage.clear();
  const base={program:[],log:[],programHistory:[],settings:{},programMeta:{},_storageRevision:7};
  const proposal={...base,settings:{units:"lb"}};
  const rebased={...base,settings:{units:"lb",lang:"pt"}};
  mockLocalStorage.setItem("repforge_v1",JSON.stringify(base));
  DurableState.setPersistHead(base);
  const idbValues=new Map([["repforge_v1",base]]);
  const database={
    objectStoreNames:{contains:()=>true},createObjectStore(){},close(){},
    transaction(_store,mode){
      const transaction={oncomplete:null,onerror:null,error:null,objectStore(){return{
        get(key){const request={onsuccess:null,onerror:null,error:null,result:undefined};
          queueMicrotask(()=>{request.result=idbValues.get(key);request.onsuccess?.()});return request},
        put(value,key){idbValues.set(key,value);queueMicrotask(()=>transaction.oncomplete?.())},
        delete(key){idbValues.delete(key);queueMicrotask(()=>transaction.oncomplete?.())}
      }}};
      return transaction}
  };
  const indexedDbDescriptor=Object.getOwnPropertyDescriptor(globalThis,"indexedDB");
  const navigatorDescriptor=Object.getOwnPropertyDescriptor(globalThis,"navigator");
  Object.defineProperty(globalThis,"indexedDB",{configurable:true,value:{open(){
    const request={result:database,error:null,onupgradeneeded:null,onsuccess:null,onerror:null};
    queueMicrotask(()=>request.onsuccess?.());return request
  }}});
  Object.defineProperty(globalThis,"navigator",{configurable:true,value:{locks:{request:async(_name,callback)=>callback()}}});
  const setItem=mockLocalStorage.setItem;
  let failNextPending=false;
  let pendingSetAttempts=0;
  let injectedSetAttempt=null;
  let preflightProposal=null;
  mockLocalStorage.setItem=(key,value)=>{
    if(key.startsWith("repforge_pending_v1:")){
      pendingSetAttempts++;
      if(failNextPending){
        failNextPending=false;
        injectedSetAttempt=pendingSetAttempts;
        throw Object.assign(new Error("injected quota"),{name:"QuotaExceededError"})}}
    return setItem(key,value)};
  try{
    const outcome=await DurableState.enqueueStateChange(base,proposal,DurableState.storageIO,{
      preflight:({proposal:currentProposal})=>{
        preflightProposal=currentProposal;
        failNextPending=true;
        return{proposal:rebased}}
    });
    check(preflightProposal?.settings?.units==="lb"&&preflightProposal?.settings?.lang===undefined&&
      JSON.stringify(preflightProposal)!==JSON.stringify(rebased),
      "Preflight supplies a distinct rebased proposal",{preflightProposal,rebased});
    check(pendingSetAttempts===2&&injectedSetAttempt===2,
      "Fault injection hits the post-preflight rebase-journal write",{
        pendingSetAttempts,injectedSetAttempt
      });
    check(outcome.committed===false&&outcome.kind==="rejected_failure",
      "Failed rebase-journal write aborts the transaction",outcome);
    check(JSON.parse(mockLocalStorage.getItem("repforge_v1"))._storageRevision===7&&
      idbValues.get("repforge_v1")._storageRevision===7,
      "Neither replica is written after the rebase-journal failure",{
        local:JSON.parse(mockLocalStorage.getItem("repforge_v1"))._storageRevision,
        idb:idbValues.get("repforge_v1")._storageRevision
      });
    const remainingPending=DurableState.readPendingJournal();
    check(outcome.pendingJournalCleanup===false&&outcome.recoveryPending===false&&
      remainingPending.entries.length===0&&remainingPending.invalid.length===0,
      "Failed rebased proposal leaves no stale journal available for replay",{
        pendingJournalCleanup:outcome.pendingJournalCleanup,
        recoveryPending:outcome.recoveryPending,
        remainingPending
      });
  }finally{
    mockLocalStorage.setItem=setItem;
    DurableState.clearAllPendingJournal();
    if(indexedDbDescriptor)Object.defineProperty(globalThis,"indexedDB",indexedDbDescriptor);
    else delete globalThis.indexedDB;
    if(navigatorDescriptor)Object.defineProperty(globalThis,"navigator",navigatorDescriptor);
    else delete globalThis.navigator;
  }
}

// Fault Test D5: A one-shot WAL readback failure after the rebase write must
// remove that unacknowledged journal before boot can replay it.
{
  mockLocalStorage.clear();
  const base = { program: [], log: [], programHistory: [], settings: {}, programMeta: {}, _storageRevision: 7 };
  const proposal = { ...base, settings: { units: "lb" } };
  const rebased = { ...base, settings: { units: "lb", lang: "pt" } };
  mockLocalStorage.setItem("repforge_v1", JSON.stringify(base));
  DurableState.setPersistHead(base);
  const { idbValues, restore } = installReplicaHarness(base);
  const setItem = mockLocalStorage.setItem;
  const getItem = mockLocalStorage.getItem;
  let pendingSetAttempts = 0;
  let injectedReadback = false;
  mockLocalStorage.setItem = (key, value) => {
    if (key.startsWith("repforge_pending_v1:")) pendingSetAttempts++;
    return setItem(key, value);
  };
  mockLocalStorage.getItem = (key) => {
    if (key.startsWith("repforge_pending_v1:") && pendingSetAttempts === 2 && !injectedReadback) {
      injectedReadback = true;
      throw new Error("injected one-shot WAL readback failure");
    }
    return getItem(key);
  };
  try {
    const outcome = await DurableState.enqueueStateChange(base, proposal, DurableState.storageIO, {
      preflight: () => ({ proposal: rebased }),
    });
    check(injectedReadback && pendingSetAttempts === 2,
      "Readback fault occurs after the successful rebase-journal write", { injectedReadback, pendingSetAttempts });
    check(outcome.status === "failed" && outcome.committed === false &&
      outcome.pendingJournalCleanup === false && outcome.recoveryPending === false,
      "One-shot readback failure is rejected after journal cleanup", outcome);
    check(DurableState.readPendingJournal().entries.length === 0 &&
      JSON.parse(mockLocalStorage.getItem("repforge_v1"))._storageRevision === 7 &&
      idbValues.get("repforge_v1")._storageRevision === 7,
      "Failed rebased proposal leaves no WAL and neither replica advances", {
        pending: DurableState.readPendingJournal().entries.length,
        local: JSON.parse(mockLocalStorage.getItem("repforge_v1"))._storageRevision,
        idb: idbValues.get("repforge_v1")._storageRevision,
      });
    const boot = await DurableState.resolveBootReplicas();
    check(boot.kind === "chosen" && boot.snapshot?._storageRevision === 7 &&
      JSON.parse(mockLocalStorage.getItem("repforge_v1"))._storageRevision === 7 &&
      idbValues.get("repforge_v1")._storageRevision === 7,
      "Boot cannot replay a proposal whose rebase write was not acknowledged", {
        bootKind: boot.kind, bootRevision: boot.snapshot?._storageRevision,
        local: JSON.parse(mockLocalStorage.getItem("repforge_v1"))._storageRevision,
        idb: idbValues.get("repforge_v1")._storageRevision,
      });
  } finally {
    mockLocalStorage.setItem = setItem;
    mockLocalStorage.getItem = getItem;
    DurableState.clearAllPendingJournal();
    restore();
  }
}

// Fault Test D6: If rebase journaling fails and WAL removal also fails, the
// operation must surface recoverable pending work rather than a settled failure.
{
  mockLocalStorage.clear();
  const base = { program: [], log: [], programHistory: [], settings: {}, programMeta: {}, _storageRevision: 7 };
  const proposal = { ...base, settings: { units: "lb" } };
  const rebased = { ...base, settings: { units: "lb", lang: "pt" } };
  mockLocalStorage.setItem("repforge_v1", JSON.stringify(base));
  DurableState.setPersistHead(base);
  const { idbValues, restore } = installReplicaHarness(base);
  const setItem = mockLocalStorage.setItem;
  const removeItem = mockLocalStorage.removeItem;
  let pendingSetAttempts = 0;
  mockLocalStorage.setItem = (key, value) => {
    if (key.startsWith("repforge_pending_v1:")) {
      pendingSetAttempts++;
      if (pendingSetAttempts === 2) throw new Error("injected rebase WAL write failure");
    }
    return setItem(key, value);
  };
  mockLocalStorage.removeItem = (key) => {
    if (key.startsWith("repforge_pending_v1:")) throw new Error("injected WAL cleanup failure");
    return removeItem(key);
  };
  try {
    const outcome = await DurableState.enqueueStateChange(base, proposal, DurableState.storageIO, {
      preflight: () => ({ proposal: rebased }),
    });
    check(pendingSetAttempts === 2, "Cleanup failure follows the rebase-journal write attempt", pendingSetAttempts);
    check(outcome.journalFailed === true && outcome.pendingJournalCleanup === true &&
      outcome.kind === "deferred_pending" && outcome.committed === false &&
      outcome.recoveryPending === true,
      "A retained failed-write WAL is exposed as recoverable pending work", outcome);
    check(DurableState.readPendingJournal().entries.length === 1 &&
      JSON.parse(mockLocalStorage.getItem("repforge_v1"))._storageRevision === 7 &&
      idbValues.get("repforge_v1")._storageRevision === 7,
      "Cleanup failure retains its WAL while canonical replicas remain unchanged", {
        pending: DurableState.readPendingJournal().entries.length,
        local: JSON.parse(mockLocalStorage.getItem("repforge_v1"))._storageRevision,
        idb: idbValues.get("repforge_v1")._storageRevision,
      });
    const firstBoot = await DurableState.resolveBootReplicas();
    check(firstBoot.kind === "unresolved" &&
      JSON.parse(mockLocalStorage.getItem("repforge_v1"))._storageRevision === 7 &&
      idbValues.get("repforge_v1")._storageRevision === 7,
      "Boot does not replay a stale pre-rebase WAL while cleanup is still failing", {
        bootKind: firstBoot.kind, bootRevision: firstBoot.snapshot?._storageRevision,
        local: JSON.parse(mockLocalStorage.getItem("repforge_v1"))._storageRevision,
        idb: idbValues.get("repforge_v1")._storageRevision,
      });
    mockLocalStorage.removeItem = removeItem;
    const settledBoot = await DurableState.resolveBootReplicas();
    check(settledBoot.kind === "chosen" && settledBoot.snapshot?._storageRevision === 7 &&
      JSON.parse(mockLocalStorage.getItem("repforge_v1"))._storageRevision === 7 &&
      idbValues.get("repforge_v1")._storageRevision === 7 &&
      DurableState.readPendingJournal().entries.length === 0,
      "Boot retry discards the unapproved proposal without advancing either replica", {
        bootKind: settledBoot.kind, bootRevision: settledBoot.snapshot?._storageRevision,
        local: JSON.parse(mockLocalStorage.getItem("repforge_v1"))._storageRevision,
        idb: idbValues.get("repforge_v1")._storageRevision,
        pending: DurableState.readPendingJournal().entries.length,
      });
  } finally {
    mockLocalStorage.setItem = setItem;
    mockLocalStorage.removeItem = removeItem;
    DurableState.clearAllPendingJournal();
    restore();
  }
}

// Fault Test D7: A verified preflight rebase still commits its exact proposal.
{
  mockLocalStorage.clear();
  const base = { program: [], log: [], programHistory: [], settings: {}, programMeta: {}, _storageRevision: 7 };
  const proposal = { ...base, settings: { units: "lb" } };
  const rebased = { ...base, settings: { units: "lb", lang: "pt" } };
  mockLocalStorage.setItem("repforge_v1", JSON.stringify(base));
  DurableState.setPersistHead(base);
  const { idbValues, restore } = installReplicaHarness(base);
  try {
    const outcome = await DurableState.enqueueStateChange(base, proposal, DurableState.storageIO, {
      preflight: () => ({ proposal: rebased }),
    });
    const local = JSON.parse(mockLocalStorage.getItem("repforge_v1"));
    const idb = idbValues.get("repforge_v1");
    check(outcome.kind === "committed" && outcome.committed === true && outcome.settled === true,
      "Verified preflight rebase commits normally", outcome);
    check(local._storageRevision === 8 && idb._storageRevision === 8 &&
      JSON.stringify(local.settings) === JSON.stringify(rebased.settings) &&
      JSON.stringify(idb.settings) === JSON.stringify(rebased.settings) &&
      DurableState.readPendingJournal().entries.length === 0,
      "Both replicas contain the exact rebased proposal and its WAL is settled", {
        localRevision: local._storageRevision, idbRevision: idb._storageRevision,
        localSettings: local.settings, idbSettings: idb.settings,
        pending: DurableState.readPendingJournal().entries.length,
      });
  } finally {
    DurableState.clearAllPendingJournal();
    restore();
  }
}

// Fault Test D8: An ordinary lock-held preflight rejection remains a conflict
// and leaves both durable replicas untouched after its journal is removed.
{
  mockLocalStorage.clear();
  const base = { program: [], log: [], programHistory: [], settings: {}, programMeta: {}, _storageRevision: 7 };
  const proposal = { ...base, settings: { units: "lb" } };
  mockLocalStorage.setItem("repforge_v1", JSON.stringify(base));
  DurableState.setPersistHead(base);
  const { idbValues, restore } = installReplicaHarness(base);
  try {
    const outcome = await DurableState.enqueueStateChange(base, proposal, DurableState.storageIO, {
      preflight: () => ({ reject: true, result: { conflict: true, reason: "preflight-reject" } }),
    });
    check(outcome.kind === "rejected_conflict" && outcome.rejected === true &&
      outcome.committed === false && outcome.recoveryPending === false,
      "Ordinary preflight rejection keeps its settled conflict outcome", outcome);
    check(JSON.parse(mockLocalStorage.getItem("repforge_v1"))._storageRevision === 7 &&
      idbValues.get("repforge_v1")._storageRevision === 7 &&
      DurableState.readPendingJournal().entries.length === 0,
      "Ordinary preflight rejection writes neither replica and clears its WAL", {
        local: JSON.parse(mockLocalStorage.getItem("repforge_v1"))._storageRevision,
        idb: idbValues.get("repforge_v1")._storageRevision,
        pending: DurableState.readPendingJournal().entries.length,
      });
  } finally {
    DurableState.clearAllPendingJournal();
    restore();
  }
}

// Fault Test D9: A successful preflight with no replacement proposal still
// completes its journal gate before the durable write.
{
  mockLocalStorage.clear();
  const base = { program: [], log: [], programHistory: [], settings: {}, programMeta: {}, _storageRevision: 7 };
  const proposal = { ...base, settings: { units: "lb" } };
  mockLocalStorage.setItem("repforge_v1", JSON.stringify(base));
  DurableState.setPersistHead(base);
  const { idbValues, restore } = installReplicaHarness(base);
  try {
    const outcome = await DurableState.enqueueStateChange(base, proposal, DurableState.storageIO, {
      preflight: () => null,
    });
    const local = JSON.parse(mockLocalStorage.getItem("repforge_v1"));
    const idb = idbValues.get("repforge_v1");
    check(outcome.kind === "committed" && outcome.committed === true && outcome.settled === true,
      "Successful preflight without a replacement proposal commits normally", outcome);
    check(local._storageRevision === 8 && idb._storageRevision === 8 &&
      local.settings.units === "lb" && idb.settings.units === "lb" &&
      DurableState.readPendingJournal().entries.length === 0,
      "The no-rebase preflight clears its gate before replicas advance", {
        localRevision: local._storageRevision, idbRevision: idb._storageRevision,
        localSettings: local.settings, idbSettings: idb.settings,
        pending: DurableState.readPendingJournal().entries.length,
      });
  } finally {
    DurableState.clearAllPendingJournal();
    restore();
  }
}

// Fault Test E: WAL journal decode and cleanup under corruption
{
  mockLocalStorage.clear();
  mockLocalStorage.setItem("repforge_pending_v1:corrupt", "not-valid-json{{{");
  mockLocalStorage.setItem("repforge_pending_v1:weak-shape", JSON.stringify({
    version: 2,
    id: "weak-shape",
    order: { at: 99, writer: "contract-test", seq: 0 },
    base: {},
    liveBase: {},
    proposal: {},
    effectOutcome: { status: "none", effect: null },
  }));
  const validState = { program: [], log: [], programHistory: [], settings: {}, programMeta: {} };
  mockLocalStorage.setItem("repforge_pending_v1:valid", JSON.stringify({
    version: 2,
    id: "valid",
    order: { at: 100, writer: "contract-test", seq: 1 },
    base: validState,
    liveBase: validState,
    proposal: validState,
    effectOutcome: { status: "none", effect: null },
  }));

  const journal = DurableState.readPendingJournal();
  check(journal.entries.length === 1, "One valid journal entry parsed");
  check(journal.invalid.length === 2, "Corrupt and production-invalid journal entries identified");
  check(journal.invalid.some((entry) => entry.key === "repforge_pending_v1:corrupt"), "Corrupt key correctly identified");
  check(journal.invalid.some((entry) => entry.key === "repforge_pending_v1:weak-shape"),
    "Journal validation rejects the weak shape that production rejects");

  DurableState.clearPendingJournal(journal.invalid.find((entry) => entry.key === "repforge_pending_v1:corrupt"));
  check(mockLocalStorage.getItem("repforge_pending_v1:corrupt") === null, "Corrupt entry cleaned up");
}

// Fault Test F: Snapshot comparison strips storage meta without mutating input
{
  const snapA = { program: [{ id: "p1" }], _storageRevision: 5, _storageDraftTransaction: { id: "t1" } };
  const snapB = { program: [{ id: "p1" }], _storageRevision: 10 };
  check(DurableState.snapshotsEqual(snapA, snapB), "snapshotsEqual ignores storage metadata");
  check(snapA._storageRevision === 5, "Input snapshot snapA was not mutated");
  check(snapA._storageDraftTransaction !== undefined, "snapA draft txn was not deleted");
}

// Fault Test G: Draft recovery ownership (DRAFT_RECOVERY, retainRecovery, last recovery, listeners)
{
  mockLocalStorage.clear();
  DurableState.DraftStore.clearLastRecovery();
  check(DurableState.DRAFT_RECOVERY === "repforge_draft_v1:recovery", "DRAFT_RECOVERY constant matches contract key");
  check(DurableState.DraftStore.getLastRecovery() === null, "getLastRecovery starts null after clear");
  const seen = [];
  const unsub = DurableState.addDraftRecoveryListener((entry) => seen.push(entry));
  const throwingUnsub = DurableState.addDraftRecoveryListener(() => { throw new Error("listener boom"); });
  DurableState.DraftStore.retainRecovery("{\"raw\":1}", "test-reason");
  check(seen.length === 1 && seen[0].raw === "{\"raw\":1}" && seen[0].reason === "test-reason",
    "recovery listener receives retained payload");
  check(DurableState.DraftStore.getLastRecovery()?.raw === "{\"raw\":1}" &&
    DurableState.DraftStore.getLastRecovery()?.reason === "test-reason",
    "getLastRecovery returns the latest retained recovery entry");
  const persisted = JSON.parse(mockLocalStorage.getItem(DurableState.DRAFT_RECOVERY));
  check(persisted.version === 1 && persisted.reason === "test-reason" && persisted.raw === "{\"raw\":1}",
    "retainRecovery persists versioned payload under DRAFT_RECOVERY");
  unsub();
  throwingUnsub();
  DurableState.DraftStore.retainRecovery("{\"raw\":2}", "after-unsub");
  check(seen.length === 1, "unsubscribed recovery listener stops receiving updates");
  DurableState.DraftStore.clearLastRecovery();
  check(DurableState.DraftStore.getLastRecovery() === null, "clearLastRecovery resets in-memory recovery state");
}

// Fault Test H: Cross-tab draft identity inspection and expectedDraftId discard-vs-finish guard
{
  mockLocalStorage.clear();
  const base = { program: [], log: [], programHistory: [], settings: {}, programMeta: {}, _storageRevision: 10 };
  const finishProposal = { ...base, log: [{ session: "freeze-draft", day: "Day 1", exercise: "freeze-slot", set: 1, load: 20, reps: 8, date: "2026-09-12" }] };
  mockLocalStorage.setItem("repforge_v1", JSON.stringify(base));
  DurableState.setPersistHead(base);
  const { idbValues, restore } = installReplicaHarness(base);
  try {
    check(DurableState.readCurrentDraftId() === null, "readCurrentDraftId returns null when no draft exists");
    check(DurableState.hasDraftMismatch(null) === false, "hasDraftMismatch(null) is false when no draft exists");
    check(DurableState.hasDraftMismatch("freeze-draft") === true, "hasDraftMismatch detects missing expected draft");

    const draftRaw = freezeDraftRaw();
    const cas = await DurableState.DraftStore.compareAndSwapV2({
      expectedRaw: null,
      nextRaw: draftRaw,
      operationId: "test-h-create",
    });
    check(cas.status === "applied", "DraftStore creates active DraftV2 for cross-tab guard test", cas);
    check(DurableState.readCurrentDraftId() === "freeze-draft", "readCurrentDraftId returns active DraftV2 id");
    check(DurableState.hasDraftMismatch("freeze-draft") === false, "hasDraftMismatch is false for matching active draft");
    check(DurableState.hasDraftMismatch("other-draft") === true, "hasDraftMismatch is true for different draft id");

    // Tab A discards the draft before Tab B commits with expectedDraftId.
    const removed = await DurableState.DraftStore.removeV2({
      expectedDraftId: "freeze-draft",
      expectedRevision: 0,
      operationId: "test-h-discard",
    });
    check(removed.status === "applied", "Tab A discards DraftV2 and writes tombstone", removed);
    check(DurableState.readCurrentDraftId() === null, "readCurrentDraftId returns null after discard tombstone");
    check(DurableState.hasDraftMismatch("freeze-draft") === true, "hasDraftMismatch detects cross-tab discard");

    // Even if a legacy writer overwrites canonical bytes over the tombstone, tombstone remains authoritative.
    mockLocalStorage.setItem("repforge_draft_v1", draftRaw);
    check(DurableState.readCurrentDraftId() === null, "readCurrentDraftId respects V2 tombstone over foreign canonical bytes");
    mockLocalStorage.removeItem("repforge_draft_v1");

    const clearEffect = DurableState.draftEffectOutcome({
      required: true,
      kind: "clear-draft",
      expectedRaw: draftRaw,
      precondition: "abort-changed",
    });
    const rejected = await DurableState.enqueueStateChange(base, finishProposal, DurableState.storageIO, {
      effect: clearEffect,
      expectedDraftId: "freeze-draft",
    });
    check(rejected.kind === "rejected_conflict" && rejected.draftConflict === true && rejected.committed === false && rejected.settled === true,
      "Tab B finish with expectedDraftId is rejected after Tab A discarded the draft", rejected);
    check(JSON.parse(mockLocalStorage.getItem("repforge_v1")).log.length === 0 && idbValues.get("repforge_v1").log.length === 0,
      "Rejected discard-vs-finish leaves both replicas untouched");

    // When the expected draft IS still active, expectedDraftId allows commit and clears the draft.
    const cas2 = await DurableState.DraftStore.compareAndSwapV2({
      expectedRaw: null,
      nextRaw: draftRaw,
      operationId: "test-h-recreate",
    });
    check(cas2.status === "applied", "Draft recreated for matching expectedDraftId commit", cas2);
    const committed = await DurableState.enqueueStateChange(base, finishProposal, DurableState.storageIO, {
      effect: clearEffect,
      expectedDraftId: "freeze-draft",
    });
    check(committed.kind === "committed" && committed.committed === true && committed.settled === true,
      "Finish with matching expectedDraftId commits cleanly", committed);
    check(JSON.parse(mockLocalStorage.getItem("repforge_v1")).log.length === 1 && mockLocalStorage.getItem("repforge_draft_v1") === null,
      "Committed finish records session and clears draft");

    // Crash-replay idempotency: a stored prepared _storageDraftTransaction whose draft was already cleared
    // before crash still settles and commits on resolveBootReplicas().
    const replayBase = { ...base, _storageRevision: 20 };
    const replayFinal = { ...finishProposal, _storageRevision: 21 };
    const replayPrepared = {
      ...replayFinal,
      _storageDraftTransaction: {
        version: 1,
        id: "test-h-replay-txn",
        previous: replayBase,
        effect: clearEffect.effect,
      },
    };
    mockLocalStorage.setItem("repforge_v1", JSON.stringify(replayPrepared));
    idbValues.set("repforge_v1", replayPrepared);
    mockLocalStorage.removeItem("repforge_draft_v1");
    const replayed = await DurableState.resolveBootReplicas();
    check(replayed.kind === "chosen" && replayed.draftConflict === false && replayed.snapshot?.log?.length === 1 && !replayed.snapshot?._storageDraftTransaction,
      "Crash replay of clear-draft with already-absent draft still commits idempotently", replayed);
  } finally {
    DurableState.clearAllPendingJournal();
    mockLocalStorage.clear();
    restore();
  }
}

// Boot after a setup activation (issue #1069). The real code writes every journal unless a case says it is edited
// by hand. A "kill" is the storage exactly as it stood at that moment, put back before the start.
console.log("\nBoot after a setup activation");
{
  const { KEY, PENDING, PENDING_PREFIX, STORAGE_SETUP_TXN: RECEIPT } = DurableState;
  const SETUP_DRAFT = "repforge_program_setup_draft_v1";
  const RAW = JSON.stringify({ draftId: "setup-draft" });
  const replica = installReplicaHarness(null);
  DurableState.configureHost({
    normalizeRecoveryCarrierSnapshot(snapshot) { return { kind: "known", snapshot }; },
    workoutDraft: WorkoutDraft,
    rebaseSharedSetupSnapshot() {},
    applyAcceptedSnapshot() {},
    readSetupDraftRaw: () => mockLocalStorage.getItem(SETUP_DRAFT),
  });

  const clone = (value) => structuredClone(value);
  const keys = () => Array.from({ length: mockLocalStorage.length }, (_, i) => mockLocalStorage.key(i)).sort();
  const journals = () => keys().filter((key) => key === PENDING || key.startsWith(PENDING_PREFIX));
  const image = () => ({ local: keys().map((key) => [key, mockLocalStorage.getItem(key)]), idb: clone([...replica.idbValues]) });
  const restore = ({ local, idb }) => {
    mockLocalStorage.clear();
    for (const [key, value] of local) mockLocalStorage.setItem(key, value);
    replica.idbValues.clear();
    for (const [key, value] of clone(idb)) replica.idbValues.set(key, value);
  };
  const stored = () => JSON.parse(mockLocalStorage.getItem(KEY));
  const view = (s) => ({
    revision: s?._storageRevision, program: s?.programMeta?.id, block: s?.programMeta?.blockId ?? null,
    name: s?.programMeta?.name, rows: s?.program.map((r) => r.name), history: s?.programHistory.map((h) => h.id),
    rest: s?.settings?.restSec, receipt: s?.[RECEIPT]?.programId ?? null,
  });
  const reset = (snapshot, { draft = null } = {}) => {
    mockLocalStorage.clear();
    replica.idbValues.clear();
    mockLocalStorage.setItem(KEY, JSON.stringify(snapshot));
    replica.idbValues.set(KEY, clone(snapshot));
    if (draft !== null) mockLocalStorage.setItem(SETUP_DRAFT, draft);
    DurableState.setPersistHead(snapshot);
    return snapshot;
  };

  const row = (id, name) => ({ id, name, day: "Day 1", order: 0, sets: 3, min: 8, max: 12, primary: "Chest", secondary: "" });
  /** The program a lifter already had when starting setup from Settings. */
  const installed = () => ({
    program: [row("old-row", "Old press")], log: [], programHistory: [], settings: { restSec: 30 },
    programMeta: { id: "old-program", blockId: "old-block", name: "Old", onboarded: true }, _storageRevision: 5,
  });
  /** What a first start stores before any setup. */
  const starter = () => ({
    program: [], log: [], programHistory: [], settings: { restSec: 30 },
    programMeta: { id: "starter", name: "", onboarded: false }, _storageRevision: 1,
  });
  /** The successor finalizeProgramSetup builds: new meta, the old program archived, the receipt when there is a draft. */
  const successorOf = (live, programId, raw) => {
    const next = clone(live);
    next.programMeta = { id: programId, blockId: `${programId}-block-${live._storageRevision}`, name: "Generated", onboarded: true };
    next.program = [row(`${programId}-row`, "Generated press")];
    if (live.program.length) {
      next.programHistory = [...live.programHistory, { id: live.programMeta.id, meta: clone(live.programMeta),
        program: clone(live.program), completedAt: "2026-09-12T10:00:00.000Z" }];
    }
    delete next[RECEIPT];
    if (raw !== null) next[RECEIPT] = { version: 1, programId, raw };
    return next;
  };
  /**
   * A setup activation with the options finalizeProgramSetup and commitProgramReplacement really pass. A shared setup
   * never stores its draft, so it passes a null raw, writes no receipt and pins no storage revision.
   */
  const activate = (live, programId, { shared = false } = {}) => {
    const raw = shared ? null : RAW;
    return DurableState.enqueueStateChange(live, successorOf(live, programId, raw), DurableState.storageIO, {
      liveBase: live, replace: shared, expectedFirstRunEmpty: shared, expectedSetupDraftRaw: raw,
      effect: DurableState.draftEffectOutcome({ required: true, kind: "clear-draft", expectedRaw: null, precondition: "abort-changed" }),
      expectedProgramId: live.programMeta.id,
      expectedProgramFingerprint: DurableState.draftProgramFingerprint(live),
      expectedBlockId: live.programMeta.blockId ?? null,
      ...(shared ? {} : { expectedStorageRevision: live._storageRevision }),
    });
  };
  /** An ordinary save, as persist() passes it. */
  const save = (base, proposal) => DurableState.enqueueStateChange(base, proposal, DurableState.storageIO);
  const edited = (base, edit) => { const next = clone(base); edit(next); return next; };
  const rest15 = (base) => edited(base, (s) => { s.settings.restSec = 15; });

  /** The journal is written synchronously, so this is the storage before the first replica write. */
  const killedAfterJournal = async (write) => {
    const writing = write();
    const at = image();
    const result = await writing;
    return { at, result };
  };
  /** Runs a write to its end and returns the last bytes of its journal, to put back as a journal left behind. */
  const lastJournal = async (write) => {
    const { setItem } = mockLocalStorage;
    let journal = null;
    mockLocalStorage.setItem = (key, value) => {
      if (key.startsWith(PENDING_PREFIX)) journal = [key, String(value)];
      setItem(key, value);
    };
    try {
      const result = await write();
      assert.ok(result.committed && result.settled && journal && journals().length === 0, "the write finished and cleared its journal");
      return journal;
    } finally {
      mockLocalStorage.setItem = setItem;
    }
  };
  /** A state a real setup activation produced. */
  const fromSetup = async (options) => {
    reset(installed(), { draft: RAW });
    await lastJournal(() => activate(installed(), "program-a", options));
    mockLocalStorage.removeItem(SETUP_DRAFT);
    return stored();
  };

  /** Starts twice. Both replicas must hold `expected` with no journal left, and the second start must change nothing. */
  const bootTwice = async (label, expected) => {
    await DurableState.resolveBootReplicas();
    const seen = { local: view(stored()), idb: view(replica.idbValues.get(KEY)), journals: journals() };
    const after = image();
    check(isDeepStrictEqual(seen, { local: expected, idb: expected, journals: [] }), label, { expected, seen });
    await DurableState.resolveBootReplicas();
    check(isDeepStrictEqual(image(), after), `${label}: a second start changes nothing`);
  };
  const scenario = async (label, run) => {
    try { await run(label); }
    catch (error) { check(false, `${label}: the scenario ran to its end`, String(error?.stack || error)); }
  };
  /** The kill left a journal and the old state: without that the start would have nothing to do. */
  const restoreKill = (label, at, old, count = 1) => {
    restore(at);
    check(journals().length === count && isDeepStrictEqual(view(stored()), view(old)) &&
      isDeepStrictEqual(view(replica.idbValues.get(KEY)), view(old)),
      `${label}: the kill left ${count} journal(s) and both replicas old`, { journals: journals(), local: view(stored()) });
  };

  const replaysOneSave = async (label, { draft }) => {
    const live = await fromSetup();
    assert.equal(view(live).receipt, "program-a", "setup left its receipt");
    if (draft) mockLocalStorage.setItem(SETUP_DRAFT, RAW);
    const { at } = await killedAfterJournal(() => save(live, rest15(live)));
    restoreKill(label, at, live);
    await bootTwice(label, { ...view(live), rest: 15, revision: live._storageRevision + 1 });
  };
  await scenario("1. a save after setup, killed before its first write, is replayed", (label) => replaysOneSave(label, { draft: false }));
  await scenario("2. the same with the finished setup's draft still stored", (label) => replaysOneSave(label, { draft: true }));

  await scenario("3. two waiting saves after setup are both replayed, in order", async (label) => {
    const live = await fromSetup();
    // persist() keeps the same base until the first save is accepted.
    const first = rest15(live);
    const second = edited(first, (s) => { s.settings.restSec = 45; s.programMeta.name = "Renamed"; });
    const writing = [save(live, first), save(live, second)];
    const at = image();
    await Promise.all(writing);
    restoreKill(label, at, live, 2);
    await bootTwice(label, { ...view(live), rest: 45, name: "Renamed", revision: live._storageRevision + 2 });
  });

  const leftBehind = async (label, { from = installed, shared = false, draft = !shared } = {}) => {
    reset(from(), { draft: shared ? null : RAW });
    const journal = await lastJournal(() => activate(from(), "program-a", { shared }));
    if (!draft) mockLocalStorage.removeItem(SETUP_DRAFT);
    const finished = view(stored());
    mockLocalStorage.setItem(...journal);
    await bootTwice(label, finished);
  };
  const appliesOnce = async (label, { from = installed, shared = false } = {}) => {
    reset(from(), { draft: shared ? null : RAW });
    const { at, result } = await killedAfterJournal(() => activate(from(), "program-a", { shared }));
    assert.ok(result.committed && result.settled, "the uninterrupted activation commits");
    const finished = view(stored());
    assert.equal(finished.receipt, shared ? null : "program-a", "only a setup with a stored draft leaves a receipt");
    restoreKill(label, at, from());
    await bootTwice(label, finished);
  };
  await scenario("4. a finished activation is not applied again, setup draft still stored", (label) => leftBehind(label));
  await scenario("5. a finished activation is not applied again, setup draft gone", (label) => leftBehind(label, { draft: false }));
  await scenario("6. a rename saved after the activation stays", async (label) => {
    reset(installed(), { draft: RAW });
    const journal = await lastJournal(() => activate(installed(), "program-a"));
    mockLocalStorage.removeItem(SETUP_DRAFT);
    const live = stored();
    await lastJournal(() => save(live, edited(live, (s) => { s.programMeta.name = "Renamed"; })));
    const renamed = view(stored());
    assert.equal(renamed.name, "Renamed");
    mockLocalStorage.setItem(...journal);
    await bootTwice(label, renamed);
  });
  await scenario("7. an activation killed before its first write is applied once", (label) => appliesOnce(label));
  await scenario("8a. first run: a finished activation is not applied again", (label) => leftBehind(label, { from: starter }));
  await scenario("8b. first run: a killed activation is applied once", (label) => appliesOnce(label, { from: starter }));
  await scenario("8c. shared setup (no receipt): a finished activation is not applied again", (label) => leftBehind(label, { from: starter, shared: true }));
  await scenario("8d. shared setup (no receipt): a killed activation is applied once", (label) => appliesOnce(label, { from: starter, shared: true }));

  // The app can write this from a second tab that still holds the state from before the first activation.
  await scenario("9. a second activation of the same setup draft applies nothing twice", async (label) => {
    reset(installed(), { draft: RAW });
    await lastJournal(() => activate(installed(), "program-a"));
    const finished = view(stored());
    DurableState.setPersistHead(installed());
    const { at, result } = await killedAfterJournal(() => activate(installed(), "program-b"));
    check(result.committed === false, `${label}: the running app refuses it`, result);
    restore(at);
    check(journals().length === 1, `${label}: the kill left the second journal`, journals());
    await bootTwice(label, finished);
    assert.deepEqual([finished.program, finished.history], ["program-a", ["old-program"]]);
  });
  // An activation whose own receipt is already in its base cannot be told from an ordinary save. The app never writes
  // one, because every activation makes a new program id: persistence-race.mjs, checkSecondActivationIsNew.

  /** A real journal, killed before its first write, then rewritten by hand under `key`. */
  const handEdited = (at, edit, key = null) => {
    restore(at);
    const [written] = journals();
    const journal = JSON.parse(mockLocalStorage.getItem(written));
    edit(journal);
    mockLocalStorage.removeItem(written);
    mockLocalStorage.setItem(key || written, JSON.stringify(journal));
  };
  for (const [label, edit] of [
    ["10a. a journal without a base is dropped", (j) => { delete j.base; }],
    ["10b. a journal with base: null is dropped", (j) => { j.base = null; }],
  ]) {
    await scenario(label, async () => {
      const live = await fromSetup();
      const { at } = await killedAfterJournal(() => save(live, rest15(live)));
      handEdited(at, edit);
      await bootTwice(label, view(live));
    });
  }
  for (const [label, committed] of [
    ["10c. an old single-key activation journal is applied once", false],
    ["10d. an old single-key activation journal is not applied to the finished activation", true],
  ]) {
    await scenario(label, async () => {
      reset(installed(), { draft: RAW });
      const { at } = await killedAfterJournal(() => activate(installed(), "program-a"));
      const finished = stored();
      handEdited(at, (j) => { assert.equal(j.base[RECEIPT], undefined); assert.ok(j.proposal[RECEIPT]); }, PENDING);
      if (committed) {
        mockLocalStorage.setItem(KEY, JSON.stringify(finished));
        replica.idbValues.set(KEY, clone(finished));
      }
      await bootTwice(label, view(finished));
    });
  }
  for (const [label, change] of [
    ["11a. a base receipt with another raw does not make the save ordinary", { raw: "another-draft" }],
    ["11b. a base receipt with another programId does not make the save ordinary", { programId: "another-program" }],
  ]) {
    await scenario(label, async () => {
      const live = await fromSetup();
      const { at } = await killedAfterJournal(() => save(live, rest15(live)));
      handEdited(at, (j) => { assert.ok(j.base[RECEIPT]); Object.assign(j.base[RECEIPT], change); });
      await bootTwice(label, view(live));
    });
  }

  // In the cases above, what the journal expects of the program, the block and the revision stops a finished activation
  // as well.
  await scenario("12. the receipt alone stops a finished activation", async (label) => {
    reset(installed(), { draft: RAW });
    const [key, raw] = await lastJournal(() => activate(installed(), "program-a"));
    mockLocalStorage.removeItem(SETUP_DRAFT);
    const live = stored();
    await lastJournal(() => save(live, edited(live, (s) => { s.programMeta.name = "Renamed"; })));
    const renamed = view(stored());
    const journal = JSON.parse(raw);
    for (const pin of ["expectedProgramId", "expectedProgramFingerprint", "expectedBlockId", "expectedStorageRevision"]) {
      assert.ok(journal[pin] !== undefined && journal[pin] !== null, `the journal had ${pin}`);
      delete journal[pin];
    }
    mockLocalStorage.setItem(key, JSON.stringify(journal));
    await bootTwice(label, renamed);
  });

  // "Use this program" pressed again after the activation was stored: the app settles it and clears its journal.
  await scenario("13. settling a finished activation keeps a waiting save", async (label) => {
    reset(installed(), { draft: RAW });
    const activation = await lastJournal(() => activate(installed(), "program-a"));
    const live = stored();
    const { at } = await killedAfterJournal(() => save(live, rest15(live)));
    restoreKill(label, at, live);
    const [waiting] = journals();
    mockLocalStorage.setItem(...activation);
    DurableState.setPersistHead(live);
    const result = await DurableState.settleCommittedSetupActivation(RAW);
    check(result.committed && result.settled && isDeepStrictEqual(journals(), [waiting]),
      `${label}: only the activation's journal is cleared`, { result, journals: journals(), waiting });
    await bootTwice(label, { ...view(live), rest: 15, revision: live._storageRevision + 1 });
  });

  DurableState.clearAllPendingJournal();
  mockLocalStorage.clear();
  replica.restore();
}

if (failures.length > 0) {
  console.error(`\nFAILED: ${failures.length} test(s) failed`);
  process.exit(1);
} else {
  console.log(`\nPASS: all durable outcome contract tests passed\n`);
}

await import("./state-schema.mjs");
