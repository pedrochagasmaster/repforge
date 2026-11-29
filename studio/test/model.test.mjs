// Trainer site data model: clients, programs, per-client program and starting
// loads, handoff records, received updates and how an update finds its client.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { Docs, Model, NOW, TRAINER, clientProgram, distinctProgram, fixture, nextId, programInput, seededWorkspace, trainingSlots, trainingUpdate } from "./fixtures.mjs";

const RECORD_ID = "AAAAAAAAAAAAAAAAAAAAAA";
const sent = (id = RECORD_ID) => ({ id, expiresAt: "2026-12-05T12:00:00.000Z" });

function must(result) {
  assert.equal(result.ok, true, result.code + " " + JSON.stringify(result.issues || []));
  return result;
}

/** Hand `programId` to `clientId` and record it, as the service does after the relay accepted it. */
function assign(workspace, options, clientId, programId) {
  return must(Model.assignProgram(workspace, { clientId, programId, copyId: nextId("copy"), now: NOW }, options)).workspace;
}

function handOff(workspace, options, clientId, programId, recordId = RECORD_ID) {
  workspace = assign(workspace, options, clientId, programId);
  const built = must(Model.buildHandoff(workspace, { clientId }, options));
  return must(Model.recordHandoff(workspace, { id: nextId("handoff"), clientId, programId: built.programId, document: built.encoded.value, sent: sent(recordId), now: NOW })).workspace;
}

describe("workspace", () => {
  test("a new workspace is valid, empty and versioned", () => {
    const workspace = Model.createWorkspace({ now: NOW, epoch: "epoch-1" });
    assert.equal(workspace.schema, Model.SCHEMA);
    assert.deepEqual([workspace.clients, workspace.programs, workspace.handoffs, workspace.updates], [{}, {}, {}, {}]);
    assert.equal(workspace.meta.rev, 0, "not stored yet");
    // The first command also stores the workspace record, and it must not exist yet.
    const first = Model.withCreation(must(Model.addClient(workspace, { id: "client-1", name: "Bruno Lima", now: NOW })));
    assert.deepEqual(first.changes.map(({ op, store, expect }) => [op, store, expect]), [["put", "meta", 0], ["put", "clients", 0]]);
    assert.equal(first.workspace.meta.rev, 1);
    assert.equal(Model.validateSnapshot({ ...first.workspace, updateBodies: {} }, fixture().options).ok, true);
  });

  test("a command returns a new workspace and the record writes that produce it, and never mutates its input", () => {
    const { workspace } = seededWorkspace();
    const frozen = JSON.stringify(workspace);
    const added = must(Model.addClient(workspace, { id: "client-new", name: "  Davi Rocha ", now: NOW }));
    assert.equal(JSON.stringify(workspace), frozen, "the input workspace is untouched");
    assert.equal(added.workspace.clients["client-new"].name, "Davi Rocha");
    assert.deepEqual(added.changes.map(({ op, store, key }) => [op, store, key]), [["put", "clients", "client-new"]]);
    assert.deepEqual(Model.applyChanges(workspace, added.changes), added.workspace, "the changes alone rebuild the result");
    // Every write names the revision it replaces and stores the next one.
    assert.deepEqual([added.changes[0].expect, added.workspace.clients["client-new"].rev], [0, 1]);
    const edited = must(Model.editClient(added.workspace, { id: "client-new", note: "Prefere treinar cedo" }));
    assert.deepEqual([edited.changes[0].expect, edited.workspace.clients["client-new"].rev], [1, 2]);
    const removed = must(Model.removeClient(edited.workspace, { id: "client-new" }));
    assert.deepEqual(removed.changes.map(({ op, expect }) => [op, expect]), [["delete", 2]]);
  });

  test("refuses a client without a usable name, a repeated id and a control character", () => {
    const { workspace, clients } = seededWorkspace();
    assert.equal(Model.addClient(workspace, { id: "c1", name: "   ", now: NOW }).code, "invalid-client");
    assert.equal(Model.addClient(workspace, { id: "c1", name: "x".repeat(81), now: NOW }).code, "invalid-client");
    assert.equal(Model.addClient(workspace, { id: "c1", name: "Bad\u0000name", now: NOW }).code, "invalid-client");
    assert.equal(Model.addClient(workspace, { id: clients[0], name: "Again", now: NOW }).code, "invalid-id");
    assert.equal(Model.addClient(workspace, { id: "has space", name: "Again", now: NOW }).code, "invalid-id");
    assert.equal(Model.editClient(workspace, { id: "missing", name: "X" }).code, "unknown-client");
  });

  test("trainer attribution follows the handoff document's limits", () => {
    const { workspace } = seededWorkspace();
    assert.deepEqual(workspace.meta.trainer, TRAINER);
    assert.equal(Model.setTrainer(workspace, { displayName: "x".repeat(81) }).code, "invalid-trainer");
    assert.equal(Model.setTrainer(workspace, { displayName: "Ana", registration: "x".repeat(81) }).code, "invalid-trainer");
    assert.equal(Model.setTrainer(workspace, { displayName: "Ana", email: "a@example.com" }).ok, true, "only the two known fields are read");
    assert.deepEqual(Model.setTrainer(workspace, { displayName: " Ana ", email: "a@example.com" }).workspace.meta.trainer, { displayName: "Ana" });
    assert.equal(must(Model.setTrainer(workspace, null)).workspace.meta.trainer, null);
  });
});

describe("programs and starting loads", () => {
  test("a program is kept only when shared-setup.js accepts it", () => {
    const { workspace, options } = seededWorkspace();
    const broken = programInput();
    broken.definition = structuredClone(broken.definition);
    broken.definition.days.find((day) => day.kind === "training").slots[0].exerciseId = "not-a-catalog-id";
    const refused = Model.saveProgram(workspace, { id: "p-bad", ...broken, now: NOW }, options);
    assert.equal(refused.code, "invalid-program");
    assert.equal("workspace" in refused, false, "a refused command returns no workspace");
    assert.equal(Model.saveProgram(workspace, { id: "p-bad", ...programInput({ settings: { theme: "dark" } }), now: NOW }, options).code, "invalid-program");
  });

  test("starting loads belong to the training slots of the client's current program", () => {
    const { workspace: seeded, clients, program, options } = seededWorkspace();
    assert.equal(Model.setStartingLoads(seeded, { clientId: clients[0], startingLoads: [] }).code, "no-current-program");
    let workspace = assign(seeded, options, clients[0], program);
    const slots = trainingSlots(clientProgram(workspace, clients[0]).definition);
    assert.equal(Model.setStartingLoads(workspace, { clientId: clients[0], startingLoads: [{ slotId: trainingSlots(seeded.programs[program].definition)[0].id, openingKg: 40 }] }).code,
      "invalid-starting-loads", "the trainer's own program's slot ids are not the client's");
    const loads = [{ slotId: slots[0].id, openingKg: 42.5 }, { slotId: slots[1].id, openingKg: 20 }];
    workspace = must(Model.setStartingLoads(workspace, { clientId: clients[0], startingLoads: loads })).workspace;
    assert.deepEqual(workspace.clients[clients[0]].startingLoads, loads);
    assert.deepEqual(workspace.clients[clients[1]].startingLoads, [], "another client's loads are their own");
    for (const bad of [[{ slotId: "no-such-slot", openingKg: 10 }], [{ slotId: slots[0].id, openingKg: 0 }],
      [{ slotId: slots[0].id, openingKg: 10 }, { slotId: slots[0].id, openingKg: 12 }], [{ slotId: slots[0].id, openingKg: 10, note: "x" }]]) {
      assert.equal(Model.setStartingLoads(workspace, { clientId: clients[0], startingLoads: bad }).code, "invalid-starting-loads");
    }
    // Moving the client to another program drops loads for slots that program does not have.
    const other = must(Model.saveProgram(workspace, { id: "program-other", ...distinctProgram("-b"), now: NOW }, options)).workspace;
    const moved = assign(other, options, clients[0], "program-other");
    assert.deepEqual(moved.clients[clients[0]].startingLoads, []);
    assert.equal(Object.values(moved.programs).filter((entry) => entry.clientId === clients[0]).length, 1, "a client has one copy");
    assert.equal(Model.removeProgram(workspace, { id: workspace.clients[clients[0]].currentProgramId }).code, "program-in-use");
    // Deleting the trainer's own program leaves the client's copy and its loads in place.
    const without = must(Model.removeProgram(workspace, { id: program })).workspace;
    assert.deepEqual(without.clients[clients[0]].startingLoads, loads);
    assert.equal(Model.validateSnapshot(without, options, { bodies: false }).ok, true);
    assert.deepEqual(Model.trainerPrograms(workspace).map((entry) => entry.id), [program]);
  });
});

describe("program handoff", () => {
  test("carries the program, that client's starting loads, the message and the trainer, and validates as a handoff", () => {
    const { workspace: seeded, clients, program, options } = seededWorkspace();
    let workspace = assign(seeded, options, clients[0], program);
    const slot = trainingSlots(clientProgram(workspace, clients[0]).definition)[0].id;
    workspace = must(Model.setStartingLoads(workspace, { clientId: clients[0], startingLoads: [{ slotId: slot, openingKg: 42.5 }] })).workspace;
    const built = must(Model.buildHandoff(workspace, { clientId: clients[0], message: "  Começa leve.\nQualquer dor, me avisa. " }, options));
    const document = built.encoded.value;
    assert.deepEqual(Object.keys(document).sort(), ["kind", "language", "message", "program", "settings", "startingLoads", "trainer", "version"]);
    assert.equal(document.kind, Docs.HANDOFF_KIND);
    assert.deepEqual(document.startingLoads, [{ slotId: slot, openingKg: 42.5 }]);
    assert.equal(document.message, "Começa leve.\nQualquer dor, me avisa.");
    assert.deepEqual(document.trainer, TRAINER);
    assert.deepEqual(Docs.decodeProgramHandoff(built.encoded.text, options).value, document, "the app's decoder accepts it");
    assert.equal(Model.buildHandoff(workspace, { clientId: clients[1] }, options).code, "no-current-program");
    assert.equal(Model.buildHandoff(workspace, { clientId: clients[0], message: "x".repeat(1001) }, options).code, "invalid-schema");
    const anonymous = must(Model.setTrainer(workspace, null)).workspace;
    assert.equal("trainer" in must(Model.buildHandoff(anonymous, { clientId: clients[0] }, options)).encoded.value, false);
  });

  test("nothing about another client, and nothing of the client list, is inside a client's handoff", () => {
    const { workspace: seeded, clients, program, options } = seededWorkspace(["Bruno Lima", "Carla Dias-Único", "Eduarda Pires-Única"]);
    let workspace = seeded;
    const slots = [];
    const notes = ["Lesão antiga no ombro esquerdo", "Hérnia lombar L5 em acompanhamento", "Gestante, 20 semanas"];
    clients.forEach((clientId, index) => {
      workspace = must(Model.editClient(workspace, { id: clientId, note: notes[index] })).workspace;
      workspace = assign(workspace, options, clientId, program);
      slots.push(trainingSlots(clientProgram(workspace, clientId).definition)[index]);
      workspace = must(Model.setStartingLoads(workspace, { clientId, startingLoads: [{ slotId: slots[index].id, openingKg: 31.25 + index * 17.5 }] })).workspace;
    });
    // An update one client sent and a handoff to another are also in the workspace.
    workspace = handOff(workspace, options, clients[1], program, "BBBBBBBBBBBBBBBBBBBBBA");
    const built = must(Model.buildHandoff(workspace, { clientId: clients[0], message: "Só para o Bruno." }, options));
    const text = built.encoded.text;
    for (const other of [1, 2]) {
      assert.equal(text.includes(workspace.clients[clients[other]].name), false, "another client's name");
      assert.equal(text.includes(notes[other]), false, "another client's note");
      assert.equal(text.includes(clients[other]), false, "another client's id");
      assert.equal(built.encoded.value.startingLoads.some((entry) => entry.slotId === slots[other].id), false, "another client's starting load");
      for (const slot of trainingSlots(clientProgram(workspace, clients[other]).definition)) assert.equal(text.includes(slot.id), false, "another client's slot id");
      assert.equal(text.includes(workspace.clients[clients[other]].currentProgramId), false, "another client's program id");
    }
    assert.equal(text.includes("BBBBBBBBBBBBBBBBBBBBBA"), false, "another handoff's record id");
    // The client's own list entry stays on the trainer's device too: the document has no field for it.
    assert.equal(text.includes(notes[0]), false);
    assert.equal(text.includes(workspace.clients[clients[0]].name), false);
    assert.equal(text.includes(clients[0]), false);
    assert.deepEqual(built.encoded.value.startingLoads, [{ slotId: slots[0].id, openingKg: 31.25 }]);
  });

  test("a handoff record keeps the record id and expiry and can never hold the link or its key", () => {
    const { workspace: seeded, clients, program, options } = seededWorkspace();
    const workspace = assign(seeded, options, clients[0], program);
    const built = must(Model.buildHandoff(workspace, { clientId: clients[0], message: "Oi" }, options));
    const key = "k".repeat(43);
    const whole = { ok: true, ...sent(), link: "https://taurifer.com/#r=" + RECORD_ID + "." + key, key };
    const recorded = must(Model.recordHandoff(workspace, { id: "handoff-1", clientId: clients[0], programId: program, document: built.encoded.value, sent: whole, now: NOW }));
    const record = recorded.workspace.handoffs["handoff-1"];
    assert.deepEqual(Object.keys(record).sort(), ["clientId", "expiresAt", "id", "message", "programId", "recordId", "rev", "sentAt", "slotIds", "startingLoads"]);
    assert.equal(record.recordId, RECORD_ID);
    assert.equal(JSON.stringify(recorded.changes).includes(key), false);
    assert.equal(JSON.stringify(recorded.workspace).includes("#r="), false);
    assert.equal(Model.recordHandoff(workspace, { id: "handoff-2", clientId: clients[0], programId: program, document: built.encoded.value, sent: { id: "short", expiresAt: NOW }, now: NOW }).code, "invalid-handoff");
    assert.equal(Model.recordHandoff(workspace, { id: "handoff-2", clientId: "nobody", programId: program, document: built.encoded.value, sent: sent(), now: NOW }).code, "unknown-client");
  });
});

describe("a client's own copy of a program", () => {
  test("the same program given to two clients yields two distinct slot-id sets, both valid, same in every other respect", () => {
    const { workspace: seeded, clients, program, options } = seededWorkspace();
    let workspace = assign(seeded, options, clients[0], program);
    workspace = assign(workspace, options, clients[1], program);
    const [first, second] = clients.map((clientId) => trainingSlots(clientProgram(workspace, clientId).definition).map((slot) => slot.id));
    const template = trainingSlots(seeded.programs[program].definition).map((slot) => slot.id);
    assert.equal(first.length, template.length);
    assert.equal(new Set([...first, ...second, ...template]).size, template.length * 3, "no id is shared between the two clients or with the trainer's program");
    const strip = (definition) => JSON.stringify(definition, (key, value) => (key === "id" && typeof value === "string" && value.startsWith("slot-") ? "slot" : value));
    assert.equal(strip(clientProgram(workspace, clients[0]).definition), strip(seeded.programs[program].definition), "only slot ids differ");
    assert.equal(Model.validateSnapshot(workspace, options, { bodies: false }).ok, true);
    assert.deepEqual(workspace.programs[program], seeded.programs[program], "the trainer's own program is untouched");
  });

  test("refreshing a client's copy from the trainer's edited program keeps the id of every slot that is still there", () => {
    const { workspace: seeded, clients, program, options } = seededWorkspace();
    let workspace = assign(seeded, options, clients[0], program);
    const before = clientProgram(workspace, clients[0]).definition;
    const copyId = workspace.clients[clients[0]].currentProgramId;
    const kept = trainingSlots(before)[0].id;
    workspace = must(Model.setStartingLoads(workspace, { clientId: clients[0], startingLoads: [{ slotId: kept, openingKg: 42.5 }] })).workspace;
    // The trainer renames the program and drops the last exercise of the first day, then sends it to the same client again.
    const edited = programInput({ name: "Compact four-day, adjusted" });
    edited.definition = structuredClone(edited.definition);
    const day = edited.definition.days.find((entry) => entry.kind === "training");
    const droppedTemplateSlot = day.slots.at(-1).id;
    day.slots = day.slots.slice(0, -1);
    workspace = must(Model.saveProgram(workspace, { id: program, ...edited, now: NOW }, options)).workspace;
    assert.deepEqual(clientProgram(workspace, clients[0]).definition, before, "editing the trainer's program does not change a client's copy by itself");
    workspace = assign(workspace, options, clients[0], program);
    assert.equal(workspace.clients[clients[0]].currentProgramId, copyId, "the same copy, refreshed");
    const after = trainingSlots(clientProgram(workspace, clients[0]).definition).map((slot) => slot.id);
    const beforeIds = trainingSlots(before).map((slot) => slot.id);
    assert.deepEqual(after, beforeIds.filter((id) => id !== workspace.programs[copyId].slotMap[droppedTemplateSlot] && after.includes(id)));
    assert.equal(after.length, beforeIds.length - 1);
    assert.ok(after.every((id) => beforeIds.includes(id)), "every surviving slot keeps its id");
    assert.equal(clientProgram(workspace, clients[0]).name, "Compact four-day, adjusted");
    assert.deepEqual(workspace.clients[clients[0]].startingLoads, [{ slotId: kept, openingKg: 42.5 }], "the starting load stays with its slot");
  });

  test("a refresh that would discard the trainer's direct edits to a client's copy is refused until confirmed, and says what it discards", () => {
    const { workspace: seeded, clients, program, options } = seededWorkspace();
    let workspace = assign(seeded, options, clients[0], program);
    const copyId = workspace.clients[clients[0]].currentProgramId;
    assert.deepEqual(Model.previewAssign(workspace, { clientId: clients[0], programId: program }),
      { ok: true, kind: "refresh", discards: { directEdits: false, removedSlotIds: [], startingLoads: [] }, requiresConfirm: false });
    assert.equal(workspace.programs[copyId].directEdits, false);
    // Slice 6: the trainer adjusts this client's program by hand (drops the first day's last exercise) and sets a load.
    const adjusted = clientProgram(workspace, clients[0]);
    adjusted.definition = structuredClone(adjusted.definition);
    const day = adjusted.definition.days.find((entry) => entry.kind === "training");
    day.slots = day.slots.slice(0, -1);
    workspace = must(Model.saveProgram(workspace, { id: copyId, ...adjusted, name: "Ajustado para o Bruno", now: NOW }, options)).workspace;
    assert.equal(workspace.programs[copyId].directEdits, true, "the copy remembers it was edited by hand");
    assert.equal(workspace.programs[program].directEdits, false, "the trainer's own program has no such state");
    const slot = trainingSlots(adjusted.definition)[0].id;
    workspace = must(Model.setStartingLoads(workspace, { clientId: clients[0], startingLoads: [{ slotId: slot, openingKg: 50 }] })).workspace;
    const before = JSON.stringify(workspace);

    const preview = Model.previewAssign(workspace, { clientId: clients[0], programId: program });
    assert.deepEqual([preview.kind, preview.requiresConfirm, preview.discards.directEdits], ["refresh", true, true]);
    const refused = Model.assignProgram(workspace, { clientId: clients[0], programId: program, copyId: nextId("copy"), now: NOW }, options);
    assert.deepEqual([refused.ok, refused.code, refused.kind, refused.discards.directEdits], [false, "confirm-discard", "refresh", true]);
    assert.equal("workspace" in refused || "changes" in refused, false);
    assert.equal(JSON.stringify(workspace), before, "nothing changed");

    // Moving the client to another program, or to none, discards the same work and needs the same answer.
    const other = must(Model.saveProgram(workspace, { id: "program-other", ...distinctProgram("-b"), now: NOW }, options)).workspace;
    const replace = Model.previewAssign(other, { clientId: clients[0], programId: "program-other" });
    assert.deepEqual([replace.kind, replace.requiresConfirm, replace.discards.startingLoads], ["replace", true, [{ slotId: slot, openingKg: 50 }]]);
    assert.equal(replace.discards.removedSlotIds.length, trainingSlots(adjusted.definition).length);
    assert.equal(Model.assignProgram(other, { clientId: clients[0], programId: "program-other", copyId: nextId("copy"), now: NOW }, options).code, "confirm-discard");
    assert.equal(Model.assignProgram(other, { clientId: clients[0], programId: null }, options).code, "confirm-discard");
    assert.equal(Model.previewAssign(other, { clientId: clients[1], programId: "program-other" }).requiresConfirm, false, "another client is not affected");

    const confirmed = must(Model.assignProgram(workspace, { clientId: clients[0], programId: program, copyId: nextId("copy"), now: NOW, confirmDiscard: true }, options));
    assert.deepEqual([confirmed.kind, confirmed.discards.directEdits], ["refresh", true]);
    const refreshed = confirmed.workspace.programs[copyId];
    assert.deepEqual([refreshed.directEdits, refreshed.name], [false, seeded.programs[program].name], "the copy is the trainer's program again");
    assert.equal(trainingSlots(refreshed.definition).length, trainingSlots(seeded.programs[program].definition).length);
    assert.deepEqual(confirmed.workspace.clients[clients[0]].startingLoads, [{ slotId: slot, openingKg: 50 }], "a load whose slot survives stays");
    assert.equal(Model.previewAssign(workspace, { clientId: "nobody", programId: program }).code, "unknown-client");
  });

  test("the trainer can edit a client's copy directly; it stays that client's and keeps its ids", () => {
    const { workspace: seeded, clients, program, options } = seededWorkspace();
    let workspace = assign(seeded, options, clients[0], program);
    const copyId = workspace.clients[clients[0]].currentProgramId;
    const copy = clientProgram(workspace, clients[0]);
    workspace = must(Model.saveProgram(workspace, { id: copyId, ...copy, name: "Só do Bruno", now: NOW }, options)).workspace;
    assert.deepEqual([workspace.programs[copyId].clientId, workspace.programs[copyId].sourceProgramId, workspace.programs[copyId].name], [clients[0], program, "Só do Bruno"]);
    assert.deepEqual(trainingSlots(workspace.programs[copyId].definition).map((slot) => slot.id), trainingSlots(copy.definition).map((slot) => slot.id));
    assert.equal(workspace.programs[program].name, seeded.programs[program].name);
  });
});

describe("receiving a training update", () => {
  test("two clients on the same program: each update is matched to its own client", () => {
    const { workspace: seeded, clients, program, options } = seededWorkspace();
    let workspace = handOff(seeded, options, clients[0], program);
    workspace = handOff(workspace, options, clients[1], program, "BBBBBBBBBBBBBBBBBBBBBA");
    const fromFirst = trainingUpdate({ program: clientProgram(workspace, clients[0]) });
    const fromSecond = trainingUpdate({ program: clientProgram(workspace, clients[1]), sessionPrefix: "t", seed: 7 });
    const second = must(Model.receiveUpdate(workspace, { id: "update-2", document: fromSecond.value, now: NOW }, options));
    assert.deepEqual([second.clientId, second.match, second.duplicate], [clients[1], "exact", false]);
    const first = must(Model.receiveUpdate(second.workspace, { id: "update-1", document: fromFirst.value, recordId: RECORD_ID, expiresAt: sent().expiresAt, now: NOW }, options));
    assert.deepEqual([first.clientId, first.match], [clients[0], "exact"]);
    const record = first.workspace.updates["update-1"];
    assert.equal(record.sessionIds.length, 12);
    assert.deepEqual([record.firstDate, record.lastDate], ["2026-09-07", "2026-09-27"]);
    assert.deepEqual(first.changes.map(({ op, store, key }) => [op, store, key]), [["put", "updates", "update-1"], ["put", "updateBodies", "update-1"]]);
    assert.deepEqual(first.changes[1].value, fromFirst.value, "the body is the validated document");
    assert.equal("updateBodies" in first.workspace, false, "bodies are not part of the loaded workspace");
    assert.deepEqual(Model.updatesForClient(first.workspace, clients[0]).map((update) => update.id), ["update-1"]);
  });

  test("an update after the copy was refreshed, and one for a program the client edited in their app, still match that client", () => {
    const { workspace: seeded, clients, program, options } = seededWorkspace();
    let workspace = handOff(seeded, options, clients[0], program);
    workspace = handOff(workspace, options, clients[1], program, "BBBBBBBBBBBBBBBBBBBBBA");
    const sentToFirst = clientProgram(workspace, clients[0]);
    // The client removed one exercise in their app before sending.
    const edited = structuredClone(sentToFirst);
    const day = edited.definition.days.find((entry) => entry.kind === "training");
    day.slots = day.slots.slice(0, -1);
    const fromEdited = must(Model.receiveUpdate(workspace, { id: "update-a", document: trainingUpdate({ program: edited }).value, now: NOW }, options));
    assert.deepEqual([fromEdited.clientId, fromEdited.match], [clients[0], "overlap"]);
    // The trainer sends the same client the program again; an update under the earlier handoff still matches.
    workspace = handOff(workspace, options, clients[0], program, "CCCCCCCCCCCCCCCCCCCCCA");
    const late = must(Model.receiveUpdate(workspace, { id: "update-b", document: trainingUpdate({ program: sentToFirst }).value, now: NOW }, options));
    assert.deepEqual([late.clientId, late.match], [clients[0], "exact"]);
  });

  test("an update for a program the site never sent is held as unknown; once assigned, that client's next update matches", () => {
    const { workspace: seeded, clients, program, options } = seededWorkspace();
    const workspace = handOff(seeded, options, clients[0], program);
    // A program the client got elsewhere (shared from the app): the trainer's own slot ids, never handed off by the site.
    const elsewhere = distinctProgram("-app");
    const first = trainingUpdate({ program: elsewhere, weeks: 2 });
    const held = must(Model.receiveUpdate(workspace, { id: "update-1", document: first.value, now: NOW }, options));
    assert.deepEqual([held.clientId, held.match], [null, "unknown"]);
    assert.deepEqual(Model.unassignedUpdates(held.workspace).map((entry) => entry.id), ["update-1"]);
    assert.deepEqual(Model.updatesForClient(held.workspace, clients[1]), [], "held, and in nobody's history");
    assert.deepEqual(held.workspace.clients, workspace.clients, "receiving never changes a client or a program");
    assert.deepEqual(held.workspace.programs, workspace.programs);
    const assigned = must(Model.assignUpdate(held.workspace, { id: "update-1", clientId: clients[1] })).workspace;
    assert.deepEqual([assigned.updates["update-1"].clientId, assigned.updates["update-1"].match], [clients[1], "assigned"]);
    const next = trainingUpdate({ program: elsewhere, weeks: 4, lastSentAt: first.value.sessions.at(-1).completedAt });
    const matched = must(Model.receiveUpdate(assigned, { id: "update-2", document: next.value, now: NOW }, options));
    assert.deepEqual([matched.clientId, matched.match], [clients[1], "exact"], "the trainer is asked once");
    assert.equal(Model.assignUpdate(assigned, { id: "update-1", clientId: "nobody" }).code, "unknown-client");
    assert.equal(Model.validateSnapshot(matched.workspace, options, { bodies: false }).ok, true);
  });

  test("when two clients fit equally the update is held for the trainer to choose", () => {
    const { workspace: seeded, clients, options } = seededWorkspace();
    const elsewhere = distinctProgram("-app");
    let workspace = must(Model.receiveUpdate(seeded, { id: "update-1", document: trainingUpdate({ program: elsewhere, weeks: 1 }).value, now: NOW }, options)).workspace;
    workspace = must(Model.assignUpdate(workspace, { id: "update-1", clientId: clients[0] })).workspace;
    workspace = must(Model.receiveUpdate(workspace, { id: "update-2", document: trainingUpdate({ program: elsewhere, weeks: 1, sessionPrefix: "t", seed: 9 }).value, now: NOW }, options)).workspace;
    workspace = must(Model.assignUpdate(workspace, { id: "update-2", clientId: clients[1] })).workspace;
    const third = must(Model.receiveUpdate(workspace, { id: "update-3", document: trainingUpdate({ program: elsewhere, weeks: 1, sessionPrefix: "u", seed: 11 }).value, now: NOW }, options));
    assert.deepEqual([third.clientId, third.match], [null, "ambiguous"]);
    assert.deepEqual(third.workspace.updates["update-3"].candidates, [...clients].sort());
  });

  test("an invalid, newer or foreign document stores nothing", () => {
    const { workspace: seeded, clients, program, options } = seededWorkspace();
    const workspace = handOff(seeded, options, clients[0], program);
    const good = trainingUpdate({ program: clientProgram(workspace, clients[0]) }).value;
    const cases = [
      [{ ...good, version: 2 }, "unsupported-version"],
      [{ ...good, kind: Docs.HANDOFF_KIND }, "unsupported-kind"],
      [{ ...good, bodyweight: 82 }, "invalid-schema"],
      [{ ...good, sessions: [{ ...good.sessions[0], sets: [{ ...good.sessions[0].sets[0], bodyweight: 82 }] }] }, "invalid-schema"],
      [null, "invalid-schema"],
    ];
    for (const [document, code] of cases) {
      const refused = Model.receiveUpdate(workspace, { id: "update-x", document, now: NOW }, options);
      assert.equal(refused.ok, false);
      assert.equal(refused.code, code);
      assert.equal("workspace" in refused || "changes" in refused, false, "no workspace and no changes on failure");
    }
  });

  test("the same update opened twice is held once", () => {
    const { workspace: seeded, clients, program, options } = seededWorkspace();
    const workspace = handOff(seeded, options, clients[0], program);
    const update = trainingUpdate({ program: clientProgram(workspace, clients[0]) });
    const first = must(Model.receiveUpdate(workspace, { id: "update-1", document: update.value, now: NOW }, options));
    const again = must(Model.receiveUpdate(first.workspace, { id: "update-2", document: structuredClone(update.value), now: NOW }, options));
    assert.deepEqual([again.duplicate, again.id, again.changes.length], [true, "update-1", 0]);
    assert.equal(again.workspace, first.workspace);
  });

  test("removing a client removes their handoff records and updates, and nothing of anyone else", () => {
    const { workspace: seeded, clients, program, options } = seededWorkspace();
    let workspace = handOff(seeded, options, clients[0], program);
    workspace = handOff(workspace, options, clients[1], program, "BBBBBBBBBBBBBBBBBBBBBA");
    workspace = must(Model.receiveUpdate(workspace, { id: "update-a", document: trainingUpdate({ program: clientProgram(workspace, clients[0]) }).value, now: NOW }, options)).workspace;
    workspace = must(Model.receiveUpdate(workspace, { id: "update-b", document: trainingUpdate({ program: clientProgram(workspace, clients[1]), sessionPrefix: "t" }).value, now: NOW }, options)).workspace;
    const removed = must(Model.removeClient(workspace, { id: clients[0] }));
    assert.deepEqual(Object.keys(removed.workspace.clients), [clients[1]]);
    assert.deepEqual(Object.keys(removed.workspace.updates), ["update-b"]);
    assert.deepEqual(Object.values(removed.workspace.programs).map((entry) => entry.clientId).sort(), [clients[1], null].sort(), "their copy goes; the trainer's program and the other client's copy stay");
    assert.deepEqual(Object.values(removed.workspace.handoffs).map((handoff) => handoff.clientId), [clients[1]]);
    assert.ok(removed.changes.some((change) => change.op === "delete" && change.store === "updateBodies" && change.key === "update-a"));
    assert.equal(Model.validateSnapshot(removed.workspace, options, { bodies: false }).ok, true);
  });
});

describe("the backup prompt after a new client", () => {
  const LATER = "2026-11-20T09:00:00.000Z";
  const flagged = (workspace) => Object.values(workspace.clients).filter((client) => Object.hasOwn(client, "backupPrompt")).map((client) => client.id).sort();

  test("it is set in the write that creates the client, and Not now clears only that client's", () => {
    const { workspace: seeded, options } = seededWorkspace();
    assert.deepEqual(flagged(seeded), [], "a client added without askBackup has no prompt");
    const added = must(Model.addClient(seeded, { id: "client-new", name: "Davi Rocha", now: NOW, askBackup: true }));
    assert.deepEqual(added.changes.map(({ op, store, key }) => [op, store, key]), [["put", "clients", "client-new"]], "one write: the client and its prompt");
    assert.equal(added.workspace.clients["client-new"].backupPrompt, true);
    const other = must(Model.addClient(added.workspace, { id: "client-other", name: "Eva Nunes", now: NOW, askBackup: true }));
    assert.equal(Model.validateSnapshot(other.workspace, options, { bodies: false }).ok, true);

    const dismissed = must(Model.dismissBackupPrompt(other.workspace, { id: "client-new" }));
    assert.deepEqual(dismissed.changes.map(({ op, store, key }) => [op, store, key]), [["put", "clients", "client-new"]]);
    assert.deepEqual(flagged(dismissed.workspace), ["client-other"], "only that client's prompt goes");
    assert.deepEqual(must(Model.dismissBackupPrompt(dismissed.workspace, { id: "client-new" })).changes, [], "dismissing again writes nothing");
    assert.equal(Model.dismissBackupPrompt(dismissed.workspace, { id: "nobody" }).code, "unknown-client");
  });

  test("a backup clears every prompt in the same transaction that records it", () => {
    const { workspace: seeded, clients } = seededWorkspace();
    let workspace = must(Model.addClient(seeded, { id: "client-new", name: "Davi Rocha", now: NOW, askBackup: true })).workspace;
    workspace = must(Model.addClient(workspace, { id: "client-other", name: "Eva Nunes", now: NOW, askBackup: true })).workspace;
    const backedUp = must(Model.markBackedUp(workspace, { now: LATER }));
    assert.deepEqual(backedUp.changes.map(({ store, key }) => store + ":" + key).sort(), ["clients:client-new", "clients:client-other", "meta:workspace"],
      "the time and the cleared prompts are one command, so they cannot disagree");
    assert.deepEqual(flagged(backedUp.workspace), []);
    assert.equal(backedUp.workspace.meta.lastBackupAt, LATER);
    assert.equal(backedUp.workspace.clients[clients[0]], workspace.clients[clients[0]], "clients without a prompt are not written");
  });

  test("a stored prompt is either absent or true", () => {
    const { workspace: seeded, clients, options } = seededWorkspace();
    for (const value of [false, "yes", 1, null]) {
      const broken = { ...seeded, clients: { ...seeded.clients, [clients[0]]: { ...seeded.clients[clients[0]], backupPrompt: value } } };
      assert.equal(Model.validateSnapshot(broken, options, { bodies: false }).ok, false, JSON.stringify(value));
    }
  });
});
