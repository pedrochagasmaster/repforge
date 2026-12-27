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
import { createPlatform } from "./generative/model/draft-store-platform.mjs";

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

// Fault Test D4: A rebased proposal must not commit when its WAL rewrite fails
// for any reason but a full storage (that case is D4b, further down).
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
        throw new Error("injected rebase WAL write failure")}}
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

// --- Saves when the pending journal does not fit (#859) ---
// The journal holds base, liveBase and proposal beside the stored state, so four
// copies of the state pass localStorage's limit at about 1.3 million characters.
// These cases run the shipped module over the platform's measured quota.
{
  const QUOTA = 5242880; // Chromium: 10 MB at two bytes a character.
  const STATE = "repforge_v1", DRAFT = "repforge_draft_v1", JOURNAL = "repforge_pending_v1:", CLOSING = "repforge_draft_v1:closing:";
  const slots = [0, 1, 2, 3, 4, 5];
  const context = {
    programId: "p", programFingerprint: "heavy-context", durableRevision: 4, dayId: "d", dayLabel: "Day 1",
    scheduleDate: "2026-09-12", unit: "kg", rirMode: "numeric",
    exercises: slots.map(i => ({
      exerciseInstanceId: `s${i}`, legacyExerciseId: `s${i}`, sourceExerciseId: `src${i}`, displayName: `Exercise ${i}`,
      sets: 3, setIds: [0, 1, 2].map(k => `s${i}-${k}`), minReps: 6, maxReps: 10, targetRir: 2, primary: "Quads",
      secondary: "", movementPattern: "squat", notes: "", progressionStrategy: "double_progression",
      sourceFingerprint: `f${i}`, programmedSets: [0, 1, 2].map(() => ({ suggestedLoad: 20, suggestedReps: 8, targetRir: 2 })),
    })),
  };
  const sessionRows = session => Array.from({ length: 18 }, (_, i) => ({
    session, date: "2026-09-12", day: "Day 1", name: `Exercise ${i % 6}`, exerciseId: `s${i % 6}`, set: i % 3 + 1,
    load: 42.5, reps: 8, rir: 2, notes: "", created: "2026-09-12T13:41:24.980Z", primary: "Quads", secondary: "",
    pad: "x".repeat(1040),
  }));
  // About 23,000 characters a session of 18 sets.
  function heavyState(sessions, { note = "", padding = 0 } = {}) {
    const log = [];
    for (let k = 0; k < sessions; k++) log.push(...sessionRows(`session-${String(k).padStart(5, "0")}`));
    if (note) log[0].notes = note;
    return {
      program: context.exercises.map(e => ({ id: e.exerciseInstanceId, day: "Day 1", name: e.displayName, sets: 3 })),
      log, programHistory: [], settings: { rirHigh: 2, padding: "x".repeat(padding) }, programMeta: { id: "p" }, _storageRevision: 1,
    };
  }
  function openTab(platform, state) {
    let tab;
    platform.openTab(opened => {
      tab = opened;
      tab.state = state;
      tab.health = [];
      tab.api.configureHost({
        workoutDraft: WorkoutDraft, getLiveState: () => tab.state, workoutParseContext: () => context,
        workoutDraftFault: tab.checkFault, readSetupDraftRaw: () => null, rebaseSharedSetupSnapshot: s => s,
        applyAcceptedSnapshot(_base, snapshot) { tab.state = structuredClone(snapshot); },
        normalizeRecoveryCarrierSnapshot: snapshot => ({ kind: "known", snapshot }), blockStartDraftGuard: () => null,
      });
      tab.api.addStorageHealthListener(h => tab.health.push(`${h.localOk ? "L" : "-"}${h.idbOk ? "I" : "-"}`));
    });
    return tab;
  }
  /** A device that holds `state` in both replicas and an open workout. */
  async function device(state, { webkit = false } = {}) {
    const platform = createPlatform();
    platform.local.quota = QUOTA;
    platform.local.webkit = webkit;
    platform.bytes.set(STATE, JSON.stringify(state));
    platform.replica.set(STATE, structuredClone(state));
    const tab = openTab(platform, structuredClone(state));
    tab.api.resetPersistenceBase(tab.state);
    const now = platform.timestamp();
    const draft = WorkoutDraft.create(context, {
      draftId: "workout-live", writer: { installationId: "i", tabId: "t", operationId: "create" }, startedAt: now,
      updatedAt: now, scheduleDate: "2026-09-12", selectedExerciseId: "s0", bodyweight: null, notes: "",
    }, Object.fromEntries(context.exercises.map(e => [e.exerciseInstanceId, { exerciseInstanceId: e.exerciseInstanceId, setupNotes: "", sets: [] }])));
    const draftRaw = JSON.stringify(WorkoutDraft.serialize(draft));
    const [created] = await platform.settle([() => tab.api.DraftStore.compareAndSwapV2({ expectedRaw: null, nextRaw: draftRaw, operationId: "create" })]);
    assert.equal(created.value?.status, "applied", "the heavy-state device starts with an open workout");
    return { platform, tab, draftRaw };
  }
  const clearDraft = (dev, tab) => tab.api.draftEffectOutcome({ required: true, kind: "clear-draft", expectedRaw: dev.draftRaw, precondition: "abort-changed" });
  const save = (tab, change, options = {}) => () => {
    const base = structuredClone(tab.state), proposal = structuredClone(base);
    change(proposal);
    return tab.api.enqueueStateChange(base, proposal, options.io || tab.api.storageIO, { liveBase: base, ...options });
  };
  const setting = (dev, { tab = dev.tab, ...options } = {}) => save(tab, p => { p.settings.rirHigh = 7; }, options);
  const finish = (dev, { tab = dev.tab, ...options } = {}) => () => save(tab, p => { p.log.push(...sessionRows("workout-live")); },
    { expectedProgramId: "p", reconcileSessionIds: ["workout-live"], effect: clearDraft(dev, tab), ...options })();
  async function run(dev, operation) {
    const [settled] = await dev.platform.settle([operation]);
    if (settled.status === "rejected") throw settled.reason;
    return settled.value;
  }
  const workoutRows = snapshot => snapshot.log.filter(row => row.session === "workout-live").length;
  function replicas(dev) {
    const local = JSON.parse(dev.platform.bytes.get(STATE)), idb = dev.platform.replica.get(STATE);
    return { local, idb, agree: local._storageRevision === idb._storageRevision && JSON.stringify(local) === JSON.stringify(idb) };
  }
  const leftovers = platform => [...platform.bytes.keys()].filter(key => /pending|closing/.test(key));
  const storedEntries = platform => [...platform.bytes].sort(([a], [b]) => a < b ? -1 : 1);
  const sameEntries = (platform, before) => {
    const after = storedEntries(platform);
    return after.length === before.length && after.every(([key, value], i) => key === before[i][0] && value === before[i][1]);
  };
  const warned = (tab, text) => tab.logs.some(entry => entry.message.startsWith(text));
  const summary = (dev, result) => {
    const { local, idb, agree } = replicas(dev);
    return {
      kind: result.kind, code: result.code, agree, rirHigh: [local.settings.rirHigh, idb.settings.rirHigh],
      rows: [workoutRows(local), workoutRows(idb)], draft: dev.platform.bytes.has(DRAFT), left: leftovers(dev.platform),
    };
  };
  const committedCleanly = (dev, result) => result.kind === "committed" && result.committed === true &&
    result.settled === true && replicas(dev).agree && leftovers(dev.platform).length === 0;
  const finishedOnce = (dev, result) => committedCleanly(dev, result) && workoutRows(replicas(dev).local) === 18 && !dev.platform.bytes.has(DRAFT);

  console.log("\nSaves when the pending journal does not fit");
  {
    const dev = await device(heavyState(60));
    const first = await run(dev, setting(dev));
    check(committedCleanly(dev, first) && replicas(dev).local.settings.rirHigh === 7 && first.pendingJournalId === null,
      "60 sessions: a setting commits to both replicas and leaves no journal", summary(dev, first));
    const second = await run(dev, finish(dev));
    check(finishedOnce(dev, second), "60 sessions: a finish commits to both replicas and clears the workout", summary(dev, second));
  }
  for (const [label, change, options, landed] of [
    ["a recovery transaction", p => { p.settings.rirHigh = 7; }, { recoveryTransaction: true }, s => s.settings.rirHigh === 7],
    ["a preflight rebase", p => { p.settings.rirHigh = 7; },
      { preflight: ({ proposal }) => ({ proposal: { ...proposal, settings: { ...proposal.settings, rirHigh: 9 } } }) }, s => s.settings.rirHigh === 9],
    ["a replacement", p => { p.settings.rirHigh = 5; p.log = p.log.slice(18); }, { replace: true }, s => s.settings.rirHigh === 5 && s.log.length === 59 * 18],
  ]) {
    const dev = await device(heavyState(60));
    const result = await run(dev, save(dev.tab, change, options));
    check(committedCleanly(dev, result) && landed(replicas(dev).local) && result.pendingJournalId === null,
      `60 sessions: ${label} commits without a journal`, summary(dev, result));
  }
  {
    const entry = { id: "custom:row", name: "Cable row" };
    const dev = await device({ ...heavyState(60), customExercises: [entry] });
    const result = await run(dev, save(dev.tab, p => { p.customExercises = []; },
      { customMutationIntent: { version: 1, operation: "delete", id: entry.id, entry } }));
    check(committedCleanly(dev, result) && replicas(dev).local.customExercises.length === 0 && result.pendingJournalId === null,
      "60 sessions: a custom exercise delete commits without a journal", summary(dev, result));
  }

  // The journal is rewritten twice under the storage lock; either rewrite can be the one that does not fit.
  for (const [label, operation, warning] of [
    ["the rollback rewrite", dev => finish(dev), "pending rollback journal failed"],
    ["the rollback rewrite of a recovery transaction", dev => setting(dev, { recoveryTransaction: true }), "pending rollback journal failed"],
    ["the preflight rewrite", dev => setting(dev, { preflight: () => null }), "pending rebase journal failed"],
    ["the preflight rewrite before a finish", dev => finish(dev, { preflight: () => null }), "pending rebase journal failed"],
  ]) {
    const dev = await device(heavyState(13));
    dev.platform.armStorageFault({ method: "set", prefix: JOURNAL, mode: "quota", skip: 1 });
    const result = await run(dev, operation(dev));
    check(warned(dev.tab, warning) && committedCleanly(dev, result),
      `A full storage at ${label} saves without the journal`, summary(dev, result));
  }
  {
    // Another tab commits first, so the rollback this finish must add is a whole fourth copy that does not fit.
    const dev = await device(heavyState(48));
    const other = openTab(dev.platform, structuredClone(dev.tab.state));
    other.api.resetPersistenceBase(other.state);
    const theirs = await run(dev, setting(dev, { tab: other }));
    const result = await run(dev, finish(dev));
    check(theirs.kind === "committed" && warned(dev.tab, "pending rollback journal failed") && finishedOnce(dev, result) &&
      replicas(dev).local.settings.rirHigh === 7,
      "48 sessions, head ahead of base: the rollback rewrite runs out of room and the finish still commits", summary(dev, result));
  }
  // D4b: the quota case beside D4's abort.
  {
    const dev = await device(heavyState(13));
    const result = await run(dev, setting(dev, { preflight: ({ proposal }) => {
      dev.platform.armStorageFault({ method: "set", prefix: JOURNAL, mode: "quota" });
      return { proposal: { ...proposal, settings: { ...proposal.settings, lang: "pt" } } };
    } }));
    check(committedCleanly(dev, result) && replicas(dev).local.settings.lang === "pt" && replicas(dev).local.settings.rirHigh === 7,
      "D4b: a rebased proposal whose journal rewrite hits the quota commits when the state fits", summary(dev, result));
  }
  for (const [label, operation] of [
    ["the preflight rewrite", dev => setting(dev, { preflight: () => null })],
    ["the rollback rewrite", dev => finish(dev)],
  ]) {
    const dev = await device(heavyState(13));
    const remove = dev.platform.local.storage.removeItem;
    dev.platform.local.storage.removeItem = key => {
      if (String(key).startsWith(JOURNAL)) throw new Error("injected journal removal failure");
      return remove(key);
    };
    dev.platform.armStorageFault({ method: "set", prefix: JOURNAL, mode: "quota", skip: 1 });
    const result = await run(dev, operation(dev));
    check(result.journalFailed === true && result.pendingJournalCleanup === true && result.committed === false &&
      replicas(dev).local._storageRevision === 1 && replicas(dev).idb._storageRevision === 1,
      `A journal that cannot be removed after ${label} stays pending cleanup`, summary(dev, result));
  }

  // A refusal leaves every key and value of localStorage as it was.
  for (const [label, operation] of [["a setting", dev => setting(dev)], ["a finish", dev => finish(dev)]]) {
    const dev = await device(heavyState(60));
    dev.platform.local.quota = dev.platform.local.used() + 1000;
    const before = storedEntries(dev.platform);
    const result = await run(dev, operation(dev));
    check(result.kind === "rejected_failure" && result.code === "journal_failed" && sameEntries(dev.platform, before) &&
      replicas(dev).idb._storageRevision === 1 && dev.platform.bytes.get(DRAFT) === dev.draftRaw,
      `Full storage refuses ${label} and changes nothing`, summary(dev, result));
  }
  for (const [label, preflightJournalPending] of [["preflight rewrite", true], ["rollback rewrite", false]]) {
    const dev = await device(heavyState(13));
    const before = storedEntries(dev.platform);
    const result = await run(dev, finish(dev, { preflightJournalPending, preflight: () => {
      const journal = [...dev.platform.bytes].find(([key]) => key.startsWith(JOURNAL))[1];
      dev.platform.local.quota = dev.platform.local.used() - journal.length + 1000;
      return null;
    } }));
    check(result.journalFailed === true && result.pendingJournalCleanup === false && sameEntries(dev.platform, before) &&
      replicas(dev).idb._storageRevision === 1,
      `No room after the ${label} refuses the finish and changes nothing`, summary(dev, result));
  }

  // The filler that measures free space belongs to a full storage only.
  for (const sessions of [13, 40, 50]) {
    const dev = await device(heavyState(sessions));
    const write = dev.platform.local.storage.setItem;
    let fillers = 0;
    dev.platform.local.storage.setItem = (key, value) => {
      if (String(key).startsWith(JOURNAL) && String(value).startsWith("Ā")) fillers++;
      return write(key, value);
    };
    const first = await run(dev, setting(dev));
    const second = await run(dev, finish(dev));
    check(first.kind === "committed" && second.kind === "committed" && fillers === 0,
      `${sessions} sessions: a save whose journal fits writes no filler`, { fillers, first: first.kind, second: second.kind });
  }

  // A large restore: the journal fits, and the state does not fit beside it.
  for (const sessions of [120, 200]) {
    const dev = await device(heavyState(1));
    const incoming = heavyState(sessions);
    delete incoming._storageRevision;
    const base = structuredClone(dev.tab.state);
    const result = await run(dev, () => dev.tab.api.enqueueStateChange(base, incoming, dev.tab.api.storageIO,
      { liveBase: base, replace: true, effect: clearDraft(dev, dev.tab) }));
    const { local, idb } = replicas(dev);
    check(committedCleanly(dev, result) && local.log.length === sessions * 18 && idb.log.length === sessions * 18 && !dev.platform.bytes.has(DRAFT),
      `Restoring ${sessions} sessions on a nearly empty device commits to both replicas`,
      { kind: result.kind, localOk: result.localOk, idbOk: result.idbOk, local: local.log.length, idb: idb.log.length });
    check(dev.tab.health.length > 0 && dev.tab.health.every(h => h === "LI"),
      `Restoring ${sessions} sessions never announces a one-copy save`, { health: dev.tab.health });
  }

  // WebKit counts one byte a character until one character above U+00FF doubles the whole string.
  {
    const dev = await device(heavyState(30, { note: "didn’t stop" }), { webkit: true });
    const first = await run(dev, setting(dev));
    const second = await run(dev, finish(dev));
    check(first.kind === "committed" && finishedOnce(dev, second),
      "WebKit's count, 30 sessions with a ’ in a note: a setting and a finish commit", summary(dev, second));
  }

  // Stop after every storage write, then boot: the old state or the new one, never a mix.
  const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object"
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
  const programContext = state => JSON.stringify(canonical({ programMetaId: state?.programMeta?.id || null, program: state?.program || [],
    unit: state?.settings?.unit || "kg", rirMode: state?.settings?.rirMode || "numeric" }));
  function recordWrites(platform) {
    const points = [{ bytes: new Map(platform.bytes), replica: new Map(platform.replica), at: "before" }];
    for (const [map, name] of [[platform.bytes, "localStorage"], [platform.replica, "IndexedDB"]]) {
      for (const method of ["set", "delete"]) {
        const write = map[method].bind(map);
        map[method] = (key, value) => {
          const unchanged = method === "set" ? map.get(key) === value : !map.has(key);
          const out = write(key, value);
          if (!unchanged) points.push({ bytes: new Map(platform.bytes), replica: new Map(platform.replica), at: `${name}.${method} ${key}` });
          return out;
        };
      }
    }
    return points;
  }
  async function boot(point) {
    const platform = createPlatform();
    platform.local.quota = QUOTA;
    for (const [key, value] of point.bytes) platform.bytes.set(key, value);
    for (const [key, value] of point.replica) platform.replica.set(key, value);
    const tab = openTab(platform, heavyState(0));
    const [decision] = await platform.settle([() => tab.api.resolveBootReplicas()]);
    if (decision.value?.kind !== "chosen") return { unresolved: decision.value?.reason || String(decision.reason) };
    const snapshot = decision.value.snapshot;
    tab.state = snapshot;
    tab.api.resetPersistenceBase(snapshot);
    await platform.settle([() => tab.api.DraftStore.promote(null, programContext(snapshot))]);
    await platform.settle([() => tab.api.reconcileV2Checkpoint(tab.api.DraftStore.readCanonicalStatus(), "Day 1")]);
    return { rows: workoutRows(snapshot), rirHigh: snapshot.settings.rirHigh, draft: platform.bytes.get(DRAFT) ?? null };
  }
  for (const sessions of [60, 130]) {
    for (const [label, operation, holds] of [
      ["a setting", dev => setting(dev), (seen, dev) => (seen.rirHigh === 2 || seen.rirHigh === 7) && seen.draft === dev.draftRaw],
      ["a finish", dev => finish(dev), (seen, dev) => (seen.rows === 18 && seen.draft === null) || (seen.rows === 0 && seen.draft === dev.draftRaw)],
    ]) {
      const dev = await device(heavyState(sessions));
      const points = recordWrites(dev.platform);
      const result = await run(dev, operation(dev));
      const broken = [];
      for (const [index, point] of points.entries()) {
        const seen = await boot(point);
        if (seen.unresolved || !holds(seen, dev)) broken.push({ index, at: point.at, ...seen, draft: seen.draft === null ? "gone" : "kept" });
      }
      check(result.committed === true && points.length > 2 && broken.length === 0,
        `${sessions} sessions: stopping after any write of ${label} boots into the old state or the new one`,
        { kind: result.kind, points: points.length, broken: broken.slice(0, 4) });
    }
  }
  // 13 sessions: the journal is still written, and a stop right after it is replayed.
  for (const [label, operation, replayed] of [
    ["a setting", dev => setting(dev), seen => seen.rirHigh === 7],
    ["a finish", dev => finish(dev), seen => seen.rows === 18 && seen.draft === null],
  ]) {
    const dev = await device(heavyState(13));
    const points = recordWrites(dev.platform);
    await run(dev, operation(dev));
    const journaled = points.find(point => point.at.startsWith(`localStorage.set ${JOURNAL}`));
    const seen = journaled && await boot(journaled);
    check(!!journaled && replayed(seen), `13 sessions: ${label} is journaled and replayed after a stop`, seen && { rows: seen.rows, rirHigh: seen.rirHigh });
  }

  // Two tabs, both lock orders.
  for (const sessions of [60, 130]) {
    for (const first of [0, 1]) {
      const dev = await device(heavyState(sessions));
      const other = openTab(dev.platform, structuredClone(dev.tab.state));
      other.api.resetPersistenceBase(other.state);
      let grant = 0;
      const [finished, changed] = await dev.platform.settle([finish(dev), setting(dev, { tab: other })], () => grant++ === 0 ? first : 0);
      const { local, agree } = replicas(dev);
      check(finished.value?.committed === true && changed.value?.committed === true && agree && workoutRows(local) === 18 &&
        local.settings.rirHigh === 7 && !dev.platform.bytes.has(DRAFT) && leftovers(dev.platform).length === 0,
        `${sessions} sessions, two tabs, ${first ? "setting" : "finish"} first: both saves land`,
        { finish: finished.value?.code ?? finished.value?.kind, setting: changed.value?.code ?? changed.value?.kind, agree, rows: workoutRows(local) });
    }
  }

  // The band where the intermediate record of a finish (two copies of the state) only just fits, leaving no
  // room for the draft checkpoint: with a journal near 40 sessions, without one near 105.
  async function bandDevice(sessions, copies) {
    const probe = await device(heavyState(sessions));
    const others = [...probe.platform.bytes].filter(([key]) => key !== STATE).reduce((n, [key, raw]) => n + key.length + raw.length, 0);
    const workouts = copies === 5 ? 2 : 1;
    const extra = workouts * (JSON.stringify(sessionRows("workout-live")).length + probe.draftRaw.length * 1.3);
    const padding = Math.floor((QUOTA - others - extra) / copies) - probe.platform.bytes.get(STATE).length;
    assert.ok(padding > 0, "the band padding is positive");
    return device(heavyState(sessions, { padding }));
  }
  function quotaRefusals(dev) {
    const write = dev.platform.local.storage.setItem, keys = [];
    dev.platform.local.storage.setItem = (key, value) => {
      try { return write(key, value); }
      catch (error) { if (error.name === "QuotaExceededError") keys.push(String(key)); throw error; }
    };
    return keys;
  }
  for (const [path, sessions, copies] of [["with a journal", 40, 5], ["without a journal", 105, 2]]) {
    const dev = await bandDevice(sessions, copies);
    const refused = quotaRefusals(dev);
    const points = recordWrites(dev.platform);
    const result = await run(dev, finish(dev));
    check(refused.includes("repforge_draft_v1:v2-checkpoint") && finishedOnce(dev, result),
      `A finish ${path} whose intermediate record only just fits still commits`, { ...summary(dev, result), refused });
    const broken = [];
    for (const [index, point] of points.entries()) {
      const seen = await boot(point);
      if (seen.unresolved || !((seen.rows === 18 && seen.draft === null) || (seen.rows === 0 && seen.draft === dev.draftRaw))) {
        broken.push({ index, at: point.at, ...seen, draft: seen.draft === null ? "gone" : "kept" });
      }
    }
    check(points.length > 2 && broken.length === 0, `Stopping after any write of that finish ${path} boots into the old state or the new one`,
      { points: points.length, broken: broken.slice(0, 4) });
  }
  // At boot the second copy of the intermediate record is assumed, not measured: localStorage may hold the only one.
  {
    const dev = await device(heavyState(13));
    const points = recordWrites(dev.platform);
    await run(dev, finish(dev));
    const stopped = points.find(point => JSON.parse(point.bytes.get(STATE))._storageDraftTransaction &&
      !point.replica.get(STATE)._storageDraftTransaction);
    assert.ok(stopped, "a stop exists where only localStorage holds the intermediate record");
    const previous = JSON.parse(stopped.bytes.get(STATE))._storageDraftTransaction.previous._storageRevision;
    const platform = createPlatform();
    platform.local.quota = QUOTA;
    for (const [key, value] of stopped.bytes) platform.bytes.set(key, value);
    for (const [key, value] of stopped.replica) platform.replica.set(key, value);
    const tab = openTab(platform, heavyState(0));
    const revisions = [], write = platform.local.storage.setItem;
    platform.local.storage.setItem = (key, value) => {
      if (key === STATE) revisions.push(JSON.parse(value)._storageRevision);
      return write(key, value);
    };
    platform.armStorageFault({ method: "set", key: "repforge_draft_v1:v2-checkpoint", mode: "quota" });
    await platform.settle([() => tab.api.resolveBootReplicas()]);
    check(platform.local.hits.length === 1 && !revisions.includes(previous),
      "A boot whose draft step runs out of room never puts the earlier state over the intermediate record",
      { previous, revisions, hits: platform.local.hits.length });
  }

  // A draft that another tab starts while a finish is closing (#888) must be refused or land after it, never roll the
  // finish back. The journal used to name the effect in progress; without one, something else has to. The other tab
  // starts after each storage write of the finish in turn and gets the draft lock as soon as it is free.
  {
    const draftAt = (id, revision, operationId) => JSON.stringify({ ...JSON.parse(raceDraft), draftId: id, revision,
      writer: { ...JSON.parse(raceDraft).writer, operationId } });
    const { draftRaw: raceDraft } = await device(heavyState(4));
    const own = JSON.parse(raceDraft), replacement = draftAt(own.draftId, own.revision + 1, "replacement");
    const clears = { effect: dev => clearDraft(dev, dev.tab), otherSees: null, next: draftAt("workout-other", own.revision, "other") };
    const replaces = {
      effect: dev => dev.tab.api.draftEffectOutcome({ required: true, kind: "replace-draft", expectedRaw: dev.draftRaw, replacementRaw: replacement, precondition: "abort-changed" }),
      otherSees: replacement, next: draftAt(own.draftId, own.revision + 2, "other"),
    };
    /** Runs the save with `free` characters left, the other tab starting after write `at`. */
    async function race(free, { effect, otherSees, next }, at) {
      const dev = await device(heavyState(4)), { platform } = dev;
      const other = openTab(platform, structuredClone(dev.tab.state));
      other.api.resetPersistenceBase(other.state);
      platform.local.quota = platform.local.used() + free;
      const refused = quotaRefusals(dev);
      let writes = 0, preparedUsed = 0, open;
      const gate = new Promise(resolve => { open = resolve; });
      for (const map of [platform.bytes, platform.replica]) {
        for (const method of ["set", "delete"]) {
          const write = map[method].bind(map);
          map[method] = (...args) => {
            const out = write(...args);
            if (map === platform.bytes && args[0] === STATE && String(args[1]).includes("_storageDraftTransaction")) {
              const journals = [...platform.bytes].filter(([key]) => key.startsWith(JOURNAL));
              preparedUsed = platform.local.used() - journals.reduce((total, [key, raw]) => total + key.length + raw.length, 0);
            }
            if (writes++ === at) open();
            return out;
          };
        }
      }
      const [saved, started] = await platform.settle([
        () => finish(dev, { effect: effect(dev) })().finally(open),
        async () => { await gate; return other.api.DraftStore.compareAndSwapV2({ expectedRaw: otherSees, nextRaw: next, operationId: "other" }); },
      ], count => count - 1);
      const draft = platform.bytes.get(DRAFT) ?? null, { local, agree } = replicas(dev);
      return {
        writes, refused, preparedNeeds: preparedUsed - platform.local.quota + free,
        inWindow: started.value?.status === "stale" && started.value.raw === otherSees,
        ok: saved.value?.committed === true && saved.value.settled === true && agree && workoutRows(local) === 18 && leftovers(platform).length === 0 &&
          (started.value?.status === "applied" ? draft === next : started.value?.status === "stale" && draft === otherSees),
        seen: { finish: saved.value?.code ?? saved.value?.kind, other: started.value?.status, rows: workoutRows(local) },
      };
    }
    for (const [kind, variant] of [["clears", clears], ["replaces", replaces]]) {
      const journaled = await race(QUOTA, variant, Infinity);
      // Without a journal the closing marker also names the draft the finish leaves behind.
      const state = journaled.preparedNeeds + JSON.stringify({ provisional: { raw: variant.otherSees } }).length;
      for (const [label, free, reached] of [
        ["with a journal", QUOTA, run => run.refused.length === 0],
        ["without a journal", state + 60000, run => run.refused.every(key => key.startsWith(JOURNAL))],
        ["without a journal, whose intermediate record only just fits", state + 1000, run => run.refused.includes("repforge_draft_v1:v2-checkpoint")],
        ["without a journal, whose intermediate record does not fit", state - 1000, run => run.refused.includes(STATE)],
      ]) {
        const broken = [];
        let windows = 0, writes = 1, path = true;
        for (let at = 0; at < writes; at++) {
          const run = await race(free, variant, at);
          writes = run.writes;
          path &&= reached(run) && (free === QUOTA || run.refused[0]?.startsWith(JOURNAL));
          if (run.inWindow) windows++;
          if (!run.ok) broken.push({ at, ...run.seen });
        }
        check(path && windows > 0 && broken.length === 0,
          `A draft write in another tab never rolls back a finish that ${kind} the draft ${label}`,
          { path, writes, windows, broken: broken.slice(0, 4) });
      }
    }
  }

  // Without a journal the closing marker is the first write of a finish. The room for it can go after the room check,
  // to a save in another tab. Nothing has changed then, so the finish is refused like any other for want of room.
  const nextDraft = (dev, change) => {
    const draft = JSON.parse(dev.draftRaw);
    return JSON.stringify({ ...draft, revision: draft.revision + 1, ...change, writer: { ...draft.writer, operationId: "next" } });
  };
  const replaceDraft = dev => dev.tab.api.draftEffectOutcome({ required: true, kind: "replace-draft", expectedRaw: dev.draftRaw,
    replacementRaw: nextDraft(dev), precondition: "abort-changed" });
  for (const [label, effect] of [["clears", dev => clearDraft(dev, dev.tab)], ["replaces", replaceDraft]]) {
    const dev = await device(heavyState(60));
    const before = storedEntries(dev.platform);
    dev.platform.armStorageFault({ method: "set", prefix: CLOSING, mode: "quota" });
    const refused = await run(dev, finish(dev, { effect: effect(dev) }));
    const untouched = sameEntries(dev.platform, before) && replicas(dev).idb._storageRevision === 1;
    check(dev.platform.local.hits.length === 1 && refused.kind === "rejected_failure" && refused.code === "journal_failed" &&
      refused.journalFailed === true && refused.pendingJournalCleanup === false && untouched && dev.tab.health.join() === "--",
      `No room for the closing marker of a finish that ${label} the draft refuses it as not saved and changes nothing`,
      { ...summary(dev, refused), untouched, health: dev.tab.health });
    const retried = await run(dev, finish(dev, { effect: effect(dev) }));
    check(committedCleanly(dev, retried) && workoutRows(replicas(dev).local) === 18,
      `Retrying that finish, which ${label} the draft, saves it once there is room`, summary(dev, retried));
  }
  {
    // The journal goes at its rewrite, after another tab staged a set under its id.
    const dev = await device(heavyState(13)), next = nextDraft(dev);
    const other = openTab(dev.platform, structuredClone(dev.tab.state));
    other.api.resetPersistenceBase(other.state);
    const write = dev.platform.local.storage.setItem;
    dev.platform.local.storage.setItem = (key, value) => {
      if (String(key).startsWith(CLOSING)) throw new DOMException("Injected quota", "QuotaExceededError");
      return write(key, value);
    };
    let staged = null;
    const refused = await run(dev, finish(dev, { preflight: async () => {
      staged = await other.api.DraftStore.compareAndSwapV2({ expectedRaw: dev.draftRaw, nextRaw: next, operationId: "next" });
      dev.platform.armStorageFault({ method: "set", prefix: JOURNAL, mode: "quota" });
      return null;
    } }));
    check(staged?.staged === true && refused.journalFailed === true && refused.pendingJournalCleanup === false &&
      dev.platform.bytes.get(DRAFT) === next && leftovers(dev.platform).length === 0 && replicas(dev).idb._storageRevision === 1,
      "A finish refused at its closing marker keeps the set another tab staged under its dropped journal",
      { ...summary(dev, refused), staged: staged?.status, kept: dev.platform.bytes.get(DRAFT) === next });
  }

  // A finish that is dropped never cleared the draft. While it settles, a workout that another tab starts is based on
  // the draft as it is, and must not be refused as if it were based on that change.
  {
    const dev = await device(heavyState(13)), next = nextDraft(dev, { draftId: "workout-other" });
    const other = openTab(dev.platform, structuredClone(dev.tab.state));
    other.api.resetPersistenceBase(other.state);
    const { draftId, revision } = JSON.parse(dev.draftRaw);
    const removed = await run(dev, () => other.api.DraftStore.removeV2({ expectedDraftId: draftId, expectedRevision: revision, operationId: "remove" }));
    let open;
    const marked = new Promise(resolve => { open = resolve; });
    const write = dev.platform.bytes.set.bind(dev.platform.bytes);
    dev.platform.bytes.set = (key, value) => { const out = write(key, value); if (key.startsWith(CLOSING)) open(true); return out; };
    const dropping = finish(dev, { expectedDraftId: draftId, preflight: () => {
      dev.platform.armStorageFault({ method: "set", prefix: JOURNAL, mode: "quota" });
      return null;
    } });
    const [dropped, started] = await dev.platform.settle([
      () => dropping().finally(() => open(false)),
      async () => ({ marked: await marked, ...await other.api.DraftStore.compareAndSwapV2({ expectedRaw: null, nextRaw: next, operationId: "next" }) }),
    ], count => count - 1);
    check(removed.status === "applied" && started.value?.marked === true && started.value.status === "applied" &&
      dropped.value?.committed === false && dropped.value.draftConflict === true && dropped.value.pendingJournalCleanup === false &&
      dev.platform.bytes.get(DRAFT) === next && leftovers(dev.platform).length === 0,
      "A finish dropped after it lost its journal does not refuse a workout another tab starts meanwhile",
      { removed: removed.status, marked: started.value?.marked, started: started.value?.status ?? String(started.reason),
        dropped: dropped.value?.code ?? String(dropped.reason), kept: dev.platform.bytes.get(DRAFT) === next, left: leftovers(dev.platform) });
  }

  // The write-back leaves localStorage on the earlier state. If nothing lands after it, the outcome says so.
  {
    const dev = await bandDevice(105, 2);
    const states = [], write = dev.platform.local.storage.setItem;
    dev.platform.local.storage.setItem = (key, value) => {
      if (key === STATE && states.push(value.includes("_storageDraftTransaction")) > 2) throw new Error("injected local state failure");
      return write(key, value);
    };
    dev.platform.replica.refuse = key => key === STATE && states.length > 2;
    const result = await run(dev, finish(dev));
    const { local, idb } = replicas(dev);
    check(!local._storageDraftTransaction && !!idb._storageDraftTransaction && result.committed === false && result.settled === false &&
      result.localOk === false && result.idbOk === true,
      "A finish that ends after the write-back reports only the replica that holds it",
      { kind: result.kind, code: result.code, localOk: result.localOk, idbOk: result.idbOk, states });
  }

  // A page that dies inside the room check leaves its filler. Boot takes it out even when it cannot choose a state.
  {
    const dev = await device(heavyState(4));
    const filler = JOURNAL + "left-behind", bytes = new Map(dev.platform.bytes).set(filler, "Ā".repeat(32768));
    const replica = new Map(dev.platform.replica);
    replica.set(STATE, { ...structuredClone(replica.get(STATE)), settings: { rirHigh: 9 } });
    const platform = createPlatform();
    platform.local.quota = QUOTA;
    for (const [key, value] of bytes) platform.bytes.set(key, value);
    for (const [key, value] of replica) platform.replica.set(key, value);
    const tab = openTab(platform, heavyState(0));
    const [decision] = await platform.settle([() => tab.api.resolveBootReplicas()]);
    check(decision.value?.kind === "unresolved" && !platform.bytes.has(filler),
      "Boot removes a leftover filler even when it cannot choose a state", { kind: decision.value?.kind, left: platform.bytes.has(filler) });
  }

  // A custom exercise delete without a journal that reached one replica: the recovery has no journal to look for.
  for (const [label, usedElsewhere] of [["finishes", false], ["keeps an exercise that another tab started to use", true]]) {
    const entry = { id: "custom:row", name: "Cable row" };
    const dev = await device({ ...heavyState(60), customExercises: [entry] });
    dev.platform.armStorageFault({ method: "set", key: STATE, mode: "throw" });
    const deleted = await run(dev, save(dev.tab, p => { p.customExercises = []; },
      { customMutationIntent: { version: 1, operation: "delete", id: entry.id, entry } }));
    const has = snapshot => (snapshot.customExercises || []).some(e => e.id === entry.id);
    const settled = await run(dev, () => dev.tab.api.settleCustomExerciseMutation({
      pendingJournalId: deleted.pendingJournalId,
      verify: ({ snapshot }) => ({ ok: !usedElsewhere && !has(snapshot) }),
      recover: ({ snapshot }) => ({ snapshot: { ...snapshot, customExercises: [entry] }, code: "custom_delete_became_used",
        journalMarker: { version: 1, operation: "delete", id: entry.id }, verify: value => ({ ok: has(value) }) }),
    }));
    const { local, idb, agree } = replicas(dev);
    check(deleted.pendingJournalId === null && deleted.localOk === false && deleted.idbOk === true && agree &&
      has(local) === usedElsewhere && has(idb) === usedElsewhere && leftovers(dev.platform).length === 0 &&
      (usedElsewhere ? settled.semanticRecovery === true : settled.committed === true),
      `60 sessions: recovery of a one-copy custom exercise delete ${label}`,
      { deleted: deleted.kind, settled: settled.code ?? settled.kind, agree, local: has(local), idb: has(idb) });
  }

  // Storage health: the intermediate write of a finish is not news; the outcome is.
  for (const sessions of [50, 130]) {
    const dev = await device(heavyState(sessions));
    const result = await run(dev, finish(dev));
    check(finishedOnce(dev, result) && dev.tab.health.length > 0 && dev.tab.health.every(h => h === "LI"),
      `${sessions} sessions: a finish never announces a one-copy save`, { kind: result.kind, health: dev.tab.health });
  }
  {
    const dev = await device(heavyState(13));
    const result = await run(dev, finish(dev, { io: { writeLocal: async () => false, writeIdb: async () => false } }));
    check(result.kind === "rejected_failure" && dev.tab.health.join() === "--",
      "A finish that reaches neither replica still announces it", { kind: result.kind, health: dev.tab.health });
  }
  {
    const dev = await device(heavyState(13));
    dev.platform.armStorageFault({ method: "set", key: STATE, mode: "throw" });
    const result = await run(dev, setting(dev));
    check(result.localOk === false && result.idbOk === true && dev.tab.health.join() === "-I",
      "A one-copy save without a draft transaction still announces it", { kind: result.kind, health: dev.tab.health });
  }
  {
    // An install transfer freezes the tab right after the intermediate record reached IndexedDB only.
    const dev = await device(heavyState(13));
    let frozen = false;
    dev.tab.api.setMutationFreezeCheck(() => frozen);
    dev.platform.armStorageFault({ method: "set", key: STATE, mode: "throw" });
    const put = dev.platform.replica.set.bind(dev.platform.replica);
    dev.platform.replica.set = (key, value) => { const out = put(key, value); if (key === STATE) frozen = true; return out; };
    const result = await run(dev, finish(dev));
    check(result.committed === false && dev.tab.health.join() === "-I",
      "A finish that a transfer freeze stops after one copy still announces it", { kind: result.kind, health: dev.tab.health });
  }
  {
    const entry = { id: "custom:row", name: "Cable row" };
    const dev = await device({ ...heavyState(13), customExercises: [entry] });
    dev.platform.armStorageFault({ method: "set", key: STATE, mode: "throw" });
    const result = await run(dev, save(dev.tab, p => { p.customExercises = []; },
      { customMutationIntent: { version: 1, operation: "delete", id: entry.id, entry } }));
    check(result.customMutationPending === true && dev.tab.health.join() === "-I",
      "A custom delete that keeps its journal after one copy still announces it", { kind: result.kind, health: dev.tab.health });
  }
}

if (failures.length > 0) {
  console.error(`\nFAILED: ${failures.length} test(s) failed`);
  process.exit(1);
} else {
  console.log(`\nPASS: all durable outcome contract tests passed\n`);
}

await import("./state-schema.mjs");
