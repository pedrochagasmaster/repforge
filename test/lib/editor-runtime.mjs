// Mount the classic editor with a recording drag library and a hand-stepped clock.
import { loadRootScripts } from "./load-root.mjs";

export async function testEditorRuntime(assert) {
  const managers = [], sortables = [], timers = new Map(), frames = [], transactions = [];
  const translations = [];
  let serial = 0, reduced = false, resolveRuntime, runtimeLoads = 0;
  const runtimeReady = new Promise(resolve => { resolveRuntime = resolve; });
  class Manager {
    constructor(config) {
      this.config = config;
      this.events = new Map();
      this.monitor = { addEventListener: (type, fn) => { this.events.set(type, fn); } };
      managers.push(this);
    }
    destroy() { this.disposed = true; }
  }
  const configure = { configure: options => options };
  const library = {
    DragDropManager: Manager, Accessibility: configure, Feedback: { ...configure }, PointerSensor: { ...configure },
    Droppable: class { destroy() {} },
    Sortable: class {
      constructor(options) { this.options = options; sortables.push(this); }
      destroy() { this.disposed = true; }
    },
    CollisionPriority: { Low: 0 },
    PointerActivationConstraints: { Delay: class { constructor(options) { Object.assign(this, options); } } },
  };
  const realm = loadRootScripts(["generation-identity.js", "exercise-metrics.js", "program-editor.js"], { globals: {
    RepForgeDndRuntime: {
      available: () => Boolean(realm.DndKit),
      load: () => { runtimeLoads++; return runtimeReady; },
    },
    setTimeout(callback, delay) {
      timers.set(++serial, { callback, delay });
      return serial;
    },
    clearTimeout: id => timers.delete(id),
    requestAnimationFrame: callback => frames.push(callback),
  } });
  const move = async (action) => {
    action();
    // The synchronous adapter's commit resolves, then the move queues its FLIP frame.
    await Promise.resolve();
    await Promise.resolve();
  };
  const row = id => {
    const handle = {};
    return {
      dataset: { id }, style: { setProperty(name, value) { this[name] = value; } }, y: 0,
      getBoundingClientRect() { return { top: this.y }; },
      classList: { add() {}, remove() {} }, addEventListener() {},
      querySelector: selector => selector === '[data-role="drag-handle"]' ? handle : null,
    };
  };
  const rows = [row("row-a"), row("row-b")];
  const classes = new Set();
  const day = {
    dataset: { day: "Day1" },
    querySelectorAll: () => rows,
    classList: { add: name => classes.add(name), remove: name => classes.delete(name) },
  };
  const eventHandlers = new Map();
  const button = { dataset: { id: "row-a", role: "move-down" }, addEventListener: (event, callback) => eventHandlers.set(event, callback) };
  const host = {
    dataset: {},
    classList: { add() {}, remove() {} },
    querySelectorAll(selector) {
      if (selector === '[data-role="day"]' || selector === ".is-drag-target-expanded") return [day];
      if (selector === '[data-role="exercise"][data-id]') return rows;
      if (selector === '[data-role="move-up"],[data-role="move-down"]') return [button];
      return [];
    },
    querySelector: selector => selector === '[data-role="day"][data-day="Day1"]' ? day : null,
    replaceChildren() {},
  };
  const adapter = {
    read: () => ({ programMeta: { programStructure: { days: [{ label: "Day1" }, { label: "Day2" }] } }, program: rows.map((row, index) => ({
      id: row.dataset.id, name: row.dataset.id, day: "Day1", order: index + 1, sets: 3,
    })) }),
    commit: edit => { transactions.push(edit); return { ok: true }; },
    reducedMotion: () => reduced,
    t(key) { translations.push(key); return `translated:${key}`; },
  };
  const movedDown = (editor, start) => {
    const { intent, nextDocument } = transactions[start] ?? {};
    return transactions.length === start + 1 && intent?.kind === "exercise_move" && intent.targetId === "row-a" &&
      intent.sourceDay === "Day1" && intent.sourceIndex === 0 && intent.targetDay === "Day1" && intent.targetIndex === 1 &&
      nextDocument.program.find(item => item.id === "row-a")?.order === 2 &&
      editor.getDocument().program.find(item => item.id === "row-a")?.order === 2;
  };
  const disposedEarly = realm.mountProgramEditor(host, adapter);
  assert(host.dataset.editorMounted === "true" && runtimeLoads === 1, "the editor mounts and asks for the optional drag runtime when it is missing");
  disposedEarly.dispose();
  realm.DndKit = library;
  resolveRuntime();
  await runtimeReady;
  assert(!managers.length && host.dataset.editorMounted === "false", "a deferred drag runtime cannot remount a disposed editor");

  delete realm.DndKit;
  const editor = realm.mountProgramEditor(host, adapter);
  realm.DndKit = library;
  await runtimeReady;
  await Promise.resolve();
  const manager = managers.at(-1);
  assert(runtimeLoads === 2 && sortables.length === 2 && !!manager, "deferred runtime arrival mounts one sortable per row");
  const [accessibility, feedback] = manager.config.plugins([library.Accessibility, library.Feedback]);
  const [touch] = manager.config.sensors([library.PointerSensor]);
  const handle = sortables[0].options.handle;
  const source = { id: "row-a", group: "Day1", index: 0, handle };
  const operation = { source, target: { type: "day", data: { day: "Day1" } } };
  const spoken = [
    accessibility.screenReaderInstructions.draggable,
    accessibility.announcements.dragstart({ operation }),
    accessibility.announcements.dragover({ operation }),
    accessibility.announcements.dragend({ operation }),
    accessibility.announcements.dragend({ operation, canceled: true }),
  ];
  assert(spoken.every(value => value?.startsWith("translated:program.editor.drag.")) &&
    new Set(spoken).size === 5 && translations.includes("program.editor.drag.instructions"), "five translated messages reach the drag library");
  const [delay] = touch.activationConstraints({ pointerType: "touch", target: handle }, source);
  assert(delay.value === 90 && delay.tolerance === 10 &&
    touch.activationConstraints({ pointerType: "mouse", target: handle }, source) === undefined, "touch holds 90ms with 10px tolerance, while mouse handles activate immediately");
  assert(feedback.dropAnimation.duration === 200 && feedback.keyboardTransition === feedback.dropAnimation &&
    sortables[0].options.transition === feedback.dropAnimation && feedback.feedback !== "move", "the library owns feedback with the same 200ms drop, keyboard and reorder transition");

  manager.events.get("dragover")({ operation });
  const scheduled = [...timers].find(([, timer]) => timer.delay === 450);
  assert(scheduled && !classes.has("is-drag-target-expanded"), "a day expands on the 450ms deadline");
  if (scheduled) { timers.delete(scheduled[0]); scheduled[1].callback(); }
  assert(classes.has("is-drag-target-expanded"), "the deadline expands the targeted day");
  await move(() => manager.events.get("dragend")({ operation }));
  assert(movedDown(editor, 0), "drop stages exactly one move to the new position");
  assert(!frames.length && !classes.has("is-drag-target-expanded"), "drop clears the target without replaying a FLIP animation");

  editor.dispose();
  assert(managers.every(manager => manager.disposed) && sortables.every(sortable => sortable.disposed), "redraw and disposal release all drag resources");
  reduced = true;
  const reducedEditor = realm.mountProgramEditor(host, adapter);
  const reducedFeedback = managers.at(-1).config.plugins([library.Feedback])[0];
  assert(reducedFeedback.dropAnimation === null && reducedFeedback.keyboardTransition === null &&
    sortables.at(-1).options.transition === null, "reduced motion disables drop, keyboard and reorder animation");
  reducedEditor.dispose();

  reduced = false;
  delete realm.DndKit;
  delete realm.RepForgeDndRuntime;
  const cssEditor = realm.mountProgramEditor(host, adapter);
  assert(["move-to-day", "move-up", "move-down", "drag-handle"].every(role => host.innerHTML.includes(`data-role="${role}"`)),
    "explicit Move controls and drag handles remain available in the editor markup");
  const start = transactions.length;
  await move(() => { eventHandlers.get("click")(); rows[0].y = 40; });
  frames.splice(0).forEach(fn => fn());
  assert(movedDown(cssEditor, start), "an explicit move without either runtime stages the same transaction as a drop");
  assert(rows[0].style["--program-editor-flip-y"] === "-40px", "an explicit move without either runtime retains CSS FLIP");
  cssEditor.dispose();

  let animated = 0;
  realm.RepForgeMotion = {
    animateExerciseReorder(movedRows, before) {
      if (movedRows.length === 2 && before.size === 2 && before.get("row-a")?.top === 40 && movedRows[0].getBoundingClientRect().top === 0)
        animated++;
      return true;
    },
  };
  delete rows[0].style["--program-editor-flip-y"];
  const motionEditor = realm.mountProgramEditor(host, adapter);
  const motionStart = transactions.length;
  await move(() => { eventHandlers.get("click")(); rows[0].y = 0; });
  frames.splice(0).forEach(fn => fn());
  assert(movedDown(motionEditor, motionStart), "an animated explicit move stages the same transaction as a drop");
  assert(animated === 1 && !rows[0].style["--program-editor-flip-y"], "an explicit move uses the motion layer when it can animate");
  motionEditor.dispose();
}
