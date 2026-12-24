// Exercise the coordinator against a small DOM and a clock advanced by the proof.
import { loadAppRuntime } from "../../tools/app-runtime-harness.mjs";

export async function testMotionCallers(assert) {
  const rt = await loadAppRuntime([
    "SessionSummaryUi", "openModal", "closeModal", "mountFallbackGestures",
    "setDisclosure", "focusSettle", "focusAnimateTo",
  ]);
  class TestElement {
    constructor(tagName = "DIV", names = []) {
      this.tagName = tagName;
      this.hidden = true;
      this.dataset = {};
      this.style = {};
      this.offsetHeight = 200;
      this.attributes = new Map();
      this.classes = new Set(names);
      this.classList = {
        add: (name) => this.classes.add(name),
        remove: (name) => this.classes.delete(name),
        contains: (name) => this.classes.has(name),
        toggle: (name, on) => on ? this.classes.add(name) : this.classes.delete(name),
      };
    }
    showModal() { this.open = true; }
    close() { this.open = false; }
    contains(node) { return this === node; }
    querySelector() { return null; }
    querySelectorAll() { return []; }
    setAttribute(name, value) { this.attributes.set(name, value); }
    hasAttribute(name) { return this.attributes.has(name); }
  }
  const previous = {
    Element: globalThis.Element, getComputedStyle: globalThis.getComputedStyle,
    requestAnimationFrame, cancelAnimationFrame, setTimeout, clearTimeout, performance,
  };
  const frames = new Map(), timers = new Map(), listeners = new Map();
  const motion = window.RepForgeMotion;
  let serial = 0, now = 100, reduced = false, preferences = 0;
  const style = () => ({ transform: "none" });
  Object.assign(globalThis, {
    Element: TestElement, getComputedStyle: style,
    requestAnimationFrame: callback => { frames.set(++serial, callback); return serial; },
    cancelAnimationFrame: id => frames.delete(id),
    setTimeout: (callback, delay) => { timers.set(++serial, { callback, delay }); return serial; },
    clearTimeout: id => timers.delete(id),
    performance: { now: () => now },
  });
  Object.assign(document, {
    body: { ...document.body, children: [] },
    addEventListener(event, callback) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(callback);
    },
    removeEventListener: (event, callback) => listeners.get(event)?.delete(callback),
  });
  window.addEventListener = document.addEventListener;
  window.removeEventListener = document.removeEventListener;
  const dispatch = (type, event) => [...(listeners.get(type) || [])].forEach(fn => fn({ type, ...event }));
  const advanceFrame = at => {
    now = at;
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach(fn => fn(at));
  };
  const finishTimer = delay => {
    const pending = [...timers].find(([, timer]) => timer.delay === delay);
    if (!pending) return false;
    timers.delete(pending[0]);
    pending[1].callback();
    return true;
  };

  try {
    window.RepForgeMotion = { reducedMotion() { preferences++; return reduced; } };
    const tally = { dataset: { ramp: "8000" }, textContent: "8000" };
    const untouched = { textContent: "Signed margin" };
    const stats = { querySelectorAll: selector => selector === "[data-ramp]" ? [tally] : [tally, untouched] };
    reduced = true;
    rt.SessionSummaryUi.rampSessionStats(stats);
    assert(tally.textContent === "8000" && !frames.size && preferences === 1, "summary consults the motion layer and leaves final figures untouched under reduced motion");
    reduced = false;
    document.hidden = true;
    rt.SessionSummaryUi.rampSessionStats(stats);
    assert(tally.textContent === "8000" && !frames.size, "a summary opened in a hidden tab keeps its final figures");
    document.hidden = false;
    rt.SessionSummaryUi.rampSessionStats(stats);
    advanceFrame(99);
    assert(tally.textContent === "0", "a frame stamped before the count began cannot dip below zero");
    advanceFrame(400);
    assert(tally.textContent === "7000", "the 600ms count ramp follows the cubic ease-out at its midpoint");
    advanceFrame(700);
    assert(tally.textContent === "8000" && frames.size === 0 && timers.size === 0 && Object.keys(tally).length === 2 &&
      untouched.textContent === "Signed margin", "the count changes figure text alone and lands exactly on target");
    rt.SessionSummaryUi.rampSessionStats(stats);
    document.hidden = true;
    assert(finishTimer(1000) && tally.textContent === "8000" && frames.size === 0, "the deadline finishes a count when the frame clock stops");
    document.hidden = false;

    const native = new TestElement("DIALOG");
    const custom = new TestElement();
    assert(rt.openModal(native) && native.open && await rt.closeModal(native) && !native.open, "the modal lifecycle uses native show and close for dialogs");
    assert(rt.openModal(custom) && !custom.hidden && await rt.closeModal(custom) && custom.hidden, "the same lifecycle shows and hides custom dialogs");

    const button = new TestElement(), panel = new TestElement();
    let applied = 0, toggled = 0;
    panel.classList.toggle = (name, on) => { toggled++; if (on) panel.classes.add(name); else panel.classes.delete(name); };
    window.RepForgeMotion = { animateDisclosure(el, on, show) { if (el === panel && on) applied++; show(); } };
    rt.setDisclosure(button, panel, true);
    delete window.RepForgeMotion;
    rt.setDisclosure(button, panel, false);
    assert(applied === 1 && toggled === 2 && !panel.classes.has("is-open") &&
      button.attributes.get("aria-expanded") === "false", "each disclosure request toggles once with and without Motion");

    const shell = rt.mountFallbackGestures();
    const sheet = new TestElement("DIV", ["sheet"]);
    const drag = () => {
      const event = { pointerId: 1, pointerType: "touch", target: sheet, clientX: 0 };
      dispatch("pointerdown", { ...event, clientY: 0, timeStamp: 10 });
      dispatch("pointermove", { ...event, clientY: 30, timeStamp: 40 });
    };
    rt.openModal(sheet, { onEscape() {} });
    drag();
    assert(sheet.style.transform === "translate3d(0,8px,0)", "without Motion the sheet follows the thumb through its CSS transform");
    dispatch("pointercancel", { pointerId: 1 });
    assert(sheet.style.transform === "", "cancelling the CSS drag releases the transform");
    let followed = 0, cancelled = 0;
    window.RepForgeMotion = {
      trackSheetGesture() {
        return {
          follow: dy => { followed += dy; }, cancel: () => { cancelled++; },
          settle: () => new Promise(() => {}), current: () => 8,
        };
      },
    };
    drag();
    dispatch("pointerup", { pointerId: 1 });
    drag();
    assert(followed === 16 && cancelled === 1, "re-grabbing a sheet cancels the settling run before following the new drag");
    await rt.closeModal(sheet);
    assert(cancelled === 2 && sheet.hidden && !sheet.style.transform, "closing a sheet mid-drag cancels its Motion run and clears the transform");

    const track = new TestElement("DIV", ["is-settling"]), deck = new TestElement("DIV", ["is-swiping"]);
    let arrived;
    window.RepForgeMotion = { settleFocusDeck: () => new Promise(resolve => { arrived = resolve; }) };
    rt.focusSettle(track, null, deck, { from: 20 });
    assert(track.classes.has("is-settling") && !timers.size, "the active Motion run owns snap-back cleanup");
    arrived();
    await Promise.resolve();
    assert(!track.classes.has("is-settling") && !deck.classes.has("is-swiping"), "Motion arrival releases the deck");
    delete window.RepForgeMotion;
    deck.classes.add("is-swiping");
    rt.focusSettle(track, null, deck, { from: 20 });
    assert(track.style.transform === "translate3d(0px,0,0)" && finishTimer(220) && !deck.classes.has("is-swiping"),
      "focus snap-back uses the timed CSS transition when Motion is absent");
    document.querySelector = selector => selector === "#focusTrack" ? track : selector === "#focusDeck" ? deck : null;
    rt.focusSettle(track, null, deck, { from: 20 });
    let direction = 0;
    window.__repforgeGestureHandle = { navigate(dir) { direction = dir; return true; } };
    assert(rt.focusAnimateTo(-1) && direction === -1, "Focus delegates deck navigation to the mounted gesture owner");
    shell.dispose();
    assert(!timers.size && !track.classes.has("is-settling"), "disposing the fallback controller cancels its pending transition");
  } finally {
    document.hidden = false;
    rt.SessionSummaryUi.stopSummaryRamp();
    window.RepForgeMotion = motion;
    Object.assign(globalThis, previous);
  }
}
