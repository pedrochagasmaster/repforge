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

interface RestDialHost {
  $(selector: string): HTMLElement | null;
  $$(selector: string): HTMLElement[];
  t(key: string, values?: object): string;
  isWorkoutActive(): boolean;
  focusCard(): Element | null;
  syncRestTip(shelf: Element | null | undefined): void;
  refitFocusSoon(): void;
  fitMaxSetBar(shelf: Element | null): void;
  openRestSheet(): void;
  stopRestFrames(): void;
  startRestFrames(): void;
  fmtClock(sec: number): string;
  restOverSec(): number;
  restLeftMs(): number;
  reducedMotion(): boolean | undefined;
  REST_TAB_SHARE: number;
  REST_FILLET: number;
  tp(count: number, word: string): string;
  restPlanSec(): number;
  restState(): Readonly<{ active: boolean; held: boolean; restKind: string }>;
  restTimeLeftSec(): number;
  setIdleRestLength(sec: number): void;
  setRestLeftMs(ms: number, length: number): void;
  restNextLine(): string;
  restPresetValue(): number;
  startRest(sec: number, exerciseId?: string, restKind?: string): void;
  toggleActiveRestHold(): void;
  stopRest(): void;
  closeRestSheet(): void;
}

interface Window {
  TauriferRestDialUi: {
    create(host: RestDialHost): Readonly<{
      paintRestSheet(): void;
      paintRestDialSlider(): void;
      bindRestDial(): void;
      releaseRestDialDrag(pointerId?: number | null): void;
      toggleRestHold(): void;
      resetRest(): void;
      endRestFromSheet(): void;
      layoutRestContour(): void;
      restContourPaths(geometry: RestContourGeometry): {
        top: string; left: string; right: string; bump: string;
        CX: number; x0: number; x1: number; tabLength: number; length: number;
      };
      syncRestTab(): void;
      paintRestTab(): void;
      paintRestVisuals(): void;
      playRestFlick(): void;
      flicks(): number;
      isDragging(): boolean;
    }>;
  };
}
