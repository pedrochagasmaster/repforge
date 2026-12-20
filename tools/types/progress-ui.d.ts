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

type ProgressUiHost = {
  getLog: () => readonly unknown[];
  getProgramExercises: () => readonly unknown[];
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
  compareLogChronology: (a: ProgressRecordEvent, b: ProgressRecordEvent) => number;
  currentExerciseForLiftKey: (key: string) => { id: string } | null | undefined;
  movementToken: (value: string) => string;
  summaryHead: (title: string, page: string, linkKey: string) => string;
};

interface Window {
  TauriferProgressUi: {
    create(host: ProgressUiHost): {
      mount(): void;
      renderPRTimeline(): void;
      renderOverviewRecords(): void;
    };
  };
  __repforgePrTimeline: (filter: string | undefined) => ProgressRecordEvent[];
}
