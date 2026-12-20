type FocusMotionRect = Pick<DOMRectReadOnly, "left" | "top" | "width" | "height">;

interface FocusMotionRuntime {
  mountWheel(col: HTMLElement, options: FocusWheelDrumOptions): FocusWheelDrum;
  available(): boolean;
  reducedMotion(): boolean;
  animateIndicator(el: HTMLElement, fromRect: FocusMotionRect): Promise<boolean>;
  animateCoordinates(el: Element, from: number[], to: number[], paint: (values: number[], progress: number) => void): Promise<boolean>;
}

type FocusShelfValueBeat = "directional" | "fade" | "off";

interface FocusMotionWindow extends Window {
  RepForgeMotion?: FocusMotionRuntime;
  __repforgeWheel?: { state(): (FocusWheelDrumState & { values: number[] }) | null };
  __repforgeShelfValueBeat?: (mode?: string) => FocusShelfValueBeat;
}

interface Window {
  TauriferFocusMotionUi: {
    readonly WHEEL_ITEM_H: number;
    createWheel(host: FocusWheelHost): FocusWheel;
    focusMotion(): FocusMotionRuntime | null;
    travelOutline(host: Element | null | undefined, fromRect: FocusMotionRect | null | undefined, kind: string): boolean;
    beatsOn(): boolean;
    settleBeats(root: ParentNode): void;
    shelfValueMove(val: Element | null | undefined, dir: number): void;
    mount(): void;
  };
}

type FocusWheelKind = "load" | "reps";

interface FocusWheelHost {
  $(selector: string): Element | null;
  fmt(value: number): string;
  esc(value: string): string;
  toDisplay(kg: number): number;
  ladderRungs(ladderKg: number[]): number[];
}

interface FocusWheelPresentation {
  kind: FocusWheelKind;
  unit: string;
  label: string;
  range: { min: number; max: number } | null;
  typed: number;
  current: number;
  ladder: number[] | null;
  step: number;
  applyText(text: string): void | Promise<void>;
}

interface FocusWheelUi {
  kind: FocusWheelKind;
  unit: string;
  values: number[];
  index: number;
  applyText: FocusWheelPresentation["applyText"];
  lastCommitted: number | null;
  openedIndex: number;
  items?: Element[];
  centerEl?: Element | null;
}

interface FocusWheelDrumOptions {
  count: number;
  index: number;
  itemH: number;
  onCentre(index: number): void;
  onRest(index: number): void;
}

interface FocusWheelDrumState {
  pos: number;
  index: number;
  itemH: number;
  count: number;
  moving: boolean;
  now: number;
  release: unknown;
  drawn: unknown[];
}

interface FocusWheelDrum {
  step(index: number): void;
  halt(): void;
  destroy(): void;
  state(): FocusWheelDrumState;
}

interface FocusWheel {
  mount(): void;
  render(col: HTMLElement, options: FocusWheelPresentation): void;
  mountDrum(col: HTMLElement): void;
  keyboard(handoff: () => void): void;
  settle(): Promise<void>;
  clearAria(col: Element | null): void;
}
