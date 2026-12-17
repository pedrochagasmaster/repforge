type DeviceGuidesReturnFocus = Element | (() => Element | null | undefined) | null;

type DeviceGuidesModalRecord = {
  el: HTMLElement;
  returnFocus?: DeviceGuidesReturnFocus;
  onEscape?: () => unknown;
};

type DeviceGuidesModalOptions = {
  initialFocus?: Element | (() => Element | null | undefined) | null;
  onEscape?: () => unknown;
  scrim?: HTMLElement | null;
  returnFocus?: DeviceGuidesReturnFocus;
  delayHide?: number;
  handoff?: boolean;
};

type DeviceGuidesGuideRecord = {
  version: number;
  status: string;
  lastTransitionAt?: number | null;
  replayedAt?: number;
  migratedFromTourDone?: boolean;
};

type DeviceGuidesGuideDefinition = {
  id: string;
  version: number;
  anchorSelector: string;
  coveredByOldTour: boolean;
  wired: boolean;
};

type DeviceGuidesUiPrefs = {
  guideState?: Record<string, DeviceGuidesGuideRecord>;
  [key: string]: unknown;
};

type DeviceGuidesRegistry = {
  PLAN_054_GUIDE_IDS?: readonly string[];
  GUIDE_DEFINITIONS?: readonly DeviceGuidesGuideDefinition[];
  evaluateGuide: (
    guide: DeviceGuidesGuideDefinition,
    opts?: { anchorPresent?: boolean; anchorVisible?: boolean; uiPrefs?: DeviceGuidesUiPrefs }
  ) => { decision: string; eligible: boolean; anchorSelector?: string; reason?: string };
  recordGuideTransition?: (
    uiPrefs: DeviceGuidesUiPrefs,
    guideId: string,
    nextStatus: string,
    opts?: { nowMs?: number; version?: number }
  ) => DeviceGuidesUiPrefs;
  replayGuideState?: (
    uiPrefs: DeviceGuidesUiPrefs,
    guideId: string,
    opts?: { nowMs?: number; version?: number }
  ) => DeviceGuidesUiPrefs;
};

type DeviceGuidesI18n = {
  getLang?: () => string;
};

type DeviceGuidesOutboundMarker = {
  phase?: string;
  sealedCredentials?: unknown;
  invalid?: boolean;
  raw?: string;
};

type DeviceGuidesUndoToastSlot = {
  el: HTMLElement | null;
  timer: ReturnType<typeof setTimeout> | null;
};

type DeviceGuidesUndoToastOptions = {
  slot: DeviceGuidesUndoToastSlot;
  text: string;
  undoLabel: string;
  onUndo: () => unknown;
  className: string;
  undoRole: string;
  duration: number;
};

type DeviceGuidesRenderStateDetail = {
  expiresAt?: string | number | Date | null;
};

type DeviceGuidesOpenIosOptions = {
  returnFocus?: DeviceGuidesReturnFocus;
};

type DeviceGuidesOpenPrivacyOptions = {
  fromTransfer?: boolean;
};

type DeviceGuidesShowGuideOptions = {
  returnFocus?: DeviceGuidesReturnFocus;
  persistDeferred?: boolean;
  after?: (() => unknown) | null;
};

type DeviceGuidesHost = {
  // state readers
  getActiveModal: () => DeviceGuidesModalRecord | null;
  getUiPrefs: () => DeviceGuidesUiPrefs;
  getState: () => unknown;
  isWorkoutActive: () => boolean;
  // commands
  openModal: (el: HTMLElement | null, opts?: DeviceGuidesModalOptions) => boolean;
  closeModal: (el: HTMLElement | null) => Promise<boolean>;
  setActiveModalOnEscape: (el: HTMLElement, fn: (() => unknown) | undefined) => void;
  updateUiPrefs: (update: (prefs: DeviceGuidesUiPrefs) => DeviceGuidesUiPrefs) => unknown;
  installTransferCreateFromSafari: () => unknown;
  showInstallBanner: (force?: boolean) => unknown;
  showInstallTransferDivergenceDialog: (onConfirm: () => unknown) => unknown;
  installTransferConfirmDivergence: () => unknown;
  captureEvent: (name: string, props?: Record<string, unknown>) => unknown;
  showUndoToast: (opts: DeviceGuidesUndoToastOptions) => unknown;
  hideUndoToast: (slot: DeviceGuidesUndoToastSlot) => void;
  // pure helpers
  $: (selector: string) => HTMLElement | null;
  t: (key: string, vars?: Record<string, unknown>) => string;
  isStandalone: () => boolean;
  reducedMotion: () => boolean;
  canTakeFocus: (el: Element | null | undefined) => boolean;
  installTransferOutboundMarker: () => DeviceGuidesOutboundMarker | null;
  installTransferMeaningful: (snapshot: unknown) => boolean;
  modalShown: (el: HTMLElement | null) => boolean;
  isWordMode: () => boolean;
  firstRunOpen: () => boolean;
  cloneSnapshot: <T>(value: T) => T;
  workoutFocusKey: (el: Element) => { sel: string; start?: number | null; end?: number | null } | null;
  // constants
  GuideRegistry: DeviceGuidesRegistry | undefined;
  I18N: DeviceGuidesI18n | undefined;
  INSTALL_OUTBOUND_KEY: string;
};

type DeviceGuidesUiApi = {
  installTransferRenderState: (stateName: string, detail?: DeviceGuidesRenderStateDetail) => boolean;
  openIosInstallSheet: (stateName?: string, opts?: DeviceGuidesOpenIosOptions) => void;
  closeIosInstallSheet: () => Promise<boolean>;
  openPrivacySheet: (opts?: DeviceGuidesOpenPrivacyOptions) => void;
  closePrivacySheet: () => Promise<void>;
  showContextualGuide: (id: string, opts?: DeviceGuidesShowGuideOptions) => boolean;
  maybeShowContextualGuides: (ids?: readonly string[]) => boolean;
  replayContextualGuide: (id: string) => boolean;
  contextualGuideState: () => Record<string, DeviceGuidesGuideRecord>;
  onContextualGuideAction: (event: Event) => void;
  renderBuildRelease: () => void;
  maybeShowSwUpdateBanner: () => void;
  watchSwRegistration: (reg: ServiceWorkerRegistration | null | undefined) => void;
};

interface Window {
  openPrivacySheet?: DeviceGuidesUiApi["openPrivacySheet"];
  closePrivacySheet?: DeviceGuidesUiApi["closePrivacySheet"];
}
