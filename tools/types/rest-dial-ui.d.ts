interface RestContourGeometry {
  W: number;
  T: number;
  R: number;
  RT: number;
  F: number;
  tabLeft: number;
  tabWidth: number;
}

interface RestContour {
  svg: SVGSVGElement;
  lit: SVGGElement;
  halves: SVGPathElement[];
  tabLength: number;
  length: number;
}

interface RestPresentationMotion {
  vocabulary?: { restFlick?: { rim?: number } };
  syncNativeControls?(root: HTMLElement | null): void;
  rollValue?(el: HTMLElement): void;
  flickRestLight?(lit: SVGGElement, halves: SVGPathElement[], length: number): void;
}

type RestRecord = Record<string, any>;

interface RestExercise {
  id: string;
  slotId?: string;
}

interface RestCycle {
  cycleIndex?: number;
  sets?: any[];
}

interface RestSlot {
  id?: string;
  prescriptionsByCycle?: RestCycle[];
}

interface RestClockState {
  kind: string;
  lengthSec: number;
  deadlineMs?: number;
}

interface RestView {
  phase: string;
  active: boolean;
  held: boolean;
  rang: boolean;
  ticking: boolean;
  lengthSec: number;
  leftMs: number;
  leftSec: number;
  overSec: number;
  exerciseId?: string | null;
  restKind: string;
}

interface RestTransition {
  state: RestClockState;
  effects: readonly string[];
}

interface RestTimerApi {
  MAX_SEC: number;
  OVERTIME_MAX_SEC: number;
  EFFECTS: { BELL: string; REARMED: string; CLEARED: string };
  createRestClock(lengthSec?: number): RestClockState;
  createRestRecordStore(adapters: {
    local: Pick<Storage, "getItem" | "setItem" | "removeItem">;
    session: Storage;
    now(): number;
  }): {
    save(clock: RestClockState, draftId: string | null | undefined): void;
    remove(draftId: string | null | undefined): void;
    retry(clock: RestClockState, draftId: string | null | undefined): void;
    restore(clock: RestClockState, draftId: string | null | undefined, currentDraftId: string | null | undefined):
      { kind: string; transition: RestTransition };
  };
  view(clock: RestClockState, now: number): RestView;
  start(clock: RestClockState, options: { sec: number; exerciseId: string | null; now: number; restKind: string }): RestTransition;
  stop(): RestTransition;
  settle(clock: RestClockState, now: number): RestTransition;
  setLength(clock: RestClockState, sec: number): RestTransition;
  setRemaining(clock: RestClockState, options: { ms: number; held?: boolean; lengthSec?: number; now: number }): RestTransition;
  nudge(clock: RestClockState, options: { deltaSec: number; now: number }): RestTransition;
  toggleHold(clock: RestClockState, now: number): RestTransition;
  fromSnapshot(saved: unknown, now: number): RestClockState | null;
}

interface RestDialHost {
  $(selector: string): HTMLElement | null;
  $$(selector: string): HTMLElement[];
  t(key: string, values?: object): string;
  tp(count: number, word: string): string;
  esc(value: unknown): string;
  fmt(value: number): string;
  fmtClock(sec: number): string;
  unitLabel(): string;
  parseDec(value: unknown): number;
  last(exercise: any): unknown;
  focusCard(): any;
  sessionExercise(exercise: any): any;
  focusActiveSet(exercise: any): number;
  setFieldVals(exercise: any, set: number, recommendation: unknown, draft: unknown, previous: unknown): { kgVal: unknown; repsVal?: unknown };
  recommendation(exercise: any, options?: object): unknown;
  hydrateWorkoutDraft(): unknown;
  mesocycleLifecycle(programMeta: unknown): { current?: number | null };
  normalizeRestSec(value: unknown): number;
  cloneSnapshot(state: any): any;
  readonly storageIO: unknown;
  routeInvokerControl(): HTMLElement | null | undefined;
  modalShown(el: HTMLElement | null): boolean;
  reducedMotion(): boolean | undefined;
  isWorkoutActive(): boolean;
  readonly state: any;
  readonly prog: any;
  readonly activeWorkoutDraft: any;
  paintSessionRest(): void;
  offerRestOverrunFinish(): void;
  syncRestTip(shelf: Element | null | undefined): void;
  refitFocusSoon(): void;
  fitMaxSetBar(shelf: Element | null): void;
  toast(message: string): void;
  showUndoToast(options: object): void;
  hideUndoToast(slot: object): void;
  commitProposedState(proposal: unknown, io: unknown, options: object): Promise<{ localOk?: boolean; idbOk?: boolean } | null | undefined>;
  flushStorage(): Promise<unknown>;
  openModal(el: HTMLElement, options: object): void;
  closeModal(el: HTMLElement | null): Promise<unknown>;
}

interface Window {
  TauriferRestDialUi: {
    create(host: RestDialHost): Readonly<{
      endWorkoutRest(): void;
      dropRestForAbsentDraft(): void;
      catchUpRest(): void;
      startRestAfterSet(sec: number, exerciseId: string, restKind?: string): void;
      exerciseRestSec(exercise: RestExercise | null | undefined): number;
      restState(): RestView;
      restClock(): RestClockState;
      applyRest(result: RestTransition, options?: { timed?: boolean }): void;
      unlockRestAudio(): void;
      nudgeRest(delta: number): void;
      openRestSheet(): void;
      restoreRest(draftId: string | null | undefined): void;
      handleStorageEvent(event: StorageEvent): boolean;
      syncRestTab(): void;
      layoutRestContour(): void;
      restContourPaths(geometry: RestContourGeometry): {
        top: string; left: string; right: string; bump: string;
        CX: number; x0: number; x1: number; tabLength: number; length: number;
      };
      REST_TAB_SHARE: number;
      REST_FILLET: number;
      bindRestSheet(): void;
      mount(): void;
      startRest(sec?: number, exerciseId?: string | null, restKind?: string): void;
      stopRest(): void;
      syncRest(): void;
      tickRest(): void;
      restLeftMs(): number;
      restPlanSec(): number;
      closeRestSheet(): Promise<unknown>;
      exerciseStoredRest(exercise: RestExercise | null | undefined, snapshot?: RestRecord): number | null;
      restExercise(): RestExercise | null | undefined;
      restSlotOf(exercise: RestExercise | null | undefined, snapshot?: RestRecord): RestSlot | null;
      toggleRestHold(): void;
      resetRest(): void;
      playRestFlick(): void;
    }>;
  };
}
