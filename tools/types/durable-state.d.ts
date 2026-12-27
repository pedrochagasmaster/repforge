// Strict domain types and discriminated unions for durable-state.js.

type DurableSnapshot = Record<string, any>;
type JournalOrder = { at: number; writer: string; seq: number };
type CustomMutationRecovery = { version: 1; operation: "delete"; id: string };
type CustomMutationIntent = { version: 1; operation: "delete"; id: string; entry: DurableSnapshot };
type DayRename = { from: string; to: string };

type DraftEffect = {
  kind: "clear-draft" | "replace-draft";
  expectedRaw: string | null;
  replacementRaw?: string | null;
  precondition?: string;
  conflictDay?: string;
  required?: boolean;
};

type DraftEffectOutcome = {
  status: string;
  effect: DraftEffect | null;
  reason?: string;
};

type PendingDraftTxn = {
  version: 1;
  id: string;
  previous: DurableSnapshot;
  effect: DraftEffect;
};

type ParsedV2Draft = {
  draftId: string;
  revision: number;
  writer: { operationId: string };
  program: { programFingerprint: string; dayLabel?: string };
};

type DraftParseResult =
  | { kind: "valid"; draft: ParsedV2Draft }
  | { kind: "absent" }
  | { kind: "legacy" }
  | { kind: "stale"; reason: string }
  | { kind: "invalid"; code: string };

interface WorkoutDraftApi {
  parse(raw: string | null, context?: unknown): DraftParseResult;
  pruneWarmupObservations(obs: unknown, log: unknown[]): unknown;
}

type CommittedV2Checkpoint = {
  version: 1;
  kind: "committed";
  draftId: string;
  revision: number;
  operationId: string;
  programFingerprint: string;
  raw: string;
};

type TombstoneV2Checkpoint = {
  version: 1;
  kind: "tombstone";
  draftId: string;
  revision: number;
  operationId: string;
  programFingerprint: string;
};

type PendingV2Checkpoint = {
  version: 1;
  kind: "pending";
  draftId: string;
  revision: number;
  operationId: string;
  programFingerprint: string;
  raw: string;
  baseRaw: string | null;
  previous: CommittedV2Checkpoint | null;
};

type PendingRemovalV2Checkpoint = {
  version: 1;
  kind: "pending-removal";
  draftId: string;
  revision: number;
  operationId: string;
  programFingerprint: string;
  raw: string;
  baseRaw: string;
};

type V2CheckpointRecord =
  | CommittedV2Checkpoint
  | TombstoneV2Checkpoint
  | PendingV2Checkpoint
  | PendingRemovalV2Checkpoint;

type V2CheckpointRead =
  | { status: "absent"; raw: null }
  | { status: "valid"; raw: string; value: V2CheckpointRecord }
  | { status: "invalid"; raw: string }
  | { status: "read-failed"; raw: null; error: unknown };

type PreparedCheckpointEffect =
  | { ok: false; reason: string }
  | { ok: true; kind: "none" }
  | { ok: true; kind: "pending"; value: PendingV2Checkpoint }
  | { ok: true; kind: "pending-removal"; value: PendingRemovalV2Checkpoint };

type DraftSidecarEntry = {
  key: string;
  raw: string;
  value: {
    version: 1;
    transactionId: string;
    writer: string;
    order: JournalOrder;
    programFingerprint: string;
    raw: string | null;
  };
};

type RawStorageEntry = { key: string; raw: string };

type DraftCloseResult = {
  settled: boolean;
  hadWrites: boolean;
  raw?: string | null;
  transferFrozen?: boolean;
  code?: string;
  conflict?: boolean;
  closeFailed?: boolean;
  recordRetained?: boolean;
};

type CarrierClassification = { kind?: string; valid?: unknown[]; malformed?: unknown[] } | null;

type ReplicaRead =
  | { status: "absent"; raw: null; parsed: null; recoveryCarrierClassification?: undefined }
  | { status: "valid"; raw: unknown; parsed: DurableSnapshot; recoveryCarrierClassification: CarrierClassification }
  | { status: "invalid"; raw: unknown; parsed: unknown; recoveryCarrierClassification?: undefined }
  | { status: "failed"; raw: null; parsed: null; error: unknown; recoveryCarrierClassification?: undefined };

type SnapshotDecision =
  | { kind: "first-run"; draftConflict?: boolean }
  | { kind: "chosen"; snapshot: DurableSnapshot; source: "local" | "idb" | "pending"; heal?: "local" | "idb"; migrate?: boolean; recoveryChanged?: boolean; draftConflict?: boolean }
  | { kind: "unresolved"; reason: string; local: ReplicaRead; idb: ReplicaRead; draftConflict?: boolean };

type WriteResult = {
  revision: number;
  localOk: boolean;
  idbOk: boolean;
  conflict?: boolean;
  stateInvalid?: boolean;
  transferFrozen?: boolean;
  code?: string;
  localQuota?: boolean;
};

interface StorageAdapter {
  writeLocal(snapshot: DurableSnapshot): Promise<boolean | void> | boolean | void;
  writeIdb(snapshot: DurableSnapshot): Promise<boolean | void> | boolean | void;
}

type StorageHealth = {
  localOk: boolean;
  idbOk: boolean;
  degraded: boolean;
  revision: number;
  lastResult: WriteResult | null;
  localFailed: boolean;
  idbFailed: boolean;
  quotaFailed: boolean;
  lastError: unknown;
};

type DurableOutcomeKind =
  | "committed"
  | "already_committed"
  | "degraded_committed"
  | "deferred_pending"
  | "rejected_conflict"
  | "rejected_failure";

type PendingJournalBody = {
  id: string;
  base: DurableSnapshot;
  liveBase: DurableSnapshot;
  proposal: DurableSnapshot;
  replace: boolean;
  expectedProgramId: string | null;
  expectedProgramFingerprint: string | null;
  expectedBlockId: unknown;
  expectedStorageRevision: number | null;
  expectedFirstRunEmpty: boolean;
  reconcileSessionIds: string[];
  dayRenames: DayRename[];
  effectOutcome: DraftEffectOutcome;
  effect: DraftEffect | null;
  recoveryTransaction: boolean;
  recoveryTransactionPresent: boolean;
  customMutationRecovery: CustomMutationRecovery | null;
  customMutationIntent: CustomMutationIntent | null;
  preflightPending: boolean;
  transitionPayloadMalformed: boolean;
  rollback: DurableSnapshot | null;
};

type PendingJournalRecord = {
  key: string;
  raw: string;
  legacy: boolean;
  order: JournalOrder | null;
  journal: PendingJournalBody;
};

type AppliedSettlementResult =
  | { accepted: true; rejected: false; deferred?: false; settled: boolean; snapshot: DurableSnapshot; result: WriteResult | null }
  | { accepted: true; rejected: false; deferred: true; settled: false; snapshot: DurableSnapshot; result: WriteResult; finalizationResult: WriteResult; applied: unknown }
  | { accepted: false; rejected: true; deferred?: false; settled: boolean; snapshot: DurableSnapshot | null; result: WriteResult };

type DraftExecutionResult =
  | { kind: "discarded"; accepted: false; rejected: false; settled: boolean; closed: DraftCloseResult; snapshot: null; result: null }
  | { kind: "close-failed"; accepted: false; rejected: false; settled: boolean; noRoom?: boolean; closeFailed?: boolean; closed?: DraftCloseResult; snapshot: DurableSnapshot | null; result: WriteResult | null }
  | { kind: "precondition-rejected"; accepted: false; rejected: true; settled: boolean; closed: DraftCloseResult; snapshot: null; result: null }
  | { kind: "write-partial-retained"; accepted: false; rejected: false; settled: false; snapshot: DurableSnapshot; result: WriteResult }
  | { kind: "write-failed"; accepted: false; rejected: false; settled: boolean; closed: DraftCloseResult | null; snapshot: DurableSnapshot; result: WriteResult }
  | { kind: "rejected"; accepted: false; rejected: true; settled: boolean; closed?: DraftCloseResult; snapshot: DurableSnapshot | null; result: WriteResult | null }
  | { kind: "compensated"; accepted: false; rejected: true; settled: boolean; closed: DraftCloseResult; restored: DraftCloseResult; snapshot: DurableSnapshot | null; result: WriteResult | null }
  | { kind: "settlement-deferred"; accepted: boolean; rejected: false; deferred: true; settled: false; snapshot: DurableSnapshot; result: WriteResult | null; finalizationResult?: WriteResult; applied?: unknown }
  | { kind: "close-deferred"; accepted: boolean; rejected: boolean; deferred: true; settled: false; snapshot: DurableSnapshot | null; result: WriteResult | null; closed: DraftCloseResult }
  | { kind: "committed"; accepted: true; rejected: false; settled: true; snapshot: DurableSnapshot; result: WriteResult | null; closed: DraftCloseResult };

interface StateSchemaApi {
  STORAGE_REV: string;
  STORAGE_FOLLOWUP: string;
  STORAGE_DRAFT_TXN: string;
  STORAGE_SETUP_TXN: string;
  PENDING_EFFECT_MAX_RAW: number;
  DRAFT_EFFECT_VALID: string;
  DRAFT_EFFECT_INVALID: string;
  DRAFT_EFFECT_NONE: string;
  DRAFT_PRECONDITION_MATCH_ONLY: string;
  DRAFT_PRECONDITION_ABORT_CHANGED: string;
  DRAFT_PRECONDITION_ABORT_SAME_DAY: string;
  cloneDurableSnapshot(snapshot: unknown): any;
  isDraftRecord(value: unknown): value is Record<string, any>;
  readRevision(snapshot: unknown): number;
  isValidStateShape(snapshot: unknown): boolean;
  isValidBlockId(value: unknown, programId?: string | null): boolean;
  isValidRecoveryTransitions(value: unknown): boolean;
  isBoundedTransitionValue(value: unknown): boolean;
  classifyRecoveryCarrier(value: unknown): CarrierClassification;
  carrierReadStatus(parsed: unknown, raw: unknown): ReplicaRead | null;
  draftEffectOutcome(effect: unknown): DraftEffectOutcome;
  normalizeDraftEffectOutcome(value: unknown): DraftEffectOutcome;
  draftEffectRequiresCoordination(effect: unknown): boolean;
  pendingDraftTransaction(snapshot: unknown): PendingDraftTxn | null;
  setupActivationMatches(marker: unknown, raw: unknown, programId: unknown, maxRaw: number, isRecord: (v: unknown) => boolean): boolean;
  isValidSetupActivationMarker(marker: unknown, maxRaw: number, isRecord: (v: unknown) => boolean): boolean;
  isCoherentV1TransitionIn(value: unknown): boolean;
  isCoherentV1TransitionOut(value: unknown): boolean;
}

interface DurableHost {
  stateSchema?: StateSchemaApi;
  workoutDraft?: WorkoutDraftApi;
  workoutDraftFault?: (point: string) => boolean;
  getLiveState?: () => DurableSnapshot | null;
  workoutParseContext?: (label: string) => unknown;
  readSetupDraftRaw?: () => string | null;
  rebaseSharedSetupSnapshot?: (snapshot: DurableSnapshot, head: DurableSnapshot, seed: string | null) => void;
  applyAcceptedSnapshot?: (base: DurableSnapshot, snapshot: DurableSnapshot) => void;
  normalizeRecoveryCarrierSnapshot?: (
    snapshot: DurableSnapshot,
    source: string,
    options?: Record<string, unknown>,
  ) => Promise<{ kind: string; snapshot?: DurableSnapshot; changed?: boolean }> | { kind: string; snapshot?: DurableSnapshot; changed?: boolean };
  blockStartDraftGuard?: (snapshot: DurableSnapshot | null) => boolean;
  resolveCustomMutationIntent?: (input: {
    head: DurableSnapshot;
    journal: PendingJournalBody;
  }) => Promise<{
    ok?: boolean;
    snapshot?: DurableSnapshot;
    verify?: (snapshot: DurableSnapshot) => Promise<{ ok?: boolean; code?: string }> | { ok?: boolean; code?: string };
  }>;
}
