type SettingsNotifyConfig = {
  enabled: boolean;
  timer: boolean;
  session: boolean;
  unfinished: boolean;
  missed: boolean;
};

type SettingsRecord = {
  jumpPct: number;
  minJump: number;
  rirHigh: number;
  hardRir: number;
  restSec: number;
  lastExport: string;
  unit: string;
  lang: string;
  rirMode: string;
  voiceInputEnabled?: boolean;
  maxSetPrompts?: boolean;
  slowRepTaps?: boolean;
  warmupSuggestions?: boolean;
  expandRepRange?: boolean;
  restAutoStart?: boolean;
  restChime?: boolean;
  keepAwake?: boolean;
  notify?: SettingsNotifyConfig;
  [key: string]: unknown;
};

type SettingsProfile = {
  sex?: string;
  birthDate?: string;
  heightCm?: number;
  heightUnit?: string;
  weightKg?: number;
  cardioExperience?: string;
  [key: string]: unknown;
};

type SettingsBasicsInput = SettingsProfile & {
  weightUnit?: string;
};

type SettingsLogRow = {
  session?: string;
  date?: string;
  day?: string;
  name?: string;
  performedName?: string;
  exerciseId?: string;
  origin?: string;
  warmupOrdinal?: number;
  set?: number | string;
  load?: number | string;
  reps?: number | string;
  rir?: number | string;
  warmup?: boolean;
  bodyweight?: number | string | null;
  notes?: string;
  exNote?: string;
  created?: string;
  partialReps?: number;
  metricDefinitions?: ReadonlyArray<{ semantic?: string }>;
  [key: string]: unknown;
};

type SettingsLogReading = {
  totalLoad?: number | null;
  totalReps?: number | null;
  loadPerSide?: number | null;
  repsPerSide?: number | null;
  load?: number | null;
  reps?: number | null;
  strengthComparable?: boolean;
  e1rm: number;
  tonnage: number;
};

type SettingsAppState = {
  settings: SettingsRecord;
  profile?: SettingsProfile;
  log: SettingsLogRow[];
  [key: string]: unknown;
};

type SettingsCommitResult = {
  revision?: number;
  localOk: boolean;
  idbOk: boolean;
  cancelled?: boolean;
  outcome?: string;
  [key: string]: unknown;
};

type SettingsDraftEffect = {
  status: string;
  effect?: unknown;
  reason?: string;
};

type SettingsNotifyService = {
  permission: () => string;
  request: () => Promise<string>;
};

type SettingsTelemetryService = {
  isEnabled?: () => boolean;
  setEnabled?: (enabled: boolean) => unknown;
};

type SettingsMotionService = {
  syncNativeControls?: (root: HTMLElement | null) => void;
  reducedMotion?: () => boolean;
  focusQuietly?: (node: Element) => void;
};

type SettingsRestTimerService = {
  setLength: (clock: unknown, seconds: number) => unknown;
};

type SettingsProgramEntryService = {
  normalizeProfile?: (profile: Record<string, unknown>) => { ok: boolean; value: SettingsProfile };
};

type SettingsGuideRegistry = {
  GUIDE_DEFINITIONS?: ReadonlyArray<{ id: string }>;
};

type SettingsDurableState = {
  rebaseStateChange: (base: object, proposal: object, target: SettingsRecord) => SettingsRecord;
  getStorageHealth: () => { degraded?: boolean };
  getPersistHead: () => { settings: SettingsRecord };
};

type SettingsI18n = {
  normalizeLang: (lang: string | null | undefined) => string;
  setLang: (lang: string) => void;
};

type SettingsRowContextMenuOptions = {
  anchor: HTMLElement;
  items: Array<{ label: string; value: string; checked: boolean }>;
};

type SettingsHost = {
  // state readers
  getState: () => SettingsAppState;
  getRestClock: () => unknown;
  getNotify: () => SettingsNotifyService | undefined;
  getTelemetry: () => SettingsTelemetryService | undefined;
  getMotion: () => SettingsMotionService | undefined;
  getRestTimer: () => SettingsRestTimerService;
  // commands
  setStateSettings: (settings: SettingsRecord) => void;
  commitProposedState: (
    proposal: SettingsAppState,
    io?: unknown,
    opts?: { asked?: { settings: SettingsRecord }; effect?: SettingsDraftEffect | null }
  ) => Promise<SettingsCommitResult>;
  reloadDraftAfterEffect: () => Promise<unknown>;
  applyRest: (result: unknown) => void;
  syncWakeLock: () => unknown;
  render: () => void;
  toast: (message: string, opts?: Record<string, unknown>) => void;
  captureEvent: (name: string, props?: Record<string, unknown>) => unknown;
  updateVoiceBtn: () => void;
  setDisclosure: (button: HTMLElement | null, panel: HTMLElement | null, open: boolean) => void;
  download: (text: string, name: string, type?: string) => void;
  shareFile: (text: string, name: string, type: string, title: string) => Promise<string>;
  replayContextualGuide: (id: string) => unknown;
  maybeShowContextualGuides: (ids?: readonly string[]) => unknown;
  openRowContextMenu: (opts: SettingsRowContextMenuOptions) => Promise<string | null | undefined>;
  unlockRestAudio: () => void;
  setTheme: (value: string) => unknown;
  // pure helpers
  $: (selector: string) => HTMLElement | null;
  $$: (selector: string) => HTMLElement[];
  t: (key: string, vars?: Record<string, unknown>) => string;
  esc: (value: unknown) => string;
  fmt: (value: unknown) => string;
  fmtPlain: (value: unknown) => string;
  fmtClock: (seconds: number) => string;
  today: () => string;
  parseDec: (value: unknown) => number;
  cloneSnapshot: <T>(value: T) => T;
  normalizeNotify: (notify?: Partial<SettingsNotifyConfig>) => SettingsNotifyConfig;
  normalizeSettings: (settings: Partial<SettingsRecord>) => SettingsRecord;
  normalizeRestSec: (seconds: unknown) => number;
  normHardRir: (value: unknown) => number;
  readDraftRaw: () => string | null;
  draftRirModeEffect: (expectedRaw: string | null, newMode: string) => SettingsDraftEffect | null;
  draftUnitConversionEffect: (expectedRaw: string | null, oldUnit: string, newUnit: string) => SettingsDraftEffect | null;
  readRevision: (state: SettingsAppState) => number;
  isPt: () => boolean;
  toDisplay: (kg: number) => number;
  toDisplayUnit: (kg: number, unit: string) => number;
  fromDisplayUnit: (value: number | string, unit: string) => number;
  unitLabel: () => string;
  entryCardioSub: (value: string) => string;
  currentTheme: () => string;
  effortStage: () => "a" | "c";
  stageSettings: (stage: "a" | "c") => { rirMode: string };
  stageForPick: (value: string | undefined) => "a" | "c";
  installPolicyDecision: (source?: string) => { eligible: boolean };
  installMode: () => string;
  readLogRow: (row: SettingsLogRow) => SettingsLogReading;
  exerciseLabel: (row: SettingsLogRow) => string;
  isWork: (row: SettingsLogRow) => boolean;
  e1rm: (load: number, reps: number) => number;
  rowMuscles: (row: SettingsLogRow) => { primary: string; secondary: string };
  isMeasuredHardRir: (row: SettingsLogRow, hardRir?: number) => boolean;
  partialCount: (row: SettingsLogRow) => number;
  exportableState: (state: SettingsAppState) => unknown;
  // constants & services
  KEY: string;
  DEFAULTS: { minJump: number };
  DRAFT_EFFECT_INVALID: string;
  STAGE_PICK: Record<"a" | "c", string>;
  STAGE_LABEL: Record<"a" | "c", string>;
  PER_SIDE_LOAD_SEMANTICS: ReadonlySet<string>;
  I18N: SettingsI18n | undefined;
  GuideRegistry: SettingsGuideRegistry | undefined;
  ProgramEntry: SettingsProgramEntryService | null | undefined;
  DurableState: SettingsDurableState;
  storageIO: unknown;
};

type SettingsUiApi = {
  notifyPermission: () => string;
  notifyEffective: () => boolean;
  isNotifyPending: () => boolean;
  paintNotifyControls: () => void;
  reconcileNotifyPermission: () => void;
  setNotificationsEnabled: (wanted: boolean) => Promise<unknown>;
  renderGuideReplayList: () => void;
  paintStorageNote: (backupLine: string) => void;
  applyBasicsToProposal: (proposal: SettingsAppState, basics: SettingsBasicsInput | null | undefined) => void;
  interpretedProfile: (profile: unknown) => SettingsProfile;
  renderProfileSettings: () => void;
  clearProfile: () => Promise<void>;
  renderSettings: () => void;
  reportSettingsChanged: (before: SettingsRecord | null | undefined, after: SettingsRecord | null | undefined) => void;
  commitSettings: (silent?: boolean) => Promise<SettingsCommitResult>;
  bumpEditRevision: () => number;
  commitChangedSettings: () => Promise<SettingsCommitResult>;
  table: (
    rows: Array<Record<string, unknown>>,
    cellHtml?: (row: Record<string, unknown>, key: string, index: number) => string
  ) => string;
  csvCell: (value: unknown) => string;
  exportCsv: () => void;
  exportJson: () => Promise<SettingsCommitResult>;
  pendingBackupExport: () => Promise<unknown>;
  bindEvents: () => void;
};
