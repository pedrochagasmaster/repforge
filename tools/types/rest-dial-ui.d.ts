interface RestDialHost {
  $(selector: string): HTMLElement | null;
  t(key: string, values: object): string;
  tp(count: number, word: string): string;
  restPlanSec(): number;
  restState(): Readonly<{ active: boolean; restKind: string }>;
  restTimeLeftSec(): number;
  setIdleRestLength(sec: number): void;
  setRestLeftMs(ms: number, length: number): void;
  paintRestSheet(): void;
  startRest(sec: number, exerciseId?: string, restKind?: string): void;
  toggleActiveRestHold(): void;
  stopRest(): void;
  closeRestSheet(): void;
}

interface Window {
  TauriferRestDialUi: {
    create(host: RestDialHost): Readonly<{
      paintRestDialSlider(): void;
      bindRestDial(): void;
      releaseRestDialDrag(pointerId?: number | null): void;
      toggleRestHold(): void;
      resetRest(): void;
      endRestFromSheet(): void;
      isDragging(): boolean;
    }>;
  };
}
