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

type ProgressHeroPoint = { value: number };
type ProgressOverviewSeries = { evidenceCount: number; points: ProgressHeroPoint[] };
type ProgressSessionCounts = { plannedSessions: number; completedSessions: number };

type ProgressUiHost = {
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
  longDate: (date: string) => string;
  liftDisplayName: (name: string, key: string) => string;
  performedRepsHtml: (reps: number, partial: number) => string;
  partialCount: (event: ProgressRecordEvent) => number;
  exerciseLiftKey: (exercise: unknown) => string | undefined;
  compareLogChronology: (a: Partial<ProgressOverviewSession>, b: Partial<ProgressOverviewSession>) => number;
  currentExerciseForLiftKey: (key: string) => { id: string } | null | undefined;
  movementToken: (value: string) => string;
  strengthProjection: (scope: "current-block") => {
    sessions: ProgressOverviewSession[];
    series: Map<string, ProgressOverviewSeries>;
    dashboard: { key: string; exercise: string }[];
  };
  liftRowBody: (name: string, series: ProgressOverviewSeries, latest: ProgressOverviewSession | undefined) => string;
  overviewVolumeProjection: () => { muscle: string; planned: number; completed7: number; pct: number }[];
  muscleLabel: (muscle: string) => string;
  summaryHead: (title: string, page: string, linkKey: string) => string;
};

interface Window {
  TauriferProgressUi: {
    create(host: ProgressUiHost): {
      mount(): void;
      renderPRTimeline(): void;
      renderProgressHero(): void;
      renderOverviewRecords(): void;
      renderOverviewStrength(): void;
      renderOverviewVolume(): void;
    };
  };
  __repforgePrTimeline: (filter: string | undefined) => ProgressRecordEvent[];
}
