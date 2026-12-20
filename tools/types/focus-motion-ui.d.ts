type FocusMotionRect = Pick<DOMRectReadOnly, "left" | "top" | "width" | "height">;

interface FocusMotionRuntime {
  available(): boolean;
  reducedMotion(): boolean;
  animateIndicator(el: HTMLElement, fromRect: FocusMotionRect): Promise<boolean>;
  animateCoordinates(el: Element, from: number[], to: number[], paint: (values: number[], progress: number) => void): Promise<boolean>;
}

type FocusShelfValueBeat = "directional" | "fade" | "off";

interface FocusMotionWindow extends Window {
  RepForgeMotion?: FocusMotionRuntime;
  __repforgeShelfValueBeat?: (mode?: string) => FocusShelfValueBeat;
}

interface Window {
  TauriferFocusMotionUi: {
    focusMotion(): FocusMotionRuntime | null;
    travelOutline(host: Element | null | undefined, fromRect: FocusMotionRect | null | undefined, kind: string): boolean;
    beatsOn(): boolean;
    settleBeats(root: ParentNode): void;
    shelfValueMove(val: Element | null | undefined, dir: number): void;
    mount(): void;
  };
}
