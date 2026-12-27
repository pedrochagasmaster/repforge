/**
 * RepForge Durable State Engine (durable-state.js)
 * Owns dual-replica storage, WAL journaling, WebLocks, DraftStore V2 checkpoints/sidecars,
 * boot replay, and the normalized durable outcome contract. Types: tools/types/durable-state.d.ts.
 */
(function (root) {
  "use strict";

  const KEY = "repforge_v1";
  const DB = "repforge";
  const STORE = "kv";
  const SHARED_IMPORT = "_sharedSetupImport";
  const STORAGE_LOCK = "repforge:state-write";
  const DRAFT_WRITE_LOCK = "repforge:draft-write";
  const PENDING = "repforge_pending_v1";
  const PENDING_PREFIX = "repforge_pending_v1:";
  const DRAFT = "repforge_draft_v1";
  const DRAFT_RECOVERY = "repforge_draft_v1:recovery";
  const DRAFT_V2_CHECKPOINT = "repforge_draft_v1:v2-checkpoint";
  const DRAFT_PENDING_PREFIX = "repforge_draft_v1:pending:";
  const DRAFT_CLOSE_PREFIX = "repforge_draft_v1:closing:";
  const ROOM_FILLER = "\u0100";
  const DRAFT_WRITE_TRANSACTION = "draft-write";
  const SETUP_MARKER_MAX_RAW = 70000;
  const FROZEN_RESULT = Object.freeze({ status: "transfer-frozen", code: "install-transfer-frozen" });

  /** @param {never} value @returns {never} */
  function assertNever(value) { throw new Error(`Unexpected durable-state variant: ${String(value)}`); }

  /** @type {Record<string, any>} */
  const globalRoot = /** @type {Record<string, any>} */ (root || globalThis);
  /** @type {DurableSnapshot | null} */
  let persistHead = null;
  /** @type {Promise<void>} */
  let writeTail = Promise.resolve();
  /** @type {(() => boolean) | null} */
  let mutationFreezeCheck = null;
  /** @type {DurableHost | null} */
  let host = null;
  let pendingJournalSeq = 0;
  let pendingJournalClock = 0;
  const pendingJournalWriterId = pendingJournalUuid();
  /** @type {StorageHealth} */
  const storageHealth = {
    localOk: true, idbOk: true, degraded: false, revision: 0,
    lastResult: null, localFailed: false, idbFailed: false, quotaFailed: false, lastError: null,
  };
  /** @type {Set<(result: unknown) => void>} */
  const healthListeners = new Set();
  /** @type {{ raw: unknown, reason: string } | null} */
  let lastDraftRecovery = null;
  /** @type {Set<(entry: { raw: unknown, reason: string }) => void>} */
  const recoveryListeners = new Set();

  /** @returns {StateSchemaApi} */
  function stateSchema() {
    const mod = host?.stateSchema || globalRoot.RepForgeStateSchema ||
      (typeof require === "function" ? /** @type {StateSchemaApi} */ (require("./state-schema.js")) : null);
    if (!mod) throw new Error("RepForgeStateSchema is required");
    return mod;
  }

  const {
    STORAGE_REV, STORAGE_FOLLOWUP, STORAGE_DRAFT_TXN, STORAGE_SETUP_TXN, PENDING_EFFECT_MAX_RAW,
    DRAFT_EFFECT_VALID, DRAFT_EFFECT_INVALID, DRAFT_EFFECT_NONE,
    DRAFT_PRECONDITION_ABORT_CHANGED, DRAFT_PRECONDITION_ABORT_SAME_DAY,
  } = stateSchema();

  // --- Single-Boundary Storage, JSON & Utility Primitives ---

  /** @param {string} key @returns {{ ok: true, raw: string | null } | { ok: false, error: unknown }} */
  function lsGet(key) {
    try { return { ok: true, raw: localStorage.getItem(key) }; }
    catch (error) { storageHealth.lastError = error; return { ok: false, error }; }
  }

  /** @param {unknown} error @returns {boolean} */
  function isQuotaError(error) {
    const err = /** @type {{ name?: unknown, code?: unknown } | null} */ (error);
    return !!(err && (err.name === "QuotaExceededError" || err.code === 22));
  }

  /** @param {string} key @param {string} raw @returns {{ ok: true } | { ok: false, quota: boolean, error: unknown }} */
  function lsSet(key, raw) {
    try { localStorage.setItem(key, raw); return { ok: true }; }
    catch (error) {
      storageHealth.lastError = error;
      return { ok: false, quota: isQuotaError(error), error };
    }
  }

  /** @param {string} key @returns {boolean} */
  function lsDel(key) {
    try { localStorage.removeItem(key); return true; }
    catch (error) { storageHealth.lastError = error; return false; }
  }

  /** @param {(key: string) => boolean} match @returns {string[]} */
  function lsKeys(match) {
    /** @type {string[]} */
    const keys = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && match(key)) keys.push(key);
      }
      return [...new Set(keys)];
    } catch (error) { storageHealth.lastError = error; return []; }
  }

  /** @param {string} key @param {string} expectedRaw @returns {boolean} */
  function lsDelIfEqual(key, expectedRaw) {
    const current = lsGet(key);
    if (!current.ok) return false;
    if (current.raw !== expectedRaw) return true;
    if (!lsDel(key)) return false;
    const after = lsGet(key);
    return after.ok && after.raw !== expectedRaw;
  }

  /** @param {string} raw @returns {{ ok: true, value: unknown } | { ok: false, error: unknown }} */
  function parseJson(raw) {
    try { return { ok: true, value: JSON.parse(raw) }; }
    catch (error) { return { ok: false, error }; }
  }

  /** @param {unknown} v @param {string} k @returns {boolean} */
  const hasOwn = (v, k) => v != null && typeof v === "object" && Object.prototype.hasOwnProperty.call(v, k);
  /** @param {unknown} v @param {number} [max] @returns {v is string} */
  const nonEmptyStr = (v, max = Infinity) => typeof v === "string" && v.length > 0 && v.length <= max;
  /** @param {unknown} o @returns {o is JournalOrder} */
  const isValidOrder = (o) => isPlainStateObject(o) && Number.isSafeInteger(o.at) && typeof o.writer === "string" && Number.isSafeInteger(o.seq);
  const isMutationFrozen = () => (mutationFreezeCheck ? !!mutationFreezeCheck() : false);
  const cloneSnapshot = (/** @type {unknown} */ s) => stateSchema().cloneDurableSnapshot(s);
  /** @param {unknown} v @returns {v is Record<string, any>} */
  const isPlainStateObject = (v) => stateSchema().isDraftRecord(v);
  const readRevision = (/** @type {unknown} */ s) => stateSchema().readRevision(s);
  /** @returns {WorkoutDraftApi | null} */
  const workoutDraft = () => host?.workoutDraft || globalRoot.RepForgeWorkoutDraft || null;
  const checkDraftFault = (/** @type {string} */ point) => !!(host?.workoutDraftFault && host.workoutDraftFault(point));
  function currentStateSnapshot() { return host?.getLiveState ? host.getLiveState() : persistHead; }

  /** @template {keyof DurableHost} K @param {K} name @returns {NonNullable<DurableHost[K]>} */
  function hostCallback(name) {
    const fn = host?.[name];
    if (!fn) throw new Error(`durable host adapter missing ${String(name)}`);
    return /** @type {NonNullable<DurableHost[K]>} */ (fn);
  }

  /** @param {unknown} snapshot @returns {DurableSnapshot} */
  function unversionedSnapshot(snapshot) {
    const out = cloneSnapshot(snapshot);
    if (out && typeof out === "object") delete out[STORAGE_REV];
    return out;
  }

  /** @param {unknown} snapshot @returns {DurableSnapshot} */
  function stripStorageMeta(snapshot) {
    const out = cloneSnapshot(snapshot);
    if (out && typeof out === "object") {
      delete out[STORAGE_REV]; delete out[STORAGE_FOLLOWUP];
      delete out[STORAGE_DRAFT_TXN]; delete out[STORAGE_SETUP_TXN]; delete out[SHARED_IMPORT];
    }
    return out;
  }

  /** @param {unknown} value @returns {unknown} */
  function canonicalize(value) {
    if (value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map(canonicalize);
    /** @type {Record<string, unknown>} */
    const sorted = {}, rec = /** @type {Record<string, unknown>} */ (value);
    for (const key of Object.keys(rec).sort()) sorted[key] = canonicalize(rec[key]);
    return sorted;
  }

  const canonicalPayload = (/** @type {unknown} */ s) => JSON.stringify(canonicalize(stripStorageMeta(s)));
  const storageSnapshotsEqual = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(canonicalize(a)) === JSON.stringify(canonicalize(b));
  const snapshotsEqual = (/** @type {unknown} */ a, /** @type {unknown} */ b) => {
    const strip = (/** @type {unknown} */ s) => {
      const c = cloneSnapshot(s);
      if (c && typeof c === "object") { delete c._storageRevision; delete c._storageFollowUp; delete c._storageDraftTransaction; }
      return c;
    };
    return storageSnapshotsEqual(strip(a), strip(b));
  };
  const snapshotBlockId = (/** @type {DurableSnapshot | null | undefined} */ s) => hasOwn(s?.programMeta, "blockId") ? s?.programMeta.blockId : null;

  /** @param {DurableSnapshot | null | undefined} snapshot @returns {string} */
  function draftProgramFingerprint(snapshot) {
    const stripRow = (/** @type {unknown} */ row) => {
      if (!row || typeof row !== "object" || !hasOwn(row, "prescriptionsByCycle")) return row;
      const { prescriptionsByCycle: _drop, ...rest } = /** @type {Record<string, unknown>} */ (row);
      return rest;
    };
    /** @type {Record<string, unknown>} */
    const value = { programMetaId: snapshot?.programMeta?.id || null, program: Array.isArray(snapshot?.program) ? snapshot.program.map(stripRow) : [] };
    if (hasOwn(snapshot?.programMeta, "blockId")) value.programMetaBlockId = snapshot?.programMeta.blockId;
    return JSON.stringify(canonicalize(value));
  }

  /** @param {DurableSnapshot | null | undefined} snapshot @returns {string} */
  function draftContextFingerprint(snapshot) {
    /** @type {Record<string, unknown>} */
    const value = {
      programMetaId: snapshot?.programMeta?.id || null,
      program: Array.isArray(snapshot?.program) ? snapshot.program : [],
      unit: snapshot?.settings?.unit || "kg", rirMode: snapshot?.settings?.rirMode || "numeric",
    };
    if (hasOwn(snapshot?.programMeta, "blockId")) value.programMetaBlockId = snapshot?.programMeta.blockId;
    return JSON.stringify(canonicalize(value));
  }

  /** @param {unknown} raw @param {string} reason */
  function retainDraftRecovery(raw, reason) {
    lastDraftRecovery = { raw, reason };
    lsSet(DRAFT_RECOVERY, JSON.stringify({ version: 1, reason, raw }));
    for (const listener of recoveryListeners) {
      try { listener({ raw, reason }); } catch (error) { storageHealth.lastError = error; }
    }
  }

  /** @param {DurableSnapshot} head */
  function adoptHead(head) {
    const liveBase = cloneSnapshot(persistHead || head);
    persistHead = cloneSnapshot(head);
    hostCallback("applyAcceptedSnapshot")(liveBase, head);
  }

  /** @param {WriteResult | null} [result] */
  function notifyHealthListeners(result = null) {
    const payload = result || Object.assign({}, storageHealth);
    for (const listener of healthListeners) {
      try { listener(payload); } catch (error) { storageHealth.lastError = error; }
    }
  }

  // --- DraftV2 Checkpoint Protocol & DraftStore ---

  /** @param {ParsedV2Draft} draft @param {string} raw @param {string} [operationId] @returns {CommittedV2Checkpoint} */
  function v2CheckpointRecord(draft, raw, operationId = draft.writer.operationId) {
    return {
      version: 1, kind: "committed", draftId: draft.draftId, revision: draft.revision,
      operationId, programFingerprint: draft.program.programFingerprint, raw,
    };
  }

  /** @param {unknown} rec @returns {boolean} */
  function isValidV2CheckpointPayload(rec) {
    if (!isPlainStateObject(rec) || typeof rec.raw !== "string") return false;
    const parsed = workoutDraft()?.parse(rec.raw);
    return typeof rec.draftId === "string" && Number.isSafeInteger(rec.revision) &&
      typeof rec.operationId === "string" && typeof rec.programFingerprint === "string" &&
      parsed?.kind === "valid" && parsed.draft.draftId === rec.draftId && parsed.draft.revision === rec.revision;
  }

  /** @param {string | null} currentRaw @param {string | null} nextRaw @param {string} operationId @param {{ previous?: CommittedV2Checkpoint | null }} [opts] @returns {PreparedCheckpointEffect} */
  function prepareV2CheckpointEffect(currentRaw, nextRaw, operationId, { previous: previousOverride } = {}) {
    const parser = workoutDraft(), current = parser?.parse(currentRaw) || null, next = parser?.parse(nextRaw) || null;
    const checkpoint = DraftStore.readV2Checkpoint();
    if (checkpoint.status === "invalid" || checkpoint.status === "read-failed") return { ok: false, reason: "checkpoint-unreadable" };
    if (nextRaw === currentRaw) return { ok: true, kind: "none" };
    if (current?.kind === "valid" && nextRaw === null) {
      /** @type {PendingRemovalV2Checkpoint} */
      const pending = { ...v2CheckpointRecord(current.draft, /** @type {string} */ (currentRaw), operationId), kind: "pending-removal", baseRaw: /** @type {string} */ (currentRaw) };
      return DraftStore.writeV2Checkpoint(pending) ? { ok: true, kind: "pending-removal", value: pending } : { ok: false, reason: "checkpoint-write" };
    }
    if (next?.kind !== "valid") return current?.kind === "valid" ? { ok: false, reason: "v2-replacement-invalid" } : { ok: true, kind: "none" };
    const previous = previousOverride !== undefined ? previousOverride : (current?.kind === "valid" ? v2CheckpointRecord(current.draft, /** @type {string} */ (currentRaw)) : null);
    /** @type {PendingV2Checkpoint} */
    const pending = { ...v2CheckpointRecord(next.draft, /** @type {string} */ (nextRaw), operationId), kind: "pending", baseRaw: currentRaw, previous };
    return DraftStore.writeV2Checkpoint(pending) ? { ok: true, kind: "pending", value: pending } : { ok: false, reason: "checkpoint-write" };
  }

  /** @param {PreparedCheckpointEffect} prepared @param {string | null} nextRaw @returns {boolean} */
  function commitV2CheckpointEffect(prepared, nextRaw) {
    if (!prepared.ok) return false;
    switch (prepared.kind) {
      case "none": return true;
      case "pending-removal": {
        if (nextRaw !== null) return false;
        const removed = workoutDraft()?.parse(prepared.value.raw);
        return removed?.kind === "valid" && DraftStore.writeV2Checkpoint(DraftStore.v2Tombstone(removed.draft, prepared.value.operationId));
      }
      case "pending": {
        const next = workoutDraft()?.parse(nextRaw);
        return next?.kind === "valid" && DraftStore.writeV2Checkpoint(v2CheckpointRecord(next.draft, /** @type {string} */ (nextRaw), prepared.value.operationId));
      }
      default: return assertNever(prepared);
    }
  }

  /** @param {{ status: string, raw: string | null }} read @param {string | null} checkpointRaw @param {(current: { status: "ok", raw: string | null }) => Record<string, unknown>} op */
  async function underCheckpointLock(read, checkpointRaw, op) {
    const locks = globalThis.navigator?.locks;
    if (!locks?.request) return { status: "lock-unavailable", raw: read.raw };
    return locks.request(STORAGE_LOCK, () => withDraftWriteLock(async () => {
      const current = DraftStore.readCanonicalStatus(), currentCp = DraftStore.readV2Checkpoint();
      if (current.status !== "ok") return current;
      if (current.raw !== read.raw || currentCp.raw !== checkpointRaw) return { status: "stale-recovery", raw: current.raw };
      return op(current);
    }));
  }

  /** @param {{ status: string, raw: string | null }} read @param {string} label */
  async function reconcileV2Checkpoint(read,label){
    const checkpoint = DraftStore.readV2Checkpoint();
    if (checkpoint.status === "invalid" || checkpoint.status === "read-failed") {
      if (read.raw != null) retainDraftRecovery(read.raw, "v2-checkpoint-unreadable");
      return { status: "checkpoint-unreadable", raw: read.raw };
    }
    const parser = workoutDraft(), canonical = parser?.parse(read.raw);
    if (checkpoint.status === "absent") {
      if (canonical?.kind === "valid") { retainDraftRecovery(read.raw, "v2-checkpoint-missing"); return { status: "checkpoint-missing", raw: read.raw }; }
      return read;
    }
    const value = checkpoint.value;
    /** @param {string} reason @param {{ draftId: string, revision: number, program: { programFingerprint: string } }} draft */
    const clearProtected = (reason, draft) => {
      if (read.raw != null) retainDraftRecovery(read.raw, reason);
      return underCheckpointLock(read, checkpoint.raw, (current) => {
        const ok = DraftStore.writeV2Checkpoint(DraftStore.v2Tombstone(draft, `remove-${pendingJournalUuid()}`)) && DraftStore.publishCanonical(null);
        return ok ? { status: "ok", raw: null } : { status: "recovery-write-failed", raw: current.raw };
      });
    };
    if (value.kind === "tombstone") {
      return read.raw == null ? read : clearProtected("canonical-after-v2-removal", {
        draftId: value.draftId, revision: value.revision, program: { programFingerprint: value.programFingerprint },
      });
    }
    if ((currentStateSnapshot()?.log || []).some((/** @type {any} */ row) => row?.session === value.draftId)) {
      const saved = parser?.parse(value.raw);
      return saved?.kind === "valid" ? clearProtected("canonical-after-saved-v2", saved.draft) : { status: "checkpoint-unreadable", raw: read.raw };
    }
    return reconcileActiveV2Checkpoint(read, checkpoint.raw, value, label, parser);
  }

  /** @param {{ status: string, raw: string | null }} read @param {string} cpRaw @param {CommittedV2Checkpoint | PendingV2Checkpoint | PendingRemovalV2Checkpoint} value @param {string} label @param {WorkoutDraftApi | null} parser */
  async function reconcileActiveV2Checkpoint(read, cpRaw, value, label, parser) {
    if (value.kind === "pending-removal" && (read.raw === value.raw || read.raw == null)) {
      const parsed = parser?.parse(value.raw);
      if (parsed?.kind !== "valid") return { status: "checkpoint-unreadable", raw: read.raw };
      const target = read.raw === value.raw ? v2CheckpointRecord(parsed.draft, value.raw, value.operationId) : DraftStore.v2Tombstone(parsed.draft, value.operationId);
      const failStatus = read.raw === value.raw ? "checkpoint-rollback-failed" : "checkpoint-commit-failed";
      return underCheckpointLock(read, cpRaw, () => DraftStore.writeV2Checkpoint(target) ? read : { status: failStatus, raw: read.raw });
    }
    const protectedVal = value.kind === "pending" ? value.previous : value;
    const protectedParsed = protectedVal ? parser?.parse(protectedVal.raw) : null;
    if (protectedVal && protectedParsed?.kind !== "valid") return { status: "checkpoint-unreadable", raw: read.raw };

    if (value.kind === "pending" && read.raw === value.raw) {
      const parsed = parser?.parse(value.raw);
      if (parsed?.kind !== "valid") return { status: "checkpoint-unreadable", raw: read.raw };
      return underCheckpointLock(read, cpRaw, () =>
        DraftStore.writeV2Checkpoint(v2CheckpointRecord(parsed.draft, value.raw, value.operationId)) ? read : { status: "checkpoint-commit-failed", raw: read.raw });
    }
    if (value.kind === "pending" && read.raw === value.baseRaw) {
      const prev = value.previous;
      if (prev && read.raw === prev.raw) {
        return underCheckpointLock(read, cpRaw, () => DraftStore.writeV2Checkpoint({ ...prev, kind: "committed" }) ? read : { status: "checkpoint-rollback-failed", raw: read.raw });
      }
      if (!prev) {
        return underCheckpointLock(read, cpRaw, (current) => {
          const prep = prepareV2CheckpointEffect(current.raw, value.raw, value.operationId, { previous: null });
          return (prep.ok && DraftStore.publishCanonical(value.raw) && commitV2CheckpointEffect(prep, value.raw))
            ? { status: "ok", raw: value.raw } : { status: "recovery-write-failed", raw: current.raw };
        });
      }
    }
    if (!protectedVal || protectedParsed?.kind !== "valid" || !parser) {
      retainDraftRecovery(read.raw, "orphaned-v2-pending");
      return { status: "checkpoint-conflict", raw: read.raw };
    }
    const protectedDraft = parser.parse(protectedVal.raw, hostCallback("workoutParseContext")(protectedParsed.draft.program.dayLabel || label));
    if (protectedDraft.kind !== "valid") {
      retainDraftRecovery(read.raw, protectedDraft.kind === "stale" ? `stale-${protectedDraft.reason}` : (protectedDraft.kind === "invalid" ? protectedDraft.code : protectedDraft.kind));
      return { status: protectedDraft.kind, error: protectedDraft, raw: read.raw };
    }
    if (read.raw !== protectedVal.raw) retainDraftRecovery(read.raw, "superseded-v2-canonical");
    const committedPrev = v2CheckpointRecord(protectedParsed.draft, protectedVal.raw, protectedVal.operationId);
    return underCheckpointLock(read, cpRaw, (current) => {
      const prep = prepareV2CheckpointEffect(current.raw, protectedVal.raw, `recover-${pendingJournalUuid()}`, { previous: committedPrev });
      return (prep.ok && DraftStore.publishCanonical(protectedVal.raw) && commitV2CheckpointEffect(prep, protectedVal.raw))
        ? { status: "ok", raw: protectedVal.raw } : { status: "recovery-write-failed", raw: current.raw };
    });
  }

  /** The draft an effect leaves until its transaction settles; null when it changes nothing. @param {DraftEffect | null} effect @returns {{ raw: string | null } | null} */
  function provisionalDraft(effect) {
    const raw = effect?.kind === "clear-draft" ? null : (effect?.replacementRaw ?? null);
    return effect && effect.expectedRaw !== raw ? { raw } : null;
  }

  /** @param {{ expectedRaw?: string | null, expectedDraftId?: string, expectedRevision?: number, nextRaw: string, operationId: string }} args @param {ParsedV2Draft} candidateDraft @param {{ id: string }} target */
  function stageV2Write({ expectedRaw, expectedDraftId, expectedRevision, nextRaw, operationId }, candidateDraft, target) {
    if (isMutationFrozen()) return FROZEN_RESULT;
    const currentRaw = DraftStore.readRaw(), current = workoutDraft()?.parse(currentRaw);
    const staleExpected = expectedRaw !== undefined
      ? currentRaw !== expectedRaw
      : (current?.kind !== "valid" || current.draft.draftId !== expectedDraftId || current.draft.revision !== expectedRevision);
    if (DraftStore.provisionalEffect(currentRaw) || staleExpected) {
      return { status: "stale", raw: currentRaw, draft: current?.kind === "valid" ? current.draft : undefined };
    }
    if (current?.kind === "valid") {
      const guard = verifyStagedV2Checkpoint(currentRaw, current.draft, nextRaw, operationId);
      if (guard) return guard;
    }
    if (!DraftStore.stage(target, nextRaw)) return { status: "stage-failed" };
    const acceptedRaw = DraftStore.readRaw();
    if (acceptedRaw !== nextRaw) {
      const accepted = workoutDraft()?.parse(acceptedRaw);
      return { status: "stale", raw: acceptedRaw, draft: accepted?.kind === "valid" ? accepted.draft : undefined };
    }
    return { status: "applied", raw: nextRaw, draft: candidateDraft, staged: true };
  }

  /** @param {string | null} currentRaw @param {ParsedV2Draft} currentDraft @param {string} nextRaw @param {string} operationId */
  function verifyStagedV2Checkpoint(currentRaw, currentDraft, nextRaw, operationId) {
    const checkpoint = DraftStore.readV2Checkpoint();
    const context = draftContextFingerprint(currentStateSnapshot());
    const staged = DraftStore.pending().entries.filter((e) => e.value.programFingerprint === context).at(-1)?.value.raw === currentRaw;
    if (checkpoint.status === "absent") {
      const canonical = DraftStore.readCanonicalStatus();
      return (!staged || canonical.status !== "ok" || canonical.raw !== null) ? { status: "checkpoint-missing", raw: currentRaw } : null;
    }
    if (checkpoint.status !== "valid") return { status: "checkpoint-unreadable", raw: currentRaw };
    const value = checkpoint.value;
    switch (value.kind) {
      case "committed": {
        const auth = workoutDraft()?.parse(value.raw);
        if (value.raw === currentRaw || (staged && auth?.kind === "valid" && auth.draft.draftId === currentDraft.draftId && auth.draft.revision < currentDraft.revision)) return null;
        if (auth?.kind === "valid" && (auth.draft.draftId !== currentDraft.draftId || auth.draft.revision > currentDraft.revision)) {
          return { status: "stale", raw: value.raw, draft: auth.draft };
        }
        return { status: "checkpoint-conflict", raw: value.raw, draft: auth?.kind === "valid" ? auth.draft : undefined };
      }
      case "pending":
        if (value.operationId !== operationId) return { status: "checkpoint-conflict", raw: currentRaw };
        if (value.raw !== nextRaw) return { status: "operation-conflict", raw: currentRaw };
        return (currentRaw === value.baseRaw || currentRaw === value.raw) ? null : { status: "checkpoint-conflict", raw: currentRaw };
      case "tombstone": return staged ? null : { status: "checkpoint-conflict", raw: currentRaw };
      case "pending-removal": return { status: "checkpoint-conflict", raw: currentRaw };
      default: return assertNever(value);
    }
  }

  /** @param {{ expectedRaw?: string | null, expectedDraftId?: string, expectedRevision?: number, nextRaw: string, operationId: string }} args @param {ParsedV2Draft} candidateDraft */
  function commitCanonicalV2Write(args, candidateDraft) {
    const { expectedRaw, expectedDraftId, expectedRevision, nextRaw, operationId } = args;
    if (isMutationFrozen()) return FROZEN_RESULT;
    const queuedTarget = DraftStore.writeTarget();
    if (queuedTarget) return stageV2Write(args, candidateDraft, queuedTarget);
    const read = DraftStore.readCanonicalStatus();
    if (read.status !== "ok") return read;
    const liveParsed = workoutDraft()?.parse(read.raw);
    if (expectedRaw !== undefined) {
      if (read.raw !== expectedRaw) return { status: "stale", raw: read.raw };
    } else {
      if (liveParsed?.kind !== "valid") return { status: liveParsed?.kind === "absent" ? "missing" : "invalid-live", raw: read.raw };
      if (liveParsed.draft.writer.operationId !== operationId &&
        (liveParsed.draft.draftId !== expectedDraftId || liveParsed.draft.revision !== expectedRevision)) {
        return { status: "stale", raw: read.raw, draft: liveParsed.draft };
      }
    }
    const prior = DraftStore.readV2Checkpoint();
    if (prior.status !== "valid" && prior.status !== "absent") return { status: "checkpoint-unreadable" };
    if (prior.status === "valid" && prior.value.kind === "pending" && prior.value.operationId === operationId) {
      return replayPendingV2Operation(prior.value, read.raw, nextRaw, candidateDraft, operationId);
    }
    if (liveParsed?.kind === "valid") {
      if (prior.status !== "valid" || prior.value.kind !== "committed" || prior.value.raw !== read.raw) {
        return { status: prior.status === "absent" ? "checkpoint-missing" : "checkpoint-conflict", raw: read.raw };
      }
      if (liveParsed.draft.writer.operationId === operationId) {
        return nextRaw === read.raw
          ? { status: "applied", raw: read.raw, draft: liveParsed.draft, idempotent: true }
          : { status: "operation-conflict", raw: read.raw };
      }
    } else if ((liveParsed?.kind === "legacy" && prior.status !== "absent") ||
      (liveParsed?.kind === "absent" && prior.status === "valid" && prior.value.kind !== "tombstone")) {
      return { status: "checkpoint-conflict", raw: read.raw };
    }
    return writeCanonicalV2WithCheckpoint(read.raw, liveParsed?.kind === "valid" ? liveParsed.draft : null, nextRaw, candidateDraft, operationId);
  }

  /** @param {PendingV2Checkpoint} pending @param {string | null} currentRaw @param {string} nextRaw @param {ParsedV2Draft} nextDraft @param {string} operationId */
  function replayPendingV2Operation(pending, currentRaw, nextRaw, nextDraft, operationId) {
    if (pending.raw !== nextRaw) return { status: "operation-conflict", raw: currentRaw };
    if (currentRaw === pending.raw) {
      return DraftStore.writeV2Checkpoint(v2CheckpointRecord(nextDraft, nextRaw, operationId))
        ? { status: "applied", raw: currentRaw, draft: nextDraft, idempotent: true }
        : { status: "checkpoint-commit-failed", raw: currentRaw, draft: nextDraft };
    }
    if (currentRaw !== pending.baseRaw) return { status: "checkpoint-conflict", raw: currentRaw };
    if (!DraftStore.publishCanonical(nextRaw)) return { status: "write-failed" };
    const verify = DraftStore.readCanonicalStatus();
    if (verify.status !== "ok") return verify;
    if (verify.raw !== nextRaw) return { status: "readback-mismatch", raw: verify.raw };
    return DraftStore.writeV2Checkpoint(v2CheckpointRecord(nextDraft, nextRaw, operationId))
      ? { status: "applied", raw: verify.raw, draft: nextDraft, idempotent: true }
      : { status: "checkpoint-commit-failed", raw: verify.raw, draft: nextDraft };
  }

  /** @param {string | null} baseRaw @param {ParsedV2Draft | null} liveDraft @param {string} nextRaw @param {ParsedV2Draft} nextDraft @param {string} operationId */
  function writeCanonicalV2WithCheckpoint(baseRaw, liveDraft, nextRaw, nextDraft, operationId) {
    const previous = liveDraft && baseRaw !== null ? v2CheckpointRecord(liveDraft, baseRaw) : null;
    /** @type {PendingV2Checkpoint} */
    const checkpoint = { ...v2CheckpointRecord(nextDraft, nextRaw, operationId), kind: "pending", baseRaw, previous };
    if (!DraftStore.writeV2Checkpoint(checkpoint)) return { status: "checkpoint-failed" };
    if (checkDraftFault("before-canonical-write")) return { status: "fault-before-canonical" };
    if (!DraftStore.publishCanonical(nextRaw)) return { status: "write-failed" };
    const verify = DraftStore.readCanonicalStatus();
    if (verify.status !== "ok") return verify;
    if (verify.raw !== nextRaw) return { status: "readback-mismatch", raw: verify.raw };
    const parsed = workoutDraft()?.parse(verify.raw);
    if (parsed?.kind !== "valid") return { status: "invalid-readback", raw: verify.raw };
    if (checkDraftFault("after-canonical-write")) return { status: "fault-after-canonical", raw: verify.raw, draft: parsed.draft };
    return DraftStore.writeV2Checkpoint(v2CheckpointRecord(parsed.draft, verify.raw, operationId))
      ? { status: "applied", raw: verify.raw, draft: parsed.draft }
      : { status: "checkpoint-commit-failed", raw: verify.raw, draft: parsed.draft };
  }

  /** @param {(read: { status: "ok", raw: string | null }) => Record<string, unknown>} execute */
  async function removeCanonicalLocked(execute) {
    if (isMutationFrozen()) return FROZEN_RESULT;
    const locks = globalThis.navigator?.locks;
    if (!locks?.request) return { status: "lock-unavailable" };
    return locks.request(STORAGE_LOCK, async () => {
      if (isMutationFrozen()) return FROZEN_RESULT;
      if (DraftStore.writeTarget()) return { status: "transaction-active" };
      const read = DraftStore.readCanonicalStatus();
      return read.status === "ok" ? execute(read) : read;
    });
  }

  const DraftStore={
    readCanonicalRaw() { const r = lsGet(DRAFT); return r.ok ? r.raw : null; },
    /** @returns {{ status: "ok", raw: string | null } | { status: "read-failed", error: unknown }} */
    readCanonicalStatus() { const r = lsGet(DRAFT); return r.ok ? { status: "ok", raw: r.raw } : { status: "read-failed", error: r.error }; },
    /** @returns {V2CheckpointRead} */
    readV2Checkpoint() {
      const r = lsGet(DRAFT_V2_CHECKPOINT);
      if (!r.ok) return { status: "read-failed", raw: null, error: r.error };
      if (r.raw == null) return { status: "absent", raw: null };
      const p = parseJson(r.raw);
      if (!p.ok) return { status: "read-failed", raw: null, error: p.error };
      const v = p.value;
      const validHeader = isPlainStateObject(v) && v.version === 1 &&
        ["pending", "pending-removal", "committed", "tombstone"].includes(v.kind) &&
        nonEmptyStr(v.draftId, 240) && Number.isSafeInteger(v.revision) && v.revision >= 0 &&
        nonEmptyStr(v.operationId, 240) && nonEmptyStr(v.programFingerprint, 2000) &&
        (v.kind === "tombstone" || (typeof v.raw === "string" && v.raw.length <= PENDING_EFFECT_MAX_RAW));
      if (!validHeader || (v.kind !== "tombstone" && !isValidV2CheckpointPayload(v))) return { status: "invalid", raw: r.raw };
      if (v.kind === "pending" && (!(v.baseRaw === null || (typeof v.baseRaw === "string" && v.baseRaw.length <= PENDING_EFFECT_MAX_RAW)) ||
        (v.previous != null && !isValidV2CheckpointPayload(v.previous)))) return { status: "invalid", raw: r.raw };
      if (v.kind === "pending-removal" && v.baseRaw !== v.raw) return { status: "invalid", raw: r.raw };
      return { status: "valid", raw: r.raw, value: /** @type {V2CheckpointRecord} */ (v) };
    },
    /** @param {V2CheckpointRecord} value */
    writeV2Checkpoint(value) { return !isMutationFrozen() && lsSet(DRAFT_V2_CHECKPOINT, JSON.stringify(value)).ok; },
    /** @param {{ draftId: string, revision: number, program: { programFingerprint: string } }} draft @param {string} operationId @returns {TombstoneV2Checkpoint} */
    v2Tombstone(draft, operationId) {
      return { version: 1, kind: "tombstone", draftId: draft.draftId, revision: draft.revision, operationId, programFingerprint: draft.program.programFingerprint };
    },
    /** @param {{ expectedRaw?: string | null, expectedDraftId?: string, expectedRevision?: number, nextRaw: string, operationId: string }} args */
    async compareAndSwapV2(args) {
      if (isMutationFrozen()) return FROZEN_RESULT;
      const locks = globalThis.navigator?.locks;
      if (!locks?.request) return { status: "lock-unavailable" };
      if (typeof args.nextRaw !== "string" || args.nextRaw.length > PENDING_EFFECT_MAX_RAW) return { status: "invalid-next" };
      const candidate = workoutDraft()?.parse(args.nextRaw);
      if (candidate?.kind !== "valid") return { status: "invalid-next" };
      if (this.writeTarget()) {
        const staged = await withDraftWriteLock(() => {
          const target = this.writeTarget();
          return target ? stageV2Write(args, candidate.draft, target) : null;
        });
        if (staged) return staged;
      }
      return locks.request(STORAGE_LOCK, () => withDraftWriteLock(() => commitCanonicalV2Write(args, candidate.draft)));
    },
    /** @param {{ expectedDraftId: string, expectedRevision: number, operationId: string }} args */
    removeV2({ expectedDraftId, expectedRevision, operationId }) {
      return removeCanonicalLocked((read) => {
        const live = workoutDraft()?.parse(read.raw);
        if (live?.kind !== "valid") return { status: live?.kind === "absent" ? "missing" : "invalid-live", raw: read.raw };
        if (live.draft.draftId !== expectedDraftId || live.draft.revision !== expectedRevision) return { status: "stale", raw: read.raw, draft: live.draft };
        const cp = this.readV2Checkpoint();
        if (cp.status !== "valid" || cp.value.kind !== "committed" || cp.value.raw !== read.raw) {
          return { status: cp.status === "absent" ? "checkpoint-missing" : "checkpoint-conflict", raw: read.raw };
        }
        const prepared = prepareV2CheckpointEffect(read.raw, null, operationId);
        if (!prepared.ok) return { status: prepared.reason };
        if (checkDraftFault("before-canonical-remove")) return { status: "fault-before-canonical" };
        if (!this.publishCanonical(null)) return { status: "write-failed" };
        const verify = this.readCanonicalStatus();
        if (verify.status !== "ok") return verify;
        if (verify.raw !== null) return { status: "readback-mismatch", raw: verify.raw };
        if (checkDraftFault("after-canonical-remove")) return { status: "fault-after-canonical" };
        return commitV2CheckpointEffect(prepared, null) ? { status: "applied", raw: null, draft: live.draft } : { status: "checkpoint-commit-failed" };
      });
    },
    /** @param {{ expectedRaw: string | null }} args */
    removeLegacy({ expectedRaw }) {
      return removeCanonicalLocked((read) => {
        if (read.raw !== expectedRaw) return { status: "stale", raw: read.raw };
        if (workoutDraft()?.parse(read.raw)?.kind === "valid") return { status: "invalid-live", raw: read.raw };
        const cp = this.readV2Checkpoint();
        if (cp.status !== "absent") return { status: cp.status === "valid" ? "checkpoint-conflict" : "checkpoint-unreadable", raw: read.raw };
        if (checkDraftFault("before-canonical-remove")) return { status: "fault-before-canonical" };
        if (!this.publishCanonical(null)) return { status: "write-failed" };
        const verify = this.readCanonicalStatus();
        if (verify.status !== "ok") return verify;
        return verify.raw === null ? { status: "applied", raw: null } : { status: "readback-mismatch", raw: verify.raw };
      });
    },
    /** @param {string | null} raw */
    publishCanonical(raw) {
      if (isMutationFrozen() || (raw !== null && typeof raw !== "string")) return false;
      return raw === null ? lsDel(DRAFT) : lsSet(DRAFT, raw).ok;
    },
    /** @param {string | null} [transactionId] */
    sidecarKeys(transactionId = null) {
      const prefix = transactionId == null ? DRAFT_PENDING_PREFIX : `${DRAFT_PENDING_PREFIX}${transactionId}:`;
      return lsKeys((key) => key.startsWith(prefix)).sort();
    },
    /** @param {string} key @param {string} raw @returns {DraftSidecarEntry | null} */
    decodeSidecar(key, raw) {
      const p = parseJson(raw);
      if (!p.ok || !isPlainStateObject(p.value)) return null;
      const v = p.value;
      const ok = v.version === 1 && nonEmptyStr(v.transactionId) && nonEmptyStr(v.writer) &&
        key === `${DRAFT_PENDING_PREFIX}${v.transactionId}:${v.writer}` &&
        (v.raw === null || (typeof v.raw === "string" && v.raw.length <= PENDING_EFFECT_MAX_RAW)) &&
        typeof v.programFingerprint === "string" && isValidOrder(v.order);
      return ok ? /** @type {DraftSidecarEntry} */ ({ key, raw, value: v }) : null;
    },
    /** @param {string | null} [transactionId] @returns {{ entries: DraftSidecarEntry[], invalid: RawStorageEntry[] }} */
    pending(transactionId = null) {
      /** @type {DraftSidecarEntry[]} */
      const entries = [];
      /** @type {RawStorageEntry[]} */
      const invalid = [];
      for (const key of this.sidecarKeys(transactionId)) {
        const read = lsGet(key);
        if (!read.ok || read.raw == null) continue;
        const entry = this.decodeSidecar(key, read.raw);
        if (!entry) invalid.push({ key, raw: read.raw });
        else if (transactionId == null || entry.value.transactionId === transactionId) entries.push(entry);
      }
      entries.sort((a, b) => a.value.order.at - b.value.order.at || a.value.order.writer.localeCompare(b.value.order.writer) ||
        a.value.order.seq - b.value.order.seq || a.key.localeCompare(b.key));
      return { entries, invalid };
    },
    /** @param {string | null} [transactionId] @param {string | null} [contextFingerprint] */
    related(transactionId = null, contextFingerprint = null) {
      const p = this.pending();
      return {
        entries: p.entries.filter((e) => (transactionId != null && e.value.transactionId === transactionId) ||
          (contextFingerprint != null && e.value.programFingerprint === contextFingerprint)),
        invalid: transactionId == null ? [] : p.invalid.filter((e) => e.key.startsWith(`${DRAFT_PENDING_PREFIX}${transactionId}:`)),
      };
    },
    closingIds() { return lsKeys((k) => k.startsWith(DRAFT_CLOSE_PREFIX) && k.length > DRAFT_CLOSE_PREFIX.length).map((k) => k.slice(DRAFT_CLOSE_PREFIX.length)).sort(); },
    /** @param {string} id */
    isClosing(id) { const r = lsGet(DRAFT_CLOSE_PREFIX + id); return r.ok && r.raw != null; },
    /** `provisional` names the draft a transaction without a journal leaves behind: no other record of its effect lasts until the close.
     *  @param {string | null} id @param {{ raw: string | null } | null} [provisional] @returns {{ ok: boolean, quota?: boolean }} */
    beginClose(id, provisional = null) {
      if (isMutationFrozen() || !nonEmptyStr(id)) return { ok: false };
      return lsSet(DRAFT_CLOSE_PREFIX + id, JSON.stringify({ version: 1, transactionId: id, writer: pendingJournalWriterId, ...(provisional ? { provisional } : null) }));
    },
    /** @param {string} id */
    transactionOwned(id) {
      if (this.isClosing(id)) return true;
      const local = readLocalStatus();
      if (local.status === "valid" && stateSchema().pendingDraftTransaction(local.parsed)?.id === id) return true;
      return readPendingJournal().entries.some((r) => r.journal.id === id);
    },
    /** @param {string | null} raw */
    provisionalEffect(raw) {
      const local = readLocalStatus(), journals = readPendingJournal().entries;
      const txn = local.status === "valid" ? stateSchema().pendingDraftTransaction(local.parsed) : null;
      return this.closingIds().some((id) => {
        const eff = txn?.id === id ? txn.effect : journals.find((r) => r.journal.id === id)?.journal.effect;
        if (eff) return provisionalDraft(eff)?.raw === raw;
        const read = lsGet(DRAFT_CLOSE_PREFIX + id), marker = read.ok && read.raw ? parseJson(read.raw) : null;
        const provisional = marker?.ok && isPlainStateObject(marker.value) ? marker.value.provisional : null;
        return isPlainStateObject(provisional) && provisional.raw === raw;
      });
    },
    /** @returns {{ id: string } | null} */
    writeTarget() {
      const closing = this.closingIds()[0];
      if (closing) return { id: closing };
      if (!lsKeys((k) => k === PENDING || k.startsWith(PENDING_PREFIX)).length) return null;
      const local = readLocalStatus();
      const txn = local.status === "valid" ? stateSchema().pendingDraftTransaction(local.parsed) : null;
      if (txn) return { id: txn.id };
      const next = readPendingJournal().entries[0];
      return next ? { id: next.journal.id } : null;
    },
    /** @param {string} transactionId @param {string | null} raw @returns {DraftSidecarEntry | false} */
    writeSidecar(transactionId, raw) {
      if (isMutationFrozen() || !nonEmptyStr(transactionId) ||
        !(raw === null || (typeof raw === "string" && raw.length <= PENDING_EFFECT_MAX_RAW))) return false;
      const order = pendingJournalOrder();
      const latestAt = this.pending().entries.reduce((m, e) => Math.max(m, e.value.order.at), 0);
      if (latestAt >= order.at) {
        if (latestAt >= Number.MAX_SAFE_INTEGER) return false;
        order.at = latestAt + 1;
        pendingJournalClock = Math.max(pendingJournalClock, order.at);
      }
      const key = `${DRAFT_PENDING_PREFIX}${transactionId}:${pendingJournalWriterId}`;
      const encoded = JSON.stringify({
        version: 1, transactionId, writer: pendingJournalWriterId, order,
        programFingerprint: draftContextFingerprint(currentStateSnapshot()), raw,
      });
      return lsSet(key, encoded).ok ? (this.decodeSidecar(key, encoded) || false) : false;
    },
    /** @param {{ id: string }} target @param {string | null} raw */
    stage(target, raw) {
      if (isMutationFrozen() || !target || typeof target.id !== "string" || !this.writeSidecar(target.id, raw)) return false;
      return this.transactionOwned(target.id) ? true : this.promoteUnlocked(target.id).settled;
    },
    readRaw() {
      const ctx = draftContextFingerprint(currentStateSnapshot());
      const queued = this.pending().entries.filter((e) => e.value.programFingerprint === ctx).at(-1);
      return queued ? queued.value.raw : this.readCanonicalRaw();
    },
    /** @param {string | null} raw */
    publish(raw) {
      if (isMutationFrozen() || !(raw === null || (typeof raw === "string" && raw.length <= PENDING_EFFECT_MAX_RAW))) return false;
      const staged = this.writeSidecar(DRAFT_WRITE_TRANSACTION, raw);
      if (!staged) return false;
      const stable = () => {
        if (this.writeTarget()) return false;
        const local = readLocalStatus();
        return local.status === "valid" && !stateSchema().pendingDraftTransaction(local.parsed) &&
          draftContextFingerprint(local.parsed) === staged.value.programFingerprint;
      };
      if (!stable()) return true;
      if (!this.publishCanonical(raw)) return false;
      if (stable()) this.clearSidecar(staged);
      return true;
    },
    /** @param {string} raw */
    write(raw) { return typeof raw === "string" && this.publish(raw); },
    remove() { return this.publish(null); },
    /** @param {RawStorageEntry} entry */
    clearSidecar(entry) { return !isMutationFrozen() && lsDelIfEqual(entry.key, entry.raw); },
    /** @param {string | null} id @param {string | null} [ctx] */
    promote(id, ctx = null) { return withDraftWriteLock(() => this.promoteUnlocked(id, ctx)); },
    /** @param {string | null} id @param {string | null} [ctx] @param {boolean} [retainWrites] @returns {DraftCloseResult} */
    promoteUnlocked(id, ctx = null, retainWrites = false) {
      if (isMutationFrozen()) return { settled: false, hadWrites: false, transferFrozen: true, code: "install-transfer-frozen" };
      const pending = this.related(id, ctx);
      if (!pending.entries.length && !pending.invalid.length) return { settled: true, hadWrites: false, raw: undefined };
      const latest = pending.entries.at(-1);
      let promotedRaw = latest?.value.raw;
      if (latest) {
        const canonical = this.readCanonicalStatus(), cp = this.readV2Checkpoint();
        const current = canonical.status === "ok" ? workoutDraft()?.parse(canonical.raw) : null;
        const incoming = workoutDraft()?.parse(latest.value.raw);
        const acked = canonical.status === "ok" && current?.kind === "valid" &&
          cp.status === "valid" && cp.value.kind === "committed" && cp.value.raw === canonical.raw;
        const superseded = acked && incoming?.kind === "valid" &&
          (current.draft.draftId !== incoming.draft.draftId || current.draft.revision >= incoming.draft.revision);
        if (superseded && canonical.status === "ok") {
          if (canonical.raw !== latest.value.raw) retainDraftRecovery(latest.value.raw, "superseded-v2-sidecar");
          promotedRaw = canonical.raw;
        } else {
          if (!this.publishCanonical(latest.value.raw)) return { settled: false, hadWrites: true, raw: latest.value.raw };
          if (incoming?.kind === "valid" && latest.value.raw !== null &&
            !this.writeV2Checkpoint(v2CheckpointRecord(incoming.draft, latest.value.raw))) {
            return { settled: false, hadWrites: true, raw: latest.value.raw };
          }
        }
      }
      // A rejected close needs these sidecars as rollback evidence if compensation fails.
      if (retainWrites) return { settled: true, hadWrites: true, raw: promotedRaw };
      for (const entry of pending.entries) {
        if (!this.clearSidecar(entry)) return { settled: false, hadWrites: true, transferFrozen: true, code: "install-transfer-frozen" };
      }
      for (const invalid of pending.invalid) {
        if (isMutationFrozen()) return { settled: false, hadWrites: true, transferFrozen: true, code: "install-transfer-frozen" };
        lsDelIfEqual(invalid.key, invalid.raw);
      }
      const remaining = this.related(id, ctx);
      return { settled: !remaining.entries.length && !remaining.invalid.length, hadWrites: true, raw: promotedRaw };
    },
    /** @param {string} id @param {unknown} effect @param {string | null} [ctx] @returns {DraftCloseResult} */
    restoreEffect(id, effect, ctx = null) {
      if (isMutationFrozen()) return { settled: false, hadWrites: false, transferFrozen: true, code: "install-transfer-frozen" };
      const promoted = this.promoteUnlocked(id, ctx);
      if (!promoted.settled) return promoted;
      const outcome = stateSchema().normalizeDraftEffectOutcome(effect);
      if (outcome.status !== DRAFT_EFFECT_VALID || !outcome.effect) return promoted;
      const receipt = outcome.effect, appliedRaw = receipt.kind === "clear-draft" ? null : (receipt.replacementRaw ?? null);
      const current = this.readCanonicalStatus();
      if (current.status !== "ok") return { settled: false, hadWrites: false, raw: receipt.expectedRaw };
      const cp = this.readV2Checkpoint(), curDraft = workoutDraft()?.parse(current.raw), expDraft = workoutDraft()?.parse(receipt.expectedRaw);
      const ackedSuccessor = cp.status === "valid" && cp.value.kind === "committed" && cp.value.raw === current.raw &&
        curDraft?.kind === "valid" && (expDraft?.kind !== "valid" || curDraft.draft.draftId !== expDraft.draft.draftId || curDraft.draft.revision > expDraft.draft.revision);
      if (ackedSuccessor) return promoted;
      const writeAfterRemoval = cp.status === "valid" && cp.value.kind === "tombstone" && current.raw != null;
      if ((promoted.hadWrites || writeAfterRemoval) && current.raw !== receipt.expectedRaw) {
        if (current.raw != null) retainDraftRecovery(current.raw, "draft-write-during-rollback");
        const prep = prepareV2CheckpointEffect(current.raw, receipt.expectedRaw, `rollback-${id}`);
        const ok = prep.ok && this.publishCanonical(receipt.expectedRaw) && commitV2CheckpointEffect(prep, receipt.expectedRaw);
        return { settled: ok, hadWrites: true, raw: receipt.expectedRaw };
      }
      if (current.raw !== appliedRaw) {
        if (current.raw === receipt.expectedRaw && expDraft?.kind === "valid" && receipt.expectedRaw !== null &&
          !this.writeV2Checkpoint(v2CheckpointRecord(expDraft.draft, receipt.expectedRaw, `rollback-${id}`))) {
          return { settled: false, hadWrites: false, raw: receipt.expectedRaw };
        }
        return promoted;
      }
      const prep = prepareV2CheckpointEffect(appliedRaw, receipt.expectedRaw, `rollback-${id}`);
      const ok = prep.ok && this.publishCanonical(receipt.expectedRaw) && commitV2CheckpointEffect(prep, receipt.expectedRaw);
      return { settled: ok, hadWrites: false, raw: receipt.expectedRaw };
    },
    /** @param {string} id @param {string | null} [ctx] @returns {DraftCloseResult} */
    endClose(id, ctx = null) {
      if (isMutationFrozen()) return { settled: false, hadWrites: false, transferFrozen: true, code: "install-transfer-frozen" };
      return lsDel(DRAFT_CLOSE_PREFIX + id) ? this.promoteUnlocked(id, ctx) : { settled: false, hadWrites: false };
    },
    retainRecovery: retainDraftRecovery,
    getLastRecovery() { return lastDraftRecovery; },
    clearLastRecovery() { lastDraftRecovery = null; },
    readCurrentDraftId,
    hasDraftMismatch,
  };

  /** @param {string | null | undefined} raw @returns {string | null} */
  function parseDraftIdFromRaw(raw) {
    if (typeof raw !== "string" || !raw) return null;
    const parsed = workoutDraft()?.parse(raw);
    if (parsed?.kind === "valid") return parsed.draft.draftId;
    const decoded = parseJson(raw);
    if (decoded.ok && isPlainStateObject(decoded.value) && nonEmptyStr(decoded.value.draftId)) return decoded.value.draftId;
    return null;
  }

  /** @returns {string | null} */
  function readCurrentDraftId() {
    const contextFingerprint = draftContextFingerprint(currentStateSnapshot());
    const queued = DraftStore.pending().entries.filter((entry) => entry.value.programFingerprint === contextFingerprint).at(-1);
    if (queued) return parseDraftIdFromRaw(queued.value.raw);
    const checkpoint = DraftStore.readV2Checkpoint();
    if (checkpoint.status === "valid") {
      if (checkpoint.value.kind === "tombstone") return null;
      if (checkpoint.value.kind === "committed") return checkpoint.value.draftId;
    }
    return parseDraftIdFromRaw(DraftStore.readCanonicalRaw());
  }

  /** @param {unknown} expectedDraftId @returns {boolean} */
  function hasDraftMismatch(expectedDraftId) {
    const expected = nonEmptyStr(expectedDraftId) ? expectedDraftId : null;
    return readCurrentDraftId() !== expected;
  }

  /** @param {DurableSnapshot | null} snapshot */
  async function settleOrphanDraftArtifacts(snapshot) {
    return withDraftWriteLock(async () => {
      const activeId = stateSchema().pendingDraftTransaction(snapshot)?.id;
      const journalIds = new Set(readPendingJournal().entries.map((r) => r.journal.id));
      let settled = true;
      for (const id of new Set([...DraftStore.closingIds(), ...DraftStore.pending().entries.map((e) => e.value.transactionId)])) {
        if (id !== activeId && !journalIds.has(id) && DraftStore.endClose(id).settled !== true) settled = false;
      }
      return { settled };
    });
  }

  // --- Three-Way State Rebase ---

  const CHANGE_MISSING = Symbol("change-missing");
  const jsonClone = (/** @type {unknown} */ s) => (s == null ? s : JSON.parse(JSON.stringify(s)));
  const isChangeObj = (/** @type {unknown} */ v) => !!(v && typeof v === "object" && !Array.isArray(v));
  const changeEq = (/** @type {unknown} */ a, /** @type {unknown} */ b) =>
    (a === CHANGE_MISSING || b === CHANGE_MISSING) ? a === b : storageSnapshotsEqual(a, b);

  /** @param {unknown[]} list @param {string} rootKey */
  function changeGroups(list, rootKey) {
    /** @type {string[]} */
    const order = [];
    /** @type {Map<string, unknown[]>} */
    const map = new Map();
    (Array.isArray(list) ? list : []).forEach((value, idx) => {
      const rec = value && typeof value === "object" ? /** @type {Record<string, unknown>} */ (value) : null;
      const key = !rec ? `${rootKey}:value:${idx}:${JSON.stringify(canonicalize(value))}`
        : rootKey === "log" ? (rec.session ? `session:${String(rec.session)}` : `row:${idx}:${JSON.stringify(canonicalize(value))}`)
          : (rootKey === "program" || rootKey === "programHistory" || rootKey === "customExercises")
            ? (rec.id ? `id:${String(rec.id)}` : `row:${idx}:${JSON.stringify(canonicalize(value))}`) : null;
      if (key == null) return;
      if (!map.has(key)) { order.push(key); map.set(key, []); }
      /** @type {unknown[]} */ (map.get(key)).push(value);
    });
    return { order, map };
  }

  /** @param {unknown[]} base @param {unknown[]} proposal @param {unknown[]} target @param {string} rootKey @param {boolean} preferProposal */
  function mergeChangedArray(base, proposal, target, rootKey, preferProposal) {
    const b = changeGroups(base, rootKey), p = changeGroups(proposal, rootKey), tgt = changeGroups(target, rootKey);
    const order = [...tgt.order];
    /** @type {Map<string, unknown[]>} */
    const out = new Map([...tgt.map].map(([k, v]) => [k, jsonClone(v)]));
    const remove = (/** @type {string} */ k) => { out.delete(k); const i = order.indexOf(k); if (i >= 0) order.splice(i, 1); };
    const put = (/** @type {string} */ k, /** @type {unknown[]} */ v) => { out.set(k, v); if (!order.includes(k)) order.push(k); };
    for (const key of new Set([...b.order, ...p.order])) {
      const bv = b.map.has(key) ? b.map.get(key) : CHANGE_MISSING;
      const pv = p.map.has(key) ? p.map.get(key) : CHANGE_MISSING;
      const tv = tgt.map.has(key) ? tgt.map.get(key) : CHANGE_MISSING;
      if (changeEq(pv, bv)) continue;
      if (pv === CHANGE_MISSING) { if (tv !== CHANGE_MISSING && (changeEq(tv, bv) || preferProposal)) remove(key); continue; }
      if (tv === CHANGE_MISSING) { if (bv === CHANGE_MISSING || preferProposal) put(key, jsonClone(pv)); continue; }
      if (bv === CHANGE_MISSING) { if (preferProposal) put(key, jsonClone(pv)); continue; }
      const bArr = /** @type {unknown[]} */ (bv), pArr = /** @type {unknown[]} */ (pv), tArr = /** @type {unknown[]} */ (tv);
      if (rootKey === "program" && bArr.length === 1 && pArr.length === 1 && tArr.length === 1 &&
        isChangeObj(bArr[0]) && isChangeObj(pArr[0]) && isChangeObj(tArr[0])) {
        const merged = mergeStateValue(bArr[0], pArr[0], tArr[0], [rootKey, key], preferProposal);
        if (merged === CHANGE_MISSING) remove(key); else put(key, [merged]);
        continue;
      }
      if (changeEq(tv, bv) || preferProposal) out.set(key, jsonClone(pv));
    }
    return order.flatMap((k) => out.get(k) || []);
  }

  /** @param {unknown} base @param {unknown} proposal @param {unknown} target @param {string[]} path @param {boolean} preferProposal @returns {unknown} */
  function mergeStateValue(base, proposal, target, path, preferProposal) {
    if (changeEq(proposal, base)) return target === CHANGE_MISSING ? CHANGE_MISSING : jsonClone(target);
    if (changeEq(target, base)) return proposal === CHANGE_MISSING ? CHANGE_MISSING : jsonClone(proposal);
    const rootKey = path[0];
    if (path.length === 1 && (rootKey === "warmupObservations" || rootKey === "warmupPreferences")) {
      const toMap = (/** @type {unknown} */ v) => /** @type {Record<string, unknown>} */ (isChangeObj(v) ? v : {});
      const b = toMap(base), p = toMap(proposal), t = toMap(target);
      /** @type {Record<string, unknown>} */
      const out = {};
      for (const k of new Set([...Object.keys(b), ...Object.keys(p), ...Object.keys(t)])) {
        const bv = hasOwn(b, k) ? b[k] : CHANGE_MISSING, pv = hasOwn(p, k) ? p[k] : CHANGE_MISSING, tv = hasOwn(t, k) ? t[k] : CHANGE_MISSING;
        const chosen = changeEq(pv, bv) ? tv : changeEq(tv, bv) ? pv : (pv === CHANGE_MISSING || tv === CHANGE_MISSING ? CHANGE_MISSING : tv);
        if (chosen !== CHANGE_MISSING) out[k] = jsonClone(chosen);
      }
      return Object.keys(out).length ? out : CHANGE_MISSING;
    }
    if (path.length === 1 && Array.isArray(base) && Array.isArray(proposal) && Array.isArray(target) &&
      (rootKey === "log" || rootKey === "program" || rootKey === "programHistory" || rootKey === "customExercises")) {
      return mergeChangedArray(base, proposal, target, rootKey, preferProposal);
    }
    if (isChangeObj(base) && isChangeObj(proposal) && isChangeObj(target)) {
      const b = /** @type {Record<string, unknown>} */ (base), p = /** @type {Record<string, unknown>} */ (proposal), t = /** @type {Record<string, unknown>} */ (target);
      /** @type {Record<string, unknown>} */
      const out = {};
      for (const k of new Set([...Object.keys(b), ...Object.keys(p), ...Object.keys(t)])) {
        if (path.length === 0 && k === STORAGE_REV) continue;
        const merged = mergeStateValue(hasOwn(b, k) ? b[k] : CHANGE_MISSING, hasOwn(p, k) ? p[k] : CHANGE_MISSING, hasOwn(t, k) ? t[k] : CHANGE_MISSING, path.concat(k), preferProposal);
        if (merged !== CHANGE_MISSING) out[k] = merged;
      }
      return out;
    }
    const chosen = preferProposal ? proposal : target;
    return chosen === CHANGE_MISSING ? CHANGE_MISSING : jsonClone(chosen);
  }

  /** @param {DurableSnapshot} base @param {DurableSnapshot} proposal @param {DurableSnapshot} target @param {{ preferProposal?: boolean }} [options] @returns {DurableSnapshot} */
  function rebaseStateChange(base, proposal, target, { preferProposal = true } = {}) {
    const merged = mergeStateValue(base, proposal, target, [], preferProposal);
    const out = /** @type {DurableSnapshot} */ (merged === CHANGE_MISSING ? {} : merged);
    if (out.warmupObservations) {
      const kept = workoutDraft()?.pruneWarmupObservations(out.warmupObservations, out.log || []);
      if (kept) out.warmupObservations = kept; else delete out.warmupObservations;
    }
    return out;
  }

  // --- IndexedDB Primitives ---

  /** @type {WeakMap<IDBFactory, Promise<IDBDatabase>>} */
  const idbConnections = new WeakMap();

  /** @returns {Promise<IDBDatabase>} */
  function openIdb() {
    const factory = typeof indexedDB === "undefined" ? null : indexedDB;
    if (!factory || !factory.open) return Promise.reject(new Error("IndexedDB unavailable"));
    const cached = idbConnections.get(factory);
    if (cached) return cached;
    const forget = () => { if (idbConnections.get(factory) === dbPromise) idbConnections.delete(factory); };
    /** @type {Promise<IDBDatabase>} */
    const dbPromise = new Promise((resolve, reject) => {
      const req = factory.open(DB, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = forget;
        db.onversionchange = db.onerror = db.onabort = () => { forget(); db.close(); };
        resolve(db);
      };
      req.onerror = () => reject(req.error || new Error("idb open failed"));
    });
    idbConnections.set(factory, dbPromise);
    dbPromise.catch(forget);
    return dbPromise;
  }

  /** @param {string} key @returns {Promise<unknown>} */
  async function idbGet(key) {
    const db = await openIdb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly"), req = tx.objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      tx.onabort = () => reject(tx.error || new Error("idb read aborted"));
    });
  }

  /** @param {(store: IDBObjectStore) => void} write @returns {Promise<void>} */
  async function idbWrite(write) {
    const db = await openIdb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("idb write aborted"));
      write(tx.objectStore(STORE));
    });
  }

  /** @param {unknown} key @returns {string} */
  function requireAuxiliaryIdbKey(key) {
    if (!nonEmptyStr(key) || key === KEY) throw new TypeError("auxiliary IndexedDB key required");
    return key;
  }

  // --- Replica Reads, Arbitration & Outcome Contract ---

  /** @param {unknown} parsed @param {unknown} raw @returns {ReplicaRead} */
  function classifyReplicaValue(parsed, raw) {
    const schema = stateSchema();
    if (schema.isValidStateShape(parsed)) {
      const snap = /** @type {DurableSnapshot} */ (parsed);
      return { status: "valid", raw, parsed: snap, recoveryCarrierClassification: schema.classifyRecoveryCarrier(snap.recoveryTransitions) };
    }
    return schema.carrierReadStatus(parsed, raw) || { status: "invalid", raw, parsed };
  }

  /** @param {string} [key] @returns {ReplicaRead} */
  function readLocalStatus(key = KEY) {
    const r = lsGet(key);
    if (!r.ok) return { status: "failed", raw: null, parsed: null, error: r.error };
    if (r.raw === null) return { status: "absent", raw: null, parsed: null };
    const p = parseJson(r.raw);
    return p.ok ? classifyReplicaValue(p.value, r.raw) : { status: "invalid", raw: r.raw, parsed: null };
  }

  /** @param {string} [key] @returns {Promise<ReplicaRead>} */
  async function readIdbStatus(key = KEY) {
    try {
      const parsed = await idbGet(key);
      return (parsed === null || parsed === undefined) ? { status: "absent", raw: null, parsed: null } : classifyReplicaValue(parsed, parsed);
    } catch (error) {
      return { status: "failed", raw: null, parsed: null, error };
    }
  }

  /** @param {ReplicaRead} localRead @param {ReplicaRead} idbRead @returns {SnapshotDecision} */
  function chooseSnapshot(localRead, idbRead) {
    const l = localRead?.status, i = idbRead?.status, lv = l === "valid", iv = i === "valid";
    if (l === "absent" && i === "absent") return { kind: "first-run" };
    if (!lv && !iv) return { kind: "unresolved", reason: "no-valid", local: localRead, idb: idbRead };
    const localSnap = /** @type {DurableSnapshot} */ (localRead.parsed), idbSnap = /** @type {DurableSnapshot} */ (idbRead.parsed);
    /** @param {"local" | "idb"} src @param {{ heal?: "local" | "idb", migrate?: boolean }} [extra] @returns {SnapshotDecision} */
    const pick = (src, extra = {}) => ({ kind: "chosen", snapshot: src === "local" ? localSnap : idbSnap, source: src, ...extra });
    if (lv && i === "absent") return pick("local", { heal: "idb" });
    if (iv && l === "absent") return pick("idb", { heal: "local" });
    if ((lv && (i === "invalid" || i === "failed")) || (iv && (l === "invalid" || l === "failed"))) {
      return { kind: "unresolved", reason: (l === "failed" || i === "failed") ? "valid-plus-failed" : "valid-plus-invalid", local: localRead, idb: idbRead };
    }
    const lr = readRevision(localSnap), ir = readRevision(idbSnap);
    if (lr !== ir) return lr > ir ? pick("local", { heal: "idb" }) : pick("idb", { heal: "local" });
    if (!snapshotsEqual(localSnap, idbSnap)) return { kind: "unresolved", reason: "divergent", local: localRead, idb: idbRead };
    const localTxn = stateSchema().pendingDraftTransaction(localSnap), idbTxn = stateSchema().pendingDraftTransaction(idbSnap);
    if (!!localTxn !== !!idbTxn) return localTxn ? pick("idb", { heal: "local" }) : pick("local", { heal: "idb" });
    const localHas = hasOwn(localSnap, STORAGE_REV), idbHas = hasOwn(idbSnap, STORAGE_REV);
    if (!localHas || !idbHas) return pick(localHas ? "local" : "idb", { migrate: true });
    return pick("idb");
  }

  /** @param {Record<string, any> | null | undefined} result @param {{ revision?: number, allowDegradedAcceptance?: boolean, allowDegradedCommit?: boolean }} [options] */
  function normalizeDurableOutcome(result, options = {}) {
    const localOk = !!result?.localOk, idbOk = !!result?.idbOk;
    const stale = !!(result?.stale || result?.staleRevision || result?.staleBlock);
    const conflict = !!(result?.conflict || result?.duplicate || result?.ineligible || result?.setupDraftConflict || stale || result?.stateInvalid);
    const draftConflict = !!result?.draftConflict, alreadyCommitted = !!result?.alreadyCommitted, accepted = !!result?.accepted;
    const deferred = !!result?.deferred, finalizationPending = !!result?.finalizationPending, compensationPending = !!result?.compensationPending;
    const pendingJournalCleanup = !!result?.pendingJournalCleanup, transferFrozen = !!result?.transferFrozen, journalFailed = !!result?.journalFailed;
    const revision = typeof result?.revision === "number" ? result.revision : (options.revision ?? 0);
    const code = result?.code || (
      transferFrozen ? "install-transfer-frozen" : pendingJournalCleanup ? "journal_cleanup_pending" :
      journalFailed ? "journal_failed" : draftConflict ? "draft_conflict" : stale ? "stale_proposal" :
      result?.stateInvalid ? "invalid-state" : conflict ? (result?.reason || "conflict") : deferred ? "settlement_deferred" : null
    );
    /** @type {{ status: string, kind: DurableOutcomeKind, committed: boolean, settled: boolean, rejected: boolean }} */
    const core =
      alreadyCommitted ? { status: "already_committed", kind: "already_committed", committed: true, settled: !pendingJournalCleanup, rejected: false } :
      pendingJournalCleanup ? { status: "deferred", kind: "deferred_pending", committed: false, settled: false, rejected: false } :
      journalFailed ? { status: "failed", kind: "rejected_failure", committed: false, settled: false, rejected: false } :
      (accepted && (deferred || finalizationPending)) ? { status: "deferred", kind: "deferred_pending", committed: false, settled: false, rejected: false } :
      (transferFrozen && localOk !== idbOk) ? { status: "partial", kind: "deferred_pending", committed: false, settled: false, rejected: false } :
      (conflict || draftConflict || transferFrozen) ? { status: "rejected", kind: "rejected_conflict", committed: false, settled: !compensationPending && !finalizationPending, rejected: true } :
      (deferred || finalizationPending || compensationPending) ? { status: "deferred", kind: "deferred_pending", committed: false, settled: false, rejected: false } :
      (localOk && idbOk) ? { status: "committed", kind: "committed", committed: true, settled: true, rejected: false } :
      (localOk || idbOk) ? { status: "partial", kind: (accepted || options.allowDegradedAcceptance || options.allowDegradedCommit) ? "degraded_committed" : "deferred_pending", committed: false, settled: false, rejected: false } :
      { status: "failed", kind: "rejected_failure", committed: false, settled: false, rejected: false };
    return Object.assign({}, result, core, {
      accepted: core.rejected ? false : (accepted || core.committed || core.kind === "degraded_committed"),
      deferred: deferred || finalizationPending || compensationPending || pendingJournalCleanup || core.kind === "deferred_pending",
      recoveryPending: compensationPending || finalizationPending || pendingJournalCleanup || core.kind === "degraded_committed" || core.kind === "deferred_pending",
      localOk, idbOk, revision, conflict: conflict || draftConflict || transferFrozen || core.rejected, code,
    });
  }

  // --- Storage IO, Locks & Replica Healing ---

  /** @type {StorageAdapter} */
  const storageIO = {
    async writeLocal(snapshot) {
      const wrote = lsSet(KEY, JSON.stringify(snapshot));
      if (!wrote.ok && wrote.quota) storageHealth.quotaFailed = true;
      return wrote.ok;
    },
    async writeIdb(snapshot) {
      try { await idbWrite((store) => store.put(snapshot, KEY)); return true; }
      catch (error) { storageHealth.lastError = error; return false; }
    },
  };

  /** @param {unknown} io @param {string} [label] @returns {StorageAdapter} */
  function requireAdapter(io, label = "storage operation") {
    const adapter = /** @type {Partial<StorageAdapter> | null | undefined} */ (io);
    if (!adapter || !adapter.writeLocal || !adapter.writeIdb) throw new Error(`${label} requires an explicit adapter`);
    return /** @type {StorageAdapter} */ (adapter);
  }

  /** @param {WriteResult | null} result */
  function noteWriteHealth(result) {
    if (!result) return;
    const both = !!(result.localOk && result.idbOk), none = !result.localOk && !result.idbOk;
    Object.assign(storageHealth, {
      revision: result.revision || 0, localOk: !!result.localOk, idbOk: !!result.idbOk,
      degraded: !both && !none, lastResult: result, localFailed: !result.localOk, idbFailed: !result.idbOk,
    });
    if (both) { storageHealth.quotaFailed = false; storageHealth.lastError = null; }
    notifyHealthListeners(result);
  }

  /** With `oneCopy`, a result that reached one replica is held there and not reported: the caller reports the last one when it ends.
   *  @param {DurableSnapshot} snapshot @param {StorageAdapter} [io] @param {{ result: WriteResult | null } | null} [oneCopy] @returns {Promise<WriteResult>} */
  async function writeSnapshot(snapshot, io = storageIO, oneCopy = null) {
    const adapter = requireAdapter(io, "writeSnapshot"), target = cloneSnapshot(snapshot), revision = readRevision(target);
    if (!stateSchema().isValidStateShape(target)) return { revision, localOk: false, idbOk: false, conflict: true, stateInvalid: true, code: "invalid-state" };
    if (adapter === storageIO && isMutationFrozen()) return { revision, localOk: false, idbOk: false, conflict: true, transferFrozen: true, code: "install-transfer-frozen" };
    let localOk = false, idbOk = false, transferFrozen = false;
    try { localOk = (await adapter.writeLocal(target)) !== false; } catch (error) { storageHealth.lastError = error; }
    const localQuota = !localOk && adapter === storageIO && isQuotaError(storageHealth.lastError);
    if (adapter === storageIO && isMutationFrozen()) transferFrozen = true;
    else { try { idbOk = (await adapter.writeIdb(target)) !== false; } catch (error) { storageHealth.lastError = error; } }
    const result = transferFrozen
      ? { revision, localOk, idbOk, conflict: true, transferFrozen: true, code: "install-transfer-frozen" }
      : { revision, localOk, idbOk, ...(localQuota ? { localQuota } : null) };
    if (oneCopy) oneCopy.result = localOk !== idbOk ? result : null;
    if (!oneCopy?.result) noteWriteHealth(result);
    return result;
  }

  /** @template T @param {StorageAdapter} io @param {() => Promise<T> | T} op @param {{ onFrozen?: () => Promise<T> | T }} [opts] @returns {Promise<T>} */
  function withStorageLock(io, op, { onFrozen } = {}) {
    const guarded = async () => (io === storageIO && isMutationFrozen())
      ? (onFrozen ? onFrozen() : /** @type {T} */ (/** @type {unknown} */ (normalizeDurableOutcome({ localOk: false, idbOk: false, conflict: true, transferFrozen: true, code: "install-transfer-frozen" }))))
      : op();
    const locks = globalThis.navigator?.locks;
    return (io === storageIO && locks?.request) ? locks.request(STORAGE_LOCK, guarded) : guarded();
  }

  /** @template T @param {() => Promise<T> | T} op @returns {Promise<T>} */
  const withDraftWriteLock = (op) => {
    const locks = globalThis.navigator?.locks;
    return locks?.request ? locks.request(DRAFT_WRITE_LOCK, op) : Promise.resolve().then(op);
  };

  /** @template T @param {() => Promise<T> | T} op @returns {Promise<T>} */
  function enqueueWrite(op) {
    const next = writeTail.then(() => op(), () => op());
    writeTail = next.then(() => undefined, () => undefined);
    return next;
  }

  /** @param {ReplicaRead} local @param {ReplicaRead} idb @param {DurableSnapshot} target */
  const bothReplicasMatch = (local, idb, target) =>
    local.status === "valid" && idb.status === "valid" && storageSnapshotsEqual(local.parsed, target) && storageSnapshotsEqual(idb.parsed, target);

  /** @param {DurableSnapshot} target @param {((snapshot: DurableSnapshot) => Promise<boolean> | boolean) | null} [verify] */
  async function ensureBothReplicasHold(target, verify = null) {
    let local = readLocalStatus(), idb = await readIdbStatus();
    if (bothReplicasMatch(local, idb, target) && (!verify || await verify(/** @type {DurableSnapshot} */ (local.parsed)))) {
      return { ok: true, local, idb, written: { revision: readRevision(target), localOk: true, idbOk: true } };
    }
    const written = await writeSnapshot(target, storageIO);
    local = readLocalStatus(); idb = await readIdbStatus();
    const matched = written.localOk && written.idbOk && bothReplicasMatch(local, idb, target);
    const verified = matched && (!verify || await verify(/** @type {DurableSnapshot} */ (local.parsed)));
    return { ok: verified, local, idb, written };
  }

  /** @param {SnapshotDecision} decision @param {ReplicaRead} localRead @param {ReplicaRead} idbRead */
  function sourceReplicaForCarrierDecision(decision, localRead, idbRead) {
    const lc = localRead?.status === "valid" ? localRead.recoveryCarrierClassification : null;
    const ic = idbRead?.status === "valid" ? idbRead.recoveryCarrierClassification : null;
    if (localRead?.status === "valid" && idbRead?.status === "valid" && snapshotsEqual(localRead.parsed, idbRead.parsed) &&
      lc?.kind === "known" && ic?.kind === "known" && ((lc.valid?.length || 0) + (lc.malformed?.length || 0)) > 0) return "both";
    const src = decision.kind === "chosen" ? decision.source : null;
    return src === "local" ? "localStorage" : src === "idb" ? "indexedDB" : "both";
  }

  async function refreshPersistenceHead() {
    const local = readLocalStatus(), idb = await readIdbStatus(), decision = chooseSnapshot(local, idb);
    if (decision.kind === "first-run") return { head: cloneSnapshot(persistHead) };
    if (decision.kind !== "chosen") return { head: cloneSnapshot(persistHead), conflict: true };
    if (stateSchema().pendingDraftTransaction(decision.snapshot)) return { head: cloneSnapshot(persistHead), conflict: true, draftTransaction: true };
    const current = cloneSnapshot(persistHead);
    let disk = cloneSnapshot(decision.snapshot), normalized;
    try {
      normalized = await hostCallback("normalizeRecoveryCarrierSnapshot")(disk, sourceReplicaForCarrierDecision(decision, local, idb), { priorQuarantine: current?.recoveryTransitions?.quarantine || [] });
    } catch (error) { storageHealth.lastError = error; return { head: current, conflict: true, recovery: true }; }
    if (normalized.kind === "full-recovery") return { head: current, conflict: true, recovery: true };
    if (normalized.kind === "known" && normalized.snapshot) disk = normalized.snapshot;
    const diskRev = readRevision(disk), currentRev = readRevision(current);
    if (diskRev > currentRev) return { head: disk };
    return (diskRev < currentRev || storageSnapshotsEqual(disk, current)) ? { head: current } : { head: current, conflict: true };
  }

  // --- Draft Effects & Sidecar Settlement ---

  /** @param {unknown} effect @returns {{ receipt: DraftEffect | null, currentRaw?: string | null, status: string, overwrittenRaw?: string }} */
  function pendingJournalEffectState(effect) {
    const outcome = stateSchema().normalizeDraftEffectOutcome(effect), receipt = outcome.effect;
    if (outcome.status !== DRAFT_EFFECT_VALID || !receipt) return { receipt: null, status: outcome.status };
    const read = DraftStore.readCanonicalStatus(), cp = DraftStore.readV2Checkpoint();
    if (read.status !== "ok" || cp.status === "invalid" || cp.status === "read-failed") return { receipt, currentRaw: null, status: "read-failed" };
    let authRaw = read.raw;
    if (cp.status === "valid") {
      if (cp.value.kind === "committed") authRaw = cp.value.raw;
      else if (cp.value.kind === "tombstone") authRaw = null;
      else return { receipt, currentRaw: null, status: "read-failed" };
      if (read.raw !== authRaw && read.raw != null) retainDraftRecovery(read.raw, "canonical-overwrite-before-state-transaction");
    }
    if (authRaw === receipt.expectedRaw) return { receipt, currentRaw: authRaw, status: "exact", overwrittenRaw: read.raw !== authRaw ? (read.raw ?? undefined) : undefined };
    if (authRaw == null) return { receipt, currentRaw: authRaw, status: "missing" };
    if (receipt.precondition === DRAFT_PRECONDITION_ABORT_CHANGED) return { receipt, currentRaw: authRaw, status: "conflict" };
    if (receipt.precondition === DRAFT_PRECONDITION_ABORT_SAME_DAY) {
      const p = parseJson(authRaw);
      if (p.ok && isPlainStateObject(p.value) && (p.value.__day === receipt.conflictDay || (p.value.schemaVersion === 2 && p.value.program?.dayLabel === receipt.conflictDay))) {
        return { receipt, currentRaw: authRaw, status: "conflict" };
      }
    }
    return { receipt, currentRaw: authRaw, status: "mismatch" };
  }

  /** @param {unknown} effect */
  function applyPendingJournalEffect(effect) {
    const checked = pendingJournalEffectState(effect), receipt = checked.receipt;
    if (checked.status === DRAFT_EFFECT_NONE) return { status: DRAFT_EFFECT_NONE, receipt: null };
    if (!receipt) return { status: DRAFT_EFFECT_INVALID, receipt: null };
    if (checked.status !== "exact") return { status: "no-effect", receipt, reason: checked.status };
    const nextRaw = receipt.kind === "clear-draft" ? null : (receipt.replacementRaw ?? null);
    const prep = prepareV2CheckpointEffect(checked.currentRaw ?? null, nextRaw, `transaction-${pendingJournalUuid()}`);
    if (!prep.ok) return { status: "failed", receipt, reason: prep.reason };
    if (!DraftStore.publishCanonical(nextRaw)) return { status: "failed", receipt };
    return commitV2CheckpointEffect(prep, nextRaw) ? { status: "applied", receipt } : { status: "failed", receipt, reason: "checkpoint-commit" };
  }

  /** @param {unknown} effect @param {string | null} txnId @param {string | null} [ctx] */
  function pendingDraftRelatedState(effect, txnId, ctx = null) {
    const pending = DraftStore.related(txnId, ctx), outcome = stateSchema().normalizeDraftEffectOutcome(effect);
    const expectedRaw = outcome.effect?.expectedRaw;
    /** @type {DraftSidecarEntry[]} */
    const expectedWrites = [];
    /** @type {DraftSidecarEntry[]} */
    const entries = [];
    for (const e of pending.entries) {
      if (outcome.status === DRAFT_EFFECT_VALID && e.value.transactionId === DRAFT_WRITE_TRANSACTION && e.value.raw === expectedRaw) expectedWrites.push(e);
      else entries.push(e);
    }
    return { entries, invalid: pending.invalid, expectedWrites };
  }

  /** @param {unknown} effect @param {string | null} txnId @param {string | null} [ctx] @returns {boolean} */
  function pendingDraftSettlementAccepted(effect, txnId, ctx = null) {
    const before = pendingDraftRelatedState(effect, txnId, ctx);
    if (before.entries.length || before.invalid.length) return false;
    const outcome = stateSchema().normalizeDraftEffectOutcome(effect), receipt = outcome.effect;
    let ok = true;
    if (outcome.status !== DRAFT_EFFECT_NONE && stateSchema().draftEffectRequiresCoordination(outcome)) {
      const read = DraftStore.readCanonicalStatus();
      if (outcome.status !== DRAFT_EFFECT_VALID || !receipt || read.status !== "ok") ok = false;
      else if (receipt.kind === "clear-draft") ok = read.raw == null || (receipt.precondition === DRAFT_PRECONDITION_ABORT_SAME_DAY && pendingJournalEffectState(receipt).status === "mismatch");
      else if (read.raw !== receipt.replacementRaw) { const st = pendingJournalEffectState(receipt).status; ok = st === "missing" || st === "mismatch"; }
    }
    const after = pendingDraftRelatedState(effect, txnId, ctx);
    return ok && !after.entries.length && !after.invalid.length;
  }

  /** @param {PendingJournalRecord | null} record @param {{ transactionId?: string | null, effect?: unknown, restoreEffect?: boolean, allowWrites?: boolean, contextFingerprint?: string | null }} [opts] @returns {DraftCloseResult} */
  function settlePendingDraftRecord(record, { transactionId = record?.journal?.id || null, effect = null, restoreEffect = false, allowWrites = false, contextFingerprint = null } = {}) {
    if (!transactionId) return { settled: clearPendingJournal(record), hadWrites: false };
    const settle = () => {
      if (restoreEffect) return DraftStore.restoreEffect(transactionId, effect, contextFingerprint);
      let p = pendingDraftRelatedState(effect, transactionId, contextFingerprint);
      for (const e of p.expectedWrites) DraftStore.clearSidecar(e);
      if (pendingDraftRelatedState(effect, transactionId, contextFingerprint).expectedWrites.length) return { settled: false, hadWrites: false, conflict: false };
      const promoted = DraftStore.promoteUnlocked(transactionId, contextFingerprint, !allowWrites);
      return Object.assign({}, promoted, { conflict: promoted.hadWrites });
    };
    const blocked = (/** @type {DraftCloseResult} */ r) => {
      const conflict = !restoreEffect && !allowWrites && !!r.conflict;
      return Object.assign({}, r, { settled: false, conflict, recordRetained: conflict ? retainPendingJournal(record) : undefined });
    };
    const first = settle();
    if (!first.settled || (!restoreEffect && !allowWrites && first.conflict)) return blocked(first);
    const cleared = clearPendingJournal(record), second = settle();
    if (!cleared || !second.settled || (!restoreEffect && !allowWrites && second.conflict)) {
      return blocked({ settled: false, hadWrites: first.hadWrites || second.hadWrites, conflict: second.conflict });
    }
    const ended = lsDel(DRAFT_CLOSE_PREFIX + transactionId), final = settle();
    const hadWrites = first.hadWrites || second.hadWrites || final.hadWrites;
    if (!ended || !final.settled || (!restoreEffect && !allowWrites && final.conflict)) return blocked({ settled: false, hadWrites, conflict: final.conflict });
    return { settled: true, hadWrites, conflict: false };
  }

  // --- Write-Ahead Log (WAL) ---

  /** @returns {string} */
  function pendingJournalUuid() {
    const uuid = globalThis.crypto?.randomUUID?.();
    if (uuid) return uuid;
    const words = new Uint32Array(4);
    if (globalThis.crypto?.getRandomValues) { globalThis.crypto.getRandomValues(words); return [...words].map((n) => n.toString(36)).join("-"); }
    return `${Date.now().toString(36)}-${(++pendingJournalSeq).toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  /** @returns {JournalOrder} */
  function pendingJournalOrder() {
    const clock = Number.isFinite(globalThis.performance?.timeOrigin) && Number.isFinite(globalThis.performance?.now?.())
      ? Math.floor((globalThis.performance.timeOrigin + globalThis.performance.now()) * 1000) : Date.now() * 1000;
    pendingJournalClock = Math.max(clock, pendingJournalClock + 1);
    return { at: pendingJournalClock, writer: pendingJournalWriterId, seq: ++pendingJournalSeq };
  }

  /** @param {unknown} v @returns {CustomMutationRecovery | null} */
  const normalizeCustomMutationRecovery = (v) => (isPlainStateObject(v) && v.version === 1 && v.operation === "delete" && typeof v.id === "string" && v.id.startsWith("custom:"))
    ? { version: 1, operation: "delete", id: v.id } : null;

  /** @param {unknown} v @returns {CustomMutationIntent | null} */
  const normalizeCustomMutationIntent = (v) => (normalizeCustomMutationRecovery(v) && isPlainStateObject(v) &&
    stateSchema().isValidStateShape({ program: [], log: [], customExercises: [v.entry] }) && v.entry?.id === v.id)
    ? { version: 1, operation: "delete", id: v.id, entry: cloneSnapshot(v.entry) } : null;

  /** @param {unknown} v @returns {string[] | null} */
  function normalizeJournalSessionIds(v) {
    if (v == null) return [];
    if (!Array.isArray(v) || v.length > 1000) return null;
    /** @type {string[]} */
    const ids = [];
    for (const id of v) { if (!nonEmptyStr(id, 300)) return null; if (!ids.includes(id)) ids.push(id); }
    return ids;
  }

  /** @param {unknown} v @returns {DayRename[] | null} */
  function normalizeJournalDayRenames(v) {
    if (v == null) return [];
    if (!Array.isArray(v) || v.length > 100) return null;
    /** @type {DayRename[]} */
    const out = [];
    for (const e of v) {
      if (!isPlainStateObject(e) || !nonEmptyStr(e.from, 200) || !nonEmptyStr(e.to, 200)) return null;
      out.push({ from: e.from, to: e.to });
    }
    return out;
  }

  /** @param {string} key @param {string} raw @returns {PendingJournalRecord | null} */
  function decodePendingJournal(key, raw) {
    const p = parseJson(raw);
    if (!p.ok || !isPlainStateObject(p.value)) return null;
    const j = p.value, schema = stateSchema(), legacy = key === PENDING;
    if (typeof j.id !== "string" || !schema.isValidStateShape(j.base) || !schema.isValidStateShape(j.liveBase) || !schema.isValidStateShape(j.proposal)) return null;
    if (!legacy && (key !== PENDING_PREFIX + j.id || j.version !== 2 || !isValidOrder(j.order))) return null;
    if ((j.recoveryTransaction != null && typeof j.recoveryTransaction !== "boolean") || (j.preflightPending != null && typeof j.preflightPending !== "boolean")) return null;
    const customMutationRecovery = hasOwn(j, "customMutationRecovery") ? normalizeCustomMutationRecovery(j.customMutationRecovery) : null;
    const customMutationIntent = hasOwn(j, "customMutationIntent") ? normalizeCustomMutationIntent(j.customMutationIntent) : null;
    if ((hasOwn(j, "customMutationRecovery") && !customMutationRecovery) || (hasOwn(j, "customMutationIntent") && !customMutationIntent)) return null;
    if (j.preflightPending === true && customMutationIntent) return null;
    const expectedProgramFingerprint = nonEmptyStr(j.expectedProgramFingerprint, PENDING_EFFECT_MAX_RAW) ? j.expectedProgramFingerprint : null;
    if (j.expectedProgramFingerprint != null && !expectedProgramFingerprint) return null;
    const expectedBlockId = hasOwn(j, "expectedBlockId") ? (j.expectedBlockId === null ? null : (schema.isValidBlockId(j.expectedBlockId) ? j.expectedBlockId : null)) : undefined;
    if (hasOwn(j, "expectedBlockId") && expectedBlockId === null && j.expectedBlockId !== null) return null;
    const expectedStorageRevision = hasOwn(j, "expectedStorageRevision") ? j.expectedStorageRevision : null;
    if (expectedStorageRevision !== null && (!Number.isInteger(expectedStorageRevision) || expectedStorageRevision < 0)) return null;
    const reconcileSessionIds = normalizeJournalSessionIds(j.reconcileSessionIds), dayRenames = normalizeJournalDayRenames(j.dayRenames);
    let rollback = null;
    if (hasOwn(j, "rollback")) {
      if (!schema.isValidStateShape(j.rollback) || hasOwn(j.rollback, STORAGE_DRAFT_TXN)) return null;
      rollback = cloneSnapshot(j.rollback);
    } else if (hasOwn(j, "rollbackRevision")) {
      if (!Number.isInteger(j.rollbackRevision) || j.rollbackRevision < 0) return null;
      rollback = cloneSnapshot(j.base); rollback[STORAGE_REV] = j.rollbackRevision;
    }
    if (reconcileSessionIds == null || dayRenames == null) return null;
    const effectOutcome = legacy ? { status: DRAFT_EFFECT_NONE, effect: null } : schema.draftEffectOutcome(hasOwn(j, "effect") ? j.effect : null);
    return {
      key, raw, legacy, order: legacy ? null : j.order,
      journal: {
        id: j.id, base: unversionedSnapshot(j.base), liveBase: unversionedSnapshot(j.liveBase), proposal: unversionedSnapshot(j.proposal),
        replace: !!j.replace, expectedProgramId: nonEmptyStr(j.expectedProgramId) ? j.expectedProgramId : null,
        expectedProgramFingerprint, expectedBlockId, expectedStorageRevision, expectedFirstRunEmpty: j.expectedFirstRunEmpty === true,
        reconcileSessionIds, dayRenames, effectOutcome, effect: effectOutcome.effect,
        recoveryTransaction: j.recoveryTransaction === true, recoveryTransactionPresent: hasOwn(j, "recoveryTransaction"),
        customMutationRecovery, customMutationIntent, preflightPending: j.preflightPending === true,
        transitionPayloadMalformed: rawTransitionMetadataMalformed(j.proposal), rollback,
      },
    };
  }

  /** @returns {{ entries: PendingJournalRecord[], invalid: RawStorageEntry[] }} */
  function readPendingJournal() {
    /** @type {PendingJournalRecord[]} */
    const entries = [];
    /** @type {RawStorageEntry[]} */
    const invalid = [];
    for (const key of lsKeys((k) => k === PENDING || k.startsWith(PENDING_PREFIX))) {
      const read = lsGet(key);
      if (!read.ok || read.raw == null) continue;
      const record = decodePendingJournal(key, read.raw);
      if (record) entries.push(record); else invalid.push({ key, raw: read.raw });
    }
    entries.sort((a, b) => a.legacy !== b.legacy ? (a.legacy ? -1 : 1)
      : (a.legacy || !a.order || !b.order) ? a.journal.id.localeCompare(b.journal.id)
        : (a.order.at - b.order.at || a.order.writer.localeCompare(b.order.writer) || a.order.seq - b.order.seq || a.journal.id.localeCompare(b.journal.id)));
    return { entries, invalid };
  }

  /** @param {RawStorageEntry | PendingJournalRecord | null} record */
  const clearPendingJournal = (record) => {
    if (!record) return true;
    const current = lsGet(record.key);
    if (!current.ok || (current.raw !== null && current.raw !== record.raw)) return false;
    if (current.raw === null) return true;
    if (!lsDel(record.key)) return false;
    const after = lsGet(record.key);
    return after.ok && after.raw === null;
  };

  /** @param {PendingJournalRecord | null} record */
  function retainPendingJournal(record) {
    if (!record) return false;
    const current = lsGet(record.key);
    if (!current.ok) return false;
    if (current.raw === record.raw) return true;
    if (current.raw != null || !lsSet(record.key, record.raw).ok) return false;
    const after = lsGet(record.key);
    return after.ok && after.raw === record.raw;
  }

  /** @param {PendingJournalRecord | null} record @param {DurableSnapshot} snapshot @param {CustomMutationRecovery | null | undefined} recovery */
  function rewritePendingJournalProposal(record, snapshot, recovery) {
    const marker = normalizeCustomMutationRecovery(recovery);
    if (!record || !stateSchema().isValidStateShape(snapshot) || !marker) return null;
    const current = lsGet(record.key), parsed = parseJson(record.raw);
    if (!current.ok || current.raw !== record.raw || !parsed.ok || !isPlainStateObject(parsed.value)) return null;
    parsed.value.proposal = unversionedSnapshot(snapshot);
    parsed.value.customMutationRecovery = marker;
    const raw = JSON.stringify(parsed.value);
    return lsSet(record.key, raw).ok ? decodePendingJournal(record.key, raw) : null;
  }

  /** `quota` says the journal did not fit; any other failure leaves it false.
   *  @param {DurableSnapshot} base @param {DurableSnapshot} liveBase @param {DurableSnapshot} proposal @param {Record<string, any>} [opts]
   *  @returns {{ record: PendingJournalRecord | null, quota: boolean }} */
  function writePendingJournal(base, liveBase, proposal, opts = {}) {
    const recoveryMarker = opts.customMutationRecovery == null ? null : normalizeCustomMutationRecovery(opts.customMutationRecovery);
    const mutationIntent = opts.customMutationIntent == null ? null : normalizeCustomMutationIntent(opts.customMutationIntent);
    if ((opts.customMutationRecovery != null && !recoveryMarker) || (opts.customMutationIntent != null && !mutationIntent)) return { record: null, quota: false };
    const id = pendingJournalUuid(), key = PENDING_PREFIX + id;
    /** @type {Record<string, any>} */
    const journal = {
      version: 2, id, order: pendingJournalOrder(), base: unversionedSnapshot(base), liveBase: unversionedSnapshot(liveBase),
      proposal: unversionedSnapshot(proposal), replace: !!opts.replace, expectedProgramId: opts.expectedProgramId || null,
    };
    if (opts.expectedProgramFingerprint) journal.expectedProgramFingerprint = opts.expectedProgramFingerprint;
    if (opts.expectedBlockId !== undefined) journal.expectedBlockId = opts.expectedBlockId;
    if (Number.isInteger(opts.expectedStorageRevision) && opts.expectedStorageRevision >= 0) journal.expectedStorageRevision = opts.expectedStorageRevision;
    if (opts.expectedFirstRunEmpty) journal.expectedFirstRunEmpty = true;
    if (opts.reconcileSessionIds?.length) journal.reconcileSessionIds = opts.reconcileSessionIds;
    if (opts.dayRenames?.length) journal.dayRenames = opts.dayRenames;
    if (opts.recoveryTransaction) journal.recoveryTransaction = true;
    if (opts.preflightPending) journal.preflightPending = true;
    if (recoveryMarker) journal.customMutationRecovery = recoveryMarker;
    if (mutationIntent) journal.customMutationIntent = mutationIntent;
    const outcome = stateSchema().normalizeDraftEffectOutcome(opts.effectOutcome ?? null);
    if (outcome.status === DRAFT_EFFECT_VALID) journal.effect = outcome.effect;
    const raw = JSON.stringify(journal), wrote = lsSet(key, raw);
    if (!wrote.ok) { console.warn("pending state journal failed", wrote.error); return { record: null, quota: wrote.quota }; }
    return { record: decodePendingJournal(key, raw), quota: false };
  }

  /** @param {PendingJournalRecord | null} record @param {DurableSnapshot} snapshot @param {{ forceRollback?: boolean }} [opts]
   *  @returns {{ record: PendingJournalRecord | null, quota: boolean }} */
  function armPendingJournalRollback(record, snapshot, { forceRollback = false } = {}) {
    const refused = { record: null, quota: false };
    if (!record || record.legacy || !stateSchema().isValidStateShape(snapshot) || hasOwn(snapshot, STORAGE_DRAFT_TXN)) return refused;
    const current = lsGet(record.key), parsed = parseJson(record.raw);
    if (!current.ok || current.raw !== record.raw || !parsed.ok || !isPlainStateObject(parsed.value)) return refused;
    const rollback = cloneSnapshot(snapshot);
    parsed.value.rollbackRevision = readRevision(rollback);
    delete parsed.value.rollback;
    if (forceRollback || !storageSnapshotsEqual(unversionedSnapshot(rollback), record.journal.base)) parsed.value.rollback = rollback;
    const raw = JSON.stringify(parsed.value), wrote = lsSet(record.key, raw);
    if (!wrote.ok) { console.warn("pending rollback journal failed", wrote.error); return { record: null, quota: wrote.quota }; }
    return { record: decodePendingJournal(record.key, raw), quota: false };
  }

  /** @param {string} raw @returns {number} */
  const webkitBytes = (raw) => (/[^\u0000-\u00ff]/.test(raw) ? 2 : 1) * raw.length;

  /** Whether localStorage can still take `proposal` and the draft step of its save. Ask only after a journal did not fit.
   *  localStorage cannot report free space, so this writes a filler of the size needed and takes it out again, with no
   *  await between. Under the pending prefix, a filler that a dead page leaves behind is an invalid journal to any build.
   *  @param {DurableSnapshot} proposal @param {DraftEffectOutcome} outcome @returns {boolean} */
  function localStorageHasRoom(proposal, outcome) {
    const stored = lsGet(KEY);
    if (!stored.ok) return false;
    const next = JSON.stringify(proposal), now = stored.raw || "";
    // Chromium counts two bytes a character. WebKit counts one, or two for the whole string once any is above U+00FF.
    const growth = Math.max(0, next.length - now.length, Math.ceil((webkitBytes(next) - webkitBytes(now)) / 2));
    const { expectedRaw, replacementRaw } = outcome.effect || {};
    const draftStep = 3 * (JSON.stringify(expectedRaw ?? null).length + JSON.stringify(replacementRaw ?? null).length) + 16384;
    const key = PENDING_PREFIX + pendingJournalUuid();
    const fits = lsSet(key, ROOM_FILLER.repeat(growth + draftStep)).ok;
    return lsDel(key) && fits;
  }

  /** A page that dies inside `localStorageHasRoom` leaves its filler, and boot can stop before it clears invalid journals. */
  function clearRoomFillers() {
    for (const key of lsKeys((k) => k.startsWith(PENDING_PREFIX))) {
      const read = lsGet(key);
      if (read.ok && read.raw?.startsWith(ROOM_FILLER)) lsDel(key);
    }
  }

  /** @param {DurableSnapshot | null} head @param {DurableSnapshot} proposal @param {unknown} expectedRaw */
  function setupActivationAlreadyCommitted(head, proposal, expectedRaw) {
    if (!nonEmptyStr(expectedRaw)) return false;
    const schema = stateSchema(), proposed = proposal?.[STORAGE_SETUP_TXN], current = head?.[STORAGE_SETUP_TXN];
    return schema.isValidSetupActivationMarker(proposed, SETUP_MARKER_MAX_RAW, schema.isDraftRecord) &&
      schema.isValidSetupActivationMarker(current, SETUP_MARKER_MAX_RAW, schema.isDraftRecord) &&
      Number.isInteger(current.revision) && current.revision === readRevision(head) &&
      schema.setupActivationMatches(proposed, expectedRaw, proposed.programId, SETUP_MARKER_MAX_RAW, schema.isDraftRecord) &&
      schema.setupActivationMatches(current, expectedRaw, head?.programMeta?.id, SETUP_MARKER_MAX_RAW, schema.isDraftRecord) &&
      current.programId === proposed.programId;
  }

  /**
   * True for a save made after setup: the receipt it carries was already in the state it was built on. An activation
   * never has its own receipt in its base, because each one makes a new program id (persistence-race.mjs, checkSecondActivationIsNew).
   * @param {PendingJournalRecord["journal"]} journal
   */
  function inheritsSetupReceipt({ base, proposal }) {
    const schema = stateSchema(), receipt = proposal?.[STORAGE_SETUP_TXN];
    return schema.setupActivationMatches(base?.[STORAGE_SETUP_TXN], receipt?.raw, receipt?.programId, SETUP_MARKER_MAX_RAW, schema.isDraftRecord);
  }

  // --- Snapshot Derivation & Draft Transactions ---

  /** @param {DurableSnapshot} snapshot @param {DurableSnapshot} previous @param {unknown} effect @param {string} [id] */
  function preparePendingDraftTransaction(snapshot, previous, effect, id) {
    const schema = stateSchema(), prepared = cloneSnapshot(snapshot), outcome = schema.normalizeDraftEffectOutcome(effect);
    if (outcome.status !== DRAFT_EFFECT_VALID || !outcome.effect || !schema.draftEffectRequiresCoordination(outcome)) return prepared;
    const prior = cloneSnapshot(previous);
    delete prior[STORAGE_DRAFT_TXN];
    if (!schema.isValidStateShape(prior)) throw new TypeError("draft transaction requires a valid prior state");
    prepared[STORAGE_DRAFT_TXN] = { version: 1, id: id || pendingJournalUuid(), previous: prior, effect: outcome.effect };
    return prepared;
  }

  /** @param {DurableSnapshot | null} head @param {DurableSnapshot} candidate @param {{ replace?: boolean }} [opts] @returns {string | null} */
  function missingCustomProgramReference(head, candidate, { replace = false } = {}) {
    const defs = new Set((candidate?.customExercises || []).map((/** @type {any} */ e) => e?.id));
    const legacyDangling = new Set();
    if (!replace) {
      const headDefs = new Set((head?.customExercises || []).map((/** @type {any} */ e) => e?.id));
      for (const row of head?.program || []) {
        if (typeof row?.libraryId === "string" && row.libraryId.startsWith("custom:") && !headDefs.has(row.libraryId)) {
          legacyDangling.add(`${row?.id || ""}\u0000${row.libraryId}`);
        }
      }
    }
    for (const row of candidate?.program || []) {
      const id = row?.libraryId;
      if (typeof id === "string" && id.startsWith("custom:") && !defs.has(id) && !legacyDangling.has(`${row?.id || ""}\u0000${id}`)) return id;
    }
    return null;
  }

  /** @param {DurableSnapshot} base @param {DurableSnapshot} liveBase @param {DurableSnapshot} proposal @param {DurableSnapshot | null} head @param {{ replace?: boolean, reconcileSessionIds?: string[], dayRenames?: DayRename[], expectedFirstRunEmpty?: boolean, sharedRebaseSeed?: string | null }} [opts] */
  function stateSnapshotForHead(base, liveBase, proposal, head, { replace = false, reconcileSessionIds = [], dayRenames = [], expectedFirstRunEmpty = false, sharedRebaseSeed = null } = {}) {
    const schema = stateSchema(), durableHead = cloneSnapshot(head || base);
    const liveHead = replace ? durableHead : rebaseStateChange(base, liveBase, durableHead);
    const snapshot = replace ? cloneSnapshot(proposal) : rebaseStateChange(liveBase, proposal, liveHead);
    if (replace && expectedFirstRunEmpty) hostCallback("rebaseSharedSetupSnapshot")(snapshot, durableHead, sharedRebaseSeed);
    if (Array.isArray(snapshot?.log) && dayRenames.length) {
      for (const { from, to } of dayRenames) {
        const sessions = new Set(snapshot.log.filter((/** @type {any} */ r) => r?.day === from && r.session).map((/** @type {any} */ r) => r.session));
        for (const r of snapshot.log) if (r?.day === from || (r?.session && sessions.has(r.session))) r.day = to;
      }
    }
    if (Array.isArray(snapshot?.program) && Array.isArray(snapshot?.log) && reconcileSessionIds.length) {
      const days = new Map(snapshot.program.filter((/** @type {any} */ e) => nonEmptyStr(e?.id)).map((/** @type {any} */ e) => [e.id, e.day]));
      for (const sid of reconcileSessionIds) {
        const rows = snapshot.log.filter((/** @type {any} */ r) => r?.session === sid);
        if (!rows.length) continue;
        const src = [...new Set(rows.map((/** @type {any} */ r) => r.day).filter((/** @type {unknown} */ d) => nonEmptyStr(d)))];
        const map = [...new Set(rows.map((/** @type {any} */ r) => days.get(r.exerciseId)).filter((/** @type {unknown} */ d) => nonEmptyStr(d)))];
        const targetDay = map.length === 1 ? map[0] : (src.length === 1 ? src[0] : (src[0] || map[0] || null));
        if (targetDay != null) for (const r of rows) r.day = targetDay;
      }
    }
    delete snapshot[STORAGE_DRAFT_TXN];
    delete snapshot[SHARED_IMPORT];
    snapshot[STORAGE_REV] = readRevision(durableHead) + 1;
    const marker = snapshot[STORAGE_SETUP_TXN];
    if (schema.isValidSetupActivationMarker(marker, SETUP_MARKER_MAX_RAW, schema.isDraftRecord)) {
      snapshot[STORAGE_SETUP_TXN] = { ...marker, revision: snapshot[STORAGE_REV] };
    }
    return snapshot;
  }

  /** @param {DurableSnapshot} snapshot @param {StorageAdapter} io @param {string | null} txnId @param {unknown} effect @param {{ result: WriteResult | null }} oneCopy */
  async function compensatePendingDraftTransaction(snapshot, io, txnId, effect, oneCopy) {
    const txn = stateSchema().pendingDraftTransaction(snapshot);
    const ctx = txn ? draftContextFingerprint(txn.previous) : null;
    const rollback = txn ? Object.assign(cloneSnapshot(txn.previous), { [STORAGE_REV]: readRevision(snapshot) + 1 }) : null;
    if (rollback) delete rollback[STORAGE_DRAFT_TXN];
    const result = rollback ? await writeSnapshot(rollback, io, oneCopy) : { revision: readRevision(snapshot), localOk: false, idbOk: false };
    const durable = !!(result.localOk || result.idbOk);
    const restored = durable && txnId ? await withDraftWriteLock(() => DraftStore.restoreEffect(txnId, effect, ctx)) : { settled: false };
    return { settled: durable && restored.settled, snapshot: rollback, result };
  }

  /** @param {{ prepared: DurableSnapshot, finalized: DurableSnapshot, effect: DraftEffectOutcome, checked: { status: string }, io: StorageAdapter, provisionalResult: WriteResult, forceFinalization: boolean, wrotePrepared: boolean, oneCopy: { result: WriteResult | null } }} args @returns {Promise<AppliedSettlementResult>} */
  async function settleAppliedDraftTransaction({ prepared, finalized, effect, checked, io, provisionalResult, forceFinalization, wrotePrepared, oneCopy }) {
    const schema = stateSchema(), txn = schema.pendingDraftTransaction(prepared), txnId = txn?.id || null;
    const ctx = txn ? draftContextFingerprint(txn.previous) : null;
    const applyEffect = () => withDraftWriteLock(() => applyPendingJournalEffect(effect));
    let applied = await applyEffect(), held = provisionalResult;
    // The two copies in `prepared` can leave localStorage no room for the draft checkpoint. When this call saw both
    // replicas accept `prepared`, localStorage can go back to the one earlier copy while IndexedDB keeps `prepared`.
    // When boot finishes a stored transaction, `provisionalResult` is assumed, and localStorage may hold the only prepared copy.
    if (applied.status === "failed" && applied.reason === "checkpoint-write" && isQuotaError(storageHealth.lastError) &&
      txn && wrotePrepared && provisionalResult.localOk && provisionalResult.idbOk && io === storageIO && !isMutationFrozen() &&
      await io.writeLocal(txn.previous)) {
      held = { ...provisionalResult, localOk: false };
      applied = await applyEffect();
    }
    const effectAccepted = effect.status !== DRAFT_EFFECT_INVALID &&
      (effect.status === DRAFT_EFFECT_NONE || !schema.draftEffectRequiresCoordination(effect) ||
        (checked.status !== "conflict" && pendingDraftSettlementAccepted(effect, txnId, ctx)));
    if (applied.status === "failed" || !effectAccepted) {
      const comp = await compensatePendingDraftTransaction(prepared, io, txnId, effect, oneCopy);
      return { accepted: false, rejected: true, settled: comp.settled, snapshot: comp.snapshot, result: comp.result };
    }
    if (!txn && !forceFinalization) return { accepted: true, rejected: false, settled: false, snapshot: finalized, result: null };
    const result = await writeSnapshot(finalized, io, oneCopy);
    if (!(result.localOk || result.idbOk)) {
      const comp = await compensatePendingDraftTransaction(prepared, io, txnId, effect, oneCopy);
      if (comp.settled) return { accepted: false, rejected: true, settled: true, snapshot: comp.snapshot, result: comp.result };
      return { accepted: true, rejected: false, deferred: true, settled: false, snapshot: prepared, result: held, finalizationResult: result, applied };
    }
    if (!pendingDraftSettlementAccepted(effect, txnId, ctx)) {
      const comp = await compensatePendingDraftTransaction(prepared, io, txnId, effect, oneCopy);
      return { accepted: false, rejected: true, settled: comp.settled, snapshot: comp.snapshot, result: comp.result };
    }
    return { accepted: true, rejected: false, settled: true, snapshot: finalized, result };
  }

  /** Reports a one-copy result once, for the last write. With `retryLocal`, a commit that localStorage had no room for while
   *  the journal was there gets one more try now that the journal is gone (a large restore).
   *  @param {DraftTransactionRequest} [request] @returns {Promise<DraftExecutionResult>} */
  async function executeDraftTransaction(request = {}) {
    /** @type {{ result: WriteResult | null }} */
    const oneCopy = { result: null };
    const execution = await runDraftTransaction(request, oneCopy);
    if (request.retryLocal && request.io && request.snapshot && execution.kind === "committed" && execution.result?.localQuota && execution.result.idbOk &&
      !isMutationFrozen() && await request.io.writeLocal(request.snapshot)) {
      execution.result = oneCopy.result = { revision: execution.result.revision, localOk: true, idbOk: true };
    }
    if (oneCopy.result) noteWriteHealth(oneCopy.result);
    return execution;
  }

  /**
   * @typedef {{ record?: PendingJournalRecord | null, transactionId?: string | null, effect?: unknown, prepared?: DurableSnapshot | null, snapshot?: DurableSnapshot | null, io?: StorageAdapter | null, writePrepared?: boolean, preparedResult?: WriteResult | null, retainRecordOnWriteFailure?: boolean, retainRecordOnReplicaPartial?: boolean, discard?: boolean, forceFinalization?: boolean, retryLocal?: boolean }} DraftTransactionRequest
   */

  /** @param {DraftTransactionRequest} request @param {{ result: WriteResult | null }} oneCopy @returns {Promise<DraftExecutionResult>} */
  async function runDraftTransaction({
    record = null, transactionId = record?.journal?.id || null, effect = null, prepared = null, snapshot = null,
    io = null, writePrepared = true, preparedResult = null, retainRecordOnWriteFailure = false,
    retainRecordOnReplicaPartial = false, discard = false, forceFinalization = false,
  }, oneCopy) {
    const schema = stateSchema(), effectOutcome = schema.normalizeDraftEffectOutcome(effect);
    const txn = prepared ? schema.pendingDraftTransaction(prepared) : null, id = txn?.id || transactionId;
    const ctx = txn ? draftContextFingerprint(txn.previous) : (record?.journal ? draftContextFingerprint(record.journal.liveBase) : null);
    const coordinated = schema.draftEffectRequiresCoordination(effectOutcome);
    // A discarded save never applied its effect, so its marker names no draft.
    const provisional = record || discard ? null : provisionalDraft(effectOutcome.effect);
    /** @param {boolean} restoreEffect @param {boolean} [allowWrites] */
    const settle = (restoreEffect, allowWrites = false) =>
      withDraftWriteLock(() => settlePendingDraftRecord(record, { transactionId: id, effect: effectOutcome, restoreEffect, allowWrites, contextFingerprint: ctx }));
    /** @param {boolean} restoreEffect @param {boolean} [allowWrites] */
    const close = async (restoreEffect, allowWrites = false) => {
      if (!id) return { settled: clearPendingJournal(record), hadWrites: false };
      if (!DraftStore.beginClose(id, provisional).ok) return { settled: false, hadWrites: false, closeFailed: true };
      return settle(restoreEffect, allowWrites);
    };
    if (discard) {
      const closed = await close(false, true);
      return closed.settled
        ? { kind: "discarded", accepted: false, rejected: false, settled: true, closed, snapshot: null, result: null }
        : { kind: "close-failed", accepted: false, rejected: false, settled: false, closed, snapshot: null, result: null };
    }
    const adapter = requireAdapter(io, "executeDraftTransaction");
    if (!prepared || !snapshot) throw new TypeError("executeDraftTransaction requires prepared and final snapshots");
    const marked = coordinated ? DraftStore.beginClose(id, provisional) : null;
    if (marked && !marked.ok) {
      // Another tab can take the room after the room check. Without a journal nothing is written yet, so the save ends here;
      // what other tabs staged under its dropped journal still has to land.
      const noRoom = !record && writePrepared && !!marked.quota;
      const settled = noRoom && (await settle(false, true)).settled;
      return { kind: "close-failed", accepted: false, rejected: false, settled, noRoom, closeFailed: true, snapshot: prepared, result: preparedResult };
    }
    const preState = pendingJournalEffectState(effectOutcome), prePending = pendingDraftRelatedState(effectOutcome, id, ctx);
    if (writePrepared && (preState.status === "conflict" || prePending.entries.length || prePending.invalid.length)) {
      const closed = await close(false, true);
      return { kind: "precondition-rejected", accepted: false, rejected: true, settled: closed.settled, closed, snapshot: null, result: null };
    }
    let result = preparedResult;
    if (writePrepared) {
      result = await writeSnapshot(prepared, adapter, oneCopy);
      if (retainRecordOnReplicaPartial && result.localOk !== result.idbOk) {
        return { kind: "write-partial-retained", accepted: false, rejected: false, settled: false, snapshot: prepared, result };
      }
      if (!(result.localOk || result.idbOk)) {
        let closed = null;
        if (retainRecordOnWriteFailure) { if (coordinated && id) await withDraftWriteLock(() => DraftStore.endClose(id)); }
        else closed = await close(false, true);
        return { kind: "write-failed", accepted: false, rejected: false, settled: !!closed?.settled, closed, snapshot: prepared, result };
      }
    }
    return finalizeDraftTransaction({
      prepared, snapshot, effectOutcome, io: adapter, id, ctx, coordinated, close, result, wrotePrepared: writePrepared,
      checked: writePrepared ? pendingJournalEffectState(effectOutcome) : preState,
      provisionalResult: result || { revision: readRevision(prepared), localOk: !writePrepared, idbOk: !writePrepared },
      forceFinalization, oneCopy,
    });
  }

  /** @param {{ prepared: DurableSnapshot, snapshot: DurableSnapshot, effectOutcome: DraftEffectOutcome, io: StorageAdapter, id: string | null, ctx: string | null, coordinated: boolean, close: (r: boolean, a?: boolean) => Promise<DraftCloseResult>, checked: { status: string }, result: WriteResult | null, provisionalResult: WriteResult, forceFinalization: boolean, wrotePrepared: boolean, oneCopy: { result: WriteResult | null } }} args @returns {Promise<DraftExecutionResult>} */
  async function finalizeDraftTransaction({ prepared, snapshot, effectOutcome, io, id, ctx, coordinated, close, checked, result, provisionalResult, forceFinalization, wrotePrepared, oneCopy }) {
    const settlement = await settleAppliedDraftTransaction({
      prepared, finalized: snapshot, effect: effectOutcome, checked, io, provisionalResult, wrotePrepared, oneCopy,
      forceFinalization: forceFinalization && provisionalResult.localOk && provisionalResult.idbOk,
    });
    if (!settlement.accepted) {
      if (settlement.settled) {
        const closed = await close(true);
        return { kind: "rejected", accepted: false, rejected: true, settled: closed.settled, closed, snapshot: settlement.snapshot, result: settlement.result };
      }
      return { kind: "rejected", accepted: false, rejected: true, settled: false, snapshot: settlement.snapshot, result: settlement.result };
    }
    if (settlement.deferred) {
      return { kind: "settlement-deferred", accepted: true, rejected: false, deferred: true, settled: false, snapshot: settlement.snapshot, result: settlement.result, finalizationResult: settlement.finalizationResult, applied: settlement.applied };
    }
    const closed = await close(false);
    if (coordinated && (closed.hadWrites || !pendingDraftSettlementAccepted(effectOutcome, id, ctx))) {
      const comp = await compensatePendingDraftTransaction(prepared, io, id, effectOutcome, oneCopy);
      if (comp.settled) {
        const restored = await close(true);
        return { kind: "compensated", accepted: false, rejected: true, settled: restored.settled, closed, restored, snapshot: comp.snapshot, result: comp.result };
      }
      if (closed.conflict) return { kind: "rejected", accepted: false, rejected: true, settled: false, closed, snapshot: comp.snapshot, result: comp.result };
      const rolledBack = !!(comp.result?.localOk || comp.result?.idbOk);
      return { kind: "close-deferred", accepted: !rolledBack, rejected: rolledBack, deferred: true, settled: false, snapshot: rolledBack ? comp.snapshot : snapshot, result: settlement.result || result, closed };
    }
    if (!closed.settled) return { kind: "close-deferred", accepted: true, rejected: false, deferred: true, settled: false, snapshot, result: settlement.result || result, closed };
    return { kind: "committed", accepted: true, rejected: false, settled: true, snapshot, result: settlement.result || result, closed };
  }

  /** @param {PendingJournalRecord} record */
  const discardJournal = (record) => executeDraftTransaction({ record, transactionId: record.journal.id, effect: record.journal.effectOutcome, discard: true });

  // --- Enqueue State Change ---

  /** @param {PendingJournalRecord} rec @param {DurableSnapshot} proposal @returns {{ ok: true, record: PendingJournalRecord } | { ok: false, cleanupPending: boolean, quota: boolean }} */
  function rewritePreflightJournal(rec, proposal) {
    let rebasedRaw = null, attempted = false, cleanupPending = false, quota = false;
    const cur = lsGet(rec.key);
    if (cur.ok && cur.raw === rec.raw) {
      const parsed = parseJson(rec.raw);
      if (parsed.ok && isPlainStateObject(parsed.value)) {
        parsed.value.proposal = unversionedSnapshot(proposal);
        delete parsed.value.preflightPending;
        rebasedRaw = JSON.stringify(parsed.value);
        attempted = true;
        const wrote = lsSet(rec.key, rebasedRaw);
        if (!wrote.ok) { quota = wrote.quota; console.warn("pending rebase journal failed", wrote.error); }
        else {
          const rb = lsGet(rec.key);
          if (!rb.ok) console.warn("pending rebase journal failed", rb.error);
          else if (rb.raw === rebasedRaw) { const dec = decodePendingJournal(rec.key, rebasedRaw); if (dec) return { ok: true, record: dec }; }
        }
      }
    } else if (!cur.ok) console.warn("pending rebase journal failed", cur.error);
    else if (cur.raw !== null) cleanupPending = true;

    if (attempted) {
      const check = lsGet(rec.key);
      if (!check.ok) cleanupPending = true;
      else if (check.raw === rec.raw || check.raw === rebasedRaw) {
        if (check.raw !== null) lsDel(rec.key);
        const after = lsGet(rec.key);
        cleanupPending = !after.ok || after.raw !== null;
      } else if (check.raw !== null) cleanupPending = true;
    }
    return { ok: false, cleanupPending, quota };
  }

  /** @param {DraftExecutionResult} ex @param {{ head: DurableSnapshot, frozenLiveBase: DurableSnapshot, snapshot: DurableSnapshot, prepared: DurableSnapshot, cid: string | null }} ctx */
  function mapDraftExecutionToOutcome(ex, { head, frozenLiveBase, snapshot, prepared, cid }) {
    const rev = readRevision(head);
    switch (ex.kind) {
      case "discarded": return { revision: rev, localOk: false, idbOk: false, conflict: true };
      case "close-failed": {
        const failed = { revision: rev, localOk: false, idbOk: false, journalFailed: ex.noRoom, draftConflict: true, closeFailed: true, pendingJournalCleanup: !ex.settled, pendingJournalId: cid };
        if (ex.noRoom) noteWriteHealth(failed);
        return failed;
      }
      case "precondition-rejected": return { revision: rev, localOk: false, idbOk: false, draftConflict: true, pendingJournalCleanup: !ex.settled, pendingJournalId: cid };
      case "write-failed": return Object.assign({}, ex.result, { pendingJournalCleanup: !ex.settled, pendingJournalId: cid });
      case "write-partial-retained": return Object.assign({}, ex.result, { pendingJournalCleanup: true, pendingJournalId: cid, customMutationPending: true });
      case "rejected":
      case "compensated":
        if (ex.settled && ex.snapshot) { persistHead = cloneSnapshot(ex.snapshot); hostCallback("applyAcceptedSnapshot")(frozenLiveBase, ex.snapshot); }
        return { revision: ex.result?.revision ?? rev, localOk: false, idbOk: false, draftConflict: !!ex.rejected, compensationPending: !ex.settled, compensationLocalOk: !!ex.result?.localOk, compensationIdbOk: !!ex.result?.idbOk, pendingJournalId: cid };
      case "settlement-deferred":
        persistHead = cloneSnapshot(prepared); hostCallback("applyAcceptedSnapshot")(frozenLiveBase, snapshot);
        return Object.assign({}, ex.result, { accepted: true, deferred: true, finalizationPending: true, pendingJournalId: cid });
      case "close-deferred":
        if (ex.snapshot) { persistHead = cloneSnapshot(ex.snapshot); hostCallback("applyAcceptedSnapshot")(frozenLiveBase, ex.snapshot); }
        return ex.accepted
          ? Object.assign({}, ex.result, { accepted: true, deferred: true, finalizationPending: true, pendingJournalId: cid })
          : { revision: ex.result?.revision ?? rev, localOk: false, idbOk: false, draftConflict: true, compensationPending: true, pendingJournalId: cid };
      case "committed":
        persistHead = cloneSnapshot(snapshot); hostCallback("applyAcceptedSnapshot")(frozenLiveBase, snapshot);
        return Object.assign({ accepted: true, pendingJournalId: cid }, ex.result);
      default: return assertNever(ex);
    }
  }

  /** @param {Record<string, any>} ctx */
  async function runLockedEnqueue(ctx) {
    const { adapter, frozenBase, frozenLiveBase, frozenProposal, frozenEffectOutcome, frozenReconcileSessionIds, frozenDayRenames, cancelUnstarted, options } = ctx;
    /** @type {PendingJournalRecord | null} */
    let pendingRecord = ctx.pendingRecord;
    let workingProposal = cloneSnapshot(frozenProposal);
    // The transaction keeps the id of a journal it later does without: draft writes may be staged under it.
    const cid = pendingRecord?.journal.id || null;
    /** @param {Record<string, any>} res @param {boolean} [cleanup] */
    const discardPending = async (res, cleanup = false) => {
      const pendingJournalId = pendingRecord?.journal.id || null;
      const discarded = await executeDraftTransaction({ record: pendingRecord, transactionId: cid, effect: frozenEffectOutcome, discard: true });
      return Object.assign({}, res, { pendingJournalCleanup: cleanup || !discarded.settled, pendingJournalId });
    };
    if (adapter === storageIO && isMutationFrozen()) return cancelUnstarted();
    let head = cloneSnapshot(persistHead || frozenBase);
    if (adapter === storageIO) {
      const refreshed = await refreshPersistenceHead();
      if (isMutationFrozen()) return cancelUnstarted();
      if (refreshed.conflict) { console.warn("storage write blocked by an unresolved concurrent snapshot"); return discardPending({ revision: readRevision(head), localOk: false, idbOk: false, conflict: true }); }
      head = refreshed.head || head;
    }
    const rev = readRevision(head);
    if (options.expectedSetupDraftRaw !== undefined && hostCallback("readSetupDraftRaw")() !== options.expectedSetupDraftRaw) {
      return discardPending({ revision: rev, localOk: false, idbOk: false, conflict: true, setupDraftConflict: true });
    }
    if (setupActivationAlreadyCommitted(head, frozenProposal, options.expectedSetupDraftRaw)) {
      const discarded = await executeDraftTransaction({ record: pendingRecord, transactionId: cid, effect: frozenEffectOutcome, discard: true });
      return { revision: rev, localOk: true, idbOk: true, alreadyCommitted: true, pendingJournalCleanup: !discarded.settled };
    }
    if (options.preflight) {
      const checked = await options.preflight({ head: cloneSnapshot(head), proposal: cloneSnapshot(workingProposal) });
      if (adapter === storageIO && isMutationFrozen()) return cancelUnstarted();
      if (checked?.proposal) workingProposal = cloneSnapshot(checked.proposal);
      if (!checked?.reject && pendingRecord && !pendingRecord.journal.customMutationIntent && (checked?.proposal || pendingRecord.journal.preflightPending)) {
        const rebased = rewritePreflightJournal(pendingRecord, workingProposal);
        if (rebased.ok) pendingRecord = rebased.record;
        else if (rebased.quota && !rebased.cleanupPending && localStorageHasRoom(workingProposal, frozenEffectOutcome)) pendingRecord = null;
        else return discardPending({ revision: rev, localOk: false, idbOk: false, journalFailed: true }, rebased.cleanupPending);
      }
      if (checked?.reject) return discardPending(Object.assign({ revision: rev, localOk: false, idbOk: false }, checked.result || { conflict: true }));
    }
    const badPre =
      (options.expectedStorageRevision !== undefined && rev !== options.expectedStorageRevision) ? { conflict: true, staleRevision: true } :
      (options.expectedProgramId && head?.programMeta?.id !== options.expectedProgramId) ? { duplicate: true } :
      (options.expectedProgramFingerprint && draftProgramFingerprint(head) !== options.expectedProgramFingerprint) ? { duplicate: true } :
      (options.expectedBlockId !== undefined && snapshotBlockId(head) !== options.expectedBlockId) ? { duplicate: true, staleBlock: true } :
      (options.expectedFirstRunEmpty && (head?.programMeta?.onboarded || head?.log?.length || head?.programHistory?.length)) ? { duplicate: true, ineligible: true } :
      (options.expectedDraftId !== undefined && hasDraftMismatch(options.expectedDraftId)) ? { draftConflict: true } : null;
    if (badPre) return discardPending(Object.assign({ revision: rev, localOk: false, idbOk: false }, badPre));
    const schema = stateSchema();
    if (pendingRecord && (schema.draftEffectRequiresCoordination(frozenEffectOutcome) || options.recoveryTransaction)) {
      const armed = armPendingJournalRollback(pendingRecord, head, { forceRollback: options.recoveryTransaction });
      if (armed.record) pendingRecord = armed.record;
      else if (armed.quota && clearPendingJournal(pendingRecord) && localStorageHasRoom(workingProposal, frozenEffectOutcome)) pendingRecord = null;
      else return discardPending({ revision: rev, localOk: false, idbOk: false, draftConflict: true, journalFailed: true });
    }
    const snapshot = stateSnapshotForHead(frozenBase, frozenLiveBase, workingProposal, head, {
      replace: options.replace, reconcileSessionIds: frozenReconcileSessionIds, dayRenames: frozenDayRenames,
      expectedFirstRunEmpty: options.expectedFirstRunEmpty, sharedRebaseSeed: cid,
    });
    if (missingCustomProgramReference(head, snapshot, { replace: options.replace })) {
      return discardPending({ revision: rev, localOk: false, idbOk: false, conflict: true, stale: true, code: "missing_custom_definition" });
    }
    if (!schema.isValidStateShape(snapshot)) return discardPending({ revision: rev, localOk: false, idbOk: false, conflict: true, stateInvalid: true, code: "invalid-state" });
    const prepared = preparePendingDraftTransaction(snapshot, head, frozenEffectOutcome.effect, cid || undefined);
    if (adapter === storageIO && isMutationFrozen()) return cancelUnstarted();
    const execution = await executeDraftTransaction({
      record: pendingRecord, transactionId: schema.pendingDraftTransaction(prepared)?.id || cid, effect: frozenEffectOutcome,
      prepared, snapshot, io: adapter, writePrepared: true,
      retainRecordOnReplicaPartial: !!pendingRecord?.journal.customMutationIntent, forceFinalization: options.recoveryTransaction,
      retryLocal: !!pendingRecord,
    });
    return mapDraftExecutionToOutcome(execution, { head, frozenLiveBase, snapshot, prepared, cid: pendingRecord?.journal.id || null });
  }

  /** @param {DurableSnapshot} base @param {DurableSnapshot} proposal @param {StorageAdapter} [io] @param {Record<string, any>} [options] */
  function enqueueStateChange(base, proposal, io = storageIO, options = {}) {
    const adapter = requireAdapter(io, "enqueueStateChange"), schema = stateSchema();
    const {
      replace = false, liveBase = base, expectedProgramId = null, expectedProgramFingerprint = null,
      expectedBlockId = undefined, expectedStorageRevision = undefined, expectedFirstRunEmpty = false,
      expectedSetupDraftRaw = undefined, expectedDraftId = undefined, reconcileSessionIds = [], dayRenames = [], effect = null,
      preflight = null, preflightJournalPending = undefined, recoveryTransaction = false, customMutationIntent = null,
    } = options;
    const reject = (/** @type {Record<string, any>} */ extra) => Promise.resolve(normalizeDurableOutcome(Object.assign({ revision: readRevision(base), localOk: false, idbOk: false }, extra)));
    if (adapter === storageIO && isMutationFrozen()) return reject({ conflict: true, transferFrozen: true, code: "install-transfer-frozen" });
    const frozenBase = cloneSnapshot(base), frozenLiveBase = cloneSnapshot(liveBase), frozenProposal = cloneSnapshot(proposal);
    const frozenEffectOutcome = schema.normalizeDraftEffectOutcome(effect);
    if (!schema.isValidStateShape(frozenBase) || !schema.isValidStateShape(frozenLiveBase) || !schema.isValidStateShape(frozenProposal)) {
      return reject({ conflict: true, stateInvalid: true, code: "invalid-state" });
    }
    const frozenReconcileSessionIds = normalizeJournalSessionIds(reconcileSessionIds), frozenDayRenames = normalizeJournalDayRenames(dayRenames);
    if (frozenReconcileSessionIds == null || frozenDayRenames == null) return reject({ conflict: true, journalMetadataInvalid: true });
    if (frozenEffectOutcome.status === DRAFT_EFFECT_INVALID) return reject({ draftConflict: true, effectInvalid: true, effectReason: frozenEffectOutcome.reason });
    const journaled = adapter === storageIO ? writePendingJournal(frozenBase, frozenLiveBase, frozenProposal, {
      replace, expectedProgramId, expectedProgramFingerprint, expectedBlockId, expectedStorageRevision, expectedFirstRunEmpty,
      reconcileSessionIds: frozenReconcileSessionIds, dayRenames: frozenDayRenames, effectOutcome: frozenEffectOutcome, recoveryTransaction,
      preflightPending: (preflightJournalPending === undefined ? !!preflight : preflightJournalPending === true) && !customMutationIntent,
      customMutationIntent,
    }) : null;
    const pendingRecord = journaled?.record || null;
    // A journal is three copies of the state. When only the journal does not fit, the save goes ahead without one.
    if (journaled && !pendingRecord && !(journaled.quota && localStorageHasRoom(frozenProposal, frozenEffectOutcome))) {
      const failed = { revision: readRevision(frozenBase), localOk: false, idbOk: false, journalFailed: true, draftConflict: frozenEffectOutcome.effect?.required === true || undefined };
      noteWriteHealth(failed);
      return Promise.resolve(normalizeDurableOutcome(failed));
    }
    const cancelUnstarted = () => {
      const tid = pendingRecord?.journal.id || null;
      const rel = tid ? DraftStore.related(tid) : { entries: [], invalid: [] };
      const cleared = !rel.entries.length && !rel.invalid.length && clearPendingJournal(pendingRecord);
      return { revision: readRevision(frozenBase), localOk: false, idbOk: false, conflict: true, transferFrozen: true, code: "install-transfer-frozen", pendingJournalCleanup: !cleared };
    };
    return enqueueWrite(() => withStorageLock(adapter, () => runLockedEnqueue({
      adapter, frozenBase, frozenLiveBase, frozenProposal, frozenEffectOutcome, frozenReconcileSessionIds, frozenDayRenames, pendingRecord, cancelUnstarted,
      options: { replace, expectedProgramId, expectedProgramFingerprint, expectedBlockId, expectedStorageRevision, expectedFirstRunEmpty, expectedSetupDraftRaw, expectedDraftId, preflight, recoveryTransaction },
    }), { onFrozen: cancelUnstarted })).then((res) => normalizeDurableOutcome(res));
  }

  /** @param {string} raw */
  async function settleCommittedSetupActivation(raw) {
    return withStorageLock(storageIO, async () => {
      const refreshed = await refreshPersistenceHead(), head = refreshed.head || persistHead, schema = stateSchema();
      if (refreshed.conflict || typeof raw !== "string" ||
        !schema.setupActivationMatches(head?.[STORAGE_SETUP_TXN], raw, head?.programMeta?.id, SETUP_MARKER_MAX_RAW, schema.isDraftRecord)) {
        return normalizeDurableOutcome({ revision: readRevision(head), localOk: false, idbOk: false, conflict: true, setupDraftConflict: true });
      }
      let pendingJournalCleanup = false;
      for (const record of readPendingJournal().entries) {
        if (!inheritsSetupReceipt(record.journal) && setupActivationAlreadyCommitted(head, record.journal.proposal, raw) &&
          !(await discardJournal(record)).settled) pendingJournalCleanup = true;
      }
      if (!(await settleOrphanDraftArtifacts(head)).settled) pendingJournalCleanup = true;
      return normalizeDurableOutcome({ revision: readRevision(head), localOk: true, idbOk: true, alreadyCommitted: true, pendingJournalCleanup });
    });
  }

  // --- Boot Replay & Resolution ---

  /** @param {string} reason @returns {Promise<SnapshotDecision>} */
  const unresolvedBoot = async (reason) => ({ kind: "unresolved", reason, local: readLocalStatus(), idb: await readIdbStatus() });

  /** @param {PendingJournalRecord} record @param {DurableSnapshot | null} head @returns {Promise<{ ok: true, head: DurableSnapshot } | { ok: false, decision: SnapshotDecision }>} */
  async function replayCustomMutationIntent(record, head) {
    const journal = record.journal, resolveIntent = host?.resolveCustomMutationIntent;
    if (!resolveIntent) return { ok: false, decision: await unresolvedBoot("custom-mutation-recovery-unavailable") };
    let resolution = null;
    try { resolution = await resolveIntent({ head: cloneSnapshot(head || journal.base), journal: cloneSnapshot(journal) }); }
    catch (error) { storageHealth.lastError = error; }
    if (!resolution?.ok || !resolution.snapshot || !resolution.verify) return { ok: false, decision: await unresolvedBoot("custom-mutation-intent-invalid") };
    const candidate = cloneSnapshot(resolution.snapshot), schema = stateSchema(), verifyFn = resolution.verify;
    if (!schema.isValidStateShape(candidate) || schema.pendingDraftTransaction(candidate)) return { ok: false, decision: await unresolvedBoot("custom-mutation-candidate-invalid") };
    if (!storageSnapshotsEqual(candidate, head)) {
      const rev = readRevision(head);
      if (rev >= Number.MAX_SAFE_INTEGER) return { ok: false, decision: await unresolvedBoot("custom-mutation-revision-exhausted") };
      candidate[STORAGE_REV] = rev + 1;
    }
    let safe = null;
    try { safe = await verifyFn(cloneSnapshot(candidate)); } catch (error) { storageHealth.lastError = error; }
    if (!safe?.ok) return { ok: false, decision: await unresolvedBoot(safe?.code || "custom-mutation-candidate-unsafe") };
    const healed = await ensureBothReplicasHold(candidate, async (snap) => {
      try { return !!(await verifyFn(cloneSnapshot(snap)))?.ok; } catch (error) { storageHealth.lastError = error; return false; }
    });
    if (!healed.ok) return { ok: false, decision: { kind: "unresolved", reason: "custom-mutation-recovery-write-failed", local: healed.local, idb: healed.idb } };
    const currentRecord = readPendingJournal().entries.find((item) => item.journal.id === journal.id);
    if (!currentRecord || currentRecord.raw !== record.raw) return { ok: false, decision: await unresolvedBoot("custom-mutation-journal-changed") };
    if (!(await discardJournal(currentRecord)).settled) return { ok: false, decision: await unresolvedBoot("custom-mutation-journal-pending") };
    return { ok: true, head: candidate };
  }

  /** @param {PendingJournalRecord} record @param {DurableSnapshot | null} head @returns {{ kind: "custom-intent" } | { kind: "discard", failReason: string, draftConflict: boolean } | { kind: "finish-successor" } | { kind: "replay", snapshot: DurableSnapshot, journalHead: DurableSnapshot }} */
  function classifyBootJournalAction(record, head) {
    const j = record.journal;
    if (j.customMutationIntent) return { kind: "custom-intent" };
    if (j.preflightPending) return { kind: "discard", failReason: "preflight-pending-journal", draftConflict: true };
    if (j.effectOutcome.status === DRAFT_EFFECT_INVALID) return { kind: "discard", failReason: "pending-transaction", draftConflict: true };
    if ((!inheritsSetupReceipt(j) && setupActivationAlreadyCommitted(head, j.proposal, j.proposal?.[STORAGE_SETUP_TXN]?.raw)) ||
      isAmbiguousLegacyRecoveryJournalMutation(j) ||
      (isRecoveryJournalAttempt(j) && (!j.rollback || hostCallback("blockStartDraftGuard")(head))) ||
      j.transitionPayloadMalformed) return { kind: "discard", failReason: "pending-transaction", draftConflict: false };
    if (j.rollback && head) {
      const cand = stateSnapshotForHead(j.base, j.liveBase, j.proposal, j.rollback, {
        replace: j.replace, reconcileSessionIds: j.reconcileSessionIds, dayRenames: j.dayRenames, expectedFirstRunEmpty: j.expectedFirstRunEmpty, sharedRebaseSeed: j.id,
      });
      if (!missingCustomProgramReference(j.base, cand, { replace: j.replace }) && readRevision(cand) === readRevision(head) && storageSnapshotsEqual(cand, head)) {
        return { kind: "finish-successor" };
      }
    }
    const stale =
      (transitionJournalAttempt(j.proposal, j.base) && !isCoherentTransitionProposal(j.proposal, j.base) && !isCoherentLegacyReplacement(j.proposal, j.base)) ||
      (!!j.expectedProgramId && head?.programMeta?.id !== j.expectedProgramId) ||
      (!!j.expectedProgramFingerprint && draftProgramFingerprint(head) !== j.expectedProgramFingerprint) ||
      (j.expectedBlockId !== undefined && snapshotBlockId(head) !== j.expectedBlockId) ||
      (j.expectedStorageRevision !== null && readRevision(head) !== j.expectedStorageRevision) ||
      (j.expectedFirstRunEmpty && !!(head?.programMeta?.onboarded || head?.log?.length || head?.programHistory?.length));
    if (stale) return { kind: "discard", failReason: "pending-transaction", draftConflict: false };
    const journalHead = head || cloneSnapshot(j.base);
    const snapshot = stateSnapshotForHead(j.base, j.liveBase, j.proposal, journalHead, {
      replace: j.replace, reconcileSessionIds: j.reconcileSessionIds, dayRenames: j.dayRenames, expectedFirstRunEmpty: j.expectedFirstRunEmpty, sharedRebaseSeed: j.id,
    });
    if (missingCustomProgramReference(j.base, snapshot, { replace: j.replace }) || missingCustomProgramReference(journalHead, snapshot, { replace: j.replace })) {
      return { kind: "discard", failReason: "pending-transaction", draftConflict: true };
    }
    return { kind: "replay", snapshot, journalHead };
  }

  /** @param {SnapshotDecision | null} [candidate] @returns {Promise<SnapshotDecision>} */
  async function resolveBootReplicasLocked(candidate = null) {
    clearRoomFillers();
    const local = readLocalStatus(), idb = await readIdbStatus();
    let decision = chooseSnapshot(local, idb);
    if (decision.kind === "unresolved") {
      const sel = candidate?.kind === "chosen" && (candidate.source === "local" || candidate.source === "idb")
        ? (candidate.source === "local" ? decision.local : decision.idb) : null;
      if (candidate?.kind !== "chosen" || sel?.status !== "valid" || !storageSnapshotsEqual(sel.parsed, candidate.snapshot)) return decision;
      decision = { kind: "chosen", snapshot: cloneSnapshot(candidate.snapshot), source: candidate.source, heal: candidate.source === "local" ? "idb" : "local" };
    }
    if (decision.kind === "chosen") {
      let normalized;
      try { normalized = await hostCallback("normalizeRecoveryCarrierSnapshot")(decision.snapshot, sourceReplicaForCarrierDecision(decision, local, idb)); }
      catch (error) { storageHealth.lastError = error; normalized = { kind: "full-recovery" }; }
      if (normalized.kind === "full-recovery") {
        return { kind: "unresolved", reason: "no-valid", local: { status: "invalid", raw: local.raw, parsed: local.parsed }, idb: { status: "invalid", raw: idb.raw, parsed: idb.parsed } };
      }
      if (normalized.kind === "known" && normalized.snapshot) { decision.snapshot = normalized.snapshot; decision.recoveryChanged = !!normalized.changed; }
    }
    const terminal = (/** @type {DraftExecutionResult} */ ex) => ex.settled && (ex.kind === "committed" || ex.kind === "rejected" || ex.kind === "compensated");
    let head = decision.kind === "first-run" ? null : cloneSnapshot(decision.snapshot), replayed = false, draftConflict = false;
    const storedTxn = head ? stateSchema().pendingDraftTransaction(head) : null;
    if (storedTxn && head) {
      const finalized = cloneSnapshot(head); delete finalized[STORAGE_DRAFT_TXN];
      const storedRecord = readPendingJournal().entries.find((r) => r.journal.id === storedTxn.id) || null;
      const ex = await executeDraftTransaction({ record: storedRecord, transactionId: storedTxn.id, effect: storedTxn.effect, prepared: head, snapshot: finalized, io: storageIO, writePrepared: false, preparedResult: { revision: readRevision(head), localOk: true, idbOk: true } });
      if (!terminal(ex) || !ex.snapshot) return unresolvedBoot("pending-transaction");
      head = ex.snapshot; draftConflict = ex.kind !== "committed"; replayed = true; decision = { kind: "chosen", snapshot: head, source: "pending" };
    }
    const pending = readPendingJournal();
    for (const inv of pending.invalid) clearPendingJournal(inv);
    for (const record of pending.entries) {
      const action = classifyBootJournalAction(record, head);
      if (action.kind === "custom-intent") {
        const res = await replayCustomMutationIntent(record, head);
        if (!res.ok) return res.decision;
        head = res.head; replayed = true; continue;
      }
      if (action.kind === "discard") {
        if (!(await discardJournal(record)).settled) return unresolvedBoot(action.failReason);
        if (action.draftConflict) draftConflict = true; continue;
      }
      if (action.kind === "finish-successor") {
        const repaired = await withDraftWriteLock(() => {
          // Related writes witness an interrupted rollback, not a settled successor.
          const related = pendingDraftRelatedState(record.journal.effectOutcome, record.journal.id, draftContextFingerprint(record.journal.rollback));
          if (related.entries.length || related.invalid.length) return true;
          const receipt = record.journal.effectOutcome.effect, cp = DraftStore.readV2Checkpoint();
          const expected = workoutDraft()?.parse(receipt?.expectedRaw ?? null);
          if (receipt?.kind !== "clear-draft" || expected?.kind !== "valid" || cp.status !== "valid" ||
            cp.value.kind !== "tombstone" || cp.value.draftId !== expected.draft.draftId ||
            cp.value.revision !== expected.draft.revision || cp.value.programFingerprint !== expected.draft.program.programFingerprint) return true;
          const current = DraftStore.readCanonicalStatus();
          if (current.status !== "ok") return false;
          if (current.raw == null) return true;
          retainDraftRecovery(current.raw, "canonical-overwrite-before-state-transaction");
          const retained = lsGet(DRAFT_RECOVERY), parsed = retained.ok && retained.raw ? parseJson(retained.raw) : null;
          if (!parsed?.ok || !isPlainStateObject(parsed.value) || parsed.value.raw !== current.raw) return false;
          return DraftStore.publishCanonical(null);
        });
        if (!repaired) return unresolvedBoot("pending-transaction");
        const prepared = preparePendingDraftTransaction(/** @type {DurableSnapshot} */ (head), /** @type {DurableSnapshot} */ (record.journal.rollback), record.journal.effectOutcome, record.journal.id);
        const ex = await executeDraftTransaction({ record, transactionId: record.journal.id, effect: record.journal.effectOutcome, prepared, snapshot: head, io: storageIO, writePrepared: false, preparedResult: { revision: readRevision(head), localOk: true, idbOk: true } });
        if (!terminal(ex)) return unresolvedBoot("pending-transaction");
        head = ex.snapshot; if (ex.kind !== "committed") draftConflict = true; replayed = true; continue;
      }
      const prepared = preparePendingDraftTransaction(action.snapshot, action.journalHead, record.journal.effectOutcome, record.journal.id);
      const ex = await executeDraftTransaction({ record, transactionId: record.journal.id, effect: record.journal.effectOutcome, prepared, snapshot: action.snapshot, io: storageIO, writePrepared: true, retainRecordOnWriteFailure: true });
      if (ex.kind === "write-failed") break;
      if (ex.kind === "precondition-rejected") { if (!ex.settled) return unresolvedBoot("pending-transaction"); draftConflict = true; continue; }
      if (!terminal(ex)) return unresolvedBoot("pending-transaction");
      head = ex.snapshot; if (ex.kind !== "committed") draftConflict = true; replayed = true;
    }
    if (!(await settleOrphanDraftArtifacts(head)).settled) return unresolvedBoot("pending-transaction");
    if (replayed && head) return { kind: "chosen", snapshot: head, source: "pending", draftConflict, recoveryChanged: decision.kind === "chosen" ? !!decision.recoveryChanged : false };
    if (decision.kind === "chosen" && decision.heal && !decision.recoveryChanged) await writeSnapshot(cloneSnapshot(decision.snapshot), storageIO);
    return Object.assign({}, decision, { draftConflict });
  }

  /** @param {string} name @param {unknown} [payload] */
  async function runDurableStateTestHook(name, payload) {
    const hook = globalRoot.__repforgeDurableStateTestHooks?.[name];
    if (hook) await hook(payload);
  }

  // --- Already-Committed Settlement Endpoints ---

  /** @param {{ verify?: (snapshot: DurableSnapshot) => Promise<{ ok?: boolean, code?: string }> | { ok?: boolean, code?: string }, pendingJournalId?: string | null }} [opts] */
  async function settleHistoryAlreadyCommitted({ verify, pendingJournalId = null } = {}) {
    return enqueueWrite(() => withStorageLock(storageIO, async () => {
      await runDurableStateTestHook("durableSettlementLockHeld");
      let refreshed = await refreshPersistenceHead(), head = cloneSnapshot(refreshed.head || persistHead);
      if (refreshed.conflict || !stateSchema().isValidStateShape(head)) {
        return normalizeDurableOutcome({ revision: readRevision(head), localOk: false, idbOk: false, conflict: true, code: "history_settlement_unresolved", head });
      }
      if (nonEmptyStr(pendingJournalId)) {
        const rec = readPendingJournal().entries.find((i) => i.journal.id === pendingJournalId);
        if (rec && !(await discardJournal(rec)).settled) {
          return normalizeDurableOutcome({ revision: readRevision(head), localOk: false, idbOk: false, pendingJournalCleanup: true, code: "history_settlement_pending", head });
        }
        refreshed = await refreshPersistenceHead(); head = cloneSnapshot(refreshed.head || persistHead);
        if (refreshed.conflict || !stateSchema().isValidStateShape(head)) {
          return normalizeDurableOutcome({ revision: readRevision(head), localOk: false, idbOk: false, conflict: true, code: "history_settlement_unresolved", head });
        }
      }
      let checked = null;
      try { checked = verify ? await verify(cloneSnapshot(head)) : null; }
      catch (error) { storageHealth.lastError = error; return normalizeDurableOutcome({ revision: readRevision(head), localOk: false, idbOk: false, conflict: true, code: "history_settlement_unresolved", head }); }
      if (!checked?.ok) return normalizeDurableOutcome({ revision: readRevision(head), localOk: false, idbOk: false, conflict: true, code: checked?.code || "history_settlement_mismatch", head });
      const healed = await ensureBothReplicasHold(head);
      const ownPending = nonEmptyStr(pendingJournalId) && readPendingJournal().entries.some((i) => i.journal.id === pendingJournalId);
      if (!healed.ok || ownPending) {
        return normalizeDurableOutcome({
          revision: readRevision(head), localOk: healed.written.localOk, idbOk: healed.written.idbOk, conflict: true,
          pendingJournalCleanup: ownPending, code: ownPending ? "history_settlement_pending" : "history_settlement_unresolved", head,
        });
      }
      persistHead = cloneSnapshot(head);
      return normalizeDurableOutcome({ revision: readRevision(head), localOk: true, idbOk: true, alreadyCommitted: true, head });
    }));
  }

  /** @param {{ verify?: (snapshot: DurableSnapshot) => Promise<{ ok?: boolean }> | { ok?: boolean }, ownsJournal?: (journal: PendingJournalBody) => boolean }} [opts] */
  async function settleProgramTransitionAlreadyCommitted({ verify, ownsJournal } = {}) {
    if (!verify || !ownsJournal) {
      return normalizeDurableOutcome({ localOk: false, idbOk: false, conflict: true, finalizationPending: true, code: "transition_settlement_verifier_missing" });
    }
    return enqueueWrite(() => withStorageLock(storageIO, async () => {
      await runDurableStateTestHook("durableSettlementLockHeld");
      /** @param {DurableSnapshot | null} head @param {string} code @param {{ localOk?: boolean, idbOk?: boolean, pendingJournalCleanup?: boolean }} [extra] */
      const unresolved = (head, code, extra = {}) => normalizeDurableOutcome({ revision: readRevision(head), localOk: false, idbOk: false, conflict: true, finalizationPending: true, code, head, ...extra });
      /** @param {DurableSnapshot} snap */
      const matches = async (snap) => { try { return (await verify(cloneSnapshot(snap)))?.ok === true; } catch (error) { storageHealth.lastError = error; return false; } };
      const refreshed = await refreshPersistenceHead();
      let head = cloneSnapshot(refreshed.head || persistHead);
      if (refreshed.conflict || !stateSchema().isValidStateShape(head)) return unresolved(head, "transition_settlement_unresolved");
      if (!(await matches(head))) return unresolved(head, "transition_settlement_receipt_mismatch");
      const ownJournals = () => readPendingJournal().entries.filter((r) => { try { return ownsJournal(cloneSnapshot(r.journal)) === true; } catch (error) { storageHealth.lastError = error; return false; } });
      if (readPendingJournal().invalid.length) return unresolved(head, "transition_settlement_journal_invalid", { pendingJournalCleanup: true });
      const healed = await ensureBothReplicasHold(head, matches);
      if (!healed.ok) return unresolved(head, "transition_settlement_unresolved", { localOk: healed.written.localOk, idbOk: healed.written.idbOk, pendingJournalCleanup: ownJournals().length > 0 });
      head = cloneSnapshot(healed.local.parsed);
      for (const rec of ownJournals()) if (!(await discardJournal(rec)).settled) return unresolved(head, "transition_settlement_pending", { localOk: true, idbOk: true, pendingJournalCleanup: true });
      const orphansRemain = () => {
        const jIds = new Set(readPendingJournal().entries.map((i) => i.journal.id));
        return [...DraftStore.closingIds(), ...DraftStore.pending().entries.map((e) => e.value.transactionId)].some((id) => !jIds.has(id));
      };
      if (ownJournals().length || !(await settleOrphanDraftArtifacts(head)).settled || orphansRemain()) {
        return unresolved(head, "transition_settlement_pending", { localOk: true, idbOk: true, pendingJournalCleanup: true });
      }
      const postLocal = readLocalStatus(), postIdb = await readIdbStatus();
      if (!bothReplicasMatch(postLocal, postIdb, head) || !(await matches(/** @type {DurableSnapshot} */ (postLocal.parsed)))) {
        return unresolved(head, "transition_settlement_unresolved");
      }
      adoptHead(head);
      return normalizeDurableOutcome({ revision: readRevision(head), localOk: true, idbOk: true, alreadyCommitted: true, head });
    }));
  }

  /** @param {{ snapshot: DurableSnapshot, recovery: { snapshot?: DurableSnapshot, journalMarker?: CustomMutationRecovery, verify?: (s: DurableSnapshot) => Promise<{ ok?: boolean }> | { ok?: boolean }, code?: string }, record: PendingJournalRecord | null, ownPending: () => PendingJournalRecord | null, setJournalId: (id: string) => void, unresolved: (code: string, head?: DurableSnapshot | null) => Promise<Record<string, any>> }} ctx */
  async function finishCustomSemanticRecovery({ snapshot, recovery, record, ownPending, setJournalId, unresolved }) {
    const schema = stateSchema();
    if (!recovery?.snapshot || !schema.isValidStateShape(recovery.snapshot) || schema.pendingDraftTransaction(recovery.snapshot)) {
      return unresolved("custom_recovery_candidate_invalid", snapshot);
    }
    const candidate = cloneSnapshot(recovery.snapshot);
    if (!storageSnapshotsEqual(candidate, snapshot)) {
      const rev = readRevision(snapshot);
      if (rev >= Number.MAX_SAFE_INTEGER) return unresolved("custom_recovery_revision_exhausted", snapshot);
      candidate[STORAGE_REV] = rev + 1;
    }
    /** @type {PendingJournalRecord | null} */
    let ownedRecord = record;
    if (record) {
      const current = ownPending();
      if (!current || current.raw !== record.raw) return unresolved("custom_settlement_journal_changed", snapshot);
      ownedRecord = current.journal.customMutationIntent ? current : rewritePendingJournalProposal(current, candidate, recovery.journalMarker);
      if (!ownedRecord) return unresolved("custom_recovery_journal_rewrite_failed", snapshot);
    } else {
      const journaled = writePendingJournal(snapshot, snapshot, candidate, { customMutationRecovery: recovery.journalMarker });
      ownedRecord = journaled.record;
      if (ownedRecord) setJournalId(ownedRecord.journal.id);
      else if (!journaled.quota || !localStorageHasRoom(candidate, schema.normalizeDraftEffectOutcome(null))) return unresolved("custom_recovery_journal_write_failed", snapshot);
    }
    if (!(await ensureBothReplicasHold(candidate)).ok) return unresolved("custom_recovery_replica_write_failed", candidate);
    let repairedOk = true;
    if (recovery.verify) {
      try { repairedOk = !!(await recovery.verify(cloneSnapshot(candidate)))?.ok; } catch (error) { storageHealth.lastError = error; repairedOk = false; }
    }
    if (!repairedOk) return unresolved("custom_recovery_candidate_invalid", candidate);
    if (ownedRecord) {
      const current = ownPending();
      if (!current || current.raw !== ownedRecord.raw) return unresolved("custom_settlement_journal_changed", candidate);
      if (!(await discardJournal(current)).settled) return unresolved("custom_settlement_journal_pending", candidate);
    }
    if (!bothReplicasMatch(readLocalStatus(), await readIdbStatus(), candidate) || ownPending()) {
      return unresolved("custom_recovery_replica_write_failed", candidate);
    }
    adoptHead(candidate);
    return normalizeDurableOutcome({ revision: readRevision(candidate), localOk: true, idbOk: true, conflict: true, code: recovery.code || "custom_mutation_recovered", semanticRecovery: true, head: candidate });
  }

  /** @param {{ verify?: (i: { snapshot: DurableSnapshot, journal: PendingJournalBody | null }) => Promise<{ ok?: boolean, code?: string }> | { ok?: boolean, code?: string }, recover?: ((i: { snapshot: DurableSnapshot, journal: PendingJournalBody | null, code: string, stage: string }) => Promise<any> | any) | null, pendingJournalId?: string | null }} [opts] */
  async function settleCustomExerciseMutation({ verify, recover = null, pendingJournalId = null } = {}) {
    if (!verify) return normalizeDurableOutcome({ localOk: false, idbOk: false, conflict: true, code: "custom_settlement_verifier_missing" });
    return enqueueWrite(() => withStorageLock(storageIO, () => runCustomSettlementLocked(verify, recover, pendingJournalId)));
  }

  /** @param {(i: { snapshot: DurableSnapshot, journal: PendingJournalBody | null }) => Promise<{ ok?: boolean, code?: string }> | { ok?: boolean, code?: string }} verify @param {((i: { snapshot: DurableSnapshot, journal: PendingJournalBody | null, code: string, stage: string }) => Promise<any> | any) | null} recover @param {string | null} pendingJournalId */
  async function runCustomSettlementLocked(verify, recover, pendingJournalId) {
    await runDurableStateTestHook("durableSettlementLockHeld", { pendingJournalId });
    let activeJournalId = pendingJournalId;
    const ownPending = () => nonEmptyStr(activeJournalId) ? (readPendingJournal().entries.find((i) => i.journal.id === activeJournalId) || null) : null;
    /** @param {string} code @param {DurableSnapshot | null} [head] */
    const unresolved = async (code, head = null) => {
      const local = readLocalStatus(), idb = await readIdbStatus(), rec = ownPending();
      return normalizeDurableOutcome({ revision: readRevision(head || persistHead), localOk: local.status === "valid", idbOk: idb.status === "valid", deferred: true, pendingJournalCleanup: !!rec, pendingJournalId: rec?.journal.id || undefined, code, head: head && cloneSnapshot(head) });
    };
    const safeVerify = async (/** @type {DurableSnapshot} */ snap, /** @type {PendingJournalBody | null} */ j = null) => {
      try { return await verify({ snapshot: cloneSnapshot(snap), journal: j && cloneSnapshot(j) }); } catch (error) { storageHealth.lastError = error; return null; }
    };
    const safeRecover = async (/** @type {DurableSnapshot} */ snap, /** @type {PendingJournalBody | null} */ j, /** @type {string} */ code, /** @type {string} */ stage) => {
      if (!recover) return null;
      try { return await recover({ snapshot: cloneSnapshot(snap), journal: j && cloneSnapshot(j), code, stage }); } catch (error) { storageHealth.lastError = error; return null; }
    };
    const owner = ownPending();
    if (owner) {
      const owned = await safeVerify(owner.journal.proposal, owner.journal);
      if (owner.journal.customMutationRecovery) {
        if (!(await safeRecover(owner.journal.proposal, owner.journal, owned?.code || "custom_settlement_recovered_owner", "journal"))?.owned) return unresolved("custom_settlement_ownership_mismatch");
      } else if (!owned?.ok) return unresolved(owned?.code || "custom_settlement_ownership_mismatch");
      if (owner.journal.effectOutcome.status !== DRAFT_EFFECT_NONE || owner.journal.recoveryTransaction) return unresolved("custom_settlement_journal_not_custom");
    }
    const schema = stateSchema(), refreshed = await refreshPersistenceHead(), refreshedHead = cloneSnapshot(refreshed.head || persistHead);
    if (refreshed.conflict || !schema.isValidStateShape(refreshedHead) || schema.pendingDraftTransaction(refreshedHead)) return unresolved("custom_settlement_unresolved", refreshedHead);
    const refreshedCheck = await safeVerify(refreshedHead);
    if (owner?.journal.customMutationRecovery || !refreshedCheck?.ok) {
      const recovery = await safeRecover(refreshedHead, owner?.journal || null, refreshedCheck?.code || "custom_settlement_mismatch", "head");
      return recovery?.snapshot
        ? finishCustomSemanticRecovery({ snapshot: refreshedHead, recovery, record: owner, ownPending, setJournalId: (id) => { activeJournalId = id; }, unresolved })
        : unresolved(refreshedCheck?.code || "custom_settlement_mismatch", refreshedHead);
    }
    if (owner) {
      const curOwner = ownPending();
      if (!curOwner || curOwner.raw !== owner.raw) return unresolved("custom_settlement_journal_changed", refreshedHead);
      if (!(await discardJournal(curOwner)).settled) return unresolved("custom_settlement_journal_pending", refreshedHead);
    }
    const decision = chooseSnapshot(readLocalStatus(), await readIdbStatus());
    if (decision.kind !== "chosen" || !schema.isValidStateShape(decision.snapshot) || schema.pendingDraftTransaction(decision.snapshot)) return unresolved("custom_settlement_unresolved");
    let head = cloneSnapshot(decision.snapshot), lastCode = null;
    const checked = await safeVerify(head);
    if (!checked?.ok) return unresolved(checked?.code || "custom_settlement_mismatch", head);
    if (ownPending()) return unresolved("custom_settlement_journal_pending", head);
    const healed = await ensureBothReplicasHold(head, async (snap) => { const v = await safeVerify(snap); lastCode = v?.code || null; return !!v?.ok; });
    if (!healed.ok || ownPending()) return unresolved(ownPending() ? "custom_settlement_journal_pending" : (lastCode || "custom_settlement_replica_write_failed"), head);
    head = cloneSnapshot(healed.local.parsed);
    adoptHead(head);
    return normalizeDurableOutcome({ revision: readRevision(head), localOk: true, idbOk: true, alreadyCommitted: true, head });
  }

  async function settlePendingJournal() {
    const before = readPendingJournal();
    if (!before.entries.length && !before.invalid.length) {
      return normalizeDurableOutcome({ localOk: false, idbOk: false, pendingJournalCleanup: true, code: "journal_cleanup_pending" });
    }
    const decision = await withStorageLock(storageIO, () => resolveBootReplicasLocked(null));
    const remaining = readPendingJournal(), snapshot = (decision.kind === "chosen" ? decision.snapshot : null) || persistHead;
    if (decision.kind === "unresolved" || remaining.entries.length || remaining.invalid.length) {
      return normalizeDurableOutcome({ revision: readRevision(snapshot), localOk: false, idbOk: false, pendingJournalCleanup: true, code: "journal_cleanup_pending" });
    }
    return normalizeDurableOutcome({ revision: readRevision(snapshot), localOk: true, idbOk: true, alreadyCommitted: true });
  }

  // --- Recovery-Journal & Transition Provenance Coherence ---

  /** @param {DurableSnapshot} s @returns {{ records: any[], quarantine: any[] } | null} */
  const recoveryJournalCarrier = (s) => s?.recoveryTransitions === undefined ? { records: [], quarantine: [] }
    : (stateSchema().isValidRecoveryTransitions(s.recoveryTransitions) ? { records: s.recoveryTransitions.records, quarantine: s.recoveryTransitions.quarantine } : null);
  const transitionRecordEqual = (/** @type {unknown} */ a, /** @type {unknown} */ b) => (a == null || b == null) ? a == b : storageSnapshotsEqual(a, b);

  /** @param {DurableSnapshot} base @param {DurableSnapshot} proposal @param {{ ignoreBlockId?: boolean, ignoreRecoveryLifecycle?: boolean, recoveryStartRecord?: Record<string, any> | null }} [opts] */
  function recoveryJournalNonCarrierEqual(base, proposal, { ignoreBlockId = false, ignoreRecoveryLifecycle = false, recoveryStartRecord = null } = {}) {
    const left = cloneSnapshot(base), right = cloneSnapshot(proposal);
    if (!isPlainStateObject(left?.programMeta) || !isPlainStateObject(right?.programMeta)) return false;
    delete left.recoveryTransitions; delete right.recoveryTransitions;
    if (ignoreBlockId) { delete left.programMeta.blockId; delete right.programMeta.blockId; }
    if (recoveryStartRecord) {
      const cAt = recoveryStartRecord.confirmedAt;
      if (typeof cAt !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(cAt) || right.programMeta.started !== cAt.slice(0, 10) ||
        right.programMeta.mesocycleStatus !== "active" || right.programMeta.updated !== cAt) return false;
      for (const k of ["started", "mesocycleStatus", "updated"]) right.programMeta[k] = left.programMeta[k];
    } else if (ignoreRecoveryLifecycle) {
      for (const k of ["started", "mesocycleStatus", "updated"]) { delete left.programMeta[k]; delete right.programMeta[k]; }
    }
    return storageSnapshotsEqual(left, right);
  }

  /** @param {PendingJournalBody} j @returns {"start" | "reassessment" | "other" | null} */
  function classifyLegacyRecoveryJournal(j) {
    if (!j || j.recoveryTransactionPresent) return null;
    const base = j.base, prop = j.proposal, schema = stateSchema();
    if (!isPlainStateObject(base?.programMeta) || !isPlainStateObject(prop?.programMeta) || base.programMeta.id !== prop.programMeta.id) return null;
    const srcBlk = base.programMeta.blockId, tgtBlk = prop.programMeta.blockId;
    if (!schema.isValidBlockId(srcBlk, base.programMeta.id) || !schema.isValidBlockId(tgtBlk, prop.programMeta.id)) return null;
    const bCar = recoveryJournalCarrier(base), pCar = recoveryJournalCarrier(prop);
    if (!bCar || !pCar || !storageSnapshotsEqual(bCar.quarantine, pCar.quarantine)) return null;
    if (j.expectedProgramId !== base.programMeta.id || j.expectedBlockId !== srcBlk || !Number.isInteger(j.expectedStorageRevision) || /** @type {number} */ (j.expectedStorageRevision) < 0) return null;
    const before = bCar.records, after = pCar.records;
    if (tgtBlk !== srcBlk && after.length === before.length + 1 && before.every((r, idx) => transitionRecordEqual(r, after[idx]))) {
      const app = after.at(-1), ov = app?.diff?.recoveryWeek;
      return (!before.some((r) => r?.diff?.recoveryWeek?.blockId === tgtBlk) &&
        app?.predecessor?.programId === base.programMeta.id && app.predecessor.blockId === srcBlk &&
        app.predecessor.durableRevision === j.expectedStorageRevision && ov?.blockId === tgtBlk && ov?.reassessmentOutcome === null &&
        typeof j.expectedProgramFingerprint === "string" && draftProgramFingerprint(base) === j.expectedProgramFingerprint &&
        recoveryJournalNonCarrierEqual(base, prop, { ignoreBlockId: true, recoveryStartRecord: app })) ? "start" : null;
    }
    if (tgtBlk === srcBlk && after.length === before.length && before.length > 0 && recoveryJournalNonCarrierEqual(base, prop)) {
      let changed = -1;
      for (let i = 0; i < before.length; i++) {
        if (transitionRecordEqual(before[i], after[i])) continue;
        if (changed !== -1) return "other";
        const bOv = before[i]?.diff?.recoveryWeek, aOv = after[i]?.diff?.recoveryWeek;
        if (bOv?.reassessmentOutcome !== null || !["Better", "About the same", "Worse"].includes(aOv?.reassessmentOutcome) ||
          !isPlainStateObject(bOv) || !isPlainStateObject(aOv)) return "other";
        const bc = cloneSnapshot(before[i]), ac = cloneSnapshot(after[i]);
        bc.diff.recoveryWeek.reassessmentOutcome = null; ac.diff.recoveryWeek.reassessmentOutcome = null;
        if (!transitionRecordEqual(bc, ac)) return "other";
        changed = i;
      }
      if (changed !== -1) return "reassessment";
    }
    return null;
  }

  /** @param {PendingJournalBody} j */
  function isAmbiguousLegacyRecoveryJournalMutation(j) {
    if (!j || j.recoveryTransactionPresent) return false;
    const cls = classifyLegacyRecoveryJournal(j);
    if (cls === "start" || cls === "reassessment") return false;
    const base = j.base, prop = j.proposal, schema = stateSchema();
    if (!isPlainStateObject(base?.programMeta) || !isPlainStateObject(prop?.programMeta) || base.programMeta.id !== prop.programMeta.id) return false;
    if (!schema.isValidBlockId(base.programMeta.blockId, base.programMeta.id) || !schema.isValidBlockId(prop.programMeta.blockId, prop.programMeta.id) ||
      !recoveryJournalNonCarrierEqual(base, prop, { ignoreBlockId: true, ignoreRecoveryLifecycle: true })) return false;
    const bCar = recoveryJournalCarrier(base), pCar = recoveryJournalCarrier(prop);
    return !!bCar && !!pCar && !storageSnapshotsEqual(bCar, pCar) &&
      [...bCar.records, ...pCar.records].some((r) => r?.kind === "recovery_week" && r?.status === "committed");
  }

  /** @param {PendingJournalBody} j */
  function isRecoveryJournalAttempt(j) {
    if (j?.recoveryTransaction) {
      const car = j.proposal?.recoveryTransitions;
      return stateSchema().isValidRecoveryTransitions(car) && car.records.some((/** @type {any} */ r) => r?.kind === "recovery_week" && r?.status === "committed");
    }
    return classifyLegacyRecoveryJournal(j) === "start";
  }

  /** @param {unknown} snapshot */
  function rawTransitionMetadataMalformed(snapshot) {
    if (!isPlainStateObject(snapshot)) return false;
    const schema = stateSchema(), meta = isPlainStateObject(snapshot.programMeta) ? snapshot.programMeta : null;
    if (meta?.transitionIn != null && !schema.isCoherentV1TransitionIn(meta.transitionIn)) return true;
    for (const row of Array.isArray(snapshot.programHistory) ? snapshot.programHistory : []) {
      if (!isPlainStateObject(row)) continue;
      if ((row.transitionOut != null && !schema.isCoherentV1TransitionOut(row.transitionOut)) ||
        (row.meta?.transitionIn != null && !schema.isCoherentV1TransitionIn(row.meta.transitionIn))) return true;
    }
    return false;
  }

  /** @param {DurableSnapshot} snapshot */
  function classifyInheritedProvenance(snapshot) {
    const schema = stateSchema(), meta = isPlainStateObject(snapshot?.programMeta) ? snapshot.programMeta : null;
    const history = Array.isArray(snapshot?.programHistory) ? snapshot.programHistory : [];
    const cls = (/** @type {unknown} */ v, /** @type {(x: unknown) => boolean} */ fn) => v == null ? "absent" : (fn(v) ? "supported-v1" : "unknown-or-malformed");
    const transitionIn = cls(meta?.transitionIn, schema.isCoherentV1TransitionIn);
    /** @type {Map<string, any>} */
    const outMap = new Map();
    /** @type {Map<string, any>} */
    const archivesById = new Map();
    /** @type {Array<{ holderId: unknown, value: any }>} */
    const records = [];
    const fail = () => ({ ok: false, transitionIn, transitionOut: outMap });
    if (transitionIn === "unknown-or-malformed") return fail();
    if (meta?.transitionIn != null) records.push({ holderId: meta.id, value: meta.transitionIn });
    for (const row of history) {
      if (!isPlainStateObject(row)) return fail();
      const toutSt = cls(row.transitionOut, schema.isCoherentV1TransitionOut);
      if (toutSt !== "absent") {
        const aid = typeof row.archiveId === "string" ? row.archiveId.trim() : "", hid = typeof row.id === "string" ? row.id.trim() : "";
        if (toutSt !== "supported-v1" || !aid || !hid || aid !== hid || outMap.has(aid)) return fail();
        outMap.set(aid, row.transitionOut); archivesById.set(hid, row);
      }
      if (row.meta != null) {
        if (!isPlainStateObject(row.meta)) return fail();
        const tinSt = cls(row.meta.transitionIn, schema.isCoherentV1TransitionIn);
        if (tinSt === "unknown-or-malformed") return fail();
        if (tinSt === "supported-v1") records.push({ holderId: row.id, value: row.meta.transitionIn });
      }
    }
    for (const rec of records) {
      const tin = rec.value, arc = archivesById.get(tin.archiveId), tout = arc?.transitionOut;
      if (typeof rec.holderId !== "string" || !rec.holderId.trim() || tin.successor.programId !== rec.holderId ||
        tin.archiveId !== tin.predecessor.programId || !arc || arc.id !== tin.archiveId || arc.archiveId !== tin.archiveId ||
        tout.transitionId !== tin.transitionId || tout.proposalHash !== tin.proposalHash || tout.successorProgramId !== tin.successor.programId) return fail();
    }
    for (const [aid, tout] of outMap.entries()) {
      if (records.filter(({ value: tin }) => tin.archiveId === aid && tin.transitionId === tout.transitionId &&
        tin.proposalHash === tout.proposalHash && tin.successor.programId === tout.successorProgramId).length !== 1) return fail();
    }
    return { ok: true, transitionIn, transitionOut: outMap };
  }

  /** @param {DurableSnapshot} proposal @param {DurableSnapshot} base */
  function transitionJournalAttempt(proposal, base) {
    if (!isPlainStateObject(proposal)) return false;
    const pp = classifyInheritedProvenance(proposal), bp = classifyInheritedProvenance(base);
    if (!pp.ok || !bp.ok) return true;
    const pTin = isPlainStateObject(proposal.programMeta) ? proposal.programMeta.transitionIn : null;
    const bTin = isPlainStateObject(base?.programMeta) ? base.programMeta.transitionIn : null;
    if (!transitionRecordEqual(pTin, bTin) || pp.transitionOut.size !== bp.transitionOut.size) return true;
    for (const [k, v] of pp.transitionOut.entries()) if (!bp.transitionOut.has(k) || !transitionRecordEqual(v, bp.transitionOut.get(k))) return true;
    return false;
  }

  /** @param {DurableSnapshot} proposal @param {DurableSnapshot} base */
  function isCoherentLegacyReplacement(proposal, base) {
    if (!isPlainStateObject(proposal?.programMeta) || !isPlainStateObject(base?.programMeta)) return false;
    const pp = classifyInheritedProvenance(proposal), bp = classifyInheritedProvenance(base), succId = proposal.programMeta.id;
    if (!pp.ok || !bp.ok || typeof succId !== "string" || !succId.trim() || succId === base.programMeta.id ||
      proposal.programMeta.transitionIn != null || pp.transitionOut.size !== bp.transitionOut.size) return false;
    for (const [k, v] of pp.transitionOut.entries()) if (!bp.transitionOut.has(k) || !transitionRecordEqual(v, bp.transitionOut.get(k))) return false;
    const propHist = Array.isArray(proposal.programHistory) ? proposal.programHistory : [];
    const baseHist = Array.isArray(base.programHistory) ? base.programHistory : [];
    const uniqueIds = (/** @type {unknown[]} */ list) => {
      /** @type {Set<string>} */
      const ids = new Set();
      for (const r of list) { if (!isPlainStateObject(r) || typeof r.id !== "string" || !r.id.trim() || ids.has(r.id)) return null; ids.add(r.id); }
      return ids;
    };
    const propIds = uniqueIds(propHist), baseIds = uniqueIds(baseHist);
    if (propHist.length !== baseHist.length + 1 || !propIds || !baseIds) return false;
    for (const b of baseHist) { const p = propHist.find((r) => r.id === b.id); if (!p || !transitionRecordEqual(p, b)) return false; }
    const newRows = propHist.filter((r) => !baseIds.has(r.id));
    if (newRows.length !== 1) return false;
    const nr = newRows[0];
    return nr.id === base.programMeta.id && nr.transitionOut == null && (nr.archiveId == null || nr.archiveId === nr.id) &&
      nr.meta != null && transitionRecordEqual(nr.meta, base.programMeta) &&
      Array.isArray(nr.program) && transitionRecordEqual(nr.program, Array.isArray(base.program) ? base.program : []);
  }

  /** @param {DurableSnapshot} proposal @param {DurableSnapshot | null} base */
  function isCoherentTransitionProposal(proposal, base) {
    if (!isPlainStateObject(proposal) || !classifyInheritedProvenance(proposal).ok) return false;
    const schema = stateSchema(), tin = proposal.programMeta?.transitionIn;
    if (!schema.isCoherentV1TransitionIn(tin)) return false;
    const succId = tin.successor.programId, predId = tin.predecessor.programId;
    const propHist = Array.isArray(proposal.programHistory) ? proposal.programHistory : [];
    const occ = propHist.filter((/** @type {any} */ h) => h && (h.id === predId || h.archiveId === predId));
    if (proposal.programMeta.id !== succId || tin.archiveId !== predId || occ.length !== 1) return false;
    const newArc = occ[0], tout = newArc.transitionOut;
    if (newArc.id !== predId || newArc.archiveId !== predId || !schema.isCoherentV1TransitionOut(tout) ||
      tout.transitionId !== tin.transitionId || tout.proposalHash !== tin.proposalHash || tout.successorProgramId !== succId ||
      propHist.filter((/** @type {any} */ h) => h?.transitionOut?.transitionId === tin.transitionId).length !== 1) return false;
    if (base == null) return true;
    if (!isPlainStateObject(base) || !classifyInheritedProvenance(base).ok || base.programMeta?.id !== predId) return false;
    const baseHist = Array.isArray(base.programHistory) ? base.programHistory : [];
    if (propHist.length !== baseHist.length + 1 || baseHist.some((/** @type {any} */ h) => h && (h.id === predId || h.archiveId === predId))) return false;
    const baseTin = base.programMeta?.transitionIn;
    if (baseTin != null ? !transitionRecordEqual(newArc.meta?.transitionIn, baseTin) : newArc.meta?.transitionIn != null) return false;
    for (const b of baseHist) {
      if (!nonEmptyStr(b?.id)) return false;
      const m = propHist.filter((/** @type {any} */ p) => p !== newArc && p?.id === b.id);
      if (m.length !== 1 || !transitionRecordEqual(m[0], b)) return false;
    }
    return true;
  }

  // --- Export API ---

  const api = {
    KEY, DB, STORE, STORAGE_REV, STORAGE_FOLLOWUP, STORAGE_DRAFT_TXN, STORAGE_SETUP_TXN, SHARED_IMPORT,
    STORAGE_LOCK, PENDING, PENDING_PREFIX, DRAFT, DRAFT_RECOVERY, DRAFT_V2_CHECKPOINT, DRAFT_PENDING_PREFIX, DRAFT_CLOSE_PREFIX,
    DraftStore,
    reconcileV2Checkpoint,
    readCurrentDraftId,
    hasDraftMismatch,
    normalizeDurableOutcome,
    storageIO,
    requireAdapter,
    writeSnapshot,
    withStorageLock,
    enqueueWrite,
    flushStorage: () => writeTail,
    getStorageHealth: () => Object.assign({}, storageHealth),
    addStorageHealthListener: (/** @type {(r: unknown) => void} */ fn) => { if (fn) healthListeners.add(fn); return () => healthListeners.delete(fn); },
    addDraftRecoveryListener: (/** @type {(e: { raw: unknown, reason: string }) => void} */ fn) => { if (fn) recoveryListeners.add(fn); return () => recoveryListeners.delete(fn); },
    setMutationFreezeCheck: (/** @type {(() => boolean) | null} */ fn) => { mutationFreezeCheck = fn || null; },
    configureHost: (/** @type {DurableHost} */ next) => { if (!next || typeof next !== "object") throw new TypeError("durable host adapter required"); host = next; },
    readLocalStatus,
    readIdbStatus,
    clearPrimaryReplicas: () => withStorageLock(storageIO, async () => {
      lsDel(KEY);
      try { await idbWrite((s) => s.delete(KEY)); } catch (error) { storageHealth.lastError = error; }
      const localNow = readLocalStatus(), idbNow = await readIdbStatus();
      return { localNow, idbNow, localOk: localNow.status === "absent", idbOk: idbNow.status === "absent" };
    }),
    readAuxiliaryIdbValue: (/** @type {string} */ key) => idbGet(requireAuxiliaryIdbKey(key)),
    writeAuxiliaryIdbValue: (/** @type {string} */ key, /** @type {unknown} */ value) => idbWrite((s) => s.put(value, requireAuxiliaryIdbKey(key))),
    deleteAuxiliaryIdbValue: (/** @type {string} */ key) => idbWrite((s) => s.delete(requireAuxiliaryIdbKey(key))),
    chooseSnapshot,
    snapshotsEqual,
    storageSnapshotsEqual,
    rebaseStateChange,
    resolveBootReplicas: (/** @type {SnapshotDecision | null} */ candidate = null) => withStorageLock(storageIO, () => resolveBootReplicasLocked(candidate)),
    readDurableState: () => enqueueWrite(() => withStorageLock(storageIO, async () => {
      const refreshed = await refreshPersistenceHead(), head = cloneSnapshot(refreshed.head || persistHead), pending = readPendingJournal();
      return { ok: !refreshed.conflict, conflict: !!refreshed.conflict, head, revision: readRevision(head), pendingJournal: pending.entries.length > 0 || pending.invalid.length > 0 };
    })),
    settleHistoryAlreadyCommitted,
    settleProgramTransitionAlreadyCommitted,
    settleCustomExerciseMutation,
    settlePendingJournal,
    cloneSnapshot,
    readRevision,
    stripStorageMeta,
    exportableState: stripStorageMeta,
    canonicalPayload,
    draftProgramFingerprint,
    setPersistHead: (/** @type {DurableSnapshot | null} */ s) => { persistHead = cloneSnapshot(s); },
    getPersistHead: () => cloneSnapshot(persistHead),
    resetPersistenceBase: (/** @type {DurableSnapshot | null} */ s) => { persistHead = cloneSnapshot(s); },
    refreshPersistenceHead,
    getJournalWriterId: () => pendingJournalWriterId,
    readPendingJournal,
    clearPendingJournal,
    clearAllPendingJournal: () => { const r = readPendingJournal(); for (const rec of [...r.entries, ...r.invalid]) clearPendingJournal(rec); },
    missingCustomProgramReference,
    draftEffectOutcome: (/** @type {unknown} */ effect) => stateSchema().draftEffectOutcome(effect),
    pendingDraftTransaction: (/** @type {unknown} */ snapshot) => stateSchema().pendingDraftTransaction(snapshot),
    pendingJournalEffectState,
    enqueueStateChange,
    settleCommittedSetupActivation,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalRoot.RepForgeDurableState = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
