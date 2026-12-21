type SessionSheetDraft = {
  readonly exerciseOrder: readonly string[];
  readonly exercises: Readonly<Record<string, {
    readonly status?: string;
    readonly skipReason?: string;
    readonly setOrder: readonly string[];
    readonly sets: Readonly<Record<string, { readonly completion: string; readonly ordinal: number }>>;
  }>>;
  readonly program?: { readonly scheduleDate?: string; readonly dayLabel?: string };
  readonly session?: { readonly bodyweight?: string | null; readonly notes?: string | null; readonly selectedExerciseId?: string | null };
};

type SessionEarlyFinishRow = { readonly exerciseId: string; readonly set: number };

type SessionDragSource = { id?: string; index?: number; sortable?: { index?: number }; handle?: Element };
type SessionDragOperation = { source?: SessionDragSource };
type SessionDragEvent = { operation?: SessionDragOperation; canceled?: boolean };
type SessionSortable = { destroy(): void };
type SessionDragManager = {
  destroy(): void;
  monitor: { addEventListener(type: "dragstart" | "dragend", handler: (event: SessionDragEvent) => void): void };
};

interface SessionDndKit {
  DragDropManager: new (options: {
    plugins(defaults: readonly unknown[]): unknown[];
    sensors(defaults: readonly unknown[]): unknown[];
  }) => SessionDragManager;
  Accessibility: { configure(options: {
    announcements: { dragstart(event: SessionDragEvent): string; dragover(event: SessionDragEvent): string; dragend(event: SessionDragEvent): string };
    screenReaderInstructions: { draggable: string };
  }): unknown };
  Feedback: { configure(options: {
    dropAnimation: { duration: number; easing: string } | null;
    keyboardTransition: { duration: number; easing: string } | null;
  }): unknown };
  PointerSensor: { configure(options: {
    activationConstraints(event: PointerEvent, source: { handle?: Element }): unknown[] | undefined;
  }): unknown };
  PointerActivationConstraints: { Delay: new (options: { value: number; tolerance: number }) => unknown };
  Sortable: new (options: {
    id: string | undefined;
    index: number;
    group: string;
    type: string;
    accept: string[];
    element: HTMLElement;
    handle: Element | null;
    transition: { duration: number; easing: string } | null;
  }, manager: SessionDragManager) => SessionSortable;
}

type AbandonReasonSelection = (reason: string | undefined) => string | null | undefined;

interface SessionSheetHost {
  readonly activeWorkoutDraft: SessionSheetDraft | null;
  readonly state: DurableSnapshot;
  readonly prog: { find(id: string): unknown };
  readonly WorkoutSession: Pick<typeof WorkoutSession, "dispatch" | "projection" | "cancelEarlyFinish">;
  readonly WhyUi: Pick<typeof WhyUi, "whyList">;
  $: typeof $;
  $$: typeof $$;
  t: (key: string, values?: object) => string;
  esc: typeof esc;
  exerciseDisplayName: typeof exerciseDisplayName;
  unitLabel: typeof unitLabel;
  hydrateDraftCollections: typeof hydrateDraftCollections;
  renderWorkout: typeof renderWorkout;
  quietFocus: typeof quietFocus;
  announce: typeof announce;
  openRowContextMenu: typeof openRowContextMenu;
  canonicalPrescriptionSlot: typeof canonicalPrescriptionSlot;
  materialBodyweightCoefficient: typeof materialBodyweightCoefficient;
  slotLoadingProjection: typeof slotLoadingProjection;
  today: typeof today;
  displayDraftText: typeof displayDraftText;
  dayLabel: typeof dayLabel;
  closeSessionSheet: typeof closeSessionSheet;
  openExActionsSheet: typeof openExActionsSheet;
  closeAbandonPrompt: typeof closeAbandonPrompt;
  focusRoute: typeof focusRoute;
}

interface Window {
  TauriferSessionSheetUi: {
    create(host: SessionSheetHost): {
      showAbandonPrompt(from: string, selected: string | null | undefined, selectReason: AbandonReasonSelection): void;
      hideAbandonPrompt(): void;
      abandonPromptFromActions(): boolean;
      restoreAbandonOpener(): void;
      renderEarlyFinishOmissions(draft: SessionSheetDraft | null, rows: readonly SessionEarlyFinishRow[] | null): void;
      showEarlyFinishPrompt(earlyBtn: Element, restReason: boolean): void;
      hideEarlyFinishPrompt(): void;
      showEarlyFinishStaleMessage(): void;
      renderSessionSheet(): void;
      syncSessionBodyweightUnit(): void;
      fitSessionNotes(area: HTMLElement | null): void;
      teardownSessionSorting(): void;
      sessionRowContext(row: HTMLElement | null, opener?: Element | null): Promise<void>;
    };
  };
}
