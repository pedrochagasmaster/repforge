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

type ProgressOverviewSeries = { evidenceCount: number };

type ProgressUiHost = {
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
      renderOverviewRecords(): void;
      renderOverviewStrength(): void;
      renderOverviewVolume(): void;
    };
  };
  __repforgePrTimeline: (filter: string | undefined) => ProgressRecordEvent[];
}
