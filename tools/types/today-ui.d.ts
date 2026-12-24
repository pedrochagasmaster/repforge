interface TodayHost {
  $(selector: any): any;
  $$(selector: string): any[];
  t(key: string, values?: object): string;
  tp(count: number, word: string): string;
  tOne(key: string, count: number, values?: object): string;
  esc(value: unknown): string;
  fmt(value: number): string;
  kfmt(value: unknown): string;
  fmtLoad(kg: number): string;
  fmtClock(sec: number): string;
  toDisplay(kg: number): number;
  unitLabel(): string;
  today(): string;
  localIsoDate(date: Date): string;
  isWork(row: any): boolean;
  rowMuscles(row: any): { primary?: unknown };
  movedTonnage(rows: any[]): number;
  liftKey(row: any): string;
  nextDayAfter(day: any): string | null;
  sessionOutcomeGroups(rows: any[], prs?: any[]): { liftGroups: any[]; showBaseline: boolean };
  summaryGroupHtml(lift: any, summary: object, options: object): string;
  canTakeFocus(el: Element | null): boolean;
  programPrescriptionSummary(exercise: any): string;
  noRepPrescription(exercise: any): { summary: string } | null;
  setSuggestion(exercise: any, set: number, recommendation: unknown, draft: object, previous: unknown): { reps?: unknown };
  sessionExercise(exercise: any): any;
  recommendation(exercise: any, options?: object): TodayRecommendation;
  rxVerdict(recommendation: TodayRecommendation): string;
  rxSetsLine(sets: any[], withUnit: boolean, options?: { markup?: boolean; marked?: boolean }): string;
  verdictMarkHtml(glyph: string): string;
  last(exercise: any): any[];
  exerciseDisplayName(item: any): string;
  partialMarkup(text: string): string;
  dayLabel(day: any): string;
  days(): string[];
  exercises(day?: any): any[];
  hasProgramContent(): boolean;
  draftHasProgress(): boolean;
  restState(): RestView;
  formatLongDate(iso: string): string;
  weekdayLetters(): string[];
  weeklySnapshot(): TodayWeek;
  mesocycleWeek(): { current?: number | null; total?: number; isComplete?: boolean };
  mesocycleWeekCopy(mesocycle: object): string;
  isProgramDeloadWeek(mesocycle?: any): boolean;
  weekRange(date: string): { start: string };
  programWeekContext(name: unknown, mesocycle: object): string;
  readonly DraftStore: { readRaw(): string | null };
  todayEstimateNotice(): unknown;
  findingNeedText(finding: unknown): string;
  readonly state: any;
  readonly day: any;
  readonly prog: any;
  readonly activeWorkoutDraft: any;
  isWorkoutActive(): boolean;
  enterWorkout(options: { day?: string }): unknown;
  navTo(view: string): void;
  setStatsSeg(segment: string): void;
  openHistorySession(sessionId: any): void;
  nudgeRest(delta: number): void;
  startOnboarding(origin: null, options: { userInitiated: boolean }): unknown;
  renderTodayCards(): void;
  todayRowContext(row: Element | null, opener: Element): unknown;
  openExerciseView(key: string | undefined, from: string): void;
  renderFocusDeloadLine(): void;
  renderTodayProfile(): void;
  openTodayEstimateInfo(): void;
}

interface TodayWeek {
  completedDays: number;
  plannedDays: number;
  prs?: any[];
}

interface TodayRecap {
  days: string[];
  lastDay: string;
  rows: any[];
  session: string;
  sets: number;
  volume: number;
  lifts: number;
  prs: number;
}

interface TodayLive {
  name: string;
  per: Record<string, { done: number; total: number; skipped: boolean }> | null;
  started: number | null;
  current?: string | null;
  index?: number;
  count?: number;
  done: number;
  total: number;
}

interface TodayRow {
  ex: any;
  rec: TodayRecommendation;
  glyph: string;
  sub: any;
  status: any;
  sets: any;
  load: number | null;
  target: string;
}

interface TodayRecommendation {
  status: string;
  label?: string;
  load?: number | null;
}

interface Window {
  TauriferTodayUi: {
    create(host: TodayHost): Readonly<{
      renderToday(): void;
      syncMiniBar(): void;
      paintSessionRest(): void;
      todayPrimaryControl(): HTMLElement | null;
      openTodaySessionInHistory(): void;
      dayAfterTrainedToday(): string | null;
      sessionRestPhase(): { kind: string; left?: number; share?: number; over?: number } | null;
      rxTargetText(exercise: any, recommendation: any): string;
    }>;
  };
}
