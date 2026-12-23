interface SessionSummarySet {
  load: number;
  reps: number;
  partialReps?: number;
}

interface SessionSummaryRecord extends SessionSummarySet {
  kind: string;
  delta: number;
  name: string;
  liftKey: string;
}

interface SessionSummaryLift {
  liftKey: string;
  exerciseId?: string | null;
  name: string;
  session?: string | null;
  sets: SessionSummarySet[];
  state: { kind: string; outcome?: string; reason?: string | null };
  pr?: SessionSummaryRecord | null;
  next?: { glyph: string; line: string } | null;
}

interface SessionSummaryProfile {
  scope: readonly unknown[];
  fill: number;
  units: number;
}

interface SessionSummaryProfileLift {
  active: boolean;
  key: string;
  name: string;
  stage: string;
  checks: { guess: number; reps: number }[];
}

interface SessionSummaryRecap {
  session: string;
  showBaseline: boolean;
}

interface SessionSummaryPresentation extends SessionSummaryRecap {
  date: string;
  day: string;
  meso: { current: number | null };
  minutes: number | null;
  tiles: string[];
  strength: { delta: number; name: string; liftKey: string } | null;
  prs: SessionSummaryRecord[];
  liftGroups: SessionSummaryLift[];
  sets: number;
  reps: number;
  volume: number;
  week: { planned: number; done: number };
  next: { day: string; exercises: number } | null;
  finding?: { id: string; text: string } | null;
  findingNeed?: string;
  animateProfile?: boolean;
  profileChange?: {
    before: SessionSummaryProfile;
    after: SessionSummaryProfile;
    log: unknown[];
    changes: { lift: SessionSummaryProfileLift; stages: { stage: string }[]; dates: number }[];
    stages: number;
    dates: number;
  };
}

interface SessionSummaryHost {
  $(selector: string): HTMLElement | null;
  t(key: string | undefined, values?: object): string;
  tp(count: number, word: string): string;
  esc(value: unknown): string;
  fmt(value: number): string;
  fmtLoad(value: number): string;
  unitLabel(): string;
  liftDisplayName(name: string, key: string): string;
  verdictMarkHtml(glyph: string): string;
  rxSetsLine(sets: SessionSummarySet[], withUnit: boolean, options: { markup: boolean }): string;
  toDisplay(value: number): number;
  formatLongDate(date: string): string;
  kfmt(value: number): string;
  outcomeKey(outcome: string | undefined): string | undefined;
  tOne(key: string, count: number): string;
  dayLabel(day: string): string;
  profileReadingHtml(profile: SessionSummaryProfile, log: unknown[]): string;
  profileLiftName(lift: SessionSummaryProfileLift): string;
  profileStageName(stage: string): string;
  performedRepsHtml(reps: number, partials: number): string;
  partialCount(row: SessionSummarySet): number;
  backupCueDue(): boolean;
  fillSavedProfile(arc: Element | null, from: number, to: number): { cancel(): void } | null | undefined;
  motionReduced(): boolean | undefined;
  findingsSeen(): unknown;
  summaryCardsHtml(summary: SessionSummaryPresentation): string;
  openSummaryProfile(summary: SessionSummaryPresentation): Promise<void>;
  openProfilePage(options: { key: string | undefined }): void;
  paintSummaryCards(summary: SessionSummaryPresentation): void;
  closeSessionSummary(options?: { nav: string }): void;
  openShareSheet(opener: HTMLElement): void;
  startReadingHistory(session: string): void;
  exportJson(): Promise<{ localOk?: boolean; idbOk?: boolean } | null | undefined>;
  lastBackupDate(): string;
  dismissBackupCue(): void;
  // The finish model (Plan 088 W22).
  readonly state: any;
  readonly EVIDENCE_OUTCOME_KEYS: Record<string, string>;
  sessionPRs(rows: any[], previous: any[]): any[];
  sameLoad(a: number, b: number): boolean;
  savedPartialWin(a: any, b: any, options: { sameSession: boolean }): boolean;
  performedWorkingRows(rows: any[]): any[];
  liftKey(row: any): string;
  displayName(row: any): string;
  isHardWorkingRow(row: any, hardRir: number): boolean;
  normHardRir(value: unknown): number;
  muscles(value: unknown): string[];
  rowMuscles(row: any): { primary?: unknown; secondary?: unknown };
  addVol(totals: Map<string, { d: number; p: number }>, muscle: string, direct: number, partial: number): void;
  strengthEvidenceRecords(scope: string): any[];
  currentExerciseForLiftKey(key: string): any;
  recommendation(exercise: any): any;
  compareLogChronology(a: any, b: any): number;
  rxVerdict(recommendation: any): string;
  mesocycleWeek(): { current: any; total?: number; isComplete?: boolean };
  weeklySnapshot(date: string): { completedDays: number; plannedDays: number };
  readLogRows(rows: any[]): any[];
  days(): string[];
  exercises(day?: string): any[];
  sum(values: number[]): number;
  isWork(row: any): boolean;
  movedTonnage(rows: any[]): number;
  today(): string;
  historySessionOutcome(rows: any[]): { status?: string } | null | undefined;
  setsTargetLine(exercise: any, recommendation: any): string;
  findingReadings(): unknown;
  findingText(finding: any): string;
  findingNeedText(next: any): string;
  savedProfile(log: any[], asOf: string): any;
}

interface Window {
  __repforgeSummaryFault?: string;
  TauriferSessionSummaryUi: {
    create(host: SessionSummaryHost): Readonly<{
      summaryGroupHtml(lift: SessionSummaryLift, summary: SessionSummaryRecap, options?: { compact?: boolean }): string;
      renderSessionSummary(summary: SessionSummaryPresentation): void;
      summaryUnseenFinding(summary: SessionSummaryPresentation): { id: string; text: string } | null;
      stopSummaryRamp(): void;
      rampSessionStats(root: Element | null): void;
      stopSummaryProfileFill(): void;
      playSummaryProfileFill(summary: SessionSummaryPresentation): void;
      buildSessionSummary(input: { rows: any[]; prevLog: any[]; session: string; date: string; day: string; startedAt?: number | null }): any;
      sessionOutcomeGroups(rows: any[], prs?: any[]): { evidence: any[]; showBaseline: boolean; liftGroups: any[] };
      summaryLeadCard(prs: any[], liftGroups: any[], leadIndex?: number): any;
      historyShareSummary(sessionId: unknown, options?: { week?: number | null }): any;
      summaryReadbackSets(rows: any[]): { sets: any[]; bestSet?: any };
    }>;
  };
}
