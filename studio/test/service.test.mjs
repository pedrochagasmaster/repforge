// The trainer site end to end without a screen: storage, a program handoff
// through a real local relay, a training update received back, backup
// round trip, storage loss and a full device, and the privacy rules.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { startRelay } from "../../services/trainer-relay/test/local-relay.mjs";
import { mountStudio } from "./ui-fixture.mjs";
import { Backup, Contract, Docs, Model, NOW, ROOT, Review, Service, Store, TRAINER, clientProgram, distinctProgram, fixture, programInput, trainingSlots, trainingUpdate } from "./fixtures.mjs";

const requireRoot = createRequire(import.meta.url);
const Transition = requireRoot(join(ROOT, "program-transition.js"));
const Compiler = requireRoot(join(ROOT, "program-compiler.js"));
const ProgramReview = requireRoot(join(ROOT, "program-review.js"));
const Metrics = requireRoot(join(ROOT, "exercise-metrics.js"));
const APP = "https://taurifer.com";
const STUDIO = "https://studio.taurifer.com";
let relay;
before(async () => { relay = await startRelay(); });
after(async () => { await relay?.stop(); });

function must(result) {
  assert.equal(result.ok, true, result.code + " " + JSON.stringify(result.issues || []));
  return result;
}

/** A workspace without the name an import gives it: an imported workspace is a new epoch on that device. */
function sameWorkspace(workspace) {
  return { ...workspace, meta: { ...workspace.meta, epoch: null } };
}

function memoryMarker() {
  const items = new Map();
  return { getItem: (key) => (items.has(key) ? items.get(key) : null), setItem: (key, value) => { items.set(key, String(value)); }, items };
}

// Ids are unique across every studio a test opens, as crypto.randomUUID is across tabs.
let ids = 0;
async function openStudio({ store = Store.createMemoryStore(), marker = memoryMarker(), origin = STUDIO, now = () => NOW } = {}) {
  const opened = must(await Service.open({
    store, marker, setupOptions: fixture().options,
    relay: { serviceOrigin: "https://relay.test", fetch: relay.fetchFrom("198.51.100.7", origin) },
    now, newId: () => "id-" + String(ids += 1).padStart(4, "0"),
  }));
  return { studio: opened.studio, store, marker };
}

/** A studio with a trainer, two clients and a program handed to the first with one starting load. */
async function studioWithHandoff(extra = {}) {
  const opened = await openStudio(extra);
  const { studio } = opened;
  must(await studio.setTrainer(TRAINER));
  const first = must(await studio.addClient({ name: "Bruno Lima", note: "Lesão antiga no ombro esquerdo" })).id;
  const second = must(await studio.addClient({ name: "Carla Dias", note: "Hérnia lombar em acompanhamento" })).id;
  const program = must(await studio.saveProgram(programInput())).id;
  must(await studio.assignProgram({ clientId: first, programId: program }));
  const slot = trainingSlots(clientProgram(studio.workspace, first).definition)[0].id;
  must(await studio.setStartingLoads({ clientId: first, startingLoads: [{ slotId: slot, openingKg: 42.5 }] }));
  const handoff = must(await studio.sendHandoff({ clientId: first, message: "Começa leve na primeira semana." }));
  return { ...opened, first, second, program, slot, handoff };
}

/** The client's app: encode an update with the app's encoder and send it to the trainer site's origin. */
async function clientSendsUpdate(options = {}) {
  const encoded = trainingUpdate(options);
  return must(await Docs.send(encoded, { serviceOrigin: "https://relay.test", linkBase: STUDIO + "/", fetch: relay.fetchFrom("203.0.113.9", APP) }));
}

describe("storage", () => {
  test("nothing is stored until the first write, and a reopened site loads exactly what was committed", async () => {
    const { studio, store, marker } = await openStudio();
    assert.equal(studio.isEmpty, true);
    assert.equal((await store.load()).empty, true, "opening the site writes nothing");
    assert.equal(marker.items.size, 0);
    must(await studio.addClient({ name: "Bruno Lima" }));
    const reopened = await openStudio({ store, marker });
    assert.deepEqual(reopened.studio.workspace, studio.workspace);
    assert.equal(reopened.studio.storageWasCleared, false);
    assert.deepEqual(JSON.parse(marker.items.get(Store.MARKER_KEY)), { createdAt: NOW, lastBackupAt: null }, "the marker holds two times and no names");
  });

  test("a refused command changes neither memory nor the device", async () => {
    const { studio, store } = await openStudio();
    must(await studio.addClient({ name: "Bruno Lima" }));
    const before = JSON.stringify((await store.exportAll()).workspace);
    assert.equal((await studio.addClient({ name: "   " })).code, "invalid-client");
    assert.equal((await studio.saveProgram(programInput({ settings: { theme: "dark" } }))).code, "invalid-program");
    assert.equal(JSON.stringify((await store.exportAll()).workspace), before);
    assert.equal(Object.keys(studio.workspace.clients).length, 1);
  });

  test("cleared storage boots empty, says the data was cleared, and a backup restores everything", async () => {
    const { studio, store, marker, first } = await studioWithHandoff();
    const link = (await clientSendsUpdate({ program: clientProgram(studio.workspace, first) })).link;
    must(await studio.receiveUpdate(link));
    const before = (await store.exportAll()).workspace;
    const backup = must(await studio.exportBackup());
    await store.clear(); // the browser evicted the database, or the trainer cleared site data
    const cleared = await openStudio({ store, marker });
    assert.equal(cleared.studio.isEmpty, true);
    assert.equal(cleared.studio.storageWasCleared, true, "the marker outlived the database");
    const fresh = await openStudio();
    assert.equal(fresh.studio.storageWasCleared, false, "a first visit is not a loss");
    must(await cleared.studio.importBackup(backup.text));
    assert.deepEqual(sameWorkspace((await store.exportAll()).workspace), sameWorkspace(before), "every record is back, update bodies included");
    assert.equal(must(await cleared.studio.reviewClient(first)).review.attendance.length, 3);
  });

  test("a device whose data was cleared stays marked as lost after a link is opened on it, until a backup is imported or the trainer starts empty", async () => {
    const { studio, store, marker, first } = await studioWithHandoff();
    const link = (await clientSendsUpdate({ program: clientProgram(studio.workspace, first) })).link;
    const backup = must(await studio.exportBackup());
    await store.clear();
    const lost = await openStudio({ store, marker });
    assert.deepEqual([lost.studio.isEmpty, lost.studio.lostBefore], [true, true]);
    must(await lost.studio.receiveUpdate(link)); // Continue in this browser: the first write creates a new workspace
    assert.deepEqual([lost.studio.isEmpty, lost.studio.lostBefore], [false, true], "opening sessions does not answer the loss");
    const reopened = await openStudio({ store, marker });
    assert.deepEqual([reopened.studio.isEmpty, reopened.studio.lostBefore], [false, true], "and it is still known after a reload");
    assert.equal((await reopened.studio.storageStatus()).hadDataBefore, true);
    must(await reopened.studio.setTrainer(TRAINER));
    assert.equal((await openStudio({ store, marker })).studio.lostBefore, true, "a later write keeps it");
    must(await reopened.studio.importBackup(backup.text));
    assert.equal(reopened.studio.lostBefore, false, "a backup imported answers it");
    assert.equal((await openStudio({ store, marker })).studio.lostBefore, false);

    await store.clear();
    const again = await openStudio({ store, marker });
    must(await again.studio.receiveUpdate(link));
    again.studio.dismissLost();
    assert.equal(again.studio.lostBefore, false, "Start with an empty list answers it");
    assert.equal((await openStudio({ store, marker })).studio.lostBefore, false);
    assert.equal((await openStudio()).studio.lostBefore, false, "a first visit is not a loss");
  });

  test("the storage status tells a screen what it needs: last backup, persistence, installed, and data that was lost", async () => {
    const store = Store.createMemoryStore();
    const marker = memoryMarker();
    const open = async (installed) => must(await Service.open({ store, marker, setupOptions: fixture().options, now: () => NOW,
      newId: () => "id-" + Math.random().toString(36).slice(2), installedAsApp: () => installed })).studio;
    let studio = await open(false);
    assert.deepEqual(await studio.storageStatus(), { ok: true, hadDataBefore: false, isEmpty: true, lastBackupAt: null,
      persisted: false, installedAsApp: false, usage: (await store.estimate()).usage, quota: null });
    must(await studio.addClient({ name: "Bruno Lima" }));
    assert.equal((await studio.storageStatus()).lastBackupAt, null, "never backed up");
    must(await studio.exportBackup());
    assert.equal((await studio.storageStatus()).lastBackupAt, NOW);
    await store.clear();
    studio = await open(true);
    const lost = await studio.storageStatus();
    assert.deepEqual([lost.hadDataBefore, lost.isEmpty, lost.lastBackupAt, lost.installedAsApp], [true, true, NOW, true],
      "after a loss the site still knows a backup exists and when it was made");
    assert.deepEqual(await studio.requestPersistence(), { ok: true, persisted: false }, "persistence is asked for, never assumed");
  });

  test("a second tab holding an older workspace cannot overwrite the first tab's write: refused whole as stale", async () => {
    const first = await studioWithHandoff();
    const store = first.store;
    // A second tab opens the same device and loads the same workspace.
    const second = await openStudio({ store, marker: first.marker });
    const clientId = first.first;
    must(await first.studio.editClient({ id: clientId, note: "Escrito na primeira aba" }));
    const before = JSON.stringify((await store.exportAll()).workspace);
    const memory = JSON.stringify(second.studio.workspace);

    assert.deepEqual(await second.studio.editClient({ id: clientId, name: "Renomeado na segunda aba" }), { ok: false, code: "stale" });
    // A command that touches several records, one of them stale, writes none of them.
    assert.deepEqual(await second.studio.removeClient({ id: clientId }), { ok: false, code: "stale" });
    assert.equal(JSON.stringify((await store.exportAll()).workspace), before, "the first tab's write survives untouched");
    assert.equal(JSON.stringify(second.studio.workspace), memory, "the stale tab's memory did not move either");
    assert.equal((await store.exportAll()).workspace.clients[clientId].note, "Escrito na primeira aba");

    // Records the first tab did not touch are still writable from the second, and after a reload so is the rest.
    must(await second.studio.editClient({ id: first.second, note: "Outra cliente" }));
    must(await second.studio.reload());
    assert.equal(second.studio.workspace.clients[clientId].note, "Escrito na primeira aba");
    must(await second.studio.editClient({ id: clientId, name: "Bruno L." }));
    assert.deepEqual([(await store.exportAll()).workspace.clients[clientId].name, (await store.exportAll()).workspace.clients[clientId].note], ["Bruno L.", "Escrito na primeira aba"]);
    // And now the first tab is the stale one.
    assert.equal((await first.studio.editClient({ id: clientId, note: "x" })).code, "stale");
  });

  test("two tabs that both start on an empty device do not create two workspaces; a tab from before a backup import cannot write", async () => {
    const store = Store.createMemoryStore();
    const a = await openStudio({ store });
    const b = await openStudio({ store });
    must(await a.studio.addClient({ name: "Bruno Lima" }));
    assert.deepEqual(await b.studio.addClient({ name: "Carla Dias" }), { ok: false, code: "stale" });
    assert.equal(Object.keys((await store.exportAll()).workspace.clients).length, 1);
    must(await b.studio.reload());
    const added = must(await b.studio.addClient({ name: "Carla Dias" }));
    must(await a.studio.reload());
    const backup = must(await a.studio.exportBackup());
    must(await b.studio.reload());
    must(await b.studio.importBackup(backup.text));
    const before = JSON.stringify((await store.exportAll()).workspace);
    // Tab a still holds the workspace from before the import. Its revisions may even match by number; the epoch does not.
    assert.deepEqual(await a.studio.editClient({ id: added.id, note: "da aba antiga" }), { ok: false, code: "stale" });
    assert.deepEqual(await a.studio.addClient({ name: "Novo na aba antiga" }), { ok: false, code: "stale" });
    assert.equal(JSON.stringify((await store.exportAll()).workspace), before);
  });

  test("a full device refuses the write whole: nothing is partly stored and memory does not move", async () => {
    const { studio, store, first } = await studioWithHandoff({ store: Store.createMemoryStore({ quotaBytes: 350_000 }) });
    const link = (await clientSendsUpdate({ program: clientProgram(studio.workspace, first) })).link;
    const before = JSON.stringify((await store.exportAll()).workspace);
    const refused = await studio.receiveUpdate(link);
    assert.deepEqual(refused, { ok: false, code: "storage-full", expiresAt: refused.expiresAt });
    assert.equal(typeof refused.expiresAt, "string", "the screen can say until when the link still works");
    assert.equal(JSON.stringify((await store.exportAll()).workspace), before, "no update record without its body, and no body without its record");
    assert.deepEqual(Object.keys(studio.workspace.updates), []);
    assert.equal(must(await studio.exportBackup()).text.length > 1000, true, "export only reads, so it still works when the device is full");
    assert.equal((await studio.reviewClient(first)).review.attendance.length, 0);
  });

  test("data written by a newer site is left alone: the site refuses to open it", async () => {
    const { store } = await studioWithHandoff();
    const all = (await store.exportAll()).workspace;
    const newer = { ...all, schema: Model.SCHEMA + 1, meta: { ...all.meta, schema: Model.SCHEMA + 1, futureField: true } };
    await store.replaceAll(newer);
    const opened = await Service.open({ store, setupOptions: fixture().options });
    assert.deepEqual(opened, { ok: false, code: "newer-schema" });
    assert.equal((await store.apply([{ op: "delete", store: "clients", key: "id-0001" }])).code, "newer-schema", "and nothing can write over it");
  });

  test("a stored record that no longer validates is reported and left exactly as it is", async () => {
    const { store } = await studioWithHandoff();
    const all = (await store.exportAll()).workspace;
    const client = Object.values(all.clients)[0];
    await store.apply([{ op: "put", store: "clients", key: client.id, value: { ...client, startingLoads: "corrupt" } }]);
    const before = JSON.stringify((await store.exportAll()).workspace);
    const opened = await Service.open({ store, setupOptions: fixture().options });
    assert.equal(opened.ok, false);
    assert.equal(opened.code, "invalid-stored-data");
    assert.equal(JSON.stringify((await store.exportAll()).workspace), before);
  });
});

describe("refreshing a client's program", () => {
  test("direct edits are reported and kept unless the trainer confirms discarding them", async () => {
    const { studio, store, first, program } = await studioWithHandoff();
    const copyId = studio.workspace.clients[first].currentProgramId;
    must(await studio.saveProgram({ id: copyId, ...clientProgram(studio.workspace, first), name: "Ajustado para o Bruno" }));
    const preview = must(studio.previewAssignProgram({ clientId: first, programId: program }));
    assert.deepEqual([preview.kind, preview.requiresConfirm, preview.discards.directEdits], ["refresh", true, true]);
    const before = JSON.stringify((await store.exportAll()).workspace);
    const refused = await studio.assignProgram({ clientId: first, programId: program });
    assert.deepEqual([refused.ok, refused.code, refused.discards.directEdits], [false, "confirm-discard", true]);
    assert.equal(JSON.stringify((await store.exportAll()).workspace), before, "the trainer's adjustment is still on the device");
    assert.equal(studio.workspace.programs[copyId].name, "Ajustado para o Bruno");
    must(await studio.assignProgram({ clientId: first, programId: program, confirmDiscard: true }));
    assert.deepEqual([studio.workspace.programs[copyId].directEdits, studio.workspace.programs[copyId].name], [false, studio.workspace.programs[program].name]);
  });
});

describe("program handoff through the relay", () => {
  test("the client's app opens the link and reads the program, starting loads, message and trainer", async () => {
    const { studio, handoff, first, slot, program } = await studioWithHandoff();
    assert.equal(handoff.link.startsWith(APP + "/#r="), true, "a handoff opens in the app");
    assert.equal(handoff.recorded, true);
    const opened = must(await Docs.receive(handoff.link, Docs.HANDOFF_KIND, fixture().options,
      { serviceOrigin: "https://relay.test", fetch: relay.fetchFrom("203.0.113.9", APP) }));
    assert.deepEqual(opened.value.startingLoads, [{ slotId: slot, openingKg: 42.5 }]);
    assert.equal(opened.value.message, "Começa leve na primeira semana.");
    assert.deepEqual(opened.value.trainer, TRAINER);
    assert.deepEqual(opened.value.program.definition, clientProgram(studio.workspace, first).definition, "the client's own copy travels");
    assert.notDeepEqual(opened.value.program.definition, studio.workspace.programs[program].definition);
    const [record] = Model.handoffsForClient(studio.workspace, first);
    assert.equal(record.recordId, Contract.parseLocator(handoff.link).id, "the record id is kept for a later withdraw");
    assert.equal(record.expiresAt, handoff.expiresAt);
  });

  test("the link and its key exist only in the returned value: not on the device, not in memory, not in a backup", async () => {
    const { studio, store, handoff } = await studioWithHandoff();
    const key = Contract.parseLocator(handoff.link).key;
    const stored = JSON.stringify((await store.exportAll()).workspace);
    const backup = must(await studio.exportBackup()).text;
    for (const [where, text] of [["store", stored], ["memory", JSON.stringify(studio.workspace)], ["backup", backup]]) {
      assert.equal(text.includes(key), false, "key in " + where);
      assert.equal(text.includes("#r="), false, "link in " + where);
    }
  });

  test("when the relay refuses, nothing is recorded and no link exists", async () => {
    const down = await startRelay({ RELAY_KILL_SWITCH: "true" });
    try {
      const store = Store.createMemoryStore();
      const opened = must(await Service.open({ store, setupOptions: fixture().options, now: () => NOW,
        newId: (() => { let n = 0; return () => "id-" + (n += 1); })(),
        relay: { serviceOrigin: "https://relay.test", fetch: down.fetchFrom("198.51.100.7", STUDIO) } }));
      const { studio } = opened;
      const client = must(await studio.addClient({ name: "Bruno Lima" })).id;
      const program = must(await studio.saveProgram(programInput())).id;
      must(await studio.assignProgram({ clientId: client, programId: program }));
      const refused = await studio.sendHandoff({ clientId: client });
      assert.equal(refused.ok, false);
      assert.equal("link" in refused, false);
      assert.deepEqual(studio.workspace.handoffs, {});
      assert.deepEqual((await store.exportAll()).workspace.handoffs, {});
    } finally {
      await down.stop();
    }
  });
});

describe("training update through the relay", () => {
  test("an update link is decoded, validated, matched to the client it came from and stored", async () => {
    const { studio, store, first } = await studioWithHandoff();
    const sent = await clientSendsUpdate({ program: clientProgram(studio.workspace, first) });
    assert.equal(sent.link.startsWith(STUDIO + "/#r="), true, "an update opens on the trainer site");
    const received = must(await studio.receiveUpdate(sent.link));
    assert.deepEqual([received.clientId, received.match, received.duplicate], [first, "exact", false]);
    const all = (await store.exportAll()).workspace;
    assert.deepEqual(all.updateBodies[received.id], trainingUpdate({ program: clientProgram(studio.workspace, first) }).value, "the stored body is the validated document");
    assert.equal(all.updates[received.id].recordId, sent.id);
    const review = must(await studio.reviewClient(first)).review;
    assert.deepEqual(review.attendance.map((row) => [row.planned, row.done]), [[4, 4], [4, 4], [4, 4]]);
    assert.equal(must(await studio.receiveUpdate(sent.link)).duplicate, true, "the same link opened on a second visit adds nothing");
    assert.equal(Object.keys((await store.exportAll()).workspace.updates).length, 1);
  });

  test("a session the client edited and sent again: the most recently received copy is the one in the review", async () => {
    let time = NOW;
    const { studio, first } = await studioWithHandoff({ now: () => time });
    const program = clientProgram(studio.workspace, first);
    const edited = "2026-09-16"; // a session in the second week
    // Received first: weeks two and three, with the session as it was first logged.
    const weekOne = trainingUpdate({ program, weeks: 1 }).value.sessions.at(-1).completedAt;
    const earlier = await clientSendsUpdate({ program, weeks: 3, lastSentAt: weekOne });
    must(await studio.receiveUpdate(earlier.link));
    const original = must(await studio.reviewClient(first)).review.sessionNotes.find((note) => note.date === edited);
    // Received later: all three weeks again, after the client corrected that session in History.
    time = "2026-11-29T09:00:00.000Z";
    const later = await clientSendsUpdate({ program, weeks: 3, mutateLog: (log) => log.map((row) => (
      row.date === edited ? { ...row, notes: "Corrigido: senti o joelho, parei na segunda série.", load: row.load === null ? null : 7.5 } : row)) });
    must(await studio.receiveUpdate(later.link));
    assert.equal(Object.keys(studio.workspace.updates).length, 2, "an overlapping update is a second update, not a duplicate");
    const review = must(await studio.reviewClient(first)).review;
    const note = review.sessionNotes.find((entry) => entry.date === edited);
    assert.equal(note.text, "Corrigido: senti o joelho, parei na segunda série.", "the corrected session, not the first copy");
    assert.notEqual(original?.text, note.text);
    assert.deepEqual(review.attendance.map((row) => [row.planned, row.done]), [[4, 4], [4, 4], [4, 4]], "each session still counts once");
    assert.deepEqual(review.attendance.flatMap((row) => row.sessions.map((session) => session.date)),
      [...review.attendance.flatMap((row) => row.sessions.map((session) => session.date))].sort(), "and the history stays in date order");
  });

  test("a corrected update for the exact same sessions replaces stale values in the review", async () => {
    let time = NOW;
    const { studio, first } = await studioWithHandoff({ now: () => time });
    const program = clientProgram(studio.workspace, first);
    const edited = "2026-09-07";
    const initial = await clientSendsUpdate({ program, weeks: 1 });
    const firstRecv = must(await studio.receiveUpdate(initial.link));
    assert.equal(firstRecv.duplicate, false);
    // Exact replay is still a duplicate.
    assert.equal(must(await studio.receiveUpdate(initial.link)).duplicate, true);
    // Client corrects a note and load for the exact same week/sessions and sends again.
    time = "2026-11-29T10:00:00.000Z";
    const corrected = await clientSendsUpdate({
      program,
      weeks: 1,
      mutateLog: (log) => log.map((row) => (
        row.date === edited ? { ...row, notes: "Carga corrigida na segunda tentativa.", load: row.load === null ? null : 99.5 } : row)),
    });
    const secondRecv = must(await studio.receiveUpdate(corrected.link));
    assert.equal(secondRecv.duplicate, false);
    assert.equal(Object.keys(studio.workspace.updates).length, 2);
    const review = must(await studio.reviewClient(first)).review;
    assert.equal(review.sessionNotes.find((entry) => entry.date === edited)?.text, "Carga corrigida na segunda tentativa.");
  });

  test("an update from a program nobody was sent is held as unknown until the trainer assigns it", async () => {
    const { studio, second } = await studioWithHandoff();
    const sent = await clientSendsUpdate({ program: distinctProgram("-x") });
    const received = must(await studio.receiveUpdate(sent.link));
    assert.deepEqual([received.clientId, received.match], [null, "unknown"]);
    assert.deepEqual(Model.unassignedUpdates(studio.workspace).map((update) => update.id), [received.id]);
    assert.equal(must(await studio.reviewClient(second)).review.attendance.length, 0, "it is in nobody's review yet");
    must(await studio.assignUpdate({ id: received.id, clientId: second }));
    assert.equal(must(await studio.reviewClient(second)).review.attendance.length, 3);
  });

  test("a wrong key, a handoff link, an unknown record, a broken link and a newer document store nothing", async () => {
    const { studio, store, handoff } = await studioWithHandoff();
    const sent = await clientSendsUpdate();
    const { id, key } = Contract.parseLocator(sent.link);
    const wrongKey = STUDIO + "/#r=" + id + "." + (key[0] === "A" ? "B" : "A") + key.slice(1);
    const newer = must(await Docs.send({ ok: true, text: JSON.stringify({ ...trainingUpdate().value, version: 2 }) },
      { serviceOrigin: "https://relay.test", linkBase: STUDIO + "/", fetch: relay.fetchFrom("203.0.113.9", APP) }));
    const before = JSON.stringify((await store.exportAll()).workspace);
    const cases = [
      [wrongKey, "decrypt-failed"],
      [handoff.link, "unsupported-kind"],
      [STUDIO + "/#r=" + "A".repeat(22) + "." + key, "unavailable"],
      [STUDIO + "/#r=broken", "invalid-link"],
      ["", "invalid-link"],
      [newer.link, "unsupported-version"],
    ];
    for (const [link, code] of cases) {
      assert.deepEqual(await studio.receiveUpdate(link), { ok: false, code }, code);
    }
    assert.equal(JSON.stringify((await store.exportAll()).workspace), before, "the device is exactly as it was");
    assert.deepEqual(studio.workspace.updates, {});
  });
});

describe("starting a program from one of the trainer's programs", () => {
  test("the copy is stored as a new program of the trainer's and reloads as stored; nothing else is written", async () => {
    const { studio, store, marker, program, first } = await studioWithHandoff();
    const before = (await store.exportAll()).workspace;
    const copied = must(await studio.copyProgram({ sourceId: program, name: "Full body (cópia)" }));
    const after = (await store.exportAll()).workspace;
    assert.equal(after.programs[copied.id].name, "Full body (cópia)");
    assert.deepEqual(after.programs[copied.id].definition, before.programs[program].definition);
    assert.deepEqual(after.programs[program], before.programs[program], "the source is untouched");
    assert.deepEqual(after.programs[before.clients[first].currentProgramId], before.programs[before.clients[first].currentProgramId], "the client's copy is untouched");
    assert.deepEqual((await openStudio({ store, marker })).studio.workspace.programs[copied.id], studio.workspace.programs[copied.id]);
  });
});

describe("reviewing a client and sending an update", () => {
  test("Review refuses malformed stored bodies, non-calendar days and summaries that disagree", async (t) => {
    const { studio, store, first } = await studioWithHandoff();
    const received = must(await studio.receiveUpdate((await clientSendsUpdate({ program: clientProgram(studio.workspace, first), weeks: 1 })).link));
    const original = must(await store.exportAll()).workspace;
    for (const [name, corrupt] of [
      ["missing program and sessions", (snapshot) => { snapshot.updateBodies[received.id] = {}; }],
      ["impossible date", (snapshot) => {
        const body = snapshot.updateBodies[received.id];
        for (const session of body.sessions) session.date = "2026-02-30";
        Object.assign(snapshot.updates[received.id], Model.describeUpdateBody(body));
      }],
      ["non-date", (snapshot) => {
        const body = snapshot.updateBodies[received.id];
        for (const session of body.sessions) session.date = "not-a-date";
        Object.assign(snapshot.updates[received.id], Model.describeUpdateBody(body));
      }],
      ["session summary mismatch", (snapshot) => { snapshot.updates[received.id].sessionIds.pop(); }],
    ]) {
      await t.test(name, async () => {
        const damaged = structuredClone(original);
        corrupt(damaged);
        must(await store.replaceAll(damaged));
        const { studio: reopened } = await openStudio({ store });
        assert.equal((await reopened.reviewClient(first)).code, "invalid-stored-data");
        const ui = mountStudio(reopened);
        await ui.click("open-client", { id: first });
        await new Promise(setImmediate);
        assert.equal(ui.screen, "refused:invalid-stored-data");
        assert.deepEqual(must(await store.exportAll()).workspace, damaged);
      });
    }
  });

  test("Create a new link from Review retries only over the relay and sends the saved update message", async () => {
    let time = NOW;
    const { studio, store, first } = await studioWithHandoff({ now: () => time });
    time = "2026-11-29T09:00:00.000Z";
    must(await studio.receiveUpdate((await clientSendsUpdate({ program: clientProgram(studio.workspace, first), weeks: 1 })).link));
    const draft = "Keep this for the update";
    must(await studio.setUpdateMessage({ clientId: first, message: draft }));
    time = "2026-11-29T10:00:00.000Z";
    // An unrelated send must leave the update draft in the store.
    must(await studio.sendHandoff({ clientId: first, message: "Another message" }));
    let offline = true;
    const reopened = must(await Service.open({ store, now: () => time, setupOptions: fixture().options,
      relay: { serviceOrigin: "https://relay.test", fetch: (...args) => {
        if (offline) throw new Error("relay offline");
        return relay.fetchFrom("198.51.100.7", STUDIO)(...args);
      } } })).studio;
    const ui = mountStudio(reopened);
    await ui.click("open-client", { id: first });
    await new Promise(setImmediate);
    await ui.clickLabel("Create a new link");
    await ui.click("update-create");
    assert.equal(ui.screen, "update:unavailable");
    assert.doesNotMatch(ui.html, /data-act="(?:share-file|copy|share)"/u);
    assert.equal(must(await store.load()).workspace.clients[first].updateMessage, draft);
    offline = false;
    await ui.click("update-retry");
    assert.equal(ui.screen, "update:ready");
    const record = Model.handoffsForClient(reopened.workspace, first).at(-1);
    assert.equal(record.message, draft);
    assert.equal(must(await store.load()).workspace.clients[first].updateMessage, undefined);
  });

  for (const trainerRenames of [false, true]) {
    test(`Create a new link after a client day rename ${trainerRenames ? "shows and sends the trainer's rename" : "keeps the client's day name"}`, async () => {
      let time = NOW;
      const { studio, first } = await studioWithHandoff({ now: () => time });
      const trained = clientProgram(studio.workspace, first);
      trained.definition = structuredClone(trained.definition);
      trained.definition.days[0].name = "Client day";
      const otherDay = trained.definition.days.findIndex((day, index) => index > 0 && day.kind === "training");
      time = "2026-11-29T09:00:00.000Z";
      must(await studio.receiveUpdate((await clientSendsUpdate({ program: trained, weeks: 1 })).link));
      if (trainerRenames) {
        time = "2026-11-29T10:00:00.000Z";
        const definition = structuredClone(trained.definition);
        definition.days[0].name = "Trainer day";
        must(await studio.saveProgram({ ...trained, id: studio.workspace.clients[first].currentProgramId, definition }));
        trained.definition.days[otherDay].name = "Client's other day";
        time = "2026-11-29T11:00:00.000Z";
        must(await studio.receiveUpdate((await clientSendsUpdate({ program: trained, weeks: 1,
          start: "2026-09-14T18:00:00.000Z", sessionPrefix: "later" })).link));
      }
      let link;
      const ui = mountStudio({ ...studio, get workspace() { return studio.workspace; }, async sendHandoff(input) {
        const result = await studio.sendHandoff(input);
        link = result.link;
        return result;
      } });
      await ui.click("open-client", { id: first });
      await new Promise(setImmediate);
      await ui.clickLabel("Create a new link");
      const preview = ui.html;
      await ui.click("update-create");
      assert.equal(ui.screen, "update:ready");
      const opened = must(await Docs.receive(link, Docs.HANDOFF_KIND, fixture().options,
        { serviceOrigin: "https://relay.test", fetch: relay.fetchFrom("192.0.2.12", APP) }));
      assert.equal(opened.value.program.definition.days[0].name, trainerRenames ? "Trainer day" : "Client day");
      assert.equal(opened.value.program.definition.days[otherDay].name, trained.definition.days[otherDay].name);
      if (trainerRenames) {
        assert.match(preview, />1 change</u);
        assert.match(preview, /Trainer day/u);
        assert.match(preview, /<s>Client day<\/s>/u);
      } else {
        assert.match(preview, />0 changes</u);
      }
    });
  }

  for (const [scenario, expectedTitle, expectedDay, cycles, changes, conflict] of [
    ["client title rename", "Client program title", "Upper A", 7, "0 changes", false],
    ["trainer block resize and client day rename", "Compact four-day", "Client day", 6, "1 change", false],
    ["competing program titles", "Trainer program title", "Upper A", 7, "1 change", true],
  ]) {
    test(`Create a new link after ${scenario}`, async () => {
      let time = NOW;
      const { studio, first } = await studioWithHandoff({ now: () => time });
      const base = clientProgram(studio.workspace, first);
      const id = studio.workspace.clients[first].currentProgramId;
      time = "2026-11-29T09:00:00.000Z";
      must(await studio.receiveUpdate((await clientSendsUpdate({ program: base, weeks: 1 })).link));

      time = "2026-11-29T10:00:00.000Z";
      const trained = structuredClone(base);
      if (cycles === 6) {
        const adjusted = structuredClone(base);
        adjusted.definition.cycles = 6;
        for (const slot of trainingSlots(adjusted.definition)) slot.prescriptionsByCycle.length = 6;
        must(await studio.saveProgram({ ...adjusted, id }));
        trained.definition.days[0].name = "Client day";
      } else {
        trained.name = "Client program title";
        if (conflict) must(await studio.saveProgram({ ...base, id, name: "Trainer program title" }));
      }
      time = "2026-11-29T11:00:00.000Z";
      must(await studio.receiveUpdate((await clientSendsUpdate({ program: trained, weeks: 1,
        start: "2026-09-14T18:00:00.000Z", sessionPrefix: "later" })).link));

      let link;
      const ui = mountStudio({ ...studio, get workspace() { return studio.workspace; }, async sendHandoff(input) {
        const result = await studio.sendHandoff(input);
        link = result.link;
        return result;
      } });
      await ui.click("open-client", { id: first });
      await new Promise(setImmediate);
      await ui.clickLabel("Create a new link");
      const preview = ui.html;
      await ui.click("update-create");
      assert.equal(ui.screen, "update:ready");
      const { options } = fixture();
      const opened = must(await Docs.receive(link, Docs.HANDOFF_KIND, options,
        { serviceOrigin: "https://relay.test", fetch: relay.fetchFrom("192.0.2.12", APP) }));
      const { name, definition, customExercises } = opened.value.program;
      assert.deepEqual([name, definition.days[0].name, definition.cycles], [expectedTitle, expectedDay, cycles]);
      assert.equal(Compiler.validateProgramDefinition(definition, options.catalogSnapshot, customExercises || []).ok, true);
      assert.equal(preview.includes('data-role="client-changed"'), conflict);
      assert.equal(preview.includes(`>${changes}<`), true, `preview shows ${changes}`);
    });
  }

  test("the review carries every session once, newest first, with the program it was logged under, and the latest program", async () => {
    let time = NOW;
    const { studio, first } = await studioWithHandoff({ now: () => time });
    const program = clientProgram(studio.workspace, first);
    const weekOne = trainingUpdate({ program, weeks: 1 }).value.sessions.at(-1).completedAt;
    must(await studio.receiveUpdate((await clientSendsUpdate({ program, weeks: 1 })).link));
    time = "2026-11-29T09:00:00.000Z";
    must(await studio.receiveUpdate((await clientSendsUpdate({ program, weeks: 3, lastSentAt: weekOne })).link));
    const read = must(await studio.reviewClient(first));
    const all = trainingUpdate({ program, weeks: 3 }).value.sessions;
    assert.deepEqual(read.sessions.map((entry) => entry.session.id), all.map((session) => session.id).reverse(), "each session once, the newest first");
    assert.deepEqual(read.sessions[0].session, all.at(-1), "as the client logged it");
    assert.deepEqual(read.sessions[0].program.definition, program.definition);
    assert.deepEqual(read.program.definition, program.definition, "the program the client trained with last");
    assert.deepEqual(read.received.map((entry) => [entry.receivedAt, entry.program.definition]), [[NOW, program.definition], ["2026-11-29T09:00:00.000Z", program.definition]],
      "each received program with when it arrived, oldest first: what the trainer adjusted from at the time");
    assert.deepEqual(read.review, Review.reviewClient([trainingUpdate({ program, weeks: 3 }).value]));
    const empty = must(await studio.reviewClient(studio.workspace.clients && Object.keys(studio.workspace.clients).find((id) => id !== first)));
    assert.deepEqual([empty.sessions, empty.program, empty.received], [[], null, []], "a client with no sessions has none and no program from them");
  });

  test("adjust, keep the message, send: the client's app reads an update that keeps their slots and shows the swap", async () => {
    let time = NOW;
    const { studio, store, first } = await studioWithHandoff({ now: () => time });
    const sent = await clientSendsUpdate({ program: clientProgram(studio.workspace, first) });
    must(await studio.receiveUpdate(sent.link));
    const { program: trained } = must(await studio.reviewClient(first));
    // The trainer swaps one exercise in the client's own copy, through the editor's own edit rule.
    const copy = structuredClone(studio.workspace.programs[studio.workspace.clients[first].currentProgramId]);
    const target = trainingSlots(copy.definition)[0];
    const was = target.exerciseId;
    const ctx = { compiler: Compiler, catalog: fixture().options.catalogSnapshot, metrics: Metrics, customDefinitions: copy.customExercises };
    const swap = Compiler.findSubstitutions(copy.definition, target.id, {}, ctx.catalog).map((item) => item.exerciseId).find((id) => id !== was);
    copy.definition = must(ProgramReview.applyEdit(copy.definition, { kind: "swap", slotId: target.id, exerciseId: swap }, ctx)).definition;
    must(await studio.saveProgram(copy));
    const diff = Transition.diffProgramDefinitions(trained.definition, studio.workspace.programs[copy.id].definition);
    assert.deepEqual(diff.changes.map((change) => [change.kind, change.slotId, change.previousExerciseId]), [["swapped", target.id, was]]);
    // The relay is down at first: the message is kept on this device, and nothing is recorded.
    must(await studio.setUpdateMessage({ clientId: first, message: "Trocamos um exercício. Me conta." }));
    assert.equal((await store.exportAll()).workspace.clients[first].updateMessage, "Trocamos um exercício. Me conta.");
    time = "2026-11-29T10:00:00.000Z";
    const handoffs = Object.keys(studio.workspace.handoffs).length;
    const link = must(await studio.sendHandoff({ clientId: first, message: studio.workspace.clients[first].updateMessage }));
    assert.equal(Object.keys(studio.workspace.handoffs).length, handoffs + 1);
    const record = Model.handoffsForClient(studio.workspace, first).at(-1);
    assert.equal(Model.handoffKind(studio.workspace, record), "update");
    assert.equal("updateMessage" in studio.workspace.clients[first], false, "the kept message goes once the link exists");
    assert.equal("updateMessage" in (await store.exportAll()).workspace.clients[first], false);
    const opened = must(await Docs.receive(link.link, Docs.HANDOFF_KIND, fixture().options,
      { serviceOrigin: "https://relay.test", fetch: relay.fetchFrom("203.0.113.9", APP) }));
    assert.equal(opened.value.message, "Trocamos um exercício. Me conta.");
    const seen = Transition.diffProgramDefinitions(trained.definition, opened.value.program.definition);
    assert.equal(seen.related, true, "the app reads it as an update to the program the client has");
    assert.deepEqual(seen.changes.map((change) => change.kind), ["swapped"]);
  });
});

describe("backup", () => {
  async function populated() {
    const made = await studioWithHandoff();
    must(await made.studio.receiveUpdate((await clientSendsUpdate({ program: clientProgram(made.studio.workspace, made.first) })).link));
    must(await made.studio.receiveUpdate((await clientSendsUpdate({ program: distinctProgram("-x") })).link));
    must(await made.studio.archiveClient({ id: made.second }));
    return made;
  }

  test("export then import on an empty device restores every record, byte for byte", async () => {
    const { studio, store } = await populated();
    const backup = must(await studio.exportBackup());
    const parsed = JSON.parse(backup.text);
    assert.deepEqual([parsed.kind, parsed.version, parsed.exportedAt], [Backup.KIND, 1, NOW]);
    assert.deepEqual(Object.keys(parsed.workspace).sort(), ["clients", "handoffs", "meta", "programs", "schema", "updateBodies", "updates"]);
    assert.equal(Object.keys(parsed.workspace.updateBodies).length, 2);
    const target = await openStudio();
    const imported = must(await target.studio.importBackup(backup.text));
    assert.equal(imported.clients, 2);
    assert.deepEqual(sameWorkspace((await target.store.exportAll()).workspace), sameWorkspace(parsed.workspace));
    assert.notEqual((await target.store.exportAll()).workspace.meta.epoch, parsed.workspace.meta.epoch, "the restored workspace is a new epoch");
    assert.deepEqual(target.studio.workspace.clients, parsed.workspace.clients);
    // The next export of the restored device is the same workspace again.
    assert.deepEqual(JSON.parse(must(await target.studio.exportBackup()).text).workspace.clients, parsed.workspace.clients);
    assert.equal(studio.workspace.meta.lastBackupAt, NOW, "the source remembers it was backed up");
    assert.equal((await store.exportAll()).workspace.meta.lastBackupAt, NOW);
  });

  test("import replaces what is on the device; it does not merge", async () => {
    const { studio } = await populated();
    const backup = must(await studio.exportBackup());
    const target = await openStudio();
    must(await target.studio.addClient({ name: "Só neste aparelho" }));
    must(await target.studio.importBackup(backup.text));
    assert.equal(Object.values(target.studio.workspace.clients).some((client) => client.name === "Só neste aparelho"), false);
  });

  test("a corrupt or newer file is refused whole and the device keeps what it had", async () => {
    const { studio } = await populated();
    const good = JSON.parse(must(await studio.exportBackup()).text);
    const change = (edit) => { const copy = structuredClone(good); edit(copy); return JSON.stringify(copy); };
    const updateId = Object.keys(good.workspace.updates)[0];
    const clientId = Object.keys(good.workspace.clients)[0];
    const handoffId = Object.keys(good.workspace.handoffs)[0];
    const cases = [
      ["truncated", JSON.stringify(good).slice(0, -40), "invalid-json"],
      ["not json", "PK\u0003\u0004 not a backup", "invalid-json"],
      ["another kind", change((file) => { file.kind = "taurifer-backup"; }), "unsupported-kind"],
      ["the app's own backup", JSON.stringify({ program: [], log: [], settings: {} }), "unsupported-kind"],
      ["newer file version", change((file) => { file.version = 2; }), "unsupported-version"],
      ["newer schema", change((file) => { file.workspace.schema = 2; file.workspace.meta.schema = 2; }), "newer-schema"],
      ["unknown top-level field", change((file) => { file.extra = 1; }), "invalid-schema"],
      ["unknown record field", change((file) => { file.workspace.clients[clientId].email = "x@example.com"; }), "invalid-schema"],
      ["a client with no name", change((file) => { file.workspace.clients[clientId].name = ""; }), "invalid-schema"],
      ["a handoff for a missing client", change((file) => { file.workspace.handoffs[handoffId].clientId = "gone"; }), "invalid-schema"],
      ["a handoff with a link in place of its record id", change((file) => { file.workspace.handoffs[handoffId].recordId = "https://taurifer.com/#r=x.y"; }), "invalid-schema"],
      ["an update without its body", change((file) => { delete file.workspace.updateBodies[updateId]; }), "invalid-schema"],
      ["a body without its update", change((file) => { delete file.workspace.updates[updateId]; }), "invalid-schema"],
      ["a body that is not a valid update", change((file) => { file.workspace.updateBodies[updateId].sessions[0].sets[0].bodyweight = 80; }), "invalid-schema"],
      ["a body from a newer update version", change((file) => { file.workspace.updateBodies[updateId].version = 2; }), "invalid-schema"],
      ["a body swapped for another update's sessions", change((file) => { file.workspace.updateBodies[updateId].sessions.pop(); }), "invalid-schema"],
      ["a program the validator refuses", change((file) => { Object.values(file.workspace.programs)[0].settings.theme = "dark"; }), "invalid-schema"],
      ["a starting load for a slot the program lacks", change((file) => { file.workspace.clients[clientId].startingLoads[0].slotId = "nope"; }), "invalid-schema"],
      ["a missing store", change((file) => { delete file.workspace.handoffs; }), "invalid-schema"],
      ["a backup prompt that is not true", change((file) => { file.workspace.clients[clientId].backupPrompt = "yes"; }), "invalid-schema"],
    ];
    const target = await openStudio();
    must(await target.studio.addClient({ name: "Fica aqui" }));
    const before = JSON.stringify((await target.store.exportAll()).workspace);
    const memory = JSON.stringify(target.studio.workspace);
    for (const [name, text, code] of cases) {
      const refused = await target.studio.importBackup(text);
      assert.equal(refused.ok, false, name);
      assert.equal(refused.code, code, name);
      assert.equal("snapshot" in refused, false, name);
      assert.equal(JSON.stringify((await target.store.exportAll()).workspace), before, name + ": device untouched");
      assert.equal(JSON.stringify(target.studio.workspace), memory, name + ": memory untouched");
    }
    assert.equal(must(Backup.importBackup(JSON.stringify(good), fixture().options)).exportedAt, NOW, "and the untouched file still imports");
  });

  test("a full device refuses the import whole", async () => {
    const { studio } = await populated();
    const backup = must(await studio.exportBackup());
    const target = await openStudio({ store: Store.createMemoryStore({ quotaBytes: 50_000 }) });
    must(await target.studio.addClient({ name: "Fica aqui" }));
    const before = JSON.stringify((await target.store.exportAll()).workspace);
    assert.deepEqual(await target.studio.importBackup(backup.text), { ok: false, code: "storage-full" });
    assert.equal(JSON.stringify((await target.store.exportAll()).workspace), before);
    assert.equal(Object.values(target.studio.workspace.clients)[0].name, "Fica aqui");
  });
});

describe("the backup prompt after a new client", () => {
  const prompted = (workspace) => Object.values(workspace?.clients || {}).filter((client) => client.backupPrompt === true).map((client) => client.name).sort();

  test("it is stored with the client: a reopened site still has it, and Not now clears it on the device", async () => {
    const { studio, store, marker } = await openStudio();
    const bruno = must(await studio.addClient({ name: "Bruno Lima", askBackup: true })).id;
    must(await studio.addClient({ name: "Carla Dias", askBackup: true }));
    must(await studio.addClient({ name: "Davi Rocha" }));
    let reopened = await openStudio({ store, marker });
    assert.deepEqual(prompted(reopened.studio.workspace), ["Bruno Lima", "Carla Dias"], "a reload keeps the prompts");
    must(await reopened.studio.dismissBackupPrompt({ id: bruno }));
    assert.deepEqual(prompted(reopened.studio.workspace), ["Carla Dias"]);
    reopened = await openStudio({ store, marker });
    assert.deepEqual(prompted(reopened.studio.workspace), ["Carla Dias"], "Not now is stored too");
    // A tab holding the workspace from before cannot bring a dismissed prompt back or dismiss one another tab changed.
    assert.deepEqual(await studio.dismissBackupPrompt({ id: bruno }), { ok: false, code: "stale" });
  });

  test("exporting a backup clears every prompt on the device, and the file carries none", async () => {
    const { studio, store, marker } = await openStudio();
    must(await studio.addClient({ name: "Bruno Lima", askBackup: true }));
    must(await studio.addClient({ name: "Carla Dias", askBackup: true }));
    const backup = must(await studio.exportBackup());
    assert.deepEqual(prompted(studio.workspace), []);
    assert.deepEqual(prompted((await openStudio({ store, marker })).studio.workspace), [], "cleared on the device, not only in memory");
    const file = JSON.parse(backup.text).workspace;
    assert.equal(Object.keys(file.clients).length, 2);
    assert.equal(Object.values(file.clients).some((client) => Object.hasOwn(client, "backupPrompt")), false, "a backup file holds no prompt");
  });

  test("a tab whose list is out of date still gets the file, but records no backup and is told it is stale", async () => {
    const { studio: a, store, marker } = await openStudio();
    const xavier = must(await a.addClient({ name: "Xavier Lima", askBackup: true })).id;
    // Another tab answered Not now after this one loaded.
    const b = (await openStudio({ store, marker })).studio;
    must(await a.dismissBackupPrompt({ id: xavier }));
    const first = await b.exportBackup();
    assert.equal(first.ok, true);
    assert.equal(JSON.parse(first.text).kind, Backup.KIND, "the file is still given");
    assert.deepEqual([first.recorded, first.recordCode], [false, "stale"]);
    assert.equal((await store.exportAll()).workspace.meta.lastBackupAt, null, "no backup time is recorded");
    assert.equal(b.workspace.meta.lastBackupAt, null);
    // Another tab added a client after this one loaded: the file holds that client, but this tab cannot see its prompt.
    const c = (await openStudio({ store, marker })).studio;
    const zeca = must(await a.addClient({ name: "Zeca Prado", askBackup: true })).id;
    const second = await c.exportBackup();
    assert.equal(second.text.includes("Zeca Prado"), true);
    assert.deepEqual([second.recorded, second.recordCode], [false, "stale"]);
    const device = (await store.exportAll()).workspace;
    assert.deepEqual([device.meta.lastBackupAt, device.clients[zeca].backupPrompt], [null, true], "nothing is recorded and the prompt stays");
    // The tab that holds the list on the device records the backup and answers every prompt.
    const third = must(await a.exportBackup());
    assert.equal(third.recorded, true);
    const after = (await store.exportAll()).workspace;
    assert.equal(after.meta.lastBackupAt, NOW);
    assert.equal(Object.values(after.clients).some((client) => client.backupPrompt), false);
  });

  test("an import leaves no prompt: what it restores is in the file just imported, and what it replaces is gone", async () => {
    const source = await openStudio();
    must(await source.studio.addClient({ name: "Bruno Lima", askBackup: true }));
    const text = must(await source.studio.exportBackup()).text;
    // A file that does carry one (edited by hand) is accepted, and the prompt is dropped.
    const edited = JSON.parse(text);
    Object.values(edited.workspace.clients)[0].backupPrompt = true;
    for (const file of [text, JSON.stringify(edited)]) {
      const target = await openStudio();
      must(await target.studio.addClient({ name: "Só neste aparelho", askBackup: true }));
      must(await target.studio.importBackup(file));
      assert.deepEqual(prompted(target.studio.workspace), []);
      assert.deepEqual(prompted((await openStudio({ store: target.store, marker: target.marker })).studio.workspace), []);
    }
  });
});

describe("privacy", () => {
  const SITE_FILES = readdirSync(join(ROOT, "studio")).filter((name) => name.endsWith(".js"));

  test("the whole loop writes nothing to any console, and the site's modules cannot log or send telemetry", async (t) => {
    const calls = [];
    for (const method of ["log", "info", "warn", "error", "debug", "trace"]) {
      t.mock.method(console, method, (...args) => { calls.push([method, args.map(String).join(" ")]); });
    }
    const { studio, handoff, first } = await studioWithHandoff();
    const sent = await clientSendsUpdate({ program: clientProgram(studio.workspace, first) });
    must(await studio.receiveUpdate(sent.link));
    await studio.receiveUpdate(handoff.link);
    await studio.receiveUpdate(sent.link.slice(0, -3) + "AAA");
    await studio.importBackup("{broken");
    await studio.importBackup(must(await studio.exportBackup()).text);
    must(await studio.reviewClient(first));
    assert.deepEqual(calls, [], "no console output at all");
    assert.ok(SITE_FILES.length >= 5);
    for (const name of SITE_FILES) {
      const source = readFileSync(join(ROOT, "studio", name), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/gu, "");
      assert.equal(/\bconsole\s*\./u.test(source), false, name + " must not log");
      assert.equal(/telemetry|posthog|captureEvent|sendBeacon|navigator\.sendBeacon/iu.test(source), false, name + " must not reach telemetry");
      // The service worker forwards the page's own requests (studio/test/dist.test.mjs holds that it never handles another origin).
      if (name !== "sw.js") assert.equal(/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource/u.test(source), false, name + " makes no request of its own; only the relay client does");
    }
  });

  test("failure results carry a code and issue paths, never a name, a note, a link, a key or a record id", async () => {
    const { studio, handoff } = await studioWithHandoff();
    const sent = await clientSendsUpdate();
    const { id, key } = Contract.parseLocator(sent.link);
    const results = [
      await studio.receiveUpdate(handoff.link),
      await studio.receiveUpdate(STUDIO + "/#r=" + id + "." + key.slice(0, -1) + (key.at(-1) === "A" ? "B" : "A")),
      await studio.addClient({ name: "Nome Secreto\u0000" }),
      await studio.editClient({ id: Object.keys(studio.workspace.clients)[0], note: "Nota secreta\u0000" }),
      await studio.setTrainer({ displayName: "Treinadora Secreta".repeat(10) }),
      await studio.importBackup(JSON.stringify({ kind: Backup.KIND, version: 1, exportedAt: NOW, workspace: { schema: 1, secret: sent.link } })),
    ];
    for (const result of results) {
      assert.equal(result.ok, false);
      const text = JSON.stringify(result);
      for (const secret of [id, key, "#r=", "Secreto", "secreta", "Secreta", TRAINER.displayName, "Bruno", "Carla"]) {
        assert.equal(text.includes(secret), false, result.code + " leaks " + secret);
      }
    }
  });

  test("the relay service received and stored ciphertext only: no name, note, message, load or trainer", async () => {
    const own = await startRelay();
    try {
      const store = Store.createMemoryStore();
      let n = 0;
      const { studio } = must(await Service.open({ store, setupOptions: fixture().options, now: () => NOW, newId: () => "id-" + (n += 1),
        relay: { serviceOrigin: "https://relay.test", fetch: own.fetchFrom("198.51.100.7", STUDIO) } }));
      must(await studio.setTrainer(TRAINER));
      const client = must(await studio.addClient({ name: "Bruno Lima", note: "Lesão antiga no ombro esquerdo" })).id;
      const program = must(await studio.saveProgram(programInput())).id;
      must(await studio.assignProgram({ clientId: client, programId: program }));
      const handoff = must(await studio.sendHandoff({ clientId: client, message: "Mensagem particular do personal" }));
      const key = Contract.parseLocator(handoff.link).key;
      const seen = own.received.map((entry) => entry.url + entry.headers + entry.body).join("\n")
        + own.storedFiles().map((file) => file.bytes.toString("latin1")).join("\n");
      for (const secret of [key, "Bruno Lima", "Lesão", "Mensagem particular", TRAINER.displayName, TRAINER.registration, "taurifer-program-handoff"]) {
        assert.equal(seen.includes(secret), false, "the service saw " + secret);
        assert.equal(seen.includes(Buffer.from(secret, "utf8").toString("latin1")), false);
      }
      assert.equal(own.received.every((entry) => !entry.url.includes(Contract.parseLocator(handoff.link).id)), true, "the record id is never in a URL");
    } finally {
      await own.stop();
    }
  });
});
