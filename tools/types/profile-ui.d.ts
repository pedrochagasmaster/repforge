/** Contracts for profile-ui.js (Plan 088 W19). */

type ProfileRecord = Record<string, any>;

interface ProfileCalibration {
  n: number;
  state?: string;
  version?: string;
  delta?: number;
}

interface ProfileStanding {
  word?: string;
  unavailable?: boolean;
  reasons: string[];
  evidence?: { sets: number; sessions: number; checks: number; gapDays?: number; pairs?: number } | null;
}

interface ProfileLoadingContext {
  loadingConvention?: string;
  equipmentId?: string | null;
  bodyweightKg?: number | null;
  bodyweightContributionEnabled?: boolean;
  availableLoadsKg?: number[] | null;
}

interface ProfileSlot {
  id: string;
  exerciseId: string;
  loadingModel?: { bodyweightCoefficient?: number | null };
  metricDefinitions?: { semantic: string }[];
}

interface ProfilePrescription {
  slotId: string;
  exerciseId: string;
  metricIds: string[];
  setIndex: number;
  rir: number;
  status?: string;
}

interface ProfileEngineResult {
  status?: string;
  targets?: Record<string, any>;
  standing?: ProfileStanding;
  historyAnchor?: { source?: string };
}

type ProfileRecommendation = ProfileRecord;

interface ProfilePerformedSet {
  setIndex: number;
  rir: number | null;
}

interface ProfileReplaySession {
  sessionId: string;
  date: string;
  created?: string;
  engine: ProfilePerformedSet[];
  sets: ProfileRecord[];
}

interface ProfileHitSession {
  date: string;
  sets: ProfileRecord[];
  engine: { sessionId: string; completed: boolean; date: string; sets: ProfilePerformedSet[] };
}

/** A Map the bodies fill before they read it, so `get` answers without an undefined case. */
interface ProfileMap<K, V> {
  has(key: K): boolean;
  set(key: K, value: V): unknown;
  get(key: K): V;
  values(): IterableIterator<V>;
}

interface ProfilePanel extends HTMLElement {
  querySelectorAll(selectors: string): NodeListOf<HTMLElement>;
  querySelector(selectors: string): HTMLElement | null;
}

interface ProfileDefinition {
  cycles: number;
  days: { slots?: ProfileSlot[] }[];
}

interface ProfileReplayPlan {
  prescriptions: ProfilePrescription[];
  repSemantic: string;
  loadSemantic: string;
  slotId: string;
  metricDefinitions?: { semantic?: string }[];
  context: { bySlotId: Record<string, ProfileLoadingContext> };
}

interface ProfileCounts {
  agree: number;
  total: number;
}

interface ProfileGauge {
  counts?: { checks: number; pairs: ProfileCounts; hits: ProfileCounts; weeks: ProfileCounts; taps: ProfileCounts };
  recent?: { date: string; name: string; guess: number; did: number | null }[];
}

interface ProfileReadingRequest {
  recommendation: boolean;
  weeks: boolean;
  calibration: boolean;
  keys?: string[];
}

interface ProfileReading {
  key: string;
  name: string;
  records: ProfileRecord[];
  [field: string]: unknown;
}

type ProfileReadings = (log: ProfileRecord[], asOf: string, request?: ProfileReadingRequest) => ProfileReading[];

interface ProfileFinding {
  id: string;
  date?: string;
  key?: string;
  lift?: string;
  [field: string]: any;
}

interface ProfileNeedLift {
  key: string;
  name: string;
  standing?: ProfileStanding;
}

interface ProfileNextFinding {
  id: string;
  need: { lift: string; key: string; reason?: string; d?: number; m: number; k?: number; lifts: ProfileNeedLift[]; [field: string]: unknown };
}

interface ProfileFindings {
  released: ProfileFinding[];
  next?: ProfileNextFinding | null;
}

interface ProfileCheck {
  date: string;
  guess: number;
  reps: number;
}

interface ProfileLift {
  key: string;
  name: string;
  active: boolean;
  stage: string;
  units: number;
  depthDates: string[];
  depthSteps: number;
  transitions: { date: string }[];
  checks: ProfileCheck[];
  current: { available: boolean; standing?: ProfileStanding; calibration: ProfileCalibration };
  anchor?: { opening?: number | null; load: number } | null;
}

interface SavedProfile {
  lifts: ProfileLift[];
  scope: string[];
  fill: number;
  units: number;
}

interface ProfileScopeRecord {
  v: number;
  scope: string[];
  acknowledged: boolean;
}

interface ProfileScopeChange {
  before: string[];
  now: string[];
  added: string[];
  removed: string[];
}

interface ProfilePage {
  key: any;
  kind?: string;
}

interface ProfileEffortEligibility {
  eligible: boolean;
}

interface ProfileUiHost {
  $: (selector: string) => any;
  $$: (selector: string) => HTMLElement[];
  t: (key: string, values?: object) => string;
  tp: (count: number, word: string) => string;
  tOne: (key: string, count: number) => string;
  esc: (value: unknown) => string;
  fmt: (value: number) => string;
  fmtLoad: (kg: number) => string;
  unitLabel(): string;
  shortDate(date: string | undefined): string;
  today(): string;
  days(): string[];
  effortStage(): string;
  STAGE_LABEL: Record<string, string>;
  I18N: { getLang(): string };
  capE1rm(load: number, reps: number, rir: number): number;
  readLogRow(row: ProfileRecord): ProfileRecord;
  readLogRows(): ProfileRecord[];
  compareLogChronology(a: unknown, b: unknown): number;
  exerciseDisplayName(exercise: ProfileRecord): string;
  localizedMovementName(name: string | undefined, key: string): string;
  hasProgramContent(): boolean;
  isPlainStateObject(value: unknown): boolean;
  rawExercise(libraryId: string): unknown;
  rawCatalogObject(id: string): unknown;
  mesocycleLifecycle(meta: unknown): { current: number | null };
  canonicalPrescriptionSlot(exercise: ProfileRecord): { slot: ProfileSlot } | null | undefined;
  slotLoadingProjection(slot: ProfileSlot): ProfileLoadingContext;
  slotLoadingContext(slot: ProfileSlot): ProfileLoadingContext;
  materialBodyweightCoefficient(coefficient: number | null | undefined, convention: string | undefined): number;
  availableLoadsKg(exerciseId: string): number[] | null;
  enginePerformedRow(row: ProfileRecord, exerciseId: string, metricIds: string[]): ProfilePerformedSet | null;
  progressionHistoryFor(exerciseId: string, metricIds: string[], context: ProfileLoadingContext,
    definitions: unknown, log: ProfileRecord[]): unknown[];
  calibrationResetAt(key: string): string | null | undefined;
  calibrationResetExcludes(resetAt: string | null | undefined, date: string, created: string | undefined): boolean;
  liftCalibration(history: unknown[], context: ProfileLoadingContext, definitions: unknown, current: unknown[],
    asOf?: any): ProfileCalibration;
  recommendation(exercise: ProfileRecord, options?: { savedHistoryOnly: boolean }): ProfileRecommendation;
  targetStanding(recommendation: ProfileRecommendation): ProfileStanding | null | undefined;
  standingWord(standing: ProfileStanding | undefined): string;
  compareProjectedSessionOutcome(current: ProfileRecord[] | undefined, previous: ProfileRecord[]): { status: string };
  sessionPRs(session: ProfileRecord[], past: ProfileRecord[]): ProfileRecord[];
  maxSetRowKey(row: ProfileRecord): string;
  interpretedProfile(profile: unknown): { weightKg?: number | null };
  loadUiPrefs(): { profileScope?: ProfileScopeRecord };
  GuideRegistry: { migrateLegacyTourDone?(prefs: object): object | null | undefined } | undefined;
  EffortCalibration: {
    ESTIMATOR: { minChecks: number; calibratedSpread: number; bias: number; maxAgeDays: number };
    dayNumber(date: unknown): number;
    eligibility(input: { lookup: (id: string) => unknown; [field: string]: unknown }): ProfileEffortEligibility;
    result(guess: number, did: number | null): { error: number };
  };
  CalibrationGauge: {
    rowQuality(row: object): number;
    compute(input: { capacity: (load: number, reps: number, rir: number) => number; [field: string]: unknown }): ProfileGauge;
    hitsFrom(sessions: Record<string, ProfileHitSession[]>,
      suggest: (prior: ProfileHitSession[], session: ProfileHitSession, key: string) => unknown[]): unknown[];
    weeksFrom(observations: unknown[], capacity: (load: number, reps: number, rir: number) => number): unknown[];
    countable(observation: object): unknown;
  };
  readonly state: {
    log: ProfileRecord[];
    program: ProfileRecord[];
    programMeta?: any;
    settings: ProfileRecord;
    profile?: unknown;
    calibrationPreferences?: ProfileRecord;
  };
  readonly sessionSummaryProfileReturn: unknown;
  focusRoute(target: Element | null): void;
  routePushBegin(direction: "in" | "out", surfaces: any): (() => void) | null | undefined;
  syncRouteHistory(): void;
  render(): void;
  openSheet(sheet: Element | null, options: object): void;
  closeModal(sheet: Element | null): unknown;
  openProfileTab(): void;
  confirmInAppDialog(options: object): Promise<boolean>;
  saveCalibrationReset(movementId: string): Promise<{ localOk?: boolean; idbOk?: boolean }>;
  toast(message: string): void;
  returnFromSummaryProfile(): void;
  updateUiPrefs(update: (prefs: object) => object): unknown;
}

interface Window {
  TauriferProfileUi: {
    /** `app.js` reads the projections untyped, as it did when they were its own functions. */
    create(host: Omit<ProfileUiHost, "state"> & { readonly state: DurableSnapshot }): {
      savedProfile(log?: any[], asOf?: string): any;
      findingNeedText(next: any): string;
      findingText(finding: any): string;
      findingReadings(): (log: any[], asOf: string, request?: ProfileReadingRequest) => any[];
      profileFindings(): any;
      validProfileScope(record: unknown): boolean;
      observeProfileScope(profile: any): any;
      renderTodayProfile(): void;
      openTodayEstimateInfo(): void;
      renderProfilePage(): void;
      renderOverviewProfile(): void;
      openProfilePage(page: { key: string | undefined; kind?: string }): void;
      profileReadingHtml(profile: any, log?: any[]): string;
      profileLiftName(lift: any): string;
      profileStageName(stage: string): string;
      profileRingHtml(fill: number, large?: boolean): string;
      profileNextLine(profile: any, change: any): string;
      profileLiftHtml(exercise: any, recommendation?: any): string;
      todayEstimateNotice(): any;
      hasProfilePage(): boolean;
      clearProfilePage(): void;
    };
  };
}

/** The projection module, read at call time; its contract is not typed yet. */
declare const RepForgeProgressModel: any;
