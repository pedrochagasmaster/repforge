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

type InstalledProgramRendererHost = {
  getProgram: () => {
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
  getProgramMeta: () => { name?: string; goal?: string | null };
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
  openProgramTextSheet: () => void;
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
    dayCard: (day: string) => string;
    renderProgramOverview: () => void;
    openVolumeAuditSheet: () => void;
    closeVolumeAuditSheet: () => Promise<boolean>;
  };
};
