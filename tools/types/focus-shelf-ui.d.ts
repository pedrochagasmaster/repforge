interface Window {
  TauriferFocusShelfUi: {
    create(host: FocusShelfHost): {
      focusRowVals(ex: FocusShelfExercise, n: number, recommendation: unknown, draft: unknown,
        previous: unknown): { load: unknown; reps: string; eff: string };
      focusPrevLine(row: FocusLedgerHistoryRow | null | undefined): string;
      focusShelfHtml: FocusShelfHtml;
      shelfFaceHtml: FocusShelfFaceHtml;
      focusSkipbarHtml(peek: boolean): string;
      focusDeckHtml: FocusDeckHtml;
      focusLedgerFoldedCount(exId: string): number;
      preludeShelfHtml(view: FocusWarmupView, options: { peek: boolean }): string;
      preludeSummaryRowHtml(view: { logged: readonly unknown[] }, options: { peek: boolean }): string;
      stepWarmupPad(button: HTMLElement): boolean;
      syncWarmupLadderPads(input: HTMLInputElement): void;
      refitFocusSoon(): void;
      sizeFocusCard(card: HTMLElement | null): void;
      rootTextScaled(): boolean;
      syncFocusFloor(): void;
      sizeFocusDeck(): void;
      fitFocusLedger(card: HTMLElement | null): boolean;
    };
  };
}

interface FocusShelfExercise {
  id: string;
  libraryId?: string | null;
}

interface FocusLedgerHistoryRow {
  load?: number | string | null;
  reps?: number | string | null;
  rir?: number | string | null;
  partialReps?: number;
  metricDefinitions?: readonly ({ semantic?: string } | null)[];
}

interface FocusShelfMetric {
  id: string;
  semantic: string;
}

interface FocusShelfSet {
  ordinal: number;
  calibration?: unknown;
  edited: { metrics?: Record<string, unknown> };
  programmed: { targets?: Record<string, unknown> };
}

interface FocusShelfDraft {
  exercises: Record<string, { setOrder: string[]; sets: Record<string, FocusShelfSet>; skipReason?: string }>;
}

interface FocusShelfSelection {
  field: string;
  editing: boolean;
  partialEntrance?: boolean;
}

interface FocusShelfTouched {
  load?: boolean;
  reps?: boolean;
  effort?: boolean;
  metrics?: Record<string, boolean>;
}

interface FocusShelfFieldOptions {
  ui: FocusShelfSelection;
  touched: FocusShelfTouched;
  peek: boolean;
}

interface FocusShelfCarry {
  metrics: Record<string, { value: string }>;
}

interface FocusShelfValues {
  key: string;
  stage: string;
  kgVal: unknown;
  repsVal: unknown;
  rirVal: unknown;
  effortVal: string;
  numericEffort: { text: string; chip?: string | null };
  unsure: boolean;
}

type FocusShelfFaceHtml = (short: string, label: string, shown: string, unit: string,
  count?: number, options?: { effort?: boolean }) => string;

type FocusShelfHtml = (ex: FocusShelfExercise, recommendation: unknown, draft: unknown, previous: unknown,
  options: { allDone: boolean; hasNext: boolean; peek?: boolean }) => string;

interface FocusCardDraft {
  __exnotes?: Record<string, string>;
}

interface FocusCardOptions {
  peek?: boolean;
  hasNext?: boolean;
  allDone?: boolean;
  nextName?: string;
}

interface FocusCardRecommendation {
  status: string;
}

interface FocusCardCue {
  kind: string;
  plates?: string;
}

type FocusDeckHtml = (ex: FocusShelfExercise, recommendation: FocusCardRecommendation, draft: FocusCardDraft,
  previous: unknown, options: { fl: readonly FocusShelfExercise[]; at: number }) => string;

type FocusWarmupField = "load" | "reps";

interface FocusWarmupSuggestion {
  loadKg: number;
  platesPerSideKg?: readonly number[] | null;
}

interface FocusWarmupStep {
  loadMetric?: FocusShelfMetric | null;
  repsMetric?: FocusShelfMetric | null;
  loadKg: number;
  reps: number;
  step?: { source?: string } | null;
  stepId?: string | null;
  done?: boolean;
  suggested?: FocusWarmupSuggestion | null;
  index?: number;
}

interface FocusWarmupView {
  stage: "warm";
  ex: FocusShelfExercise;
  de: unknown;
  current: number;
  steps: readonly FocusWarmupStep[];
  plan: {
    workLoadKg: number | null;
    reason?: string;
    suggestions?: readonly FocusWarmupSuggestion[] | null;
  };
}

type FocusPreludeView = FocusWarmupView | {
  stage: "summary" | "suppressed" | null;
  ex: FocusShelfExercise;
};

interface FocusShelfHost {
  readonly activeWorkoutDraft: FocusShelfDraft | null;
  readonly focusEdit: { exId: string } | null;
  readonly METRIC_FIELD_SEMANTICS: { load: readonly string[]; reps: readonly string[] };
  esc(value: unknown): string;
  t(key: string, values?: Record<string, unknown>): string;
  dead(): string;
  fmt(value: unknown): string;
  effortStage(): string;
  effortForRir(rir: FocusLedgerHistoryRow["rir"]): string;
  repsLeftChip(rir: FocusLedgerHistoryRow["rir"]): string | null;
  readLogRow(row: FocusLedgerHistoryRow): { load: number | null; reps: number | null };
  readonly PER_SIDE_LOAD_SEMANTICS: ReadonlySet<string | undefined>;
  fmtPlain(value: number): string;
  ladderNeighbour(ladder: readonly number[], current: number, dir: number): number;
  editWarmupField(input: HTMLInputElement): Promise<void>;
  draftSetAt(exId: string, n: number): FocusShelfSet | null | undefined;
  metricLabel(metric: FocusShelfMetric): string;
  partialOptionLabel(count: number): string;
  unitLabel(): string;
  effortLabel(token: string | null): string;
  partialCount(set: FocusShelfSet | FocusLedgerHistoryRow | null | undefined): number;
  pendingFieldValue(key: string): string | null | undefined;
  metricTextValue(value: unknown, metric: FocusShelfMetric): string;
  shelfText(value: unknown): string;
  metricTargetText(target: unknown): string;
  metricDisplayUnit(metric: FocusShelfMetric): string;
  shelfTouched(exId: string, n: number): FocusShelfTouched;
  focusMetricDefinitions(exId: string, n: number): FocusShelfMetric[];
  setLoadExerciseId(key: string): string | null | undefined;
  shelfLoadStep(exerciseId: string | null | undefined): string;
  focusList(): readonly unknown[];
  tp(count: number, noun: string): string;
  hasPendingField(key: string): boolean;
  metricWheelKind(metric: FocusShelfMetric): "load" | "reps" | null;
  performedRepsHtml(full: unknown, count: number): string;
  effortPopHtml(key: string, effort: string): string;
  stageTokens(stage: string): readonly string[] | null | undefined;
  setLoadLadderKg(key: string): readonly number[] | null | undefined;
  ladderPad(ladderKg: readonly number[], value: number, dir: number, unit: string): { text: string; off: boolean };
  partialPage(ui: FocusShelfSelection, set: FocusShelfSet | null | undefined): boolean;
  focusActiveSet(ex: FocusShelfExercise): number;
  preludeView(ex: FocusShelfExercise): FocusPreludeView | null | undefined;
  focusDoneSets(ex: FocusShelfExercise): readonly number[];
  focusIsFresh(ex: FocusShelfExercise, peek: boolean): boolean;
  normalFinishIssues(draft: FocusShelfDraft): readonly unknown[];
  focusCanAddSet(exId: string): boolean;
  shelfFor(key: string, firstField: string): FocusShelfSelection;
  setFieldVals(ex: FocusShelfExercise, n: number, recommendation: unknown, draft: unknown, previous: unknown): FocusShelfValues;
  lastSetCarry(exId: string, n: number, recommendation: unknown): FocusShelfCarry | null;
  partialsSpoken(full: unknown, count: number): string;
  partialSuffixHtml(count: number): string;
  parseDec(value: unknown): number;
  beatsOn(): boolean;
  exerciseDisplayName(ex: FocusShelfExercise): string;
  sessionExercise(ex: FocusShelfExercise): FocusShelfExercise;
  draftSkippedExerciseIds(): ReadonlySet<string>;
  exercises(): readonly FocusShelfExercise[];
  lastExerciseNote(ex: FocusShelfExercise): string;
  focusCue(ex: FocusShelfExercise, n: number, recommendation: FocusCardRecommendation,
    draft: FocusCardDraft, previous: unknown, editing: boolean): FocusCardCue | null;
  focusPlateBarKg(ex: FocusShelfExercise): number | null;
  focusPlateText(barKg: number, value: unknown): string;
  readonly warmupUi: Readonly<{ exId: string; field: FocusWarmupField; editing: boolean }>;
  fmtLoad(kg: FocusLedgerHistoryRow["load"]): string;
  warmupEarlierLiftInfo(view: FocusWarmupView): { name: string; muscle: string };
  warmupFieldText(step: FocusWarmupStep, kind: FocusWarmupField): string;
  warmupLadder(de: unknown): readonly number[] | null;
  warmupLoadExerciseId(de: unknown): string | null | undefined;
  focusSlotHtml(ex: FocusShelfExercise, n: number, recommendation: FocusCardRecommendation,
    cue: FocusCardCue, options: { peek: boolean; name: string; draft: FocusCardDraft; editing: boolean }): string;
  warmupStepFacts(step: unknown, composition: null): { loadMetric: unknown; loadKg: number; reps: number };
  warmupLoadText(kg: number): string;
  focusExMeta(ex: FocusShelfExercise): string;
  exerciseActionIcon(name: string): string;
  focusLedgerHtml(ex: FocusShelfExercise, recommendation: FocusCardRecommendation, draft: FocusCardDraft,
    previous: unknown, options: { peek: boolean }): string;
  draftCommittedSetKeys(): ReadonlySet<string>;
  sessionSetCount(ex: FocusShelfExercise): number;
  recommendation(ex: FocusShelfExercise): FocusCardRecommendation;
  last(ex: FocusShelfExercise): unknown;
  $(selector: string): HTMLElement | null;
  $$(selector: string): HTMLElement[];
  focusCard(): HTMLElement | null;
  focusLedgerMoreLabel(count: number): string;
}
