interface WarmupHost {
  readonly state: any;
  readonly activeWorkoutDraft: any;
  readonly prog: any;
  readonly focusEdit: unknown;
  readonly ProgramEntry: { isCanonicalMuscleAttribution?(value: string): boolean } | null;
  readonly WorkoutDraft: any;
  readonly WarmupPolicy: any;
  $(selector: string): any;
  t(key: string, values?: object): string;
  esc(value: unknown): string;
  fmt(value: unknown): string;
  fmtLoad(kg: unknown): string;
  unitLabel(): string;
  shortDate(iso: string): string;
  exerciseDisplayName(item: any): string;
  muscleListLabel(value: string): string;
  executionModeForLogRow(row: object): string | null | undefined;
  hydrateWorkoutDraft(): unknown;
  loadDraft(): unknown;
  last(exercise: any): any[];
  fromDisplay(value: number): number;
  parseDec(value: unknown): number;
  isLb(): boolean;
  setFieldVals(exercise: any, set: number, recommendation: unknown, draft: unknown, previous: unknown): { kgVal: unknown };
  recommendation(exercise: any, options?: object): any;
  dumbbellLadderKg(exerciseId: string, equipmentId: unknown): readonly number[] | null;
  rawExercise(id: string): any;
  rawCatalogObject(id: string): any;
  focusActiveSet(exercise: any): number;
  focusRamp(exercise: any, set: number, recommendation: unknown): unknown;
  availableLoadsKg(exerciseId: string, equipmentId: unknown): readonly number[];
  draftSetTouched(set: any): boolean;
  hasPendingField(key: string): boolean;
  cloneSnapshot<T>(value: T): T;
  focusCard(): any;
  sessionExercise(exercise: any): any;
  warmupExerciseById(exerciseId: string): any;
  resetWarmupLearning(exerciseId: string): Promise<boolean>;
  renderWorkout(): void;
  openSheet(sheet: HTMLElement, options: object): void;
  closeWhySheet(): unknown;
}

interface Window {
  __repforgePreludeOff?: boolean;
  RepForgeWarmupSuggestions: any;
  TauriferWarmupUi: {
    create(host: WarmupHost): Readonly<{
      warmupOn(): boolean;
      warmupLift(exercise: any): any;
      warmupPending(step: any): boolean;
      warmupStepFacts(step: any, composition: any): any;
      warmupSuggest(exercise: any): any;
      warmupPlanOf(suggestion: any): any;
      warmupMetricOf(composition: any, kind: string): any;
      warmupCompositionFor(lift: any): any;
      preludeView(exercise: any): any;
      warmupLadder(exercise: any): readonly number[] | null;
      warmupLoadText(kg: number): string;
      focusPlateBarKg(exercise: any): number | null;
      focusPlateText(barKg: number | null, value: unknown): string;
      syncFocusPlates(value?: unknown): void;
      warmupEarlierLiftInfo(view: any): { name: string; muscle: string };
      warmupEditToast(record: any, stepId: string, suggestionIndex: number, before: any): string;
      openWarmupWhySheet(exerciseId: string, opener: HTMLElement): void;
      warmupObservationsForSave(draft: any, rows: any[], finishedAt: string): object | null;
      warmupMaterialBodyweight(convention: unknown, coefficient: number): boolean;
      WARMUP_BODYWEIGHT_COEFFICIENT: number;
      warmupRoom(record: any): number;
      warmupSuggestedIndex(record: any, mine: any[], step: any): number;
      warmupStepsFor(record: any, lift: any): any[];
      warmupEquipment(lift: any): { equipmentKind: string | null; barKg: number | null };
      warmupWorkLoadKg(exercise: any, lift: any): number | null;
    }>;
  };
}
