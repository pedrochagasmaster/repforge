// Strict domain types and state shapes for entry-core (onboarding / program entry UI).
// Shared by app.js entry core and entry-ui.js.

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
  min?: number;
  max?: number;
  hasRepTarget?: boolean;
  progressionIncompatibility?: unknown;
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
  executionMode?: string;
  alternates?: string[];
  prescriptionsByCycle?: Array<{
    sets?: Array<{ status?: string; restSeconds?: number | null; [key: string]: unknown }>;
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
  exerciseId?: string;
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
  purpose?: string;
  familyName?: string;
  familyNamePt?: string;
  minutes?: number[];
  structureFacts?: Array<{ exerciseCount: number; setCount: number }>;
  progressionStrategies?: string[];
  equipmentAssumptions?: string[];
  mismatch?: string | null;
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
  kind: EntryEditorKind | undefined;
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
  present(options?: EntryReviewPresentation): void;
};

type EntryReview = {
  identity: object;
  draftId: string;
  answers?: string;
  baseline: EntryResult;
  edits: unknown[];
  view: { tab: number | null; reorder: number | null };
};

interface Window {
  TauriferEntryUi: { create: (host: EntryPreviewHost) => EntryPreviewUiApi };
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

type EntryEditorKind = "desired_result" | "background" | "schedule" | "environment"
  | "priorities" | "exercise_preferences" | "custom_shape";

type EntryChangeLabels = { lead?: string; beforeLabel?: string; afterLabel?: string };
type EntryAnswerEditOutcome =
  | { ok: true; failure?: undefined }
  | { ok: false; superseded?: boolean; failure?: EntryFailure | null };

type EntryReviewLog = { draftId: string; fingerprint?: string; edits: unknown[] };
type EntryReviewLoad = {
  draftId: string | undefined;
  answers: string | undefined;
  promise: Promise<EntryReview | null>;
};

type EntryReviewCommit = {
  definition: EntryProgramDefinition;
  edits: unknown[];
  name: string | null;
};

type EntryReviewPick = {
  mode: "add" | "replace";
  day: EntryProgramDefinitionDay;
  exercise?: EntryProgramDefinitionSlot | null;
  accept: (id: string) => boolean;
};

type EntryReviewConfirmation = { title: string; body: string; go: string; keep: string };
type EntryReviewContext = {
  compiler: typeof ProgramCompiler;
  catalog: RawCatalogSnapshot | null;
  metrics: typeof ExerciseMetrics;
  customDefinitions: Record<string, unknown>[];
  dayName: (day: EntryProgramDefinitionDay, definition: EntryProgramDefinition) => string;
};
type EntryReviewOutcome = { ok: boolean; message?: string; stale?: boolean; cancelled?: boolean };
type EntryReviewPresentation = {
  before?: Map<string, DOMRect> | null;
  focus?: string | null;
  toast?: string | null;
  announcement?: string | null;
  clearToast?: boolean;
  clearReorder?: boolean;
  prescriptionSlotId?: string | null;
};

type EntryReviewAdapter = {
  view: EntryReview["view"];
  queueKey: () => EntryReview;
  candidate: () => object | null | undefined;
  present: (options: EntryReviewPresentation) => void;
  read: () => {
    baseline: EntryProgramDefinition | undefined;
    definition: EntryProgramDefinition | undefined;
    edits: unknown[];
    name: string;
    answers: EntryAnswers;
    offers: EntryConfirmationOffer[];
    sessionMinutes: number | null;
    ctx: EntryReviewContext;
  };
  commit: (change: EntryReviewCommit) => Promise<{ ok: boolean; current?: boolean }>;
  confirmOffer: (offer: EntryConfirmationOffer) => Promise<EntryReviewOutcome>;
  undoConfirmation: (id: string) => Promise<EntryReviewOutcome>;
  changeBlock?: (patch: EntryAnswers) => Promise<EntryReviewOutcome>;
  observe: (report: { action: string; kind?: string }) => void;
  t: (key: string, vars?: Record<string, unknown>) => string;
  esc: (value: unknown) => string;
  exerciseName: (id: string) => string;
  tile: (id: string, size: "sm" | "md" | "lg") => string;
  defaultRestSeconds: () => number;
  muscleName: (id: string) => string;
  dayName: EntryReviewContext["dayName"];
  nums: (text: string) => string;
  exerciseWord: (n: number) => string;
  exerciseCount: (n: number) => string;
  sheet: () => { el: HTMLElement | null; title: HTMLElement | null; body: HTMLElement | null; foot: HTMLElement | null };
  openSheet: (options?: { onClose?: () => void; returnFocus?: () => Element | null }) => void;
  closeSheet: () => Promise<boolean>;
  pickExercise: (options: EntryReviewPick) => Promise<string | null>;
  confirm: (options: EntryReviewConfirmation) => Promise<boolean>;
  announce: (message: string) => void;
  swallowClick: () => void;
  reducedMotion: () => boolean;
  motion: EntryMotionApi | null;
  changed: () => void;
};

type EntryProgramReviewApi = {
  holdWhilePressed: (doc: Document) => {
    onPress: (event: PointerEvent) => void; defer: (draw: () => void) => boolean; isDown: () => boolean;
  };
  replay: (baseline: EntryProgramDefinition | undefined, edits: unknown[], ctx: EntryReviewContext) =>
    | { ok: true; definition: EntryProgramDefinition | undefined }
    | { ok: false; failedAt: number; code: string; definition: EntryProgramDefinition | undefined };
  changes: (baseline: EntryProgramDefinition | undefined, definition: EntryProgramDefinition | undefined) => {
    slots: Record<string, "added" | "edited">; removed: number; renamed: number; reordered: number; count: number;
  };
  blockers: (definition: EntryProgramDefinition | undefined) => string[];
  mountProgramReview: (host: HTMLElement, adapter: EntryReviewAdapter) => EntryReviewMount;
  whenIdle: (candidate: object | null) => Promise<void>;
};

type EntryCarryArgs = {
  predecessor: EntryProgramDefinition;
  successor: EntryProgramDefinition;
  baseline: EntryProgramDefinition | null;
  catalogSnapshot: RawCatalogSnapshot | null;
  compiler: typeof ProgramCompiler;
  customExerciseDefinitions: unknown[];
};

type EntryProgramTransitionApi = {
  carryDraftEdits: (input: EntryCarryArgs) => { ok: true; value: EntryProgramDefinition } | { ok: false; code: string };
  carryEdits: (
    predecessor: EntryProgramDefinition, successor: EntryProgramDefinition, catalog: RawCatalogSnapshot | null,
    compiler: typeof ProgramCompiler, baseline: EntryProgramDefinition | null,
  ) => { value: EntryProgramDefinition };
  carryAlternates: (predecessor: EntryProgramDefinition, successor: EntryProgramDefinition) => EntryProgramDefinition;
};

type EntryFocusToken =
  | { kind: "id" | "hub" | "catalogue"; value: string }
  | { kind: "pick"; key: string; val: string | undefined };
type EntryMotionPageOptions = { hub?: boolean };
type EntryPageTransition = { direction: "in" | "out" | null; outgoing: HTMLElement | null };

type EntryMotionRun = Promise<boolean> & { cancel?: () => void };
type EntrySheetMotion = {
  follow(dy: number): void;
  current(): number;
  takeover(): number;
  settle(options?: {velocity?: number; to?: number}): Promise<boolean>;
  dismiss(options?: {velocity?: number}): Promise<boolean>;
  release(): void;
  cancel(options?: {preserve?: boolean}): void;
};

type EntryMotionApi = {
  available?: () => boolean;
  reducedMotion?: () => boolean;
  animatePush?: (page: HTMLElement, options?: {direction?: "in" | "out" | null; velocity?: number}) => EntryMotionRun;
  registerEdgeSwipeBack?: (options: {page: HTMLElement; onCommit: () => void}) => {dispose: () => void} | null;
};

type EntryUiWindowApis = {
  RepForgeProgramReview?: EntryProgramReviewApi;
  RepForgeMotion?: EntryMotionApi;
  ProgramEditorSuggestLoads?: EntrySuggestLoadsApi;
  __repforgeBooted?: boolean;
};

type EntryModalRecord = {
  el: HTMLElement & Partial<Pick<HTMLDialogElement, "open" | "showModal">>;
  scrim: HTMLElement | null;
  returnFocus: string | Element | (() => Element | null) | null;
  onEscape?: () => void;
  delayHide: number;
  prevInert: ReturnType<typeof snapshotBodyInert>;
  state: "open" | "closing" | "closed";
  onKey?: (event: KeyboardEvent) => void;
  onPointer?: (event: PointerEvent) => void;
  fastClose?: ((opts?: {keepSheetLock?: boolean}) => void) | null;
  cancelClose?: (() => void) | null;
  motion?: EntrySheetMotion | null;
};

type EntryCanonicalDefinition = EntryProgramDefinition & {
  cycles: number;
  request: { goal?: string; experience?: string; split?: string };
};

type EntryProgramMetaAnswers = {
  goal?: string | null;
  experience?: string | null;
  daysPerWeek?: number | null;
  splitType?: string | null;
  equipment?: string[];
  priorityMuscles?: string[];
  sessionLength?: number | null;
  mesocycleLengthWeeks?: number | null;
};

type EntrySource = { route: string; fingerprint: string | undefined };
type EntryActivationMeta = Omit<ReturnType<typeof buildProgramMeta>,
  "progressionRelations" | "progressionModifiers" | "progressionIncompatibilities"> & {
  progressionRelations: unknown[];
  progressionModifiers: unknown[];
  progressionIncompatibilities: unknown[];
  blockId?: string;
  programDefinition?: EntryCanonicalDefinition;
  programStructure?: EntryProgramStructure | null;
  loadingConfiguration?: {byExerciseId: Record<string, {loadStepKg: number}>};
  compilerContext?: object;
  trainer?: {displayName: string; registration?: string};
};

type EntryFinalizeOptions = {
  exercises?: EntryProgramRow[];
  name?: string;
  answers?: EntryProgramMetaAnswers;
  destination?: string;
  origin?: string;
  io?: StorageAdapter;
  draftConfirmed?: boolean;
  discardDraftRaw?: string | null;
  baseProposal?: DurableSnapshot | null;
  telemetryRoute?: string;
  entryTelemetry?: EntryResultTelemetry | null;
  entrySource?: EntrySource | null;
  programStructure?: EntryProgramStructure | null;
  programDefinition?: EntryProgramDefinition | null;
  expectedSetupDraftRaw?: string | null;
  replace?: boolean;
  expectedFirstRunEmpty?: boolean;
  compilerContext?: unknown;
  reviewChanges?: number | null;
  trainer?: unknown;
};

type EntryActivationTelemetry = {
  route: string;
  version_category: string;
  source?: "file" | "freeform";
  review_changes?: string;
};

type EntrySuggestLoadsIssue = { slotId: string; field: string };
type EntryOnboardingEditor = {
  dispose(): void;
  discard(): DurableSnapshot;
  getDocument(): DurableSnapshot;
  checkSuggestLoads?: () => { ok: true } | { ok: false; invalid: true; suggestLoads: EntrySuggestLoadsIssue };
};
type EntrySuggestLoadsApi = {
  confirm: <Meta extends { suggestLoadsPending?: string[] }>(document: { program: unknown[]; programMeta: Meta }, policy: typeof editorSuggestLoadsPolicy) =>
    | { ok: true; document: { program: unknown[]; programMeta: Omit<Meta, "suggestLoadsPending"> & { suggestLoadsPending?: string[] } }; confirmed: string[] }
    | { ok: false; issues: EntrySuggestLoadsIssue[] };
};

type EntryPreviewHost = {
  $: typeof $;
  requireEntryValue: typeof requireEntryValue;
  entryHubMode: () => boolean;
  entryIsB: () => boolean;
  renderEntryMotionPage: (state: EntryState | null) => HTMLElement | null;
  releaseSwallowedClick: () => void;
  t: typeof t;
  tp: typeof tp;
  tOr: typeof tOr;
  esc: typeof esc;
  monoNums: typeof monoNums;
  sum: typeof sum;
  cloneSnapshot: typeof cloneSnapshot;
  libraryEntry: typeof libraryEntry;
  libraryName: typeof libraryName;
  entryMuscleStateLabel: typeof entryMuscleStateLabel;
  activeEntryDraft: typeof activeEntryDraft;
  hasActiveProgram: typeof hasActiveProgram;
  entryChangeKey: typeof entryChangeKey;
  entryHeading: typeof entryHeading;
  entryResultName: typeof entryResultName;
  entryAdjustIssue: typeof entryAdjustIssue;
  previewDayLabel: typeof previewDayLabel;
  programPrescriptionSummary: typeof programPrescriptionSummary;
  exerciseDisplayName: typeof exerciseDisplayName;
  entryAnswerRebuildPending: typeof entryAnswerRebuildPending;
  ProgramEntry: typeof ProgramEntry;
  ProgramCompiler: typeof ProgramCompiler;
  ProgramEntryAdapter: typeof ProgramEntryAdapter;
  flatProgramFromDefinition: typeof flatProgramFromDefinition;
  ENTRY_ENVIRONMENTS: readonly string[];
  readonly entryState: EntryState | null;
  readonly rawExerciseCatalog: RawCatalogSnapshot | null;
  readonly entryUiNotice: EntryUiNotice | null;
  readonly entryChange: EntryChangeStatement | null;
  readonly setupEditorOpen: boolean;
  readonly entryDialog: EntryDialogKind | null;
  readonly entryUiWindow: Pick<EntryUiWindowApis, "RepForgeMotion" | "__repforgeBooted">;
};

type EntryPreviewMountHooks = (
  exerciseCountLabel: NonNullable<Window["__repforgeEntryExerciseCountLabel"]>,
  codeCopy: NonNullable<Window["__repforgeEntryCodeCopy"]>,
) => void;

type EntryPreviewUiApi = {
  mount(installHooks: EntryPreviewMountHooks): void;
  entryMotionDirection(from: EntryState | null, to: EntryState | null): "in" | "out" | null;
  entryMotionAvailable(): boolean;
  entryMotionLivePage(): HTMLElement | null;
  cloneEntryMotionPage(page: HTMLElement | null): HTMLElement | null;
  clearEntryMotion(): void;
  entryMotionPageClasses(state: EntryState | null, options?: EntryMotionPageOptions): string;
  entryMotionPage(state: EntryState | null, html: string, options?: EntryMotionPageOptions): HTMLElement;
  startEntryPageTransition(transition: EntryPageTransition): void;
  startEntryEdgeSwipeSync(): void;
  isEntrySwipeCommitting(): boolean;
  generatedPreview(definition: EntryProgramDefinition, route: string | null | undefined): EntryPreview & { days: EntryPreviewDay[] };
  entryGeneratorRequest(from: { answers?: EntryAnswers }): EntryGeneratorRequestResult;
  entryCandidate(from: EntryState, services: EntryServicesApi | null, request: Record<string, unknown>,
    definition: EntryProgramDefinition): EntryResult;
  sharedPreviewDays(program: EntryProgramRow[] | null | undefined, structure: EntryProgramStructure | null | undefined,
    settings: { restSec?: number | string } | null | undefined): EntryPreviewDay[];
  previewDayMinutes(preview: EntryPreview | null | undefined, day: EntryPreviewDay | null | undefined): number | null;
  entryPreviewFacts(preview: EntryPreview | null | undefined): {
    exercises: number;
    sets: number;
    minMinutes: number | null;
    maxMinutes: number | null;
  };
  entryEnvironmentLabel(answers?: EntryAnswers): string;
  entryEnvironmentKindLabel(kind: string | null | undefined): string;
  entryPreviewAnswers(preview: EntryPreview | null | undefined): EntryAnswers;
  entryPriorityLabel(answers?: EntryAnswers): string;
  entryExercisePreferenceLabel(answers?: EntryAnswers): string;
  entrySourceLabel(route?: string | null): string;
  entryDurationLabel(preview: EntryPreview | null | undefined): string;
  entryRangeLabel(min: number, max: number, rangeKey: string, exactKey: string): string;
  entryProgressionSentence(preview: EntryPreview | null | undefined): string;
  entryPreviewProgressionCopy(preview: EntryPreview | null | undefined, progressionIssue: unknown): string;
  entryExerciseCountLabel(n: number): string;
  entryCodeText(kind: string, code: unknown): string;
  entryFailureText(failure: EntryCompileError | null | undefined): string;
  entryPreviewHasProgressionIssue(preview?: EntryPreview | null): boolean;
  renderEntryChangeStatement(change: EntryChangeStatement | null): string;
  renderPreviewStep(options?: { merged?: boolean }): string;
  renderSharedReviewStep(): string;
  renderEntryMore(options?: { edit?: boolean }): string;
  entryNeedsMetricConfiguration(): boolean;
  renderEntryPinned(options?: { progressionIssue?: boolean; configurationIssue?: boolean; reviewIssue?: string | null }): string;
};
