type DevicePrefsStamp = [number, string];

type DeviceUiPrefs = {
  theme?: string;
  hasAppSurface?: boolean;
  entryLandingSeen?: boolean;
  weekCardSeen?: string;
  fatigueDismissedOn?: string;
  backupCueDismissedAt?: string;
  findingsSeen?: string[];
  collapsedProgramDays?: string[];
  guideState?: Record<string, unknown>;
  stageTip?: Record<string, unknown>;
  profileScope?: unknown;
  installLastOfferedMilestone?: number | null;
  installLastOfferedAt?: number | null;
  installDismissedMilestone?: number | null;
  installDismissedAt?: number | null;
  __repforgePrefWrites?: Record<string, DevicePrefsStamp>;
  [key: string]: unknown;
};

type DevicePrefsChange = {
  path: [string] | [string, string];
  kind: "member" | "set" | "remove";
  value: unknown;
};

type DevicePrefsStampedChange = DevicePrefsChange & {
  stamp: DevicePrefsStamp;
};

type DevicePrefsTheme = "system" | "light" | "dark";
type DevicePrefsResolvedTheme = "light" | "dark";
type DevicePrefsInstallMode = "none" | "native" | "ios" | "safari";

type DevicePrefsBeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void> | void;
  userChoice: Promise<{ outcome?: string } | null | undefined>;
};

type DevicePrefsEventLike = {
  currentTarget?: { id?: string } | null;
  target?: { closest?: (selector: string) => { id?: string } | null } | null;
};

type DevicePrefsInstallSource = string | Event | DevicePrefsEventLike | null | undefined;

type DevicePrefsInstallDecision = {
  state: string;
  eligible: boolean;
  milestone: number | null;
  reason: string;
  [key: string]: unknown;
};

type DevicePrefsLogRow = {
  session?: string;
  warmup?: boolean;
  [key: string]: unknown;
};

type DevicePrefsAppState = {
  log?: DevicePrefsLogRow[];
  [key: string]: unknown;
};

type DevicePrefsOutboundMarker = {
  phase?: string;
  outcomeCode?: string;
  recoverySnapshot?: {
    mutatedAfterCreation?: boolean;
  };
  [key: string]: unknown;
};

type DevicePrefsModalOptions = {
  scrim?: HTMLElement | null;
  initialFocus?: Element | (() => Element | null | undefined) | null;
  onEscape?: () => unknown;
};

type DevicePrefsInstallPolicyService = {
  evaluateInstallPolicy?: (input: {
    platform: string;
    isIOSSafari: boolean;
    hasInstallCapability: boolean;
    standalone: boolean;
    hasMeaningfulData: boolean;
    savedWorkoutsCount: number;
    uiPrefs: DeviceUiPrefs;
    nowMs: number;
    source: string;
    transferAvailable: boolean;
  }) => DevicePrefsInstallDecision;
  recordInstallOffer?: (
    prefs: DeviceUiPrefs,
    opts: { milestone: number; nowMs: number }
  ) => DeviceUiPrefs;
  recordInstallDismissal?: (
    prefs: DeviceUiPrefs,
    opts: { milestone: number; nowMs: number }
  ) => DeviceUiPrefs;
};

type DevicePrefsGuideRegistry = {
  migrateLegacyTourDone?: (prefs: DeviceUiPrefs) => DeviceUiPrefs;
};

type DevicePrefsHost = {
  // state readers
  getState: () => DevicePrefsAppState | undefined;
  isFirstRunActive: () => boolean;
  // storage boundary (keeps localStorage ownership in app.js)
  readUiPrefsRaw: () => string | null;
  writeUiPrefsRaw: (raw: string) => void;
  withStorageLock: <T>(io: unknown, op: () => T | Promise<T>) => Promise<T>;
  storageIO: unknown;
  // commands
  renderLandingDevice: () => unknown;
  redrawChart: () => unknown;
  renderSettings: () => unknown;
  openIosInstallSheet: (stateName?: string) => unknown;
  maybeShowContextualGuides: (ids?: readonly string[]) => unknown;
  setFirstRunOffer: (offer: boolean) => unknown;
  installTransferConfirmDivergence: () => unknown;
  openModal: (el: HTMLElement | null, opts?: DevicePrefsModalOptions) => boolean;
  closeModal: (el: HTMLElement | null) => Promise<boolean>;
  toast: (message: string, opts?: Record<string, unknown>) => unknown;
  captureEvent: (name: string, props?: Record<string, unknown>) => unknown;
  // pure helpers
  $: (selector: string) => HTMLElement | null;
  t: (key: string, vars?: Record<string, unknown>) => string;
  esc: (value: unknown) => string;
  isWork: (row: DevicePrefsLogRow) => boolean;
  installTransferMutationFrozen: () => boolean;
  installTransferStateMeaningful: (snapshot: DevicePrefsAppState | undefined) => boolean;
  installTransferOutboundMarker: () => DevicePrefsOutboundMarker | null;
  // services
  InstallPolicy: DevicePrefsInstallPolicyService | undefined;
  GuideRegistry: DevicePrefsGuideRegistry | undefined;
};

type DevicePrefsUiApi = {
  UI_PREF_STAMPS: string;
  uiPrefObject: (value: unknown) => value is Record<string, unknown>;
  validUiPrefStamps: (value: unknown) => value is Record<string, DevicePrefsStamp>;
  loadUiPrefs: () => DeviceUiPrefs;
  getUiPrefs: () => DeviceUiPrefs;
  reloadUiPrefs: () => DeviceUiPrefs;
  replaceUiPrefs: (prefs: DeviceUiPrefs) => DeviceUiPrefs;
  resetUiPrefRepairs: () => void;
  flushUiPrefs: () => Promise<void>;
  updateUiPrefs: (update: (prefs: DeviceUiPrefs) => DeviceUiPrefs) => boolean;
  handleStorageEvent: (event: StorageEvent) => void;
  setUiPref: (key: string, value: unknown) => boolean;
  ensureInstallPolicyPrefs: () => boolean;
  ensureGuidePrefs: (opts?: { persist?: boolean }) => boolean | undefined;
  normalizeTheme: (value: unknown) => DevicePrefsTheme;
  currentTheme: () => DevicePrefsTheme;
  resolvedTheme: () => DevicePrefsResolvedTheme;
  applyTheme: () => DevicePrefsResolvedTheme;
  repaintForTheme: () => void;
  setTheme: (value: unknown) => boolean;
  watchSystemTheme: () => void;
  isStandalone: () => boolean;
  isIOS: () => boolean;
  isIOSSafari: () => boolean;
  installMode: () => DevicePrefsInstallMode;
  installPolicyTransferAvailable: () => boolean;
  installPolicyDecision: (source?: string) => DevicePrefsInstallDecision;
  recordInstallPolicyDismissal: (decision: DevicePrefsInstallDecision | null | undefined) => void;
  renderInstallSurfaces: () => void;
  reportLandingAction: (action: string, detail?: Record<string, unknown>) => void;
  triggerInstall: (source?: DevicePrefsInstallSource) => Promise<void>;
  showInstallBanner: (force?: boolean) => void;
  showInstallTransferDivergenceDialog: (onConfirm?: () => unknown) => void;
  hideInstallBanner: (remember?: boolean) => void;
  maybeShowInstallBanner: () => void;
  renderFirstRunInstall: () => void;
  closeFirstRunInstall: () => void;
  setInstallPrompt: (event: DevicePrefsBeforeInstallPromptEvent) => void;
  clearInstallPrompt: () => void;
  getInstallPresentedDecision: () => DevicePrefsInstallDecision | null;
  clearInstallPresentedDecision: () => void;
};

interface Window {
  RepForgeInstallTransferContract?: {
    validateEnvelopeIntegrity?: (...args: unknown[]) => unknown;
  };
  RepForgeInstallTransfer?: {
    captureLogicalSnapshot?: (...args: unknown[]) => unknown;
  };
}
