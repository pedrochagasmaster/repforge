type ExerciseLibraryEntry = {
  id: string;
  name: string;
  namePt?: string;
  aliases?: string[];
  equipment?: string[] | string;
  primary?: string;
  secondary?: string;
  notes?: string;
  rank?: number;
  searchBoostValue?: number;
  nameOnly?: boolean;
  archived?: boolean;
  media?: string;
  mediaBg?: string;
  mediaShown?: string[];
  libraryId?: string;
};

type ExerciseLibraryProgramItem = {
  id: string;
  libraryId?: string;
  primary?: string;
  sets?: number;
  min?: number;
  max?: number;
};

type ExerciseLibraryLogRow = {
  performedLibraryId?: string;
  performedName?: string;
  name?: string;
};

type ExerciseLibraryState = {
  program?: ExerciseLibraryProgramItem[];
  log?: ExerciseLibraryLogRow[];
  programMeta?: unknown;
  customExercises?: ExerciseLibraryEntry[];
};

type ExerciseLibraryProgram = {
  forDay(dayName: string): ExerciseLibraryProgramItem[];
  addExercise(dayName: string, entry: ExerciseLibraryEntry): ExerciseLibraryProgramItem;
  toJSON(): ExerciseLibraryProgramItem[];
};

type ExerciseLibraryMutationResult = {
  committed?: boolean;
  settled?: boolean;
  status?: string;
  recoveryPending?: boolean;
  finalizationPending?: boolean;
  pendingJournalCleanup?: boolean;
  pendingJournalId?: string | null;
  semanticRecovery?: boolean;
  code?: string | null;
  head?: ExerciseLibraryState;
  setupDraft?: boolean;
  localOk?: boolean;
  idbOk?: boolean;
};

type ExerciseLibraryPickerOptions = {
  title?: string | null;
  subtitle?: string;
  mode?: "single" | "multi";
  selected?: Array<string | null | undefined>;
  exclude?: Array<string | null | undefined>;
  extras?: Array<ExerciseLibraryEntry | null | undefined>;
  onPick?: ((picked: unknown) => unknown) | null;
  onCancel?: (() => unknown) | null;
  stageOnly?: boolean;
  repairSeed?: Partial<ExerciseLibraryEntry> | null;
  quick?: boolean;
  day?: string | null;
  query?: string;
  muscle?: string | null;
  equipment?: string | null;
  tab?: string | null;
  leading?: { title?: string; ids?: Array<string | null | undefined> } | null;
  catalogOnly?: boolean;
  reasons?: readonly string[] | null;
  returnFocus?: Element | null;
};

type ExerciseLibraryPickerState = {
  query: string;
  muscle: string | null;
  equipment: string | null;
  mode: "single" | "multi";
  onPick: ((picked: unknown) => unknown) | null;
  onCancel: (() => unknown) | null;
  stageOnly: boolean;
  repairSeed: Partial<ExerciseLibraryEntry> | null;
  completed: boolean;
  choosing?: boolean;
  reasonSaving?: boolean;
  selected: Set<string>;
  exclude: Set<string>;
  extras: ExerciseLibraryEntry[];
  leading: { title: string; ids: string[] };
  quick: boolean;
  day: string | null;
  tab: string | false;
  reasons: readonly string[] | null;
  reopen: ExerciseLibraryPickerOptions;
};

type ExerciseLibraryCustomMutation = {
  operation: "create" | "edit" | "delete" | "archive";
  id: string;
  entry: ExerciseLibraryEntry | null;
  pendingJournalId: string | null;
};

type ExerciseLibraryCustomState = {
  id: string | null;
  sourceEntry: ExerciseLibraryEntry | null;
  onSave: ((choice: unknown) => unknown) | null;
  onCancel?: (() => unknown) | null;
  stageOnly: boolean;
  repairHandoff: boolean;
  phase: string;
  duplicateAcknowledgedId: string | null;
  mutationId: string | null;
  mutationOperation: "create" | "edit" | "delete" | "archive" | null;
  pendingMutation: ExerciseLibraryCustomMutation | null;
  recoveryAttempt: boolean;
  recoveryNeedsAction: boolean;
  recoveryStatusKey: string | null;
  busyFocus: Element | null;
  deleteAction: "custom.archive" | "custom.delete" | null;
  deleteOperation: "archive" | "delete" | null;
  equipment: Set<string>;
  primary: Set<string>;
  secondary: Set<string>;
};

type ExerciseLibraryCustomSheetOptions = {
  entry?: Partial<ExerciseLibraryEntry> | null;
  onSave?: ((choice: unknown) => unknown) | null;
  onCancel?: (() => unknown) | null;
  handoff?: boolean;
  stageOnly?: boolean;
  repairHandoff?: boolean;
};

type ExerciseLibraryConfig = {
  sets: number;
  min: number;
  max: number;
};

type ExerciseLibraryFlow = {
  day: string;
  tab: string;
  query: string;
  muscle: string | null;
  equipment: string | null;
  step: string;
  editorScope: boolean;
  selected: Map<string, ExerciseLibraryConfig | null>;
};

type ExerciseLibraryOpenOptions = {
  day?: string;
  selected?: Array<string | [string, ExerciseLibraryConfig | null]>;
  step?: string;
  tab?: string;
  query?: string;
  muscle?: string | null;
  equipment?: string | null;
  editorScope?: boolean;
  returnTo?: Element | null;
};

type ExerciseLibraryPreviewState = {
  id: string;
  from: "library" | "picker";
  returnId: string;
};

type ExerciseLibraryFlowSnapshot = {
  day: string;
  tab: string;
  step: string;
  query: string;
  muscle: string | null;
  equipment: string | null;
  selected: string[];
  selection: Array<[string, ExerciseLibraryConfig | null]>;
} | null;

type ExerciseLibraryRawCatalogObject = {
  type?: string;
  name?: string;
  equipment?: string[];
  resistanceEquipmentGroupIds?: string[];
};

type ExerciseLibraryHost = {
  // state readers
  getState: () => ExerciseLibraryState;
  getDay: () => string;
  isSetupEditorOpen: () => boolean;
  getRawExerciseCatalog: () => unknown;
  getPendingSubstitutionEvent: () => unknown;
  getOnboardingProgramEditor: () => { discard?: () => void } | null;
  // commands
  markCustomCreatedToast: () => void;
  openSheet: (sheet: HTMLElement, options: Record<string, unknown>) => unknown;
  openModal: (sheet: HTMLElement, options: Record<string, unknown>) => unknown;
  closeModal: (sheet: HTMLElement | null) => Promise<boolean>;
  toast: (message: string, opts?: Record<string, unknown>) => unknown;
  settleSubstitutionEvent: (reason: string | null) => Promise<{ status?: string }>;
  focusEntryEditorStatus: () => void;
  saveCustomExercise: (
    draft: Partial<ExerciseLibraryEntry>,
    io: unknown,
    opts?: { expectedEntry?: ExerciseLibraryEntry | null }
  ) => Promise<{ result: ExerciseLibraryMutationResult | null; entry: ExerciseLibraryEntry | null }>;
  deleteCustomExercise: (
    id: string,
    io: unknown,
    opts?: { action?: string; expectedEntry?: ExerciseLibraryEntry | null }
  ) => Promise<ExerciseLibraryMutationResult | null>;
  saveTabScroll: (id?: string | null) => void;
  restoreTabScroll: (id: string) => void;
  routePushBegin: (
    direction: "in" | "out",
    opts: { pushed: HTMLElement | null; under?: HTMLElement | null }
  ) => (() => void) | null | undefined;
  showOnboardingView: () => void;
  renderOnboarding: (opts?: Record<string, unknown>) => void;
  returnToTab: (view: string) => void;
  focusRoute: (target: Element | null) => boolean;
  setDayCollapsed: (day: string, on: boolean) => void;
  commitProgramEditorProposal: (proposal: ExerciseLibraryState) => Promise<ExerciseLibraryMutationResult | null>;
  commitProposedState: (proposal: ExerciseLibraryState) => Promise<ExerciseLibraryMutationResult | null>;
  updateOnboardingEditorActions: () => void;
  render: () => void;
  // pure helpers & domain
  $: (selector: string) => HTMLElement | null;
  $$: (selector: string) => HTMLElement[];
  t: (key: string, vars?: Record<string, unknown>) => string;
  tOr: (key: string, fallback: string, vars?: Record<string, unknown>) => string;
  tOne: (key: string, n: number, vars?: Record<string, unknown>) => string;
  esc: (value: unknown) => string;
  uid: () => string;
  countText: (kind: string, n: number) => string;
  cloneSnapshot: <T>(value: T) => T;
  canTakeFocus: (el: Element | null | undefined) => boolean;
  resolveReturnFocus: (target: Element | null) => HTMLElement | null;
  routeHeading: (view: string) => HTMLElement | null;
  routeInvokerControl: () => Element | null;
  routeViewEl: (id: string | null) => HTMLElement | null;
  currentViewId: () => string | null;
  modalShown: (el: HTMLElement | null) => boolean;
  reducedMotion: () => boolean;
  dayLabel: (day: string) => string;
  muscleLabel: (name: string) => string;
  muscles: (source: string | undefined) => string[];
  libraryName: (entry: ExerciseLibraryEntry | null | undefined) => string;
  libraryEntry: (id: string, snapshot?: ExerciseLibraryState) => ExerciseLibraryEntry | null;
  libraryMuscleAttribution: (entry: ExerciseLibraryEntry | null | undefined, slot: "primary" | "secondary") => string;
  pickableExercises: (snapshot?: ExerciseLibraryState) => ExerciseLibraryEntry[];
  customExercises: (snapshot?: ExerciseLibraryState) => ExerciseLibraryEntry[];
  isCustomLibraryId: (id: unknown) => boolean;
  customExerciseInUse: (id: string, snapshot?: ExerciseLibraryState) => boolean;
  customExerciseUpsert: (snapshot: ExerciseLibraryState, entry: ExerciseLibraryEntry) => ExerciseLibraryState;
  customExerciseRemoveOrArchive: (
    snapshot: ExerciseLibraryState,
    id: string,
    operation: "delete" | "archive"
  ) => ExerciseLibraryState;
  customExerciseStateEqual: (a: ExerciseLibraryEntry | null, b: ExerciseLibraryEntry | null) => boolean;
  normalizeCustomExercises: (list: Array<Partial<ExerciseLibraryEntry>>) => ExerciseLibraryEntry[];
  rawExercise: (id: string) => ExerciseLibraryRawCatalogObject | null;
  rawCatalogObject: (id: string) => ExerciseLibraryRawCatalogObject | null;
  compareLogChronology: (a: ExerciseLibraryLogRow, b: ExerciseLibraryLogRow) => number;
  makeProgram: (
    list: ExerciseLibraryProgramItem[] | undefined,
    lookup?: unknown,
    meta?: unknown
  ) => ExerciseLibraryProgram;
  mesocycleLifecycle: (meta: unknown) => { current?: number };
  syncEditorCanonicalIntent: (
    document: ExerciseLibraryState,
    baseDocument: ExerciseLibraryState,
    edit: { kind: string; targetId: string; targetDay: string },
    opts?: { cycleIndex?: number }
  ) => boolean;
  programEditorProgram: () => ExerciseLibraryProgram;
  programEditorSnapshot: () => ExerciseLibraryState;
  // artwork helpers
  exerciseMedia: (entry: ExerciseLibraryEntry | null | undefined) => string | null;
  exerciseAnimation: (entry: ExerciseLibraryEntry | null | undefined) => string | null;
  exerciseFigure: (entry: ExerciseLibraryEntry, opts: { cls: string; alt: string }) => string;
  exerciseShownNote: (entry: ExerciseLibraryEntry) => string;
  playExerciseAnimations: (root: Element) => void;
  emptyThumb: (opts?: { size?: string }) => string;
  exerciseThumb: (entry: ExerciseLibraryEntry, opts?: { size?: string }) => string;
  // constants & services
  CUSTOM_ID_PREFIX: string;
  EXERCISE_LIBRARY: ExerciseLibraryEntry[];
  Exercise: { posInt: (raw: unknown, fallback: number) => number };
  DurableState: {
    settleCustomExerciseMutation: (opts: {
      pendingJournalId: string | null;
      verify: (ctx: { snapshot: ExerciseLibraryState }) => { ok: boolean; code?: string };
      recover: (ctx: {
        snapshot: ExerciseLibraryState;
        journal?: { customMutationRecovery?: { version?: number; operation?: string; id?: string } } | null;
        stage?: string;
      }) => unknown;
    }) => Promise<ExerciseLibraryMutationResult | null>;
  };
  storageIO: unknown;
};

type ExerciseLibraryUiApi = {
  foldSearch: (s: unknown) => string;
  SUBSTITUTION_REASONS: readonly string[];
  openExercisePicker: (opts?: ExerciseLibraryPickerOptions) => void;
  closeExercisePicker: () => Promise<boolean>;
  editCustomExercise: (id: string) => void;
  openCustomExerciseSheet: (opts?: ExerciseLibraryCustomSheetOptions) => void;
  resolveCustomMutationIntent: (ctx: {
    head: ExerciseLibraryState;
    journal?: {
      customMutationIntent?: {
        version?: number;
        operation?: string;
        id?: string;
        entry?: ExerciseLibraryEntry;
      };
    } | null;
  }) => {
    ok: boolean;
    code?: string | null;
    snapshot?: ExerciseLibraryState;
    verify?: (value: ExerciseLibraryState) => { ok: boolean; code?: string };
  };
  openLibrary: (opts?: ExerciseLibraryOpenOptions) => void;
  closeLibrary: (opts?: { toProgram?: boolean }) => void;
  libraryFlowSnapshot: () => ExerciseLibraryFlowSnapshot;
  mount: () => void;
};
