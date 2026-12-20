type VolumeAuditExercise = {
  day: string;
  sets: number;
  primary: string;
  secondary: string;
};

type VolumeAuditContribution = { e: VolumeAuditExercise; sets: number; weight: number };

type ProgramOverviewExercise = VolumeAuditExercise & {
  id: string;
  min: number;
  max: number;
  hasRepTarget?: boolean;
};

type LegacyProgramExercise = ProgramOverviewExercise & {
  name: string;
  notes?: string;
  libraryId?: string | null;
  progression?: { strategy?: { id?: string } } | null;
};

type ProgramRendererLibraryEntry = { name: string; namePt?: string };

type ProgramOverviewWeek = {
  current: number | null;
  total: number;
  isComplete: boolean;
  isFinalWeek: boolean;
};

type ProgramTextMeta = {
  name?: string;
  progressionRelations?: unknown;
  progressionModifiers?: unknown;
  progressionIncompatibilities?: unknown;
};

type ProgramTextExercise = {
  id: string;
  day: string;
  order: number;
  movementId?: string | null;
  progression?: unknown;
  progressionIncompatibility?: unknown;
};

type InstalledProgramRendererHost = {
  attemptProgramEditorDismiss: () => void;
  isInstalledEditorDirty: () => boolean | undefined;
  getMotion: () => {
    registerSheetGuard?: (view: HTMLElement, guard: { canDismiss: () => boolean; onBlocked: () => void }) => void;
    unregisterSheetGuard?: (view: HTMLElement | null) => void;
    fadeSheetReducedMotion?: (view: HTMLElement | null, open: boolean) => void;
    animateSheetPushBack?: (copy: HTMLElement, options: { open: boolean }) => void;
    clearSheetFade?: (view: HTMLElement | null) => void;
  } | undefined;
  reducedMotion: () => boolean;
  SHEET_FADE_MS: number;
  getProgram: () => {
    toJSON: () => ProgramTextExercise[];
    days: () => readonly string[];
    forDay: (day: string) => readonly ProgramOverviewExercise[];
    volume: () => ReadonlyMap<string, { d: number; p: number }>;
    exercises: readonly VolumeAuditExercise[];
  };
  programEditorProgram: () => { forDay: (day: string) => readonly LegacyProgramExercise[] };
  collapsedProgramDays: () => readonly string[];
  countText: (kind: "sets", count: number) => string;
  libraryEntry: (id: string) => ProgramRendererLibraryEntry | null;
  libraryName: (entry: ProgramRendererLibraryEntry) => string;
  getProgramName: () => string | undefined;
  $: (selector: string) => HTMLElement | null;
  $$: (selector: string) => HTMLElement[];
  t: (key: string, vars?: Record<string, string | number | null>) => string;
  esc: (value: unknown) => string;
  fmt: (value: number) => string;
  getProgramMeta: () => ProgramTextMeta & { goal?: string | null };
  strategyIdFor: (exercise: ProgramOverviewExercise) => string;
  recommendation: (exercise: ProgramOverviewExercise) => { status: string; load?: number | null };
  programPrescriptionSummary: (exercise: ProgramOverviewExercise) => string;
  fmtLoad: (load: number) => string;
  mesocycleWeek: () => ProgramOverviewWeek;
  programAdherence: () => { logged: number; total: number };
  sum: (values: number[]) => number;
  dayMuscles: (day: string) => string[];
  unitLabel: () => string;
  mesocycleWeekCopy: (week: ProgramOverviewWeek) => string;
  programVolumeCompliance: () => { ratio: number } | null;
  tOne: (key: string, count: number) => string;
  relaySendRowHtml: () => string;
  openExerciseView: (id: string, from: "program") => void;
  normalizeProgressionRelations: (relations: unknown, program: ProgramTextExercise[]) =>
    readonly { members: readonly { exerciseId: string }[] }[];
  normalizeProgressionModifiers: (modifiers: unknown) => readonly unknown[];
  cloneSnapshot: <T>(value: T) => T;
  locTag: () => string;
  fileSlug: (name: string | undefined) => string;
  today: () => string;
  getProgramTextDataMarker: () => string;
  copyToClipboard: (text: string, okKey: string, failKey: string) => Promise<boolean>;
  shareOrDownload: (text: string, name: string, type: string) => Promise<unknown>;
  openShareSetupSheet: () => void;
  openRelaySend: () => void;
  promptEndBlock: () => void;
  muscles: (attribution: string) => readonly string[];
  muscleLabel: (muscle: string) => string;
  exerciseDisplayName: (exercise: VolumeAuditExercise) => string;
  dayLabel: (day: string) => string;
  openSheet: (sheet: Element, options: {
    initialFocus: Element | null;
    returnFocus: Element | null;
    onEscape: () => Promise<boolean>;
    scrim: Element | null;
  }) => unknown;
  modalShown: (sheet: Element | null) => boolean;
  closeModal: (sheet: Element | null) => Promise<boolean>;
};

declare var TauriferProgramEditor: {
  create: (host: InstalledProgramRendererHost) => {
    captureProgramEditorSnapshot: () => HTMLElement | null;
    isProgramEditorSheetOpen: () => boolean;
    enterProgramEditorSheet: (copy: HTMLElement | null) => void;
    exitProgramEditorSheet: () => void;
    dayCard: (day: string) => string;
    renderProgramOverview: () => void;
    openVolumeAuditSheet: () => void;
    closeVolumeAuditSheet: () => Promise<boolean>;
    closeProgramTextSheet: () => Promise<boolean>;
    copyProgramText: () => Promise<boolean>;
    shareProgramText: () => Promise<unknown>;
  };
};
