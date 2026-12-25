// Differential oracle: the old (scratchpad/old) and new (worktree) profile, findings and engine paths on random logs.
const fs = require("fs"), vm = require("vm"), path = require("path");
const ROOT = process.env.HEAD_DIR || "/home/ubuntu/.t3/worktrees/repforge/t3-56d43bc3-95da0860ab7dd84f";
const OLD = process.env.BASE_DIR || path.join(__dirname, "old");
const { fork } = require("child_process");
if (process.env.BASE_DIR && !process.env.ORACLE_WORKER) {
  let failed = 0, done = 0;
  for (let w = 0; w < 4; w++) {
    fork(__filename, ["100000", String(1 + w * 100000)], { env: { ...process.env, ORACLE_WORKER: "1", ORACLE_SECONDS: "330" }, stdio: "inherit" })
      .on("exit", (code) => { if (code) failed = 1; if (++done === 4) process.exit(failed); });
  }
  return;
}
const ts = require(path.join(ROOT, "test/node_modules/typescript"));

const APP_FUNCTIONS = ["enginePerformedRow", "calibrationResetAt", "calibrationResetExcludes", "liftCheckSessions", "liftCalibration",
  "progressionHistoryFor", "readLogRow", "readLogRows", "metricValue", "executionModeForLogRow", "rowPerformedSlotMovement",
  "partialCount", "compareLogChronology", "canonicalPrescriptionSlot", "materialBodyweightCoefficient"];
function appFunctions(dir) {
  const text = fs.readFileSync(path.join(dir, "app.js"), "utf8");
  const source = ts.createSourceFile("app.js", text, ts.ScriptTarget.Latest, true);
  const found = new Map();
  for (const node of source.statements) if (ts.isFunctionDeclaration(node) && APP_FUNCTIONS.includes(node.name?.text)) found.set(node.name.text, node.getText(source));
  for (const name of APP_FUNCTIONS) if (!found.has(name)) throw new Error("missing " + name);
  return [...found.values()].join("\n");
}

const PRELUDE = `
var window = globalThis, self = globalThis;
var state = null, activeWorkoutDraft = null, TODAY = "2026-06-30";
const today = () => TODAY;
const e1rm = (load, reps) => load * (1 + reps / 30);
const PER_SIDE_LOAD_SEMANTICS = new Set(["loadPerSideKg", "persistentLoadPerSideKg"]);
const rawExercise = (id) => String(id).includes("uni") ? { laterality: ["Unilateral"] } : String(id).includes("bi") ? { laterality: ["Bilateral"] } : null;
const rawCatalogObject = (id) => ({ name: id });
const movementToken = (name) => String(name || "").trim().toLowerCase();
const movementIdKey = (id) => String(id);
const loggedMovementName = (row) => row.performedName || row.name;
const isPlainStateObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const cloneSnapshot = (s) => s == null ? s : JSON.parse(JSON.stringify(s));
`;
const HOST = `
const ExerciseMetrics = window.RepForgeExerciseMetrics, WorkoutDraft = window.RepForgeWorkoutDraft;
window.RepForgeProgramCompiler = { prescriptionsForCycle: (definition, cycle) => definition._rx[(cycle - 1) % definition._rx.length] };
const capE1rm = (load, reps, rir) => load * (1 + (reps + Math.min(5, rir)) / 30);
const sessionPRs = (session, past) => {
  const top = Math.max(...session.map((r) => Number(r.load) || 0)), before = past.reduce((m, r) => Math.max(m, Number(r.load) || 0), 0);
  return past.length && top > before ? [{ load: top, reps: session[0].reps, over: past.length }] : [];
};
const compareProjectedSessionOutcome = (a, b) => ({ status: a.reduce((s, r) => s + (r.load || 0) * (r.reps || 0), 0) > b.reduce((s, r) => s + (r.load || 0) * (r.reps || 0), 0) ? "improved" : "maintained" });
const ui = window.TauriferProfileUi.create({
  get state() { return state; }, today, days: () => [...new Set(state.program.map((e) => e.day))], readLogRow, readLogRows, compareLogChronology,
  exerciseDisplayName: (e) => e.name, canonicalPrescriptionSlot, slotLoadingProjection: (slot) => ({ ...slot._projection }),
  materialBodyweightCoefficient, availableLoadsKg: () => Array.from({ length: 121 }, (_, i) => i * 2.5), enginePerformedRow,
  progressionHistoryFor, calibrationResetAt, calibrationResetExcludes, liftCalibration, interpretedProfile: (p) => ({ weightKg: p?.weightKg || null }),
  sessionPRs, compareProjectedSessionOutcome, effortStage: () => "b", I18N: { getLang: () => "en" }, capE1rm,
  CalibrationGauge: window.RepForgeCalibrationGauge, EffortCalibration: window.RepForgeEffortCalibration,
  mesocycleLifecycle: () => ({ current: 1 }),
});
function surfaces(json, prevCount) {
  state = JSON.parse(json);
  const full = state.log, previous = full.slice(0, prevCount);
  const readings = ui.findingReadings();
  const derive = (log, asOf) => window.RepForgeProgressModel.buildFindings(readLogRows(log), state.program, state.programMeta, asOf, readings);
  return JSON.stringify({ saved: ui.savedProfile(), savedPrevious: ui.savedProfile(previous, TODAY), findings: ui.profileFindings(),
    before: derive(previous, previous.length ? previous.map((r) => r.date).filter((d) => d <= TODAY).sort().at(-1) || TODAY : TODAY), after: derive(full, TODAY),
    again: ui.savedProfile() });
}
function engine(json) {
  const { lift, prescriptions, history, context, settings, now } = JSON.parse(json);
  const E = window.RepForgeProgression;
  const calibration = settings.calibration || null;
  const out = { saved: E.readSavedLift(lift, history, { now }), savedCal: E.readSavedLift(lift, history, { now, calibration }),
    recs: E.recommendSets(prescriptions, history, [], context, { ...settings, now }),
    partial: E.partialRepComparison(prescriptions[0], history, null, 0, context), trend: E.performanceTrend(prescriptions[0], history, context) };
  return JSON.stringify(out);
}
// The growing readers against a one-shot read of every prefix.
function growing(json) {
  const { lift, prescriptions, history, context, settings, now } = JSON.parse(json);
  const E = window.RepForgeProgression;
  if (!E.standingReader) return "";
  const standing = E.standingReader(), saved = E.savedLiftReader(), calibration = settings.calibration || null;
  for (let i = 0; i < history.length; i++) {
    standing.add(history[i]); saved.add(history[i]);
    const prefix = history.slice(0, i + 1), at = history[i].date;
    // The bodyweight of the read moves with the boundary, as in a replay.
    const bw = 70 + (i % 5);
    const ctx = structuredCloneJson(context); const slot = ctx.bySlotId[prescriptions[0].slotId];
    if (slot.bodyweightKg) slot.bodyweightKg = bw;
    const liftAt = { ...lift, context: { ...lift.context, ...(lift.context.bodyweightKg ? { bodyweightKg: bw } : {}) } };
    const [rec] = E.recommendSets([prescriptions[0]], prefix, [], ctx, { ...settings, now: at });
    const read = standing.read(prescriptions[0], ctx, { now: at, calibration });
    const same = JSON.stringify(read.standing) === JSON.stringify(rec.standing) && read.anchored === !!rec.historyAnchor;
    if (!same) return "standing differs at " + i + " " + JSON.stringify([read.standing, read.anchored, rec.standing, rec.historyAnchor]);
    const one = E.readSavedLift(liftAt, prefix, { now: at, calibration }), grown = saved.read(liftAt, { now: at, calibration });
    const a = JSON.stringify(one), b = JSON.stringify({ available: grown.available, reasons: grown.reasons, sessions: grown.sessions, standing: grown.standing });
    if (a !== b) return "saved differs at " + i + " " + a.slice(0, 400) + " | " + b.slice(0, 400);
  }
  return "";
}
function structuredCloneJson(v) { return JSON.parse(JSON.stringify(v)); }
`;
function load(dir) {
  const context = vm.createContext({ console });
  vm.runInContext(PRELUDE, context);
  for (const file of ["exercise-metrics.js", "effort-calibration.js", "calibration-gauge.js", "workout-draft.js", "progression-engine.js", "progress-model.js", "profile-ui.js"]) {
    vm.runInContext(fs.readFileSync(path.join(dir, file), "utf8"), context, { filename: path.join(dir, file) });
  }
  vm.runInContext(appFunctions(dir) + HOST, context);
  return context;
}
const oldSide = load(OLD), newSide = load(ROOT);

// ---- generator ----
let seed = 1;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const chance = (p) => random() < p;
const pick = (list) => list[Math.floor(random() * list.length)];
const int = (a, b) => a + Math.floor(random() * (b - a + 1));
const METRIC = (() => { const out = {}; vm.runInContext("RepForgeExerciseMetrics.DEFINITIONS", newSide).forEach((d) => { out[d.semantic] = { ...d }; }); return out; })();
const KINDS = [
  { kind: "external", semantics: ["loadKg", "reps"], convention: "external", multiplier: 1, coefficient: [0, 0, 0.1, 0.65] },
  { kind: "assistance", semantics: ["reps", "assistanceKg"], convention: "assistance", multiplier: 1, coefficient: [0.95] },
  { kind: "bodyweight", semantics: ["reps"], convention: "bodyweight", multiplier: 0, coefficient: [0.65, 0.2] },
  { kind: "per_side", semantics: ["repsPerSide", "loadPerSideKg"], convention: "per_side", multiplier: 1, coefficient: [0, 0.5], mode: "unilateral" },
  { kind: "per_side", semantics: ["repsPerSide", "loadPerSideKg"], convention: "per_side", multiplier: 2, coefficient: [0], mode: "bilateral" },
  { kind: "persistent", semantics: ["persistentLoadPerSideKg", "repsPerSide"], convention: "per_side", multiplier: 2, coefficient: [0], mode: "bilateral" },
  { kind: "external_side", semantics: ["loadKg", "repsPerSide"], convention: "external", multiplier: 1, coefficient: [0], mode: "unilateral" },
];
const iso = (day) => new Date(Date.UTC(2025, 0, 1) + day * 864e5).toISOString().slice(0, 10);

function account() {
  const style = {
    noEffort: chance(0.1), effort: pick(["rir", "mixed", "unsure", "none"]), ready: pick([0, 0.8, 1]), noisy: chance(0.5),
    checks: pick([0, 0, 0.12, 0.3]), gaps: chance(0.35), bodyweight: pick(["none", "some", "all"]), mess: chance(0.6),
  };
  const slots = [], program = [], rx = [[], []];
  const lifts = int(1, 5);
  for (let i = 0; i < lifts; i++) {
    const base = chance(0.55) ? KINDS[0] : pick(KINDS);
    const coefficient = pick(base.coefficient);
    const library = `lib${i}${base.mode === "unilateral" ? "-uni" : base.mode === "bilateral" ? "-bi" : ""}`;
    const metrics = base.semantics.map((s) => METRIC[s]);
    const slot = { id: `slot${i}`, exerciseId: library, metricIds: metrics.map((m) => m.id), metricDefinitions: metrics,
      loadingModel: { bodyweightCoefficient: coefficient },
      _projection: { loadingConvention: base.convention, executionMode: base.mode || null, externalLoadMultiplier: base.multiplier } };
    slots.push(slot);
    program.push({ id: slot.id, slotId: slot.id, day: `D${i % 2}`, name: `Lift ${i}`, libraryId: library });
    const ready = chance(style.ready);
    for (const cycle of rx) cycle.push({ id: `rx${i}`, slotId: slot.id, exerciseId: library, setIndex: 1, metricType: "source_metrics@1",
      metricIds: slot.metricIds, metricDefinitions: metrics, loadingModel: slot.loadingModel,
      targets: ready ? { [base.semantics.includes("reps") ? "reps" : "repsPerSide"]: { min: 6, max: 10 } } : {}, rir: ready ? pick([1, 2]) : null,
      status: ready ? "ready" : "manual" });
  }
  const sessions = int(1, style.noisy ? 45 : 30), log = [];
  let day = int(0, 60), strength = 40 + int(0, 20);
  for (let s = 0; s < sessions; s++) {
    day += style.gaps && chance(0.12) ? int(40, 90) : style.mess && chance(0.15) ? 0 : int(1, 6);
    const date = iso(Math.min(day, 545));
    const bw = style.bodyweight === "none" ? null : style.bodyweight === "some" && chance(0.6) ? null : 70 + int(0, 8);
    if (chance(0.3)) strength += 2.5;
    const chosen = slots.filter(() => chance(0.7));
    for (const slot of chosen.length ? chosen : [slots[0]]) {
      const i = slots.indexOf(slot), proj = slot._projection, semantics = slot.metricDefinitions.map((m) => m.semantic);
      const sets = int(1, 4), warm = style.mess && chance(0.2);
      for (let j = 0; j < sets; j++) {
        const load = style.noisy ? 2.5 * int(4, 40) : strength, reps = style.noisy ? int(1, 15) : 8 - (j > 1 ? 1 : 0);
        let effortSource = style.effort === "rir" ? "rir" : style.effort === "unsure" ? "unsure" : style.effort === "none" ? undefined
          : pick(["rir", "reps_left", "prefilled", "effort", "reps_left_3plus", "unsure", undefined]);
        let rir = style.noEffort || (style.mess && chance(0.08)) ? null : style.noisy ? int(0, 4) : 1 + (j > 1 ? 0 : 1);
        let calibration;
        if (j === sets - 1 && chance(style.checks)) {
          effortSource = "failure"; rir = 0;
          calibration = style.mess && chance(0.1) ? { v: 1, predictedReps: 40 } : { v: 1, predictedReps: Math.max(1, Math.min(30, reps + (style.noisy ? int(-4, 4) : int(0, 2)))), predictionEdited: false, prefillBasis: "reps_rir" };
        }
        const values = { loadKg: load, reps, assistanceKg: 2.5 * int(1, 10), loadPerSideKg: load / 2, repsPerSide: reps, persistentLoadPerSideKg: load / 2 };
        const contribution = slot.loadingModel.bodyweightCoefficient >= 0.3 || proj.loadingConvention === "bodyweight";
        const context = { loadingConvention: proj.loadingConvention, externalLoadMultiplier: proj.externalLoadMultiplier,
          bodyweightCoefficient: slot.loadingModel.bodyweightCoefficient,
          bodyweightContributionEnabled: contribution ? (bw != null) : false, bodyweightKg: contribution ? bw : null,
          ...(proj.executionMode ? { executionMode: proj.executionMode } : {}) };
        if (style.mess && chance(0.03)) context.externalLoadMultiplier = null;
        const row = { session: `s${s}`, date, day: program[i].day, name: program[i].name, performedName: program[i].name,
          exerciseId: slot.id, performedLibraryId: slot.exerciseId, set: j + 1, setIndex: j, load: values[semantics.find((x) => x.toLowerCase().includes("load") || x === "assistanceKg")] ?? 0, reps, rir,
          created: `${date}T${String(8 + (s % 10)).padStart(2, "0")}:00:00.000Z`, metricType: "source_metrics@1", metricIds: slot.metricIds,
          metricDefinitions: slot.metricDefinitions, metricValues: slot.metricDefinitions.map((m) => ({ metricId: m.id, value: values[m.semantic], unit: m.unit })),
          loadingModel: slot.loadingModel, loadingConvention: proj.loadingConvention, equipmentId: null, loadingContext: context };
        if (effortSource !== undefined) row.effortSource = effortSource;
        if (calibration) row.calibration = calibration;
        if (bw != null) row.bodyweight = bw;
        if (warm && j === 0) row.warmup = true;
        if (chance(0.08)) row.startingLoad = { v: 1, openingKg: load, basis: "typed", ramps: 0, version: "x" };
        if (chance(0.2)) row.lastRepSlow = chance(0.5);
        if (style.mess) {
          if (chance(0.02)) row.origin = "ramp";
          if (chance(0.02)) row.work = false;
          if (chance(0.03)) row.equipmentId = "eq";
          if (chance(0.02)) { delete row.metricValues; delete row.metricType; delete row.metricIds; delete row.metricDefinitions; delete row.loadingContext; delete row.loadingConvention; }
          if (chance(0.02)) row.performedLibraryId = "lib-swapped";
          if (chance(0.01)) row.date = "bad";
          if (chance(0.015)) row.date = iso(700);
          if (chance(0.02)) row.date = iso(Math.max(0, day - int(1, 40)));
          if (chance(0.02)) { delete row.performedLibraryId; }
          if (chance(0.02)) row.loadingContext = null;
        }
        log.push(row);
        if (style.mess && chance(0.01)) log.push({ ...row });
      }
    }
  }
  if (style.mess && chance(0.25)) for (let i = log.length - 1; i > 0; i--) if (chance(0.05)) { const j = int(0, i); [log[i], log[j]] = [log[j], log[i]]; }
  const resets = chance(0.15) ? { [pick(slots).exerciseId]: { resetAt: `${iso(int(20, day))}T12:00:00.000Z` } } : {};
  return { log, program, programMeta: { id: "p", started: chance(0.8) ? iso(int(0, 90)) : null, programDefinition: { days: [{ slots }], cycles: chance(0.5) ? 4 : 1, _rx: rx } },
    settings: { expandRepRange: chance(0.8) }, profile: chance(0.5) ? { weightKg: 75 } : {}, calibrationPreferences: resets };
}

const tally = new Map(), count = (key) => tally.set(key, (tally.get(key) || 0) + 1);
const call = (side, expression) => vm.runInContext(expression, side);
const cases = Number(process.argv[2] || 200), from = Number(process.argv[3] || 1);
let failures = 0, engineCases = 0, compared = 0;
const stopAt = Date.now() + 1000 * Number(process.env.ORACLE_SECONDS || 1e9);
for (let n = from; n < from + cases && Date.now() < stopAt; n++) {
  compared++;
  seed = n * 7919 + 13; for (let i = 0; i < 5; i++) random();
  const state = account(), json = JSON.stringify(state), prev = Math.floor(state.log.length * random());
  oldSide.INPUT = newSide.INPUT = json; oldSide.PREV = newSide.PREV = prev;
  const a = call(oldSide, "surfaces(INPUT, PREV)"), b = call(newSide, "surfaces(INPUT, PREV)");
  if (a !== b) {
    failures++; const x = JSON.parse(a), y = JSON.parse(b);
    for (const key of Object.keys(x)) if (JSON.stringify(x[key]) !== JSON.stringify(y[key])) console.log("case", n, key, JSON.stringify(x[key]).slice(0, 600), "\n   new", JSON.stringify(y[key]).slice(0, 600));
    if (failures > 3) break;
  }
  const out = JSON.parse(b);
  for (const f of out.findings.released) count("finding " + f.id);
  count("next " + out.findings.next?.id);
  for (const lift of out.saved.lifts) { count("stage " + lift.stage); count("standing " + lift.current.standing?.word); count("calibration " + lift.current.calibration.state); }

  // Engine level: one lift's history, as each path hands it over.
  for (const rx of state.programMeta.programDefinition._rx[0]) {
    const rows = state.log.filter((r) => r.performedLibraryId === rx.exerciseId && r.metricValues && /^\d{4}/.test(r.date));
    const grouped = new Map();
    for (const row of rows.sort((p, q) => p.date.localeCompare(q.date))) {
      if (!grouped.has(row.session)) grouped.set(row.session, { sessionId: row.session, date: row.date, completed: true, sets: [] });
      grouped.get(row.session).sets.push({ ...row, exerciseId: rx.exerciseId, completed: true });
    }
    const history = [...grouped.values()]; if (!history.length) continue;
    const slot = state.programMeta.programDefinition.days[0].slots.find((s) => s.id === rx.slotId), proj = slot._projection;
    const coefficient = slot.loadingModel.bodyweightCoefficient, contribution = coefficient >= 0.3 || proj.loadingConvention === "bodyweight";
    const context = { ...proj, equipmentId: null, bodyweightKg: contribution && chance(0.8) ? 75 : null, availableLoadsKg: Array.from({ length: 121 }, (_, i) => i * 2.5) };
    context.bodyweightContributionEnabled = contribution && context.bodyweightKg > 0;
    const calibration = chance(0.5) ? { version: "calibration@077.1", n: int(0, 6), spread: random() * 3, state: pick(["uncalibrated", "over", "under", "calibrated"]), reason: pick(["few", "inconsistent", null]), delta: pick([0, 1, -1, 2]) } : undefined;
    oldSide.INPUT = newSide.INPUT = JSON.stringify({ lift: { ...rx, context }, prescriptions: [rx, { ...rx, id: "b", setIndex: 2 }], history,
      context: { bySlotId: { [rx.slotId]: context } }, settings: calibration ? { calibration } : {}, now: iso(int(30, 600)) });
    engineCases++;
    const c = call(oldSide, "engine(INPUT)"), d = call(newSide, "engine(INPUT)");
    if (c !== d) { failures++; console.log("case", n, "engine differs", c.slice(0, 500), "\n", d.slice(0, 500)); }
    const grown = call(newSide, "growing(INPUT)");
    if (grown) { failures++; console.log("case", n, grown); }
  }
  if (failures > 3) break;
}
console.log(`compared ${compared} accounts from ${from} and ${engineCases} lift histories; differences: ${failures}`);
console.log("coverage " + from + ": " + [...tally].sort().map(([k, v]) => `${k}=${v}`).join("; "));
process.exitCode = failures ? 1 : 0;
