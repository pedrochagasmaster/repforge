/** Contracts for max-set-ui.js (Plan 088 W19). */

type MaxSetRecord = Record<string, any>;
type MaxSetSet = MaxSetRecord;

interface MaxSetDraftExercise {
  status?: string;
  libraryId?: string | null;
  movementId?: string | null;
  sourceExerciseId?: string | null;
  displayName?: string;
  programmed?: MaxSetRecord;
  substitution?: { replacement?: MaxSetDraftExercise } | null;
  discomfort?: { exerciseId: string; kind: string }[];
  setOrder: string[];
  sets: any;
}

interface MaxSetDraft {
  draftId: string;
  exerciseOrder: string[];
  exercises: Record<string, MaxSetDraftExercise>;
  session: { status: string };
  program: { scheduleDate?: string };
}

interface MaxSetNode {
  querySelector(selector: string): any;
  querySelectorAll(selector: string): NodeListOf<HTMLElement>;
}

interface MaxSetExercise {
  id: string;
  max?: number | string | null;
  hasRepTarget?: boolean;
}

interface MaxSetRow {
  calibration?: unknown;
  effortSource?: string;
  date?: string;
  sourceLibraryId?: string | null;
  performedLibraryId?: string | null;
  performedName?: string | null;
  name?: string | null;
}

interface MaxSetEligibility {
  eligible: boolean;
  press?: boolean;
}

type MaxSetRecommendation = Record<string, any>;

interface MaxSetGuess {
  predictedReps: number;
  prefillBasis: string;
}

interface MaxSetOffer {
  set: MaxSetSet;
  before: MaxSetSet;
  guess: MaxSetGuess;
  reps: number;
  rir: number | null;
  reason: string | undefined;
  weightedSets: number;
  press: boolean | undefined;
  load: string;
}

interface MaxSetSheetState {
  exId: string;
  setId: string;
  guess: number;
  prefill: number;
  basis: string;
  phase: "guessing" | "starting";
}

interface MaxSetUiHost {
  $: (selector: string) => any;
  t: (key: string, values?: object) => string;
  esc: (value: unknown) => string;
  fmt: (value: number | null) => string;
  unitLabel(): string;
  today(): string;
  localIsoDate(date: Date): string;
  parseDec(value: unknown): number;
  parseCalendarDate(value: unknown): { value?: string | null };
  rawExercise(libraryId: string): unknown;
  rawCatalogObject(id: string): { name?: string } | null | undefined;
  draftSetAt(exId: string, n: number): any;
  draftSetReps(set: MaxSetSet | null | undefined): number | null;
  draftSetRir(set: MaxSetSet | null | undefined): number | null;
  sessionExercise(base: unknown): any;
  sessionTimingRecord(startedAt: unknown, completedAt: unknown): { durationSeconds: number; completedAt: string } | null | undefined;
  isProgramDeloadWeek(): boolean;
  recommendation(exercise: MaxSetExercise, options?: object): MaxSetRecommendation;
  last(exercise: MaxSetExercise): unknown;
  focusActiveSet(exercise: MaxSetExercise): number;
  focusCard(): HTMLElement | null;
  reducedMotion(): boolean | undefined;
  modalShown(sheet: Element | null): boolean;
  liftCalibration(history: unknown[], context: object, definitions: unknown, current: unknown[]): { n: number; state?: string };
  WorkoutDraft: { validateSessionEvents(events: unknown): boolean };
  EffortCalibration: {
    LIMITS: { minWorkingSets: number; maxRepTarget: number; minGuess: number; maxGuess: number };
    ESTIMATOR: { minChecks: number };
    eligibility(input: { lookup: (id: string) => unknown; [field: string]: unknown }): MaxSetEligibility;
    frequencyAllows(input: object): { ok: boolean };
    shouldOffer(input: object): { ok: boolean; reason?: string };
    prefillGuess(reps: number, rir: number | null): MaxSetGuess | null;
    result(guess: number, did: number | null): { error: number; guess: number; did: number } | null;
  };
  /** The draft projection; `workout-draft.js` owns its shape. */
  readonly activeWorkoutDraft: any;
  readonly state: {
    log?: MaxSetRecord[];
    settings: MaxSetRecord;
    sessionEvents: Record<string, { pain: { exerciseId: string }[] }>;
    sessionTiming?: Record<string, MaxSetRecord>;
  };
  readonly prog: { find(id: string): unknown };
  renderWorkout(): void;
  dispatchWorkout(command: string, payload: object): Promise<{ status: string }>;
  hydrateWorkoutDraft(): unknown;
  setFieldVals(exercise: MaxSetExercise, ordinal: number, recommendation: MaxSetRecommendation, draft: unknown,
    previous: unknown): { kgVal?: unknown };
  quietFocus(target: Element | null): void;
  openModal(sheet: Element, options: object): void;
  closeModal(sheet: Element | null): Promise<unknown>;
  sizeFocusCard(card: HTMLElement | null): void;
  syncRestTab(): void;
}

interface Window {
  TauriferMaxSetUi: {
    create(host: Omit<MaxSetUiHost, "state"> & { readonly state: DurableSnapshot }): {
      maxSetRowKey(row: MaxSetRow): string;
      maxSetOffer(exercise: MaxSetExercise, n: number): MaxSetOffer | null;
      maxSetTipHtml(exercise: MaxSetExercise, n: number, peek: boolean): string;
      bindMaxSetTip(tip: any, shelf: any, exercise: any, n?: number): void;
      maxSetBarHtml(clock?: string): string;
      maxSetInviteText(load: string, reason: string | undefined): string;
      fitMaxSetBar(shelf: Element | null): void;
      maxSetResultHtml(set: any, recommendation?: any): string;
      cancelMaxSet(exId: string, n: number): Promise<void>;
      declineMaxSet(exId: string): void;
      maxSetDraftKey(exercise: MaxSetDraftExercise, set: MaxSetSet): string;
      maxSetEligibility(exercise: MaxSetDraftExercise, set: MaxSetSet): MaxSetEligibility;
      bindMaxSetSheet(): void;
    };
  };
}
