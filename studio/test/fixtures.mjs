// Realistic inputs for the trainer-site tests: the four-day, seven-week
// program and saved log the relay proofs use, and training updates built by
// the app's own encoder (trainer-documents.js), never by hand.
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { logRows } from "../../services/trainer-relay/test/log-fixture.mjs";
import { fourDaySevenWeekDocument } from "../../services/trainer-relay/test/program-fixture.mjs";

const require = createRequire(import.meta.url);
export const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
export const Docs = require(join(ROOT, "trainer-documents.js"));
export const Setup = require(join(ROOT, "shared-setup.js"));
export const Contract = require(join(ROOT, "trainer-relay-contract.js"));
export const Model = require(join(ROOT, "studio/studio-model.js"));
export const Review = require(join(ROOT, "studio/studio-review.js"));
export const Backup = require(join(ROOT, "studio/studio-backup.js"));
export const Store = require(join(ROOT, "studio/studio-store.js"));
export const Service = require(join(ROOT, "studio/studio-service.js"));

export const NOW = "2026-11-28T12:00:00.000Z";
export const TRAINER = Object.freeze({ displayName: "Ana Souza", registration: "CREF 012345-G/SP" });

export function fixture() {
  const { document, options } = fourDaySevenWeekDocument();
  return { document, options };
}

/** The program as the trainer site stores it: a shared-setup program part plus its settings and language. */
export function programInput(overrides = {}) {
  const { document } = fixture();
  return {
    name: document.program.name,
    definition: document.program.definition,
    customExercises: document.program.customExercises || [],
    settings: document.settings,
    language: document.language,
    ...overrides,
  };
}

export function trainingSlots(definition) {
  return definition.days.filter((day) => day.kind === "training").flatMap((day) => day.slots);
}

/**
 * The same program with every day, slot and prescription id renamed, as a
 * second program the trainer wrote would differ. The definition stays valid.
 */
export function distinctProgram(suffix) {
  const { document } = fixture();
  const definition = structuredClone(document.program.definition);
  for (const day of definition.days) {
    day.id += suffix;
    for (const slot of day.slots || []) {
      slot.id += suffix;
      for (const cycle of slot.prescriptionsByCycle || []) for (const set of cycle.sets || []) set.id += suffix;
    }
  }
  return programInput({ name: "Program " + suffix, definition });
}

/**
 * A training update as a client's app would send it: `weeks` weeks of the
 * saved log under `blockId`, after `lastSentAt`. Returns the validated document.
 */
export function trainingUpdate({ program = programInput(), weeks = 3, blockId = "block-current", lastSentAt = null,
  start = "2026-09-07T18:00:00.000Z", seed = 86, sessionPrefix = "s", mutateLog = null } = {}) {
  const { options } = fixture();
  let log = logRows(program.definition, { weeks, blockId, start, seed, sessionPrefix });
  // A real row's exerciseId is the slot id (app.js projects program rows with id: slot.id).
  log = log.map((row) => ({ ...row, exerciseId: row.exerciseId.split("#")[0] }));
  if (mutateLog) log = mutateLog(log) || log;
  const source = {
    program: { name: program.name, definition: program.definition, customExercises: program.customExercises },
    programMeta: { blockId },
    log,
    settings: { unit: "kg" },
    bodyweight: 82,
  };
  const encoded = Docs.encodeTrainingUpdate(source, options, { lastSentAt });
  if (!encoded.ok) throw new Error("update fixture failed: " + encoded.code + " " + JSON.stringify(encoded.issues?.slice(0, 3)));
  return encoded;
}

/** A client's own copy of their program, as a program input (what their app holds after opening the handoff). */
export function clientProgram(workspace, clientId) {
  const copy = workspace.programs[workspace.clients[clientId].currentProgramId];
  return { name: copy.name, definition: copy.definition, customExercises: copy.customExercises, settings: copy.settings, language: copy.language };
}

let counter = 0;
/** Deterministic ids for tests; the site uses crypto.randomUUID. */
export function nextId(prefix = "id") {
  counter += 1;
  return prefix + "-" + String(counter).padStart(4, "0");
}

/** A workspace with a trainer, `names.length` clients and one saved program. */
export function seededWorkspace(names = ["Bruno Lima", "Carla Dias"]) {
  const { options } = fixture();
  let workspace = Model.createWorkspace({ now: NOW, epoch: nextId("epoch") });
  const step = (result) => {
    if (!result.ok) throw new Error("seed failed: " + result.code + " " + JSON.stringify(result.issues || []));
    workspace = result.workspace;
    return result;
  };
  step(Model.withCreation(Model.setTrainer(workspace, TRAINER)));
  const clients = names.map((name) => step(Model.addClient(workspace, { id: nextId("client"), name, now: NOW })).id);
  const program = step(Model.saveProgram(workspace, { id: nextId("program"), ...programInput(), now: NOW }, options)).id;
  return { workspace, clients, program, options };
}
