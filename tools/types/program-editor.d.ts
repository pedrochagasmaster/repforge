type VolumeAuditExercise = {
  day: string;
  sets: number;
  primary: string;
  secondary: string;
};

type VolumeAuditContribution = { e: VolumeAuditExercise; sets: number; weight: number };

type InstalledVolumeAuditHost = {
  getProgram: () => {
    volume: () => ReadonlyMap<string, { d: number; p: number }>;
    exercises: readonly VolumeAuditExercise[];
  };
  getProgramName: () => string | undefined;
  $: (selector: string) => Element | null;
  t: (key: string, vars?: Record<string, string>) => string;
  esc: (value: string) => string;
  fmt: (value: number) => string;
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
  create: (host: InstalledVolumeAuditHost) => {
    openVolumeAuditSheet: () => void;
    closeVolumeAuditSheet: () => Promise<boolean>;
  };
};
