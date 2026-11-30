/**
 * Stateful model search of the DraftV2 store across tabs, reboots and faults.
 *
 * `runDraftStoreModel(commands)` plays a command list against a fresh device
 * (`draft-store-platform.mjs`) through production interfaces only:
 * `DraftStore.compareAndSwapV2`, `DraftStore.removeV2`, `enqueueStateChange`
 * with a draft effect (finish and destructive program change),
 * `resolveBootReplicas`, `DraftStore.promote` and `reconcileV2Checkpoint`,
 * the same boot order `app.js` uses. Drafts are created, edited, migrated and
 * parsed by `workout-draft.js`. The host adapter each tab receives mirrors the
 * `app.js` adapter where the store depends on it (recovery bytes go to
 * `repforge_draft_v1:recovery` exactly as `storeDraftRecovery` writes them).
 *
 * The model keeps its own record of what the store acknowledged and checks the
 * invariants named DS1–DS8 in `test/generative/README.md`. A violation throws an
 * AssertionError whose message starts with the invariant name.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createPlatform } from "./draft-store-platform.mjs";
import { KNOWN_FAILURES } from "../regressions/draft-store-known-failures.mjs";

const require = createRequire(import.meta.url);
const Draft = require("../../../workout-draft.js");

export const KEYS = Object.freeze({
  state: "repforge_v1",
  draft: "repforge_draft_v1",
  checkpoint: "repforge_draft_v1:v2-checkpoint",
  recovery: "repforge_draft_v1:recovery",
  sidecar: "repforge_draft_v1:pending:",
  closing: "repforge_draft_v1:closing:",
  journal: "repforge_pending_v1:",
});
const MARKER_PREFIXES = [KEYS.sidecar, KEYS.closing, KEYS.journal];

const context = Object.freeze({
  programId: "store-program", programFingerprint: "store-context", durableRevision: 4,
  dayId: "store-day", dayLabel: "Day 1", scheduleDate: "2026-09-12", unit: "kg", rirMode: "numeric",
  exercises: [{
    exerciseInstanceId: "store-slot", legacyExerciseId: "store-slot", sourceExerciseId: "store-source",
    displayName: "Store proof", sets: 1, setIds: ["store-set"], minReps: 6, maxReps: 10, targetRir: 2,
    notes: "", primary: "Quads", secondary: "", movementPattern: "squat",
    progressionStrategy: "double_progression", sourceFingerprint: "store-source-fingerprint",
    programmedSets: [{ suggestedLoad: 20, suggestedReps: 8, targetRir: 2 }],
  }],
});
const initialState = Object.freeze({
  program: [{ id: "store-slot", day: "Day 1", name: "Store proof", sets: 1 }],
  log: [], programHistory: [], settings: {}, programMeta: { id: "store-program" }, _storageRevision: 1,
});

/** Outcomes that refuse a draft command before any durable write. */
export const REFUSALS = new Set([
  "stale", "missing", "invalid-live", "invalid-next", "operation-conflict", "checkpoint-conflict",
  "checkpoint-missing", "checkpoint-unreadable", "transaction-active", "lock-unavailable", "transfer-frozen",
]);
/** Outcomes after which the proposal may or may not be durable. */
export const UNCERTAIN = new Set([
  "checkpoint-failed", "write-failed", "fault-before-canonical", "fault-after-canonical",
  "checkpoint-commit-failed", "checkpoint-write", "readback-mismatch", "invalid-readback", "stage-failed",
  "read-failed",
]);

const clone = value => value === undefined ? undefined : structuredClone(value);
const json = value => JSON.stringify(value);
function isValidStateShape(snapshot) {
  return !!snapshot && typeof snapshot === "object" && !Array.isArray(snapshot) &&
    Array.isArray(snapshot.program) && Array.isArray(snapshot.log) &&
    (!Object.hasOwn(snapshot, "programHistory") || Array.isArray(snapshot.programHistory)) &&
    (!Object.hasOwn(snapshot, "settings") || !!snapshot.settings &&
      typeof snapshot.settings === "object" && !Array.isArray(snapshot.settings)) &&
    (!Object.hasOwn(snapshot, "programMeta") || !!snapshot.programMeta &&
      typeof snapshot.programMeta === "object" && !Array.isArray(snapshot.programMeta));
}
/** A three-way merge of top-level state fields; new log rows are appended. */
function rebase(base, proposal, target) {
  const out = clone(target ?? {});
  for (const key of new Set([...Object.keys(base ?? {}), ...Object.keys(proposal ?? {})])) {
    if (key.startsWith("_")) continue;
    if (key === "log") {
      const before = new Set((base?.log ?? []).map(json)), present = new Set((out.log ?? []).map(json));
      out.log = out.log ?? [];
      for (const row of proposal?.log ?? []) if (!before.has(json(row)) && !present.has(json(row))) out.log.push(clone(row));
      continue;
    }
    if (json(proposal?.[key]) === json(base?.[key])) continue;
    if (Object.hasOwn(proposal ?? {}, key)) out[key] = clone(proposal[key]);
    else delete out[key];
  }
  return out;
}
function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
}
/** `app.js` draftContextFingerprint: the program context a sidecar belongs to. */
function draftContextFingerprint(snapshot) {
  const value = { programMetaId: snapshot?.programMeta?.id || null,
    program: Array.isArray(snapshot?.program) ? snapshot.program : [],
    unit: snapshot?.settings?.unit || "kg", rirMode: snapshot?.settings?.rirMode || "numeric" };
  if (Object.prototype.hasOwnProperty.call(snapshot?.programMeta || {}, "blockId"))
    value.programMetaBlockId = snapshot.programMeta.blockId;
  return JSON.stringify(canonicalize(value));
}

const parse = raw => Draft.parse(raw);
const identity = raw => {
  const parsed = parse(raw);
  return parsed.kind === "valid" ? { draftId: parsed.draft.draftId, revision: parsed.draft.revision } : null;
};
const baseKey = raw => {
  const id = identity(raw);
  return id ? `${id.draftId}@${id.revision}` : raw === null ? "none" : `raw:${raw}`;
};

export function createWorld({ tabs = 2, knownFailures = KNOWN_FAILURES } = {}) {
  const platform = createPlatform();
  const world = {
    platform, tabs: [], tabCount: tabs, step: 0, trace: [],
    // The model: the last acknowledged canonical value, proposals whose outcome
    // is unknown, drafts whose removal was acknowledged, bytes written by a
    // foreign writer, and the boot record.
    ack: null, candidates: new Set(), removed: new Set(), foreign: new Set(),
    boots: [], recoveryWrites: [], known: [], knownFailures, migrations: [], commandOutcomes: [], raceOutcomes: [], beforeCommand: null, refusedButStaged: new Set(), unsettledClears: new Set(), coverage: { statuses: new Map(), hooks: new Set(), storage: new Set(), grants: 0 },
    pendingFault: null,
  };
  platform.bytes.set(KEYS.state, JSON.stringify(initialState));
  platform.replica.set(KEYS.state, clone(initialState));
  return world;
}

function openTab(world) {
  const { platform } = world;
  return platform.openTab(tab => {
    tab.state = clone(initialState);
    tab.raw = null;
    tab.ops = 0;
    tab.api.configureHost({
      workoutDraft: Draft,
      getLiveState: () => tab.state,
      storeDraftRecovery(raw, reason) {
        world.recoveryWrites.push({ tab: tab.id, raw, reason });
        try { platform.local.storage.setItem(KEYS.recovery, JSON.stringify({ version: 1, reason, raw })); } catch {}
      },
      workoutParseContext: () => context,
      isValidStateShape,
      readSetupDraftRaw: () => null,
      rebaseStateChange: (base, proposal, target) => rebase(base, proposal, target),
      rebaseSharedSetupSnapshot: snapshot => snapshot,
      applyAcceptedSnapshot(base, snapshot) { tab.state = clone(snapshot); },
      normalizeRecoveryCarrierSnapshot: snapshot => ({ kind: "known", snapshot }),
      blockStartDraftGuard: () => null,
      isValidBlockId: () => false,
      isValidRecoveryTransitions: () => false,
      isBoundedTransitionValue: () => true,
      programTransition: null,
    });
    // Self-tests wrap production methods here to prove the oracle catches a broken store.
    world.mutate?.(tab);
  });
}

function writer(tab, operationId) {
  return { installationId: "model-install", tabId: `tab-${tab.id}`, operationId };
}
function operationId(world, tab, kind) { return `${kind}-${world.step}-${tab.id}-${tab.ops++}`; }

function startRaw(world, tab, id) {
  const now = world.platform.timestamp();
  const draft = Draft.create(context, {
    draftId: `workout-${id}`, writer: writer(tab, id), startedAt: now, updatedAt: now,
    scheduleDate: context.scheduleDate, selectedExerciseId: "store-slot", bodyweight: null, notes: "",
  }, { "store-slot": { exerciseInstanceId: "store-slot", setupNotes: "", sets: [] } });
  assert.equal(Draft.isDomainError(draft), false, json(draft));
  return JSON.stringify(Draft.serialize(draft));
}
function editRaw(world, tab, raw, id) {
  const parsed = parse(raw);
  const next = Draft.reduce(parsed.draft, {
    type: "editSetField", operationId: id, expectedRevision: parsed.draft.revision,
    updatedAt: world.platform.timestamp(), writer: writer(tab, id), exerciseInstanceId: "store-slot",
    setId: "store-set", field: "load", value: String(20 + parsed.draft.revision + world.step),
  });
  assert.equal(Draft.isDomainError(next), false, json(next));
  return JSON.stringify(Draft.serialize(next));
}
function legacyBytes(world) {
  return JSON.stringify({ __day: "Day 1", "store-slot_1_load": String(30 + world.step) });
}
function migrationSnapshot(world, tab, legacy) {
  const now = world.platform.timestamp(), id = operationId(world, tab, "migrate");
  const values = Object.fromEntries(Object.entries(legacy).filter(([key]) => /_(?:load|reps|rir)$/.test(key)));
  return { programContext: context, sessionSelection: { draftId: `workout-${id}`, writer: writer(tab, id),
    startedAt: now, updatedAt: now, scheduleDate: context.scheduleDate, selectedExerciseId: "store-slot",
    bodyweight: null, notes: "" },
  previousSessionFacts: { "store-slot": { exerciseInstanceId: "store-slot", setupNotes: "", sets: [] } },
  valueResolutions: values, substitutionResolutions: {}, migratedAt: now, completedAt: now };
}

/* ------------------------------------------------------------------ reads */

function bytesSnapshot(world) { return new Map(world.platform.bytes); }
function canonical(world) { return world.platform.bytes.get(KEYS.draft) ?? null; }
function checkpointValue(world) {
  const raw = world.platform.bytes.get(KEYS.checkpoint);
  if (raw == null) return { status: "absent" };
  try { return { status: "parsed", value: JSON.parse(raw), raw }; } catch { return { status: "garbage", raw }; }
}
function recoveryRaw(world) {
  const raw = world.platform.bytes.get(KEYS.recovery);
  if (raw == null) return undefined;
  try { return JSON.parse(raw).raw; } catch { return undefined; }
}
function stateLog(world) {
  try { return JSON.parse(world.platform.bytes.get(KEYS.state)).log ?? []; } catch { return []; }
}
function stateContent(raw) {
  try { return json(Object.fromEntries(Object.entries(JSON.parse(raw)).filter(([key]) => !key.startsWith("_storage")))); }
  catch { return raw; }
}
function markers(world) {
  return [...world.platform.bytes.keys()].filter(key => MARKER_PREFIXES.some(prefix => key.startsWith(prefix)));
}

/* ------------------------------------------------------------- invariants */

const excerpt = raw => raw == null || raw.length <= 400 ? raw : `${raw.slice(0, 200)}…${raw.slice(-200)}`;
/**
 * Record a violation that matches a listed known production defect instead of
 * failing. Returns true when it matched.
 */
function known(world, name, evidence) {
  const entry = world.knownFailures.find(item => [].concat(item.invariant).includes(name) && item.matches(evidence));
  if (!entry) return false;
  world.known.push({ entry, issue: entry.issue, step: world.step });
  // The defect has already corrupted the journey; later checks would only
  // report its consequences.
  world.tainted = true;
  return true;
}
function storeSummary(world) {
  const checkpoint = checkpointValue(world);
  return {
    canonical: baseKey(canonical(world)),
    checkpoint: checkpoint.status === "parsed" ? `${checkpoint.value.kind} ${checkpoint.value.draftId}@${checkpoint.value.revision}` : checkpoint.status,
    recovery: recoveryRaw(world) === undefined ? "absent" : baseKey(recoveryRaw(world)),
    markers: markers(world),
  };
}
function fail(world, name, message, details = {}) {
  assert.fail(`${name}: ${message} at step ${world.step}\n${json({ ...details, store: storeSummary(world), trace: world.trace.slice(-12) })}`);
}

/**
 * DS1: the checkpoint bytes are absent or a record the production reader
 * accepts, and, once boot has settled, the canonical bytes stand in a relation
 * the checkpoint protocol allows.
 */
function checkCheckpointState(world, { settled }) {
  const checkpoint = checkpointValue(world);
  if (checkpoint.status === "absent") {
    if (!settled) return;
    const raw = canonical(world);
    if (raw !== null && parse(raw).kind === "valid")
      fail(world, "DS1 checkpoint state", "a settled V2 canonical draft has no checkpoint", { raw });
    return;
  }
  if (world.foreign.has(checkpoint.raw)) return;
  const reader = world.tabs[0]?.api ?? null;
  const fault = world.platform.disarmStorageFault();
  const read = reader?.DraftStore.readV2Checkpoint();
  if (fault) world.platform.armStorageFault(fault);
  if (read && read.status !== "valid")
    fail(world, "DS1 checkpoint state", `the store wrote a checkpoint its reader rejects (${read.status})`, { raw: checkpoint.raw });
  if (!settled) return;
  const value = checkpoint.value, raw = canonical(world);
  const allowed = {
    committed: [value.raw],
    pending: [value.baseRaw, value.raw],
    "pending-removal": [value.raw, null],
    tombstone: [null],
  }[value.kind];
  if (!allowed?.includes(raw))
    fail(world, "DS1 checkpoint state", `settled canonical bytes disagree with a ${value.kind} checkpoint`,
      { canonical: raw, checkpoint: value });
}

/** DS5: canonical bytes are absent, a valid DraftV2 aggregate, foreign bytes, or retained recovery bytes. */
function checkCanonicalValidity(world) {
  const raw = canonical(world);
  if (raw === null || parse(raw).kind === "valid" || world.foreign.has(raw)) return;
  if (recoveryRaw(world) === raw) return;
  fail(world, "DS5 fault validity", "canonical draft bytes fail WorkoutDraft validation and no recovery copy exists", { raw });
}

/** DS4: an acknowledged removal is never resurrected. */
/** What a rollback that republished `id`'s draft looked like (known defect evidence). */
function rollbackEvidence(world, id) {
  const before = world.beforeCommand ?? new Map();
  const checkpoint = (() => { try { return JSON.parse(before.get(KEYS.checkpoint)); } catch { return null; } })();
  const after = checkpointValue(world).value;
  return {
    tombstoneBefore: checkpoint?.kind === "tombstone",
    foreignBefore: world.foreign.has(before.get(KEYS.draft)),
    // `DraftStore.restoreEffect` wrote the live draft back (its operation id is `rollback-<transaction>`).
    republishedByRollback: after?.kind === "committed" && after.draftId === id.draftId &&
      String(after.operationId).startsWith("rollback-"),
    rejectedTransactionOf: world.unsettledClears.has(id.draftId) ||
      world.commandOutcomes.some(item => ["finish", "programChange"].includes(item.kind) &&
        item.status === "rejected" && identity(item.base)?.draftId === id.draftId),
  };
}
function checkNoResurrection(world) {
  const raw = canonical(world), id = identity(raw);
  if (!id || !world.removed.has(id.draftId)) return;
  const evidence = rollbackEvidence(world, id);
  if (!known(world, "DS4 no resurrection", evidence))
    fail(world, "DS4 no resurrection", `removed draft ${id.draftId} is live again`, { raw: excerpt(raw), evidence });
}

/** DS8: coordination markers do not accumulate after a settled boot. */
function checkBounded(world) {
  const left = markers(world);
  if (left.length) fail(world, "DS8 bounded storage", "a fault-free boot left coordination markers", { left });
  const allowed = new Set([KEYS.state, KEYS.draft, KEYS.checkpoint, KEYS.recovery]);
  const extra = [...world.platform.bytes.keys()].filter(key => !allowed.has(key));
  if (extra.length) fail(world, "DS8 bounded storage", "storage holds keys outside the store's fixed set", { extra });
}

/* --------------------------------------------------------------- commands */

function tabOf(world, command) { return world.tabs[(command.tab ?? 0) % world.tabs.length]; }

/**
 * Build one draft command for a tab. Returns `{ kind, run, base, next }`; `run`
 * calls production and resolves to its outcome.
 */
function draftOperation(world, command) {
  const tab = tabOf(world, command);
  const api = tab.api;
  const raw = tab.raw, current = parse(raw);
  switch (command.type) {
    case "start": {
      if (current.kind === "valid") return draftOperation(world, { ...command, type: "save" });
      const id = operationId(world, tab, "create"), next = startRaw(world, tab, id);
      return { kind: "save", tab, base: null, next,
        run: () => api.DraftStore.compareAndSwapV2({ expectedRaw: null, nextRaw: next, operationId: id }) };
    }
    case "save": {
      if (current.kind !== "valid") return draftOperation(world, { ...command, type: "start" });
      const id = operationId(world, tab, "edit"), next = editRaw(world, tab, raw, id);
      return { kind: "save", tab, base: raw, next,
        run: () => api.DraftStore.compareAndSwapV2({ expectedDraftId: current.draft.draftId,
          expectedRevision: current.draft.revision, nextRaw: next, operationId: id }) };
    }
    case "stale": {
      const id = operationId(world, tab, "stale");
      const next = current.kind === "valid" ? editRaw(world, tab, raw, id) : startRaw(world, tab, id);
      const expected = command.variant === "identity"
        ? { expectedDraftId: `not-${current.draft?.draftId ?? "a-draft"}`, expectedRevision: current.draft?.revision ?? 0 }
        : { expectedDraftId: current.draft?.draftId ?? "missing-draft", expectedRevision: (current.draft?.revision ?? 0) - 1 };
      return { kind: "stale", tab, base: raw, next,
        run: () => api.DraftStore.compareAndSwapV2({ ...expected, nextRaw: next, operationId: id }) };
    }
    case "remove": {
      if (current.kind !== "valid") return null;
      const id = operationId(world, tab, "remove");
      return { kind: "remove", tab, base: raw, next: null,
        run: () => api.DraftStore.removeV2({ expectedDraftId: current.draft.draftId,
          expectedRevision: current.draft.revision, operationId: id }) };
    }
    case "finish":
    case "programChange": {
      // A finish clears the session's own draft (the tab's view); a program
      // change reads the draft at the moment it is asked, as app.js does.
      if (command.type === "programChange") {
        const fault = world.platform.disarmStorageFault();
        const fresh = api.DraftStore.readRaw();
        if (fault) world.platform.armStorageFault(fault);
        if (parse(fresh).kind === "valid") return draftOperation(world, { ...command, type: "programChangeOf", raw: fresh });
        return null;
      }
      if (current.kind !== "valid") return null;
      return draftOperation(world, { ...command, type: "programChangeOf", finish: true, raw });
    }
    case "programChangeOf": {
      const raw = command.raw, current = parse(raw);
      command = { ...command, type: command.finish ? "finish" : "programChange" };
      const base = clone(tab.state), proposal = clone(base);
      if (command.type === "finish") {
        proposal.log = [...proposal.log, { session: current.draft.draftId, day: "Day 1", exercise: "store-slot",
          set: 1, load: 20 + current.draft.revision, reps: 8, date: context.scheduleDate }];
      } else {
        proposal.programMeta = { ...proposal.programMeta, version: (proposal.programMeta.version ?? 0) + 1 };
        proposal.program = proposal.program.map(row => ({ ...row, sets: row.sets + 1 }));
      }
      const effect = api.draftEffectOutcome({ required: true, kind: "clear-draft", expectedRaw: raw,
        precondition: "abort-changed" });
      return { kind: command.type, tab, base: raw, next: null, session: current.draft.draftId,
        run: () => api.enqueueStateChange(base, proposal, api.storageIO, {
          liveBase: base, effect, expectedProgramId: base.programMeta.id,
          ...(command.type === "finish" ? { reconcileSessionIds: [current.draft.draftId] } : {}),
        }) };
    }
    default: return null;
  }
}

function statusOf(operation, outcome) {
  if (operation.kind === "finish" || operation.kind === "programChange") {
    if (outcome.committed === true && outcome.settled === true) return "committed";
    // A rejection with compensation still pending reports `kind:
    // "rejected_conflict"` with `settled: false`; it is uncertain, not refused.
    if (outcome.kind === "rejected_conflict" && outcome.settled === true) return "rejected";
    if (outcome.kind === "rejected_conflict") return "rejected-unsettled";
    return outcome.kind ?? "unknown";
  }
  return outcome.status;
}

/**
 * Fold one settled draft operation into the model. `pre` is the model's
 * acknowledged value before the command (or before the race began).
 */
function account(world, operation, settlement, { sequential, before, pre }) {
  if (settlement.status === "rejected")
    fail(world, "DS0 total", `${operation.kind} threw instead of returning an outcome`,
      { error: String(settlement.reason?.stack ?? settlement.reason) });
  const outcome = settlement.value, status = statusOf(operation, outcome);
  const tab = operation.tab;
  // A command built on a refused save that nevertheless landed continues a
  // known defect's corruption.
  if ([operation.base, canonical(world)].some(raw => world.refusedButStaged.has(raw)) &&
    known(world, "DS2 acknowledged save", { refusedSaveLanded: true })) return { consumed: null };
  world.coverage.statuses.set(`${operation.kind}:${status}`, (world.coverage.statuses.get(`${operation.kind}:${status}`) ?? 0) + 1);
  world.trace.push({ step: world.step, tab: tab.id, op: operation.kind, status, base: baseKey(operation.base) });
  world.commandOutcomes.push({ kind: operation.kind, status, base: operation.base });
  // In a race the other tab's successful command may linearize first.
  const believed = new Set([pre.ack, ...pre.candidates, world.ack, ...world.candidates]);
  if (operation.kind === "stale") {
    if (status === "applied") fail(world, "DS3a refusal", "a stale or wrong-identity save was applied", { outcome });
  }
  if (operation.kind === "save" || operation.kind === "stale") {
    if (status === "applied") {
      // DS6: an applied save's expected identity was the acknowledged one. A clear of that
      // draft which the store accepted in the same race (`degraded_committed`: one replica
      // took it) may have landed first, so a create may start from no draft.
      const afterAcceptedClear = operation.base === null && world.raceOutcomes.some(item =>
        ["finish", "programChange"].includes(item.kind) && item.base === pre.ack && item.accepted);
      if (!believed.has(operation.base) && !afterAcceptedClear && !outcome.idempotent) {
        const evidence = {
          createApplied: operation.base === null,
          concurrentClearOfAck: world.raceOutcomes.some(item => item !== operation &&
            ["finish", "programChange"].includes(item.kind) && item.base === pre.ack && item.status !== "committed"),
        };
        if (known(world, "DS6 compare-and-swap", evidence)) return { consumed: null };
        fail(world, "DS6 compare-and-swap", "a save from a superseded base was applied",
          { base: baseKey(operation.base), ack: baseKey(pre.ack), evidence });
      }
      if (sequential && !outcome.staged && canonical(world) !== operation.next)
        fail(world, "DS2 acknowledged save", "an applied save did not publish its exact aggregate", { canonical: canonical(world) });
      world.ack = operation.next;
      world.candidates.clear();
      tab.raw = operation.next;
      return { consumed: operation.base };
    }
    if (UNCERTAIN.has(status) || outcome.status === undefined) world.candidates.add(operation.next);
    else if (!REFUSALS.has(status)) fail(world, "DS0 total", `unexpected save outcome ${status}`, { outcome });
    if (status === "stale" && world.platform.local.hits.some(hit => hit.method === "get" && hit.firedOn.startsWith(KEYS.sidecar)))
      world.refusedButStaged.add(operation.next);
    tab.reload = true;
  }
  if (operation.kind === "remove") {
    if (status === "applied") {
      if (!believed.has(operation.base))
        fail(world, "DS6 compare-and-swap", "a removal from a superseded base was applied", { base: baseKey(operation.base) });
      if (sequential && canonical(world) !== null)
        fail(world, "DS2 acknowledged save", "an applied removal left canonical bytes", { canonical: canonical(world) });
      world.ack = null;
      world.candidates.clear();
      world.removed.add(identity(operation.base).draftId);
      tab.raw = null;
      return { consumed: operation.base };
    }
    if (UNCERTAIN.has(status)) world.candidates.add(null);
    else if (!REFUSALS.has(status)) fail(world, "DS0 total", `unexpected removal outcome ${status}`, { outcome });
    tab.reload = true;
  }
  if (operation.kind === "finish" || operation.kind === "programChange") {
    if (status === "committed") {
      // A clear whose draft is already absent is satisfied by design
      // (`pendingDraftPostEffectAccepted`); it clears nothing and consumes no base.
      // No draft may already be the durable value: acknowledged, or pending
      // from an unsettled clear.
      const noop = operation.base !== world.ack && (world.ack === null || believed.has(null));
      if (!noop && !believed.has(operation.base))
        fail(world, "DS6 compare-and-swap", `${operation.kind} cleared a draft that was not the acknowledged one`,
          { base: baseKey(operation.base), ack: baseKey(pre.ack) });
      // A no-op clear leaves pending proposals pending.
      if (!noop) { world.ack = null; world.candidates.clear(); }
      world.removed.add(operation.session);
      tab.raw = null;
      return { consumed: noop ? null : operation.base };
    }
    // Deferred, partial or failed: the clear and the state change may both land later.
    if (status !== "rejected") { world.candidates.add(null); world.unsettledClears.add(identity(operation.base)?.draftId); }
    tab.reload = true;
  }
  // DS3: a refusal of a sequential command changes no durable byte.
  // DS3a: a refused draft command changes no durable byte.
  // DS3b: a rejected state transaction compensates its provisional snapshot.
  // The state content and the draft value stay as they were; the revision
  // advances; foreign canonical bytes may be retained as recovery bytes and
  // replaced by the acknowledged value; and the checkpoint may be repaired to
  // vouch for the resulting canonical bytes when those are an acknowledged or
  // pending value (`DraftStore.restoreEffect`, `pendingJournalEffectState`).
  if (sequential && (REFUSALS.has(status) || status === "rejected")) {
    const after = bytesSnapshot(world);
    const draftAfter = after.get(KEYS.draft) ?? null, draftBefore = before.get(KEYS.draft) ?? null;
    const same = key => {
      if (before.get(key) === after.get(key)) return true;
      if (status !== "rejected") return false;
      if (key === KEYS.state) return stateContent(before.get(key)) === stateContent(after.get(key));
      if (key === KEYS.recovery) return true;
      if (key === KEYS.draft) return believed.has(draftAfter) && (
        world.foreign.has(draftBefore) && world.recoveryWrites.some(write => write.raw === draftBefore) ||
        [...before].some(([other, raw]) => other.startsWith(KEYS.sidecar) && raw.includes(JSON.stringify(draftAfter))));
      // Cleanup of an earlier transaction's markers; a rejection never adds one.
      if (MARKER_PREFIXES.some(prefix => key.startsWith(prefix))) return !after.has(key);
      if (key === KEYS.checkpoint) {
        const value = (() => { try { return JSON.parse(after.get(key)); } catch { return null; } })();
        return value?.kind === "committed" && value.raw === draftAfter && believed.has(draftAfter);
      }
      return false;
    };
    const changed = [...new Set([...before.keys(), ...after.keys()])].filter(key => !same(key));
    // A rejection that republished a removed draft is reported by DS4.
    if (status === "rejected" && identity(draftAfter) && world.removed.has(identity(draftAfter).draftId)) return { consumed: null };
    const checkpointAfter = (() => { try { return JSON.parse(after.get(KEYS.checkpoint)); } catch { return null; } })();
    const evidence = {
      status,
      pendingRemovalLeft: checkpointAfter?.kind === "pending-removal" && world.foreign.has(draftAfter) &&
        world.platform.local.hits.some(hit => hit.method === "remove" && hit.firedOn === KEYS.draft),
      refusedSaveLanded: world.refusedButStaged.has(draftAfter),
      compensationFailedReportedSettled: outcome.compensationLocalOk === false || outcome.compensationIdbOk === false,
      onlySidecarsAdded: changed.length > 0 && changed.every(key => key.startsWith(KEYS.sidecar)),
      sidecarReadFault: world.platform.local.hits.some(hit => hit.method === "get" && hit.firedOn.startsWith(KEYS.sidecar)),
    };
    if (changed.length && known(world, status === "rejected" ? "DS3b rejected transaction" : "DS3a refusal", evidence))
      return { consumed: null };
    if (changed.length) fail(world, status === "rejected" ? "DS3b rejected transaction" : "DS3a refusal",
      `refused ${operation.kind} (${status}) changed durable bytes`, {
        changed: changed.map(key => ({ key, before: excerpt(before.get(key)), after: excerpt(after.get(key)) })),
        ack: baseKey(pre.ack), outcome });
  }
  return { consumed: null };
}

async function runDraftCommands(world, commands, schedule = []) {
  const operations = commands.map(command => draftOperation(world, command)).filter(Boolean);
  if (!operations.length) return;
  const before = bytesSnapshot(world);
  const pre = { ack: world.ack, candidates: new Set(world.candidates) };
  let index = 0;
  const choose = n => { world.coverage.grants++; return schedule.length ? schedule[index++ % schedule.length] % n : 0; };
  const settlements = await world.platform.settle(operations.map(operation => operation.run), choose);
  const sequential = operations.length === 1;
  const consumed = new Map();
  // Account in an order the outcomes allow: a success whose base is another
  // success's result linearized after it.
  const succeeded = entry => entry.settlement.status === "fulfilled" &&
    ["applied", "committed"].includes(statusOf(entry.operation, entry.settlement.value));
  const entries = operations.map((operation, i) => ({ operation, settlement: settlements[i], i }));
  // Pick an order of the successes the acknowledged value allows: each
  // success starts from the value its predecessor left (or, for a clear, from
  // an already-absent draft). Failures and refusals keep their index order.
  const admits = order => {
    let ack = pre.ack;
    for (const { operation } of order) {
      const clear = operation.kind === "finish" || operation.kind === "programChange";
      const absent = ack === null || pre.candidates.has(null);
      if (operation.base !== ack && !pre.candidates.has(operation.base) && !(clear && absent)) return false;
      ack = operation.next;
    }
    return true;
  };
  // Successes first: an uncertain proposal from the same race may linearize
  // after them, so its candidacy must survive their accounting.
  let wins = entries.filter(succeeded);
  if (wins.length === 2 && !admits(wins) && admits([wins[1], wins[0]])) wins = [wins[1], wins[0]];
  entries.splice(0, entries.length, ...wins, ...entries.filter(entry => !succeeded(entry)));
  world.raceOutcomes = entries.map(({ operation, settlement }) => ({ ...operation,
    status: settlement.status === "fulfilled" ? statusOf(operation, settlement.value) : "threw",
    accepted: settlement.value?.accepted === true }));
  for (const { operation, settlement } of entries) {
    if (world.tainted) break;
    const { consumed: base } = account(world, operation, settlement, { sequential, before, pre });
    if (base === null || base === undefined) {
      if (!(base === null && operation.base === null && settlement.value?.status === "applied")) continue;
    }
    const key = baseKey(operation.base);
    // DS6: within one interleaving, one base admits one successful mutation.
    if (consumed.has(key))
      fail(world, "DS6 compare-and-swap", "two tabs both mutated the same draft base", { base: key,
        first: consumed.get(key), second: operation.kind });
    consumed.set(key, operation.kind);
  }
  // After a race both tabs reload the latest draft, as the app does after a conflict.
  if (!sequential) for (const operation of operations) operation.tab.reload = true;
}

/* ------------------------------------------------------------------ boot */

async function bootTab(world, tab) {
  const { api } = tab;
  const record = { tab: tab.id };
  const [decision] = await world.platform.settle([() => api.resolveBootReplicas()]);
  if (decision.status === "rejected") fail(world, "DS0 total", "boot replica resolution threw", { error: String(decision.reason) });
  record.decision = decision.value.kind;
  record.afterReplicas = baseKey(canonical(world));
  if (decision.value.kind === "chosen") tab.state = clone(decision.value.snapshot);
  api.resetPersistenceBase(tab.state);
  const [promoted] = await world.platform.settle([() => api.DraftStore.promote(null, draftContextFingerprint(tab.state))]);
  record.promote = promoted.value?.settled;
  record.afterPromote = baseKey(canonical(world));
  const before = canonical(world);
  const [read] = await world.platform.settle([async () => {
    const status = api.DraftStore.readCanonicalStatus();
    return status.status === "ok" ? api.reconcileV2Checkpoint(status, context.dayLabel) : status;
  }]);
  if (read.status === "rejected") fail(world, "DS0 total", "checkpoint reconciliation threw", { error: String(read.reason) });
  record.reconcile = read.value.status;
  record.before = before;
  let raw = read.value.status === "ok" ? read.value.raw : null;
  if (read.value.status === "ok" && parse(raw).kind === "legacy") {
    const legacy = parse(raw).raw;
    const migrated = Draft.migrateLegacy(raw, migrationSnapshot(world, tab, legacy));
    if (migrated?.kind === "migration-error") {
      // app.js retains the bytes through storeDraftRecovery.
      world.recoveryWrites.push({ tab: tab.id, raw, reason: migrated.code });
      try { world.platform.local.storage.setItem(KEYS.recovery, JSON.stringify({ version: 1, reason: migrated.code, raw })); } catch {}
      record.migration = migrated.code;
      raw = null;
    } else {
      const nextRaw = JSON.stringify(Draft.serialize(migrated));
      // Whatever the install's outcome, migration converts the legacy bytes.
      world.migrations.push({ from: raw, to: nextRaw });
      const [installed] = await world.platform.settle([() => api.DraftStore.compareAndSwapV2({
        expectedRaw: raw, nextRaw, operationId: migrated.writer.operationId })]);
      record.migration = installed.value?.status;
      if (installed.value?.status === "applied") raw = nextRaw;
      else { world.candidates.add(nextRaw); raw = null; }
    }
  }
  tab.raw = parse(raw).kind === "valid" ? raw : null;
  world.boots.push(record);
  return record;
}

async function reboot(world) {
  world.platform.disarmStorageFault();
  world.platform.reboot();
  world.tabs = [];
  const canonicalBefore = canonical(world);
  const checkpointBefore = (() => {
    const value = checkpointValue(world);
    return { unreadable: value.status === "garbage" || world.foreign.has(value.raw) };
  })();
  const records = [];
  for (let i = 0; i < world.tabCount; i++) {
    const tab = openTab(world);
    world.tabs.push(tab);
    records.push(await bootTab(world, tab));
  }
  const settled = records.every(record => record.reconcile === "ok" && record.promote !== false &&
    record.decision !== "unresolved" && (record.migration === undefined || record.migration === "applied"));
  const after = canonical(world);
  world.trace.push({ step: world.step, op: "reboot", records: records.map(r => ({ d: r.decision, r: r.reconcile, m: r.migration,
    replicas: r.afterReplicas, promote: r.afterPromote })) });

  // DS7: boot never drops foreign or unacknowledged canonical bytes without
  // retaining them as recovery bytes. A store-written value may give way to
  // the acknowledged value or a pending proposal (rollback, promotion of an
  // acknowledged staged write, a saved session's clear); a legacy draft may be
  // converted by migration.
  const pendingValues = new Set([world.ack, ...world.candidates]);
  const migratedPair = world.migrations.some(pair => pair.from === canonicalBefore && pair.to === after);
  if (canonicalBefore !== null && after !== canonicalBefore && !migratedPair) {
    const storeValue = !world.foreign.has(canonicalBefore) && parse(canonicalBefore).kind === "valid";
    const savedThenCleared = after === null && stateLog(world).some(row => row.session === identity(canonicalBefore)?.draftId);
    const legitimate = storeValue && (pendingValues.has(after) || savedThenCleared);
    const retained = world.recoveryWrites.some(write => write.raw === canonicalBefore);
    if (!retained && !legitimate) {
      const evidence = { foreignBefore: world.foreign.has(canonicalBefore), checkpointUnreadableBefore: checkpointBefore.unreadable,
        phase: records[0].afterReplicas !== baseKey(canonicalBefore) ? "replicas"
          : records[0].afterPromote !== baseKey(canonicalBefore) ? "promote" : "reconcile" };
      if (!known(world, "DS7 recovery retention", evidence))
        fail(world, "DS7 recovery retention", "boot replaced draft bytes without retaining them",
          { canonicalBefore: excerpt(canonicalBefore), after: excerpt(after), evidence });
    }
  }
  if (world.tainted) return { settled: false, records };

  checkNoResurrection(world);
  if (world.tainted) return { settled: false, records };
  if (world.refusedButStaged.has(after) && known(world, "DS2 acknowledged save", { refusedSaveLanded: true }))
    return { settled: false, records };
  // DS2: after boot the canonical value is the acknowledged one or a pending proposal.
  const allowed = new Set([world.ack, ...world.candidates, ...world.migrations.map(pair => pair.to)]);
  const loggedSession = (raw) => identity(raw) && stateLog(world).some(row => row.session === identity(raw).draftId);
  const ackSavedAsSession = world.ack !== null && loggedSession(world.ack) && after === null;
  const ackRetained = world.ack !== null && world.recoveryWrites.some(write => write.raw === world.ack);
  if (!allowed.has(after) && identity(after) && known(world, "DS2 acknowledged save", rollbackEvidence(world, identity(after))))
    return { settled: false, records };
  if (!allowed.has(after) && !ackSavedAsSession && !world.foreign.has(after)) {
    // An unsettled boot (unresolved replicas, a failed repair) may leave the
    // acknowledged value in a sidecar or the checkpoint for a later boot.
    const ackDurable = world.ack !== null && [...world.platform.bytes].some(([key, raw]) =>
      key !== KEYS.draft && key !== KEYS.recovery && raw.includes(JSON.stringify(world.ack).slice(1, -1)));
    if (!(world.ack !== null && (ackRetained || ackDurable) && !settled))
      fail(world, "DS2 acknowledged save", "boot exposes a draft value that was never acknowledged or proposed, or lost the acknowledged one",
        { canonical: baseKey(after), ack: baseKey(world.ack), candidates: [...world.candidates].map(baseKey) });
  }
  if (settled) {
    // A settled boot resolves every uncertainty: the recovered value is acknowledged.
    if (after !== null && parse(after).kind === "valid") world.ack = after;
    else if (after === null) world.ack = null;
    world.candidates.clear();
  }
  checkCheckpointState(world, { settled });
  if (settled) checkBounded(world);
  return { settled, records };
}

/* --------------------------------------------------------------- driver */

function faultKey(target) {
  return {
    draft: { key: KEYS.draft }, checkpoint: { key: KEYS.checkpoint }, state: { key: KEYS.state },
    sidecar: { prefix: KEYS.sidecar }, closing: { prefix: KEYS.closing }, journal: { prefix: KEYS.journal },
  }[target];
}

export async function runDraftStoreModel(commands, { tabs = 2, knownFailures, mutate } = {}) {
  const world = createWorld({ tabs, ...(knownFailures ? { knownFailures } : {}) });
  world.mutate = mutate;
  await reboot(world);
  for (const command of [...commands, { type: "reboot" }]) {
    world.step++;
    world.beforeCommand = bytesSnapshot(world);
    world.commandOutcomes = [];
    world.platform.tick(1000);
    switch (command.type) {
      case "hook": tabOf(world, command).armHook(command.point); continue;
      case "storageFault":
        world.platform.armStorageFault({ method: command.method, ...faultKey(command.target), mode: command.mode, skip: command.skip ?? 0 });
        world.coverage.storage.add(`${command.method}:${command.target}:${command.mode}`);
        continue;
      case "full": world.platform.local.quota = world.platform.local.used() + (command.room ?? 0); continue;
      case "legacyWrite": {
        const raw = legacyBytes(world);
        world.platform.bytes.set(KEYS.draft, raw);
        world.foreign.add(raw);
        world.trace.push({ step: world.step, op: "legacyWrite" });
        break;
      }
      case "corruptStored": {
        const key = command.target === "checkpoint" ? KEYS.checkpoint : KEYS.draft;
        const raw = `{corrupt ${command.target} ${world.step}`;
        world.platform.bytes.set(key, raw);
        world.foreign.add(raw);
        world.trace.push({ step: world.step, op: "corruptStored", target: command.target });
        break;
      }
      case "refresh": {
        const tab = tabOf(world, command);
        const read = tab.api.DraftStore.readRaw();
        tab.raw = parse(read).kind === "valid" ? read : null;
        break;
      }
      case "reboot": await reboot(world); if (world.tainted) return world; break;
      case "race": await runDraftCommands(world, [{ ...command.a, tab: 0 }, { ...command.b, tab: 1 }], command.schedule); break;
      default: await runDraftCommands(world, [command]);
    }
    for (const tab of world.tabs) if (tab.hook) { tab.hook = null; }
    world.platform.disarmStorageFault();
    world.platform.local.quota = 256 * 1024;
    for (const tab of world.tabs) for (const point of tab.hookHits.splice(0)) world.coverage.hooks.add(point);
    // Between commands each tab adopts committed state, as the app does on a
    // storage event; a tab's program context is stale only inside a race.
    const stored = (() => { try { return JSON.parse(world.platform.bytes.get(KEYS.state)); } catch { return null; } })();
    if (isValidStateShape(stored) && !stored._storageDraftTransaction)
      for (const tab of world.tabs) if ((stored._storageRevision ?? 0) > (tab.state._storageRevision ?? 0)) tab.state = clone(stored);
    for (const tab of world.tabs) if (tab.reload) {
      // The app reloads the latest draft after a refusal or failure (`reloadLatest`).
      tab.reload = false;
      const latest = tab.api.DraftStore.readRaw();
      tab.raw = parse(latest).kind === "valid" ? latest : null;
    }
    for (const hit of world.platform.local.hits.splice(0)) world.coverage.storage.add(`hit:${hit.method}:${hit.key ?? hit.prefix}:${hit.mode}`);
    if (world.tainted) return world;
    checkCheckpointState(world, { settled: false });
    checkCanonicalValidity(world);
    checkNoResurrection(world);
    if (world.tainted) return world;
  }
  return world;
}
