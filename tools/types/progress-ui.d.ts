type ProgressDetailRecommendation = { status: string; load?: number | null };
type ProgressDetailExercise = { id: string; day: string; primary?: string; hasRepTarget?: boolean; sets: number; min: number; max: number };
type ProgressDetailTile = { label: string; val: string | number };
type ProgressExerciseDetail = {
  tmpl: ProgressDetailExercise | null;
  name: string;
  artHtml: string;
  profileHtml: () => string;
  recHtml: string;
  tiles: readonly ProgressDetailTile[];
  trendCount: number;
  loadPr: ProgressRecordEvent | undefined;
  e1Pr: ProgressRecordEvent | undefined;
  historyHtml: string;
  sessionCount: number;
};

type ProgressExerciseSet = { load: number; reps: number; rir: number; partialReps?: number };
type ProgressExerciseSession = { date?: string; rows: readonly ProgressExerciseSet[]; note: string };

type ProgressRecordEvent = {
  liftKey: string;
  exerciseName: string;
  date: string;
  session?: string | number;
  load: number;
  reps: number;
  kind: string;
  deltaLoad?: number;
  deltaReps?: number;
  deltaE1rm?: number;
  partialReps?: number;
};

type ProgressOverviewSession = {
  liftKey: string;
  date: string;
  session?: string | number;
};

type ProgressStrengthSession = ProgressOverviewSession & {
  top: number;
  topReps: number;
  rir: number;
  e1rm: number;
  partialReps?: number;
};
type ProgressStrengthSeries = ProgressOverviewSeries & {
  presentation: string;
  outcome?: string | null;
  reason?: string | null;
  perSideLoad?: boolean;
  perSideReps?: boolean;
};
type ProgressStrengthProjection = {
  keys: ReadonlySet<string>;
  sessions: readonly ProgressStrengthSession[];
  series: ReadonlyMap<string, ProgressStrengthSeries>;
  dashboard: readonly { key: string; exercise: string }[];
};
type ProgressStrengthOutcome = { html: string; soft: boolean; status: string; single?: boolean };
type ProgressTableRow = Record<string, unknown>;

type ProgressHeroPoint = { value: number };
type ProgressOverviewSeries = {
  evidenceCount: number;
  points: ProgressHeroPoint[];
  latest?: ProgressHeroPoint | null;
};
type ProgressAttentionExercise = { id: string; name: string };
type ProgressAttentionRecommendation = {
  status: string;
  reason?: string;
  stalled?: boolean;
  load?: number | null;
  label?: string;
  text?: string;
};
type ProgressAttentionGroup = {
  key: string;
  lead: string;
  items: { ex: ProgressAttentionExercise; item: { destinationId: string } }[];
};
type ProgressSessionCounts = { plannedSessions: number; completedSessions: number };

type ProgressVolumeRow = {
  session?: string | number;
  date?: string;
  created?: string | number;
  name?: string;
  performedName?: string;
  performedLibraryId?: string;
};
type ProgressVolumeDetailGroup = Pick<ProgressVolumeRow, "session" | "date" | "created"> & {
  name: string;
  sets?: number;
};
type ProgressVolumeEvidence = {
  period: { start: string | null; end: string | null };
  periodStatus: string;
  completedRows?: readonly ProgressVolumeRow[];
};
type ProgressVolumeMap = ReadonlyMap<string, { d: number; p: number }>;

type ProgressReviewVerdict = "improved" | "maintained" | "declined";
type ProgressReviewOutcome = { exerciseId: string; outcome: ProgressReviewVerdict };
type ProgressReviewWeek = {
  programExisted: boolean;
  completedSessions: number;
  plannedSessions: number | null;
  missedDays: string[];
  pain: { kind: string; swapped?: boolean; name: string }[];
  skips: { reason?: string; name: string }[];
  trimUsed: boolean;
  outcomes: ProgressReviewOutcome[];
  stalled: string[];
  fatigue: string[];
};

type ProgressChartPoint = {
  date: string;
  top: number;
  reps: number;
  e1rm: number;
  partialReps?: number;
  perSideLoad: boolean;
  perSideReps: boolean;
  sessionKey: string;
  block: boolean;
};
type ProgressChartModel = {
  pts: readonly ProgressChartPoint[];
  vals: readonly number[];
  sel: number;
  metric: string;
  scope: string;
  value: (point: ProgressChartPoint) => number;
};
type ProgressChartGeometry = { lo: number; hi: number; step: number; x: (i: number) => number; y: (v: number) => number };
type ProgressChartItem = { i: number | null; key: string; x: number; y: number; tick: boolean; old: boolean; sel: boolean; alpha: number };

type ProgressUiHost = {
  exerciseMedia: (entry: unknown) => string | null;
  exerciseMediaBg: (entry: unknown) => string | null;
  exerciseAnimation: (entry: unknown) => string | null;
  exerciseFigure: (entry: unknown, options: { cls: string; alt: string }) => string;
  exerciseShownNote: (entry: unknown) => string;
  standingLine: (rec: ProgressDetailRecommendation, set: number, cls: string) => string;
  muscleListLabel: (muscles: string) => string;
  programPrescriptionSummary: (exercise: ProgressDetailExercise) => string;
  getRirHigh: () => number;
  EVIDENCE_OUTCOME_KEYS: Readonly<Record<ProgressReviewVerdict, string>>;
  weekFactName: (key: string) => string;
  weekSessionSentence: (facts: ProgressReviewWeek) => string;
  dayLabel: (day: string) => string;
  weekReviewFacts: (date: string) => ProgressReviewWeek;
  hasProgramContent: () => boolean;
  hasWorkLog: () => boolean;
  getProgram: () => unknown;
  getProgramStarted: () => string;
  getLifecycle: () => { current: number | null; total: number; isComplete: boolean; isFinalWeek: boolean };
  progressEvidenceMeta: () => unknown;
  readLogRows: () => readonly unknown[];
  today: () => string;
  shiftDate: (date: string, days: number) => string;
  weekStart: (date: string) => string;
  progressModel: {
    buildVolumeEvidence(scope: "block-to-date", program: unknown, meta: unknown, log: readonly unknown[], now: string): ProgressSessionCounts & {
      period?: { plannedSessions: number };
    };
    buildWeekStatus(program: unknown, meta: unknown, log: readonly unknown[], now: string): ProgressSessionCounts;
  };
  isWork: (row: ProgressExerciseSet) => boolean;
  bestSetTie: (a: ProgressExerciseSet, b: ProgressExerciseSet) => number;
  compareExerciseSession: (exercise: unknown, rows: readonly ProgressExerciseSet[]) => { status: string; label: string };
  getLog: () => readonly unknown[];
  getProgramExercises: () => readonly { id: string; name: string }[];
  detectPRs: (log: readonly unknown[]) => ProgressRecordEvent[];
  openExerciseView: (key: string | undefined, from: "stats") => void;
  $: (selector: string) => HTMLElement | null;
  $$: (selector: string) => HTMLElement[];
  t: (key: string, vars?: Record<string, unknown>) => string;
  esc: (value: unknown) => string;
  fmt: (value: number) => string;
  fmtLoad: (kg: number) => string;
  unitLabel: () => string;
  toDisplay: (kg: number) => number;
  e1rm: (load: number, reps: number) => number;
  longDate: (date: string) => string;
  liftDisplayName: (name: string, key: string) => string;
  performedRepsHtml: (reps: number, partial: number) => string;
  partialCount: (event: { partialReps?: number }) => number;
  exerciseLiftKey: (exercise: unknown) => string | undefined;
  compareLogChronology: (a: Partial<ProgressOverviewSession>, b: Partial<ProgressOverviewSession>) => number;
  currentExerciseForLiftKey: (key: string) => ProgressAttentionExercise | null | undefined;
  attentionGroups: () => ProgressAttentionGroup[];
  recommendation: (exercise: ProgressAttentionExercise) => ProgressAttentionRecommendation;
  sameLoad: (a: number, b: number) => boolean;
  exerciseDisplayName: (exercise: ProgressAttentionExercise | ProgressVolumeRow) => string;
  strengthKindText: (series: ProgressOverviewSeries) => string;
  movementToken: (value: string) => string;
  strengthProjection: (scope: "current-block") => {
    sessions: ProgressOverviewSession[];
    series: Map<string, ProgressOverviewSeries>;
    dashboard: { key: string; exercise: string }[];
  };
  liftRowBody: (name: string, series: ProgressOverviewSeries, latest: ProgressOverviewSession | undefined,
    options?: { change: boolean; outcome: ProgressStrengthOutcome }) => string;
  strengthOutcomeWord: (key: string, series: ProgressStrengthSeries,
    latest: ProgressStrengthSession | undefined) => ProgressStrengthOutcome;
  overviewVolumeProjection: () => { muscle: string; planned: number; completed7: number; pct: number }[];
  muscleLabel: (muscle: string) => string;
  locTag: () => string;
  volEff: (map: ProgressVolumeMap, muscle: string) => number;
  rowMuscles: (row: ProgressVolumeRow) => { primary: unknown; secondary: unknown };
  muscles: (value: unknown) => string[];
  liftKey: (row: ProgressVolumeRow) => string;
  mergeLogChronology: (target: ProgressVolumeDetailGroup, row: ProgressVolumeRow) => void;
  shortDate: (date: string | undefined) => string;
  table: (rows: ProgressTableRow[], cellHtml?: (row: ProgressTableRow, key: string, index: number) => string) => string;
  summaryHead: (title: string, page?: string, linkKey?: string) => string;
};

interface Window {
  TauriferProgressUi: {
    create(host: ProgressUiHost): {
      mount(): void;
      CHART_W: number;
      chartItems(model: ProgressChartModel, geo: ProgressChartGeometry): ProgressChartItem[];
      chartSeriesSvg(items: readonly ProgressChartItem[], metric: string, options?: { reveal?: number | null }): string;
      chartSvg(model: ProgressChartModel, options?: { reveal?: number | null }): {
        svg: string; xs: number[]; geo: ProgressChartGeometry; items: ProgressChartItem[];
      };
      chartReadout(model: ProgressChartModel): string;
      chartDetailHtml(name: string, model: ProgressChartModel, plot?: { svg: string; xs: readonly number[] }): string;
      exerciseArtworkHtml(entry: unknown, name: string): string;
      exerciseRecommendationHtml(rec: ProgressDetailRecommendation, words: { head: string; body?: string }, tmpl: Pick<ProgressDetailExercise, "id">, name: string): string;
      exerciseStatTiles(sessionCount: number, topLoad: number, bestE: number, prCount: number): ProgressDetailTile[];
      exerciseDetailHtml(detail: ProgressExerciseDetail): string;
      exerciseSessionRowsHtml(sessions: readonly ProgressExerciseSession[], exRef: unknown): string;
      weekReviewHtml(date: string, period: "last" | "current"): string;
      reviewOutcomesHtml(outcomes: readonly ProgressReviewOutcome[], uncompared: number, nameOf: (key: string) => string): string;
      cappedListHtml(items: string[], cap: number, cls: string): string;
      bindCappedLists(root: HTMLElement): void;
      renderPRTimeline(): void;
      renderProgressHero(): void;
      renderAttention(): void;
      renderOverviewRecords(): void;
      renderOverviewStrength(): void;
      renderOverviewVolume(): void;
      renderStrengthRows(element: HTMLElement, projection: ProgressStrengthProjection): void;
      renderVolumePeriod(element: HTMLElement | null, evidence: ProgressVolumeEvidence): void;
      renderVolumeRows(element: HTMLElement, scope: string | undefined, evidence: ProgressVolumeEvidence,
        planned: ProgressVolumeMap, completed: ProgressVolumeMap): boolean;
    };
  };
  __repforgePrTimeline: (filter: string | undefined) => ProgressRecordEvent[];
}
