// Strict domain types and state shapes for entry-core (onboarding / program entry UI).
// Shared between app.js entry-core (X4c.1 / X4c.2) and the upcoming entry-ui.js extraction (X4c.3).

type EntryUiNotice =
  | "resume"
  | "conflict"
  | "rules_changed"
  | "corrupt"
  | "cancel"
  | "save_failed"
  | "save_conflict"
  | "durable_conflict";

type EntryDialogKind = "restart" | "replace" | "picker" | "review" | "cancel";

type EntryMuscleState = "normal" | "prioritize" | "deemphasize" | "ignore";
type EntryAbilityChoice = "yes" | "no" | "unsure";

type EntryExerciseConstraint = {
  exerciseId: string;
  reason: string;
};

type EntryEnvironmentAdjust = {
  add?: string[];
  remove?: string[];
};

type EntryEnvironmentAnswer = {
  kind?: string;
  adjust?: EntryEnvironmentAdjust;
  equipment?: string[];
  [key: string]: unknown;
};

type EntryBasics = {
  sex?: string;
  birthDate?: string;
  heightCm?: number;
  heightUnit?: string;
  weightKg?: number;
  weightUnit?: string;
  cardioExperience?: string;
  [key: string]: unknown;
};

type EntryAnswers = {
  desiredResult?: string;
  structuredExperience?: string;
  recentConsistency?: string;
  daysPerWeek?: number;
  sessionMinutes?: number;
  preferredRestSeconds?: number | null;
  environment?: EntryEnvironmentAnswer;
  splitPreference?: string;
  deload?: boolean;
  deloadPosition?: string;
  primaryMuscles?: string[];
  deEmphasizedMuscles?: string[];
  ignoredMuscles?: string[];
  priorityMovements?: string[];
  mustHaveExercises?: string[];
  exerciseConstraints?: EntryExerciseConstraint[];
  competencyAnswers?: Record<string, boolean | null | undefined>;
  movementConfirmations?: Record<string, string[]>;
  basics?: EntryBasics;
  catalogueSelection?: string;
  programName?: string;
  importReady?: boolean;
  programRequest?: Record<string, unknown>;
  [key: string]: unknown;
};

type EntryVersions = {
  compiler: string;
  family: string;
  blueprint: string;
  catalogue: string;
  rules: string;
  context: string;
  progression: string;
  recentConsistency: string;
  simpleStart: string;
  [key: string]: string;
};

type EntryProgramRow = {
  id?: string;
  slotId?: string;
  day?: string;
  dayId?: string;
  libraryId?: string;
  name?: string;
  sets?: number;
  progression?: {
    strategy?: {
      id?: string;
      params?: Record<string, unknown>;
    };
    [key: string]: unknown;
  };
  progressionType?: string;
  [key: string]: unknown;
};

type EntryProgramStructureDay = {
  dayId: string;
  label?: string;
  order?: number;
  displayNameKey?: string;
  nameOverride?: string;
  [key: string]: unknown;
};

type EntryWeekPrescriptionSlot = {
  slotId: string;
  sets: unknown;
  [key: string]: unknown;
};

type EntryWeekPrescriptionDay = {
  slots?: EntryWeekPrescriptionSlot[];
  [key: string]: unknown;
};

type EntryWeekPrescription = {
  days?: EntryWeekPrescriptionDay[];
  [key: string]: unknown;
};

type EntryProgramStructure = {
  schemaVersion?: number;
  days?: EntryProgramStructureDay[];
  weekPrescriptions?: EntryWeekPrescription[];
  provenance?: Record<string, unknown>;
  [key: string]: unknown;
};

type EntryProgramDefinitionSlot = {
  id: string;
  exerciseId: string;
  prescriptionsByCycle?: Array<{
    sets?: Array<{ status?: string; [key: string]: unknown }>;
    [key: string]: unknown;
  }>;
  [key: string]: unknown;
};

type EntryProgramDefinitionDay = {
  id: string;
  name?: string;
  kind?: string;
  slots: EntryProgramDefinitionSlot[];
  [key: string]: unknown;
};

type EntryProgramDefinition = {
  days: EntryProgramDefinitionDay[];
  provenance?: { source?: string; [key: string]: unknown };
  [key: string]: unknown;
};

type EntryPreviewDay = {
  id?: string | null;
  dayId?: string | null;
  label?: string | null;
  order?: number;
  displayNameKey?: string;
  nameOverride?: string | null;
  exercises?: EntryProgramRow[];
  estimateMinutes?: number;
  [key: string]: unknown;
};

type EntryPreview = {
  source?: string | null;
  frequency?: number;
  program?: EntryProgramRow[];
  programDefinition?: EntryProgramDefinition;
  programStructure?: EntryProgramStructure;
  days?: EntryPreviewDay[];
  customExercises?: Array<Record<string, unknown>>;
  primaryMuscles?: string[];
  sharedMeta?: {
    equipment?: string[];
    priorityMuscles?: string[];
    [key: string]: unknown;
  };
  sharedSettings?: Record<string, unknown>;
  limitations?: Array<{ code: string }>;
  reductions?: Array<{ step: string }>;
  loadingConfiguration?: unknown;
  suggestLoadsPending?: unknown[];
  [key: string]: unknown;
};

type EntryResultDiagnostics = {
  mainConstraint?: string;
  daysPerWeek?: number;
  sessionMinutes?: number;
  [key: string]: unknown;
};

type EntryResultTelemetry = {
  goal?: string;
  frequency?: string;
  family?: string;
  completed?: boolean;
  [key: string]: unknown;
};

type EntrySelectedCandidate = {
  id?: string;
  source?: string;
  familyId?: string;
  daysPerWeek?: number;
  blueprintId?: string;
  [key: string]: unknown;
};

type EntryResult = {
  fingerprint?: string;
  answersFingerprint?: string;
  route?: string;
  name?: string;
  namePt?: string;
  selected?: EntrySelectedCandidate;
  candidates?: unknown[];
  alternative?: EntryResult | null;
  preview?: EntryPreview | null;
  diagnostics?: EntryResultDiagnostics;
  telemetry?: EntryResultTelemetry;
  explanation?: Record<string, unknown>;
  [key: string]: unknown;
};

type EntryState = {
  draftId: string;
  route: string | null;
  step: string;
  revision?: number;
  updatedAt?: string;
  activeProgramRevisionAtStart?: number;
  versions?: EntryVersions;
  answers: EntryAnswers;
  result?: EntryResult | null;
  legacyHints?: Record<string, unknown> | null;
  [key: string]: unknown;
};

type EntrySetupDraftEnvelope = {
  schemaVersion: number;
  draftId: string;
  revision: number;
  ownerId: string | null;
  state: EntryState;
};

type EntryDraftHandle = {
  raw: string | null;
  envelope: EntrySetupDraftEnvelope | null;
};

type EntrySetupDraftRecord =
  | { raw: null; envelope: null; migrated: false; ok: true }
  | { raw: string; envelope: EntrySetupDraftEnvelope; migrated: boolean; ok: true }
  | { raw: string; envelope: null; migrated: false; ok: false; issues: unknown[] };

type EntryDraftWriteResult = {
  ok: boolean;
  absent?: boolean;
  transient?: boolean;
  conflict?: boolean;
  writeFailed?: boolean;
  invalid?: boolean;
  code?: string;
  issues?: unknown[];
  envelope?: EntrySetupDraftEnvelope;
  pinned?: boolean;
  superseded?: boolean;
  compileFailed?: boolean;
  unsupportedRoute?: boolean;
};

type EntryPersistenceDiagnostic = {
  operation: string;
  ok: boolean;
  code: string | null;
  issues: string[];
};

type EntryFailureConflict = {
  code?: string;
  field?: string;
  message?: string;
  [key: string]: unknown;
};

type EntryFailure = {
  code?: string;
  conflicts?: EntryFailureConflict[];
  [key: string]: unknown;
};

type EntryCompileError = EntryFailure | string;

type EntryConfirmationOffer = {
  slotId: string;
  currentExerciseId?: string;
  offeredExerciseId: string;
  prerequisiteIds: string[];
  alsoChangedSlotIds?: string[];
  [key: string]: unknown;
};

type EntryOfferState = {
  key: string;
  offers: EntryConfirmationOffer[];
};

type EntryGeneratedProgram =
  | { ok: true; value: EntryProgramDefinition; confirmationOffers?: EntryConfirmationOffer[] }
  | { ok: false; conflicts?: EntryFailureConflict[] };

type EntryOfferEngine = {
  generate: (request: Record<string, unknown>, options?: { signal?: AbortSignal }) => Promise<EntryGeneratedProgram>;
  dispose?: () => void;
};

type EntryOfferJob = {
  key: string;
  controller: AbortController;
  engine?: EntryOfferEngine | null;
};

type EntryBuildingChecklist = {
  done: boolean;
  timers: ReturnType<typeof setTimeout>[];
};

type EntryGenerationIdle = {
  readonly status: "idle";
  readonly controller?: undefined;
  readonly checklist?: undefined;
  readonly from?: undefined;
  readonly settled?: undefined;
};

type EntryGenerationResultJob = {
  status: "generating-result";
  from: EntryState | null;
  target: EntryState;
  controller: AbortController;
  checklist: EntryBuildingChecklist | null;
  settled?: boolean;
};

type EntryGenerationRebuildJob = {
  status: "rebuilding-answer";
  committed: EntryState;
  next: EntryState;
  controller: AbortController;
  checklist?: undefined;
  from?: undefined;
  settled?: undefined;
};

type EntryGenerationState =
  | EntryGenerationIdle
  | EntryGenerationResultJob
  | EntryGenerationRebuildJob;

type EntryGenerationToken = {
  id: number;
  route: string | null;
  at: number;
};

type EntryGeneratorRequestResult =
  | { ok: true; request: Record<string, unknown> }
  | { ok: false; failure: EntryFailure };

type EntryGenerationOutcome =
  | {
      ok: true;
      result: EntryResult;
      confirmationOffers: EntryConfirmationOffer[];
      request: Record<string, unknown>;
      definition: EntryProgramDefinition;
    }
  | {
      ok: false;
      failure: EntryFailure | null;
    };

type EntrySplitChoice = {
  id: string;
  frequency?: number;
  default?: boolean;
  days?: Array<{ estimateMinutes?: number; [key: string]: unknown }>;
  [key: string]: unknown;
};

type EntrySplitChoicesResult = {
  choices: EntrySplitChoice[];
  [key: string]: unknown;
};

type EntrySplitEstimate = {
  min: number;
  max: number;
};

type EntrySplitEstimatesRun = {
  key: string;
  byId: Record<string, EntrySplitEstimate>;
  controller: AbortController;
  done?: boolean;
};

type EntryBrowseCard = {
  id: string;
  fingerprint?: string;
  name?: string;
  namePt?: string;
  familyId?: string;
  daysPerWeek?: number;
  preview?: EntryPreview;
  telemetryFamily?: string;
  [key: string]: unknown;
};

type EntryBirthParts = {
  y: number;
  m: number;
  d: number;
};

type EntryPickerDraft = {
  birth?: EntryBirthParts;
  birthTouched?: boolean;
  heightCm?: number;
  heightTouched?: boolean;
  weightKg?: number;
  weightTouched?: boolean;
};

type EntryPickerInput = {
  label: string;
  value: string;
  inputMode: string;
  errorKey: string;
  parse: (raw: string) => number | null | undefined;
  apply: (value: number) => void;
};

type EntryPickerInputOptions = {
  label: string;
  value: string | number;
  inputMode?: string;
  errorKey: string;
  parse: (raw: string) => number | null | undefined;
  apply: (value: number) => void;
};

type EntryWheelTypeContext = {
  index: number;
  set: (index: number, opts?: { scroll?: boolean }) => void;
};

type EntryRulerTypeContext = {
  index: number;
  value: number;
  set: (index: number, opts?: { scroll?: boolean }) => void;
};

type EntryFunnelView = {
  route: string | null;
  step: string;
  at: number;
  answers: EntryAnswers;
};

type EntryReturnTarget = {
  view: string;
  control: Element | null;
};

type EntryChangeStatement = {
  key: string;
  lead: string | undefined;
  beforeLabel: string;
  afterLabel: string;
  before: string;
  after: string;
  changed: number;
  total: number;
  changedNames?: string[];
};

type EntryEditorState = {
  chip: string;
  kind: string;
  draftId: string;
  draft: EntryState;
  error: string | null;
};

type EntryLastPreview = {
  draftId: string;
  preview: EntryPreview;
};

type EntryBuildArmed = {
  draftId: string;
  fingerprint: string | undefined;
};

type EntryEdgeSwipeState = {
  page: HTMLElement;
  registration: { dispose: () => void };
  watch: { disconnect: () => void };
};

type EntryServicesApi = {
  version?: string;
  currentVersions?: () => EntryVersions;
  generateProgram: (input: { request: Record<string, unknown> }) => EntryGeneratedProgram | Promise<EntryGeneratedProgram>;
  buildEmptyProgram: (answers: EntryAnswers) => { ok: true; fingerprint: string; name: string; preview: EntryPreview } | { ok: false; code?: string };
  splitChoices: (answers: EntryAnswers) => EntrySplitChoicesResult;
  browseCatalogue?: (answers: EntryAnswers) => EntryBrowseCard[];
  fingerprint?: (input: { route: string | null; name: string; preview: EntryPreview }) => string;
  identityDiff?: (before: EntryPreview | null | undefined, after: EntryPreview | null | undefined) => { n: number; total: number };
  [key: string]: unknown;
};

type EntryTelemetryWindowApi = {
  PREFERENCE_KEY?: string;
  IDENTITY_KEY?: string;
  capture: (event: string, properties?: Record<string, unknown>) => boolean;
  isEnabled?: () => boolean;
  setEnabled: (enabled: boolean) => unknown;
  isValidIdentity?: (value: unknown) => boolean;
  bucketCount: (count: number, kind: string) => string | null;
  bucketDuration: (minutes: number) => string | null;
  bucketDaysSince?: (days: number | null | undefined) => string | null;
  bucketGeneration?: (ms: number) => string | null;
  bucketChanges?: (count: number | null) => string | null;
  entryFunnelEvents?: (
    previous: EntryFunnelView | null,
    next: EntryFunnelView,
    routeSteps?: Record<string, readonly string[]>,
  ) => Array<[string, Record<string, unknown>]>;
  recordLateInstallTransfer?: (detail: Record<string, unknown>) => unknown;
  [key: string]: unknown;
};

type EntryCodeCopyKind = "limitation" | "reduction" | "failure" | "readiness";
type EntryCodeCopyTable = Readonly<Record<EntryCodeCopyKind, Readonly<Record<string, string>>>>;

type EntryReviewMount = {
  dispose(): void;
  refresh(): void;
  present(options: unknown): void;
};

type EntryReview = {
  identity: object;
  draftId: string;
  answers?: string;
  baseline: EntryResult;
  edits: unknown[];
  view: { tab: string | null; reorder: object | null };
};

interface Window {
  RepForgeExerciseCatalog: {
    load(): Promise<RawCatalogSnapshot>;
    snapshot(): RawCatalogSnapshot | null;
    getObject(id: string): CatalogUuidEntry | null;
    getExercise(id: string): CatalogExercise | null;
  };
  RepForgeStartingLoads: {
    KG_PER_LB: number;
    PRIORS_VERSION: string;
    dumbbellLoadsKg(unit?: string): readonly number[];
    isDumbbell(options: object): boolean;
    equipmentIndex(options: object): number | null;
    openingLoad(options: object): { loadKg: number | null; basis: "floor" | "prior" };
    ratioLoad(options: object): { loadKg: number | null; basis: "floor" | "prior" | "ratio" };
    nextRampLoad(options: object): number | null;
  };
  __repforgeProgramEntryServicesOverride?: EntryServicesApi | null;
  __repforgeEntryExerciseCountLabel?: (n: number) => string;
  __repforgeEntryCodeCopy?: {
    table: EntryCodeCopyTable;
    key: (kind: string, code: unknown) => string | null;
    text: (kind: string, code: unknown) => string;
  };
  RepForgeTelemetry?: EntryTelemetryWindowApi;
}
