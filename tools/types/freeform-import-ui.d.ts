type FreeformImportHost = {
  t: typeof t; $: typeof $; $$: typeof $$; esc: typeof esc;
  renderOnboarding: typeof renderOnboarding; captureEvent: typeof captureEvent;
  toast: typeof toast; locTag: typeof locTag; tp: typeof tp;
  programImportParseDeps: typeof programImportParseDeps; copyToClipboard: typeof copyToClipboard;
  refreshFreeformControls: typeof refreshFreeformControls; isPt: typeof isPt;
  setUiPref: typeof setUiPref; buildImportDraft: typeof buildImportDraft;
  openImportReview: typeof openImportReview; parseProgramSource: typeof parseProgramSource;
  entryHeading: typeof entryHeading; entryGroupLab: typeof entryGroupLab;
  hasActiveProgram: typeof hasActiveProgram; entrySelectRoute: typeof entrySelectRoute;
  FREEFORM_SESSION_KEY: typeof FREEFORM_SESSION_KEY; IMPORT_SOURCE_KEY: typeof IMPORT_SOURCE_KEY;
  ProgramImport: typeof ProgramImport; parseSetsInput: typeof parseSetsInput; parseRepsInput: typeof parseRepsInput;
  firstRunOpen: typeof firstRunOpen; importDraft: () => typeof importDraft;
  uiPrefs: () => typeof uiPrefs; setProgramFileRead: (value: typeof programFileRead) => void;
  setPendingImportIo: (value: typeof pendingImportIo) => void;
};

type FreeformGap = {
  key: string;
  rowIndex: number;
  day: string;
  order: number;
  name: string;
  field: "sets" | "reps";
};

type FreeformGapResult = {
  status: "gaps";
  envelope: { meta?: unknown };
  exercises: Array<{
    day: string;
    name: string;
    order: number;
    sets?: number;
    min?: number;
    max?: number;
    libraryId?: string;
    englishName?: string;
  }>;
  gaps: FreeformGap[];
  notImported: string[];
};

interface Window {
  turnstile?: {
    render(host: HTMLElement, options: {
      sitekey: string;
      action: string;
      theme: "dark" | "light";
      size: "flexible";
      callback(token: string): void;
      "expired-callback"(): void;
      "error-callback"(): void;
    }): string;
    remove(id: string): void;
    reset(id: string): void;
  };
  RepForgeUnsupportedWorkoutGrammar?: { normalize(sidecar: unknown): string[] };
}
