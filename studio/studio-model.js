/* Trainer site data model (ADR 0026 "The trainer site", Plan 086 slices 5 and 6). No UI, no storage, no I/O.
 *
 * A workspace is everything the trainer keeps on their device:
 *   meta      one record: when the workspace was created, the last backup, the trainer's attribution
 *   clients   the client list; each client has a current program and starting loads per training slot, and
 *             `backupPrompt: true` while the site still asks for a backup after the client was added
 *   programs  the trainer's own programs (a shared-setup program part, its settings and its language)
 *             and, for each client who has one, that client's own copy
 *
 * A client's program is a copy with its own training-slot ids. A training
 * update names no client, so those ids are how an update finds its client:
 * two clients on the same program send updates with different slot ids. The
 * ids stay the same when the copy is refreshed from the trainer's program, so
 * the client's app still pairs an updated exercise with its history.
 *   handoffs  what was sent to whom: the relay record id and expiry, never the key or the link
 *   updates   received training updates' metadata; the document itself is an update body
 *
 * Every command is pure: it takes a workspace and returns
 *   { ok: true, workspace, changes }   a new workspace and the record writes that produce it, or
 *   { ok: false, code, issues }        and nothing else.
 * The store applies `changes` in one transaction, so a command is all or nothing.
 * Every record carries a revision (`rev`), and every change says which revision
 * it expects to replace (`expect`, 0 for a record that must not exist yet). The
 * store refuses the whole transaction when one does not match, so a second tab
 * holding an older workspace cannot overwrite what the first one wrote.
 * Ids and times are supplied by the caller. This module never logs.
 */
(function trainerSiteModel(root) {
  "use strict";

  const node = typeof module !== "undefined" && module.exports;
  const Identity = node ? require("../generation-identity.js") : root.RepForgeGenerationIdentity;
  const Setup = node ? require("../shared-setup.js") : root.RepForgeSharedSetup;
  const Docs = node ? require("../trainer-documents.js") : root.RepForgeTrainerDocuments;
  const Contract = node ? require("../trainer-relay-contract.js") : root.RepForgeTrainerRelayContract;
  const Compiler = node ? require("../program-compiler.js") : root.RepForgeProgramCompiler;
  const Transition = node ? require("../program-transition.js") : root.RepForgeProgramTransition;

  const SCHEMA = 1;
  const STORES = Object.freeze(["meta", "clients", "programs", "handoffs", "updates", "updateBodies"]);
  const META_KEY = "workspace";
  const LIMITS = Object.freeze({
    clients: 500,
    programs: 500,
    handoffs: 20000,
    updates: 20000,
    idChars: 80,
    clientNameChars: 80,
    clientNoteChars: 2000,
    programNameChars: 200,
    candidates: 50,
    adoptedSlotSets: 20,
  });

  const META_KEYS = ["schema", "rev", "epoch", "createdAt", "lastBackupAt", "trainer"];
  const CLIENT_KEYS = ["id", "rev", "name", "note", "createdAt", "archivedAt", "currentProgramId", "startingLoads", "adoptedSlotSets"];
  // Optional, so records stored before they existed still load: the backup prompt (present only while true) and
  // the message of an update whose link is not created yet (slice 6, kept until it is).
  const CLIENT_OPTIONAL_KEYS = ["backupPrompt", "updateMessage"];
  const PROGRAM_KEYS = ["id", "rev", "name", "definition", "customExercises", "settings", "language", "createdAt", "updatedAt",
    "clientId", "sourceProgramId", "slotMap", "slotCounter", "directEdits"];
  const HANDOFF_KEYS = ["id", "rev", "clientId", "programId", "recordId", "expiresAt", "sentAt", "slotIds", "startingLoads", "message"];
  const UPDATE_KEYS = ["id", "rev", "clientId", "candidates", "match", "receivedAt", "recordId", "expiresAt", "sessionIds",
    "firstDate", "lastDate", "slotIds"];
  // Optional so update records stored before content digests existed still validate.
  const UPDATE_OPTIONAL_KEYS = ["bodyDigest"];
  const MATCHES = Object.freeze(["exact", "overlap", "ambiguous", "unknown", "assigned"]);
  // eslint-disable-next-line no-control-regex
  const CONTROL_RE = /[\u0000-\u0008\u000b-\u001f\u007f]/u;
  const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/u;

  function own(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  }

  function isPlainObject(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  }

  function fail(code, issues = []) {
    return { ok: false, code, issues };
  }

  function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  function text(value, { max, min = 1, multiline = false } = {}) {
    if (typeof value !== "string" || value.length < min || value.length > max || CONTROL_RE.test(value)) return false;
    if (min > 0 && !value.trim()) return false;
    return multiline || !/[\r\n]/u.test(value);
  }

  function validId(value) {
    return typeof value === "string" && value.length <= LIMITS.idChars && ID_RE.test(value);
  }

  function iso(value) {
    if (typeof value !== "string") return false;
    const time = Date.parse(value);
    return Number.isFinite(time) && new Date(time).toISOString() === value;
  }

  function exactKeys(value, allowed, required, path, issues) {
    if (!isPlainObject(value)) {
      issues.push(path + ": expected an object");
      return false;
    }
    for (const key of Object.keys(value)) if (!allowed.includes(key)) issues.push(path + "." + key + ": unsupported field");
    for (const key of required) if (!own(value, key)) issues.push(path + "." + key + ": required");
    return true;
  }

  function trainingSlotIds(definition) {
    const ids = [];
    for (const day of Array.isArray(definition?.days) ? definition.days : []) {
      if (day?.kind !== "training") continue;
      for (const slot of Array.isArray(day.slots) ? day.slots : []) if (typeof slot?.id === "string") ids.push(slot.id);
    }
    return ids;
  }

  function idList(value, max = 2000) {
    return Array.isArray(value) && value.length <= max && value.every((entry) => text(entry, { max: 200 }))
      && new Set(value).size === value.length;
  }

  /* ------------------------------------------------------------ validation */

  function validTrainer(trainer) {
    if (!isPlainObject(trainer)) return false;
    if (Object.keys(trainer).some((key) => key !== "displayName" && key !== "registration")) return false;
    if (!text(trainer.displayName, { max: Docs.LIMITS.displayNameChars })) return false;
    return !own(trainer, "registration") || text(trainer.registration, { max: Docs.LIMITS.registrationChars });
  }

  function validStartingLoads(loads, slotIds, path, issues) {
    if (!Array.isArray(loads)) {
      issues.push(path + ": expected an array");
      return;
    }
    const seen = new Set();
    loads.forEach((entry, index) => {
      const at = path + "[" + index + "]";
      if (!exactKeys(entry, ["slotId", "openingKg"], ["slotId", "openingKg"], at, issues)) return;
      if (typeof entry.slotId !== "string" || (slotIds && !slotIds.has(entry.slotId))) issues.push(at + ".slotId: not a training slot of the program");
      else if (seen.has(entry.slotId)) issues.push(at + ".slotId: repeated");
      seen.add(entry.slotId);
      if (typeof entry.openingKg !== "number" || !Number.isFinite(entry.openingKg) || entry.openingKg <= 0
        || entry.openingKg > Docs.LIMITS.startingLoadKgMax) issues.push(at + ".openingKg: invalid");
    });
  }

  /** The program part through shared-setup.js's own validator; returns the canonical parts. */
  function validateProgramParts(program, setupOptions) {
    const checked = Setup.validate({
      kind: Setup.KIND,
      version: Setup.VERSION,
      program: { name: program.name, definition: program.definition, customExercises: program.customExercises },
      settings: program.settings,
      language: program.language,
    }, setupOptions);
    if (!checked.ok) return fail("invalid-program", checked.issues || []);
    return { ok: true, value: checked.value };
  }

  function validRev(record) {
    return Number.isSafeInteger(record.rev) && record.rev >= 1;
  }

  function validateMeta(meta, issues) {
    if (!exactKeys(meta, META_KEYS, META_KEYS, "meta", issues)) return;
    if (!validRev(meta)) issues.push("meta.rev: invalid");
    if (!validId(meta.epoch)) issues.push("meta.epoch: invalid");
    if (!iso(meta.createdAt)) issues.push("meta.createdAt: invalid");
    if (!(meta.lastBackupAt === null || iso(meta.lastBackupAt))) issues.push("meta.lastBackupAt: invalid");
    if (!(meta.trainer === null || validTrainer(meta.trainer))) issues.push("meta.trainer: invalid");
  }

  function validateClient(client, key, workspace, issues) {
    const path = "clients." + key;
    if (!exactKeys(client, [...CLIENT_KEYS, ...CLIENT_OPTIONAL_KEYS], CLIENT_KEYS, path, issues)) return;
    if (own(client, "backupPrompt") && client.backupPrompt !== true) issues.push(path + ".backupPrompt: invalid");
    if (client.id !== key || !validId(client.id)) issues.push(path + ".id: invalid");
    if (!validRev(client)) issues.push(path + ".rev: invalid");
    if (!text(client.name, { max: LIMITS.clientNameChars })) issues.push(path + ".name: invalid");
    if (!text(client.note, { max: LIMITS.clientNoteChars, min: 0, multiline: true })) issues.push(path + ".note: invalid");
    if (!iso(client.createdAt)) issues.push(path + ".createdAt: invalid");
    if (!(client.archivedAt === null || iso(client.archivedAt))) issues.push(path + ".archivedAt: invalid");
    const program = client.currentProgramId === null ? null : workspace.programs?.[client.currentProgramId];
    if (client.currentProgramId !== null && (!isPlainObject(program) || program.clientId !== client.id)) issues.push(path + ".currentProgramId: not this client's program");
    if (!Array.isArray(client.adoptedSlotSets) || client.adoptedSlotSets.length > LIMITS.adoptedSlotSets
      || client.adoptedSlotSets.some((set) => !idList(set) || set.length === 0)) issues.push(path + ".adoptedSlotSets: invalid");
    const slots = isPlainObject(program) ? new Set(trainingSlotIds(program.definition)) : new Set();
    validStartingLoads(client.startingLoads, slots, path + ".startingLoads", issues);
    if (own(client, "updateMessage") && (!text(client.updateMessage, { max: Docs.LIMITS.messageChars, multiline: true }) || !client.updateMessage.trim())) {
      issues.push(path + ".updateMessage: invalid");
    }
  }

  function validateProgram(program, key, workspace, setupOptions, issues) {
    const path = "programs." + key;
    if (!exactKeys(program, PROGRAM_KEYS, PROGRAM_KEYS, path, issues)) return;
    if (program.id !== key || !validId(program.id)) issues.push(path + ".id: invalid");
    if (!validRev(program)) issues.push(path + ".rev: invalid");
    // A client's copy belongs to exactly that client, as their current program.
    if (program.clientId !== null && workspace.clients?.[program.clientId]?.currentProgramId !== program.id) issues.push(path + ".clientId: not that client's current program");
    if (!(program.sourceProgramId === null || validId(program.sourceProgramId))) issues.push(path + ".sourceProgramId: invalid");
    if (!isPlainObject(program.slotMap) || Object.entries(program.slotMap).some(([from, to]) => !text(from, { max: 200 }) || !text(to, { max: 200 }))
      || new Set(Object.values(program.slotMap || {})).size !== Object.keys(program.slotMap || {}).length) issues.push(path + ".slotMap: invalid");
    if (!Number.isSafeInteger(program.slotCounter) || program.slotCounter < 0) issues.push(path + ".slotCounter: invalid");
    if (typeof program.directEdits !== "boolean" || (program.clientId === null && program.directEdits)) issues.push(path + ".directEdits: invalid");
    if (program.clientId === null && (program.sourceProgramId !== null || program.slotCounter !== 0 || Object.keys(program.slotMap || {}).length)) issues.push(path + ": only a client's copy has a source and a slot map");
    if (!iso(program.createdAt) || !iso(program.updatedAt)) issues.push(path + ".createdAt/updatedAt: invalid");
    const checked = validateProgramParts(program, setupOptions);
    if (!checked.ok) issues.push(path + ": invalid program", ...checked.issues.slice(0, 5).map((issue) => path + ": " + issue));
  }

  function validateHandoff(handoff, key, workspace, issues) {
    const path = "handoffs." + key;
    if (!exactKeys(handoff, HANDOFF_KEYS, HANDOFF_KEYS, path, issues)) return;
    if (handoff.id !== key || !validId(handoff.id)) issues.push(path + ".id: invalid");
    if (!validRev(handoff)) issues.push(path + ".rev: invalid");
    if (!isPlainObject(workspace.clients?.[handoff.clientId])) issues.push(path + ".clientId: unknown client");
    // The program may have been deleted since; the handoff keeps what it needs.
    if (!(handoff.programId === null || validId(handoff.programId))) issues.push(path + ".programId: invalid");
    if (!Contract.isRecordId(handoff.recordId)) issues.push(path + ".recordId: invalid");
    if (!iso(handoff.expiresAt) || !iso(handoff.sentAt)) issues.push(path + ".expiresAt/sentAt: invalid");
    if (!idList(handoff.slotIds) || handoff.slotIds.length === 0) issues.push(path + ".slotIds: invalid");
    validStartingLoads(handoff.startingLoads, idList(handoff.slotIds) ? new Set(handoff.slotIds) : null, path + ".startingLoads", issues);
    if (!text(handoff.message, { max: Docs.LIMITS.messageChars, min: 0, multiline: true })) issues.push(path + ".message: invalid");
  }

  function validateUpdate(update, key, workspace, issues) {
    const path = "updates." + key;
    if (!exactKeys(update, [...UPDATE_KEYS, ...UPDATE_OPTIONAL_KEYS], UPDATE_KEYS, path, issues)) return;
    if (update.id !== key || !validId(update.id)) issues.push(path + ".id: invalid");
    if (!validRev(update)) issues.push(path + ".rev: invalid");
    if (!(update.clientId === null || isPlainObject(workspace.clients?.[update.clientId]))) issues.push(path + ".clientId: unknown client");
    if (!idList(update.candidates, LIMITS.candidates) || update.candidates.some((id) => !isPlainObject(workspace.clients?.[id]))) {
      issues.push(path + ".candidates: invalid");
    }
    if (!MATCHES.includes(update.match)) issues.push(path + ".match: invalid");
    else if ((update.clientId === null) !== (update.match === "ambiguous" || update.match === "unknown")) issues.push(path + ".match: does not agree with clientId");
    if (!iso(update.receivedAt)) issues.push(path + ".receivedAt: invalid");
    if (!(update.recordId === null || Contract.isRecordId(update.recordId))) issues.push(path + ".recordId: invalid");
    if (!(update.expiresAt === null || iso(update.expiresAt))) issues.push(path + ".expiresAt: invalid");
    if (!idList(update.sessionIds, Docs.LIMITS.sessions) || update.sessionIds.length === 0) issues.push(path + ".sessionIds: invalid");
    for (const field of ["firstDate", "lastDate"]) if (!text(update[field], { max: 40 })) issues.push(path + "." + field + ": invalid");
    if (!idList(update.slotIds)) issues.push(path + ".slotIds: invalid");
    if (own(update, "bodyDigest") && (typeof update.bodyDigest !== "string" || !/^[0-9a-f]{64}$/u.test(update.bodyDigest))) {
      issues.push(path + ".bodyDigest: invalid");
    }
  }

  /** What an update record must say about its body. */
  function describeUpdateBody(document) {
    return {
      sessionIds: document.sessions.map((session) => session.id),
      firstDate: document.sessions.map((session) => session.date).sort()[0],
      lastDate: document.sessions.map((session) => session.date).sort().at(-1),
      slotIds: trainingSlotIds(document.program.definition),
      bodyDigest: Identity.digestCanonical(document),
    };
  }

  function validateUpdateBody(record, document, setupOptions) {
    const checked = Docs.validateTrainingUpdate(document, setupOptions);
    if (!checked.ok) return checked;
    const described = describeUpdateBody(checked.value);
    const keys = Object.keys(described).filter((key) => key !== "bodyDigest" || own(record, "bodyDigest"));
    if (keys.some((key) => JSON.stringify(described[key]) !== JSON.stringify(record[key]))) {
      return fail("summary-mismatch");
    }
    return checked;
  }

  /**
   * Validate a whole snapshot: { schema, meta, clients, programs, handoffs,
   * updates, updateBodies }. Used when the store loads, and before a backup is
   * written or restored. `updateBodies` may be omitted (a workspace loads
   * without them); when present every update must have exactly one valid body.
   */
  function validateSnapshot(snapshot, setupOptions = {}, { bodies = true } = {}) {
    if (!isPlainObject(snapshot)) return fail("invalid-schema", ["$: expected an object"]);
    if (!Number.isSafeInteger(snapshot.schema) || snapshot.schema < 1) return fail("invalid-schema", ["schema: invalid"]);
    if (snapshot.schema > SCHEMA) return fail("newer-schema");
    const issues = [];
    const allowed = ["schema", "meta", "clients", "programs", "handoffs", "updates", ...(bodies ? ["updateBodies"] : [])];
    exactKeys(snapshot, allowed, allowed, "$", issues);
    for (const store of allowed.slice(1)) if (!isPlainObject(snapshot[store])) issues.push(store + ": expected an object");
    if (issues.length) return fail("invalid-schema", issues);
    if (snapshot.meta.schema !== snapshot.schema) issues.push("meta.schema: does not match");
    validateMeta(snapshot.meta, issues);
    for (const [store, limit] of [["clients", LIMITS.clients], ["programs", LIMITS.programs], ["handoffs", LIMITS.handoffs], ["updates", LIMITS.updates]]) {
      if (Object.keys(snapshot[store]).length > limit) issues.push(store + ": too many records");
    }
    if (issues.length) return fail("invalid-schema", issues);
    for (const [key, program] of Object.entries(snapshot.programs)) validateProgram(program, key, snapshot, setupOptions, issues);
    for (const [key, client] of Object.entries(snapshot.clients)) validateClient(client, key, snapshot, issues);
    for (const [key, handoff] of Object.entries(snapshot.handoffs)) validateHandoff(handoff, key, snapshot, issues);
    for (const [key, update] of Object.entries(snapshot.updates)) validateUpdate(update, key, snapshot, issues);
    if (bodies && !issues.length) {
      const bodyKeys = Object.keys(snapshot.updateBodies);
      if (bodyKeys.length !== Object.keys(snapshot.updates).length || bodyKeys.some((key) => !own(snapshot.updates, key))) {
        issues.push("updateBodies: must hold exactly one body per update");
      } else {
        for (const key of bodyKeys) {
          const checked = validateUpdateBody(snapshot.updates[key], snapshot.updateBodies[key], setupOptions);
          if (!checked.ok) issues.push(checked.code === "summary-mismatch"
            ? "updates." + key + ": does not describe its body"
            : "updateBodies." + key + ": " + checked.code);
        }
      }
    }
    return issues.length ? fail("invalid-schema", issues) : { ok: true, value: snapshot };
  }

  /* -------------------------------------------------------------- commands */

  function put(store, value) {
    return { op: "put", store, key: store === "meta" ? META_KEY : value.id, value };
  }

  function remove(store, key) {
    return { op: "delete", store, key };
  }

  function currentRecord(workspace, store, key) {
    if (store === "meta") return workspace.meta;
    return workspace[store] ? workspace[store][key] : undefined;
  }

  /**
   * Give each change the revision it expects to replace and each written
   * record the next one. Update bodies are written and removed only together
   * with their update record, whose revision guards them.
   */
  function stamp(workspace, changes) {
    const seen = new Set();
    return changes.map((change) => {
      if (change.store === "updateBodies") return change;
      const id = change.store + "\u0000" + change.key;
      if (seen.has(id)) throw new Error("a command wrote one record twice");
      seen.add(id);
      const current = currentRecord(workspace, change.store, change.key);
      const expect = current && Number.isSafeInteger(current.rev) ? current.rev : 0;
      return change.op === "put" ? { ...change, expect, value: { ...change.value, rev: expect + 1 } } : { ...change, expect };
    });
  }

  /** Apply record changes to a workspace copy. The memory store and the commands share it. */
  function applyChanges(workspace, changes) {
    const next = { ...workspace };
    const copied = new Set();
    for (const change of changes) {
      if (change.store === "meta") {
        next.meta = clone(change.value);
        continue;
      }
      if (change.store === "updateBodies" && !own(next, "updateBodies")) continue;
      if (!copied.has(change.store)) {
        next[change.store] = { ...next[change.store] };
        copied.add(change.store);
      }
      if (change.op === "put") next[change.store][change.key] = clone(change.value);
      else delete next[change.store][change.key];
    }
    return next;
  }

  function done(workspace, changes, extra = {}) {
    const stamped = stamp(workspace, changes);
    return { ok: true, workspace: applyChanges(workspace, stamped), changes: stamped, ...extra };
  }

  /**
   * A new workspace that is not stored yet (its meta record has revision 0).
   * `epoch` names this workspace; a backup import gives the device a new one,
   * so a tab that still holds the workspace from before the import is refused.
   */
  function createWorkspace({ now, epoch }) {
    if (!iso(now)) throw new TypeError("createWorkspace needs an ISO time");
    if (!validId(epoch)) throw new TypeError("createWorkspace needs an epoch id");
    return {
      schema: SCHEMA,
      meta: { schema: SCHEMA, rev: 0, epoch, createdAt: now, lastBackupAt: null, trainer: null },
      clients: {}, programs: {}, handoffs: {}, updates: {},
    };
  }

  /**
   * The first command on a new workspace must also store its meta record.
   * Returns the command's result with that write added when it is missing.
   */
  function withCreation(result) {
    if (!result.ok || result.workspace.meta.rev !== 0) return result;
    const meta = { ...result.workspace.meta, rev: 1 };
    return { ...result, workspace: { ...result.workspace, meta }, changes: [{ ...put("meta", meta), expect: 0 }, ...result.changes] };
  }

  function setTrainer(workspace, trainer) {
    const value = trainer === null ? null : {
      displayName: typeof trainer?.displayName === "string" ? trainer.displayName.trim() : trainer?.displayName,
      ...(trainer?.registration ? { registration: String(trainer.registration).trim() } : {}),
    };
    if (value !== null && !validTrainer(value)) return fail("invalid-trainer");
    return done(workspace, [put("meta", { ...workspace.meta, trainer: value })]);
  }

  /** A client record without the backup prompt. */
  function withoutBackupPrompt(client) {
    const { backupPrompt: _prompt, ...rest } = client;
    return rest;
  }

  /** Record a backup. Every client's backup prompt is answered by it, in the same transaction. */
  function markBackedUp(workspace, { now }) {
    if (!iso(now)) return fail("invalid-time");
    const answered = Object.values(workspace.clients).filter((client) => own(client, "backupPrompt"))
      .map((client) => put("clients", withoutBackupPrompt(client)));
    return done(workspace, [put("meta", { ...workspace.meta, lastBackupAt: now }), ...answered]);
  }

  /** The trainer answered "Not now" to the backup prompt for this client. */
  function dismissBackupPrompt(workspace, { id }) {
    const current = workspace.clients[id];
    if (!current) return fail("unknown-client");
    if (!own(current, "backupPrompt")) return done(workspace, []);
    return done(workspace, [put("clients", withoutBackupPrompt(current))]);
  }

  /** `askBackup: true` stores the prompt to back up with the client itself, so it survives a reload. */
  function addClient(workspace, { id, name, note = "", now, askBackup = false }) {
    if (!validId(id) || own(workspace.clients, id)) return fail("invalid-id");
    if (Object.keys(workspace.clients).length >= LIMITS.clients) return fail("too-many-clients");
    // `rev` here is a placeholder for validation; done() stamps the real revision.
    const client = { id, rev: 1, name: typeof name === "string" ? name.trim() : name, note, createdAt: now, archivedAt: null,
      currentProgramId: null, startingLoads: [], adoptedSlotSets: [], ...(askBackup === true ? { backupPrompt: true } : {}) };
    const issues = [];
    validateClient(client, id, workspace, issues);
    if (issues.length) return fail("invalid-client", issues);
    return done(workspace, [put("clients", client)], { id });
  }

  function editClient(workspace, { id, name, note }) {
    const current = workspace.clients[id];
    if (!current) return fail("unknown-client");
    const client = { ...current,
      ...(name === undefined ? {} : { name: typeof name === "string" ? name.trim() : name }),
      ...(note === undefined ? {} : { note }) };
    const issues = [];
    validateClient(client, id, workspace, issues);
    if (issues.length) return fail("invalid-client", issues);
    return done(workspace, [put("clients", client)]);
  }

  function archiveClient(workspace, { id, now, archived = true }) {
    const current = workspace.clients[id];
    if (!current) return fail("unknown-client");
    if (archived && !iso(now)) return fail("invalid-time");
    return done(workspace, [put("clients", { ...current, archivedAt: archived ? now : null })]);
  }

  /** Remove a client and everything the site holds about them: their handoff records and their updates. */
  function removeClient(workspace, { id }) {
    if (!workspace.clients[id]) return fail("unknown-client");
    const changes = [remove("clients", id)];
    const copy = workspace.clients[id].currentProgramId;
    if (copy !== null) changes.push(remove("programs", copy));
    for (const handoff of Object.values(workspace.handoffs)) if (handoff.clientId === id) changes.push(remove("handoffs", handoff.id));
    for (const update of Object.values(workspace.updates)) {
      if (update.clientId === id) changes.push(remove("updates", update.id), remove("updateBodies", update.id));
      else if (update.candidates.includes(id)) {
        changes.push(put("updates", { ...update, candidates: update.candidates.filter((candidate) => candidate !== id) }));
      }
    }
    return done(workspace, changes);
  }

  /** Create or replace one of the trainer's programs. Validated by shared-setup.js before it is kept. */
  function saveProgram(workspace, { id, name, definition, customExercises = [], settings, language, now }, setupOptions = {}) {
    if (!validId(id)) return fail("invalid-id");
    if (!iso(now)) return fail("invalid-time");
    const existing = workspace.programs[id];
    if (!existing && Object.keys(workspace.programs).length >= LIMITS.programs) return fail("too-many-programs");
    const checked = validateProgramParts({ name, definition, customExercises, settings, language }, setupOptions);
    if (!checked.ok) return checked;
    const canonical = checked.value;
    const program = {
      id,
      name: canonical.program.name,
      definition: canonical.program.definition,
      customExercises: canonical.program.customExercises || [],
      settings: canonical.settings,
      language: canonical.language,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      // Editing a client's copy keeps whose it is and where it came from.
      clientId: existing ? existing.clientId : null,
      sourceProgramId: existing ? existing.sourceProgramId : null,
      slotMap: existing ? existing.slotMap : {},
      slotCounter: existing ? existing.slotCounter : 0,
      // Saving a client's copy is a direct edit: a later refresh from the trainer's program would discard it.
      directEdits: Boolean(existing && existing.clientId !== null),
    };
    const changes = [put("programs", program)];
    // A client on this program keeps only the starting loads whose slot still exists.
    const slots = new Set(trainingSlotIds(program.definition));
    for (const client of Object.values(workspace.clients)) {
      if (client.currentProgramId !== id) continue;
      const kept = client.startingLoads.filter((entry) => slots.has(entry.slotId));
      if (kept.length !== client.startingLoads.length) changes.push(put("clients", { ...client, startingLoads: kept }));
    }
    return done(workspace, changes, { id });
  }

  /**
   * A new program of the trainer's, started from one of their programs (owner, 2026-11-29): the same definition,
   * settings and language under a new id and name. The source and every client's copy stay exactly as they are.
   */
  function copyProgram(workspace, { id, sourceId, name, namePattern, now }, setupOptions = {}) {
    const source = workspace.programs[sourceId];
    if (!source || source.clientId !== null) return fail("unknown-program");
    if (!validId(id) || own(workspace.programs, id)) return fail("invalid-id");
    if (namePattern !== undefined) {
      const placeholder = "{program}";
      if (typeof namePattern !== "string" || !namePattern.includes(placeholder)) return fail("invalid-program");
      const room = LIMITS.programNameChars - (namePattern.length - placeholder.length);
      if (room < 1) return fail("invalid-program");
      const base = source.name.slice(0, room).replace(/[\uD800-\uDBFF]$/u, "").trimEnd();
      name = namePattern.replace(placeholder, () => base);
    }
    return saveProgram(workspace, { id, name, definition: clone(source.definition), customExercises: clone(source.customExercises),
      settings: clone(source.settings), language: source.language, now }, setupOptions);
  }

  function removeProgram(workspace, { id }) {
    if (!workspace.programs[id]) return fail("unknown-program");
    if (workspace.programs[id].clientId !== null) return fail("program-in-use");
    const changes = [remove("programs", id)];
    // Clients keep their copies; the copies only forget where they came from.
    for (const program of Object.values(workspace.programs)) {
      if (program.sourceProgramId === id) changes.push(put("programs", { ...program, sourceProgramId: null, slotMap: {} }));
    }
    for (const handoff of Object.values(workspace.handoffs)) {
      if (handoff.programId === id) changes.push(put("handoffs", { ...handoff, programId: null }));
    }
    return done(workspace, changes);
  }

  /** The definition with each training slot renamed through `map`. Nothing else in a definition refers to a slot id. */
  function remapSlots(definition, map) {
    const copy = clone(definition);
    for (const day of copy.days) {
      if (day.kind !== "training") continue;
      for (const slot of day.slots) slot.id = map[slot.id];
    }
    return copy;
  }

  function planAssign(workspace, { clientId, programId, copyId }) {
    const client = workspace.clients[clientId];
    if (!client) return fail("unknown-client");
    const current = client.currentProgramId === null ? null : workspace.programs[client.currentProgramId];
    const source = programId === null ? null : workspace.programs[programId];
    if (programId !== null && (!source || source.clientId !== null)) return fail("unknown-program");
    const kind = programId === null ? "clear" : current === null ? "new" : current.sourceProgramId === programId ? "refresh" : "replace";
    const id = kind === "refresh" ? current.id : copyId;
    const slotMap = {};
    let slotCounter = kind === "refresh" ? current.slotCounter : 0;
    for (const slotId of source ? trainingSlotIds(source.definition) : []) {
      if (kind === "refresh" && own(current.slotMap, slotId)) slotMap[slotId] = current.slotMap[slotId];
      else {
        slotCounter += 1;
        slotMap[slotId] = "slot-" + id + "-" + slotCounter;
      }
    }
    const kept = new Set(Object.values(slotMap));
    const discards = {
      // The trainer changed this client's copy by hand since it was created or last refreshed; those changes go.
      directEdits: Boolean(current && current.directEdits),
      removedSlotIds: current ? trainingSlotIds(current.definition).filter((slotId) => !kept.has(slotId)) : [],
      startingLoads: client.startingLoads.filter((entry) => !kept.has(entry.slotId)).map((entry) => ({ slotId: entry.slotId, openingKg: entry.openingKg })),
    };
    return { ok: true, kind, client, current, source, id, slotMap, slotCounter, kept, discards, requiresConfirm: discards.directEdits };
  }

  /**
   * What assigning `programId` to this client would do, without doing it:
   *   kind             "new", "refresh" (same trainer program again), "replace" or "clear"
   *   discards         directEdits: the client's copy was edited by hand and those edits would be lost;
   *                    removedSlotIds: the copy's slots that would no longer exist;
   *                    startingLoads: the loads that go with them
   *   requiresConfirm  the assignment is refused unless `confirmDiscard: true` is passed
   */
  function previewAssign(workspace, { clientId, programId }) {
    const plan = planAssign(workspace, { clientId, programId, copyId: "preview" });
    if (!plan.ok) return plan;
    return { ok: true, kind: plan.kind, discards: plan.discards, requiresConfirm: plan.requiresConfirm };
  }

  /**
   * Give a client one of the trainer's programs as their current program.
   * The client gets a copy whose training slots have ids of their own
   * (`copyId` names the copy and seeds the ids). Assigning the same program
   * again refreshes the copy and keeps the id of every slot that is still
   * there, so starting loads stay and the client's app pairs the update with
   * its history. `programId: null` leaves the client without a program.
   *
   * The copy is rebuilt from the trainer's program, so changes the trainer
   * made to the client's copy by hand are lost. When there are any, the
   * command is refused with `confirm-discard` and what would be lost, unless
   * `confirmDiscard: true` says the trainer agreed.
   */
  function assignProgram(workspace, { clientId, programId, copyId, now, confirmDiscard = false }, setupOptions = {}) {
    const plan = planAssign(workspace, { clientId, programId, copyId });
    if (!plan.ok) return plan;
    const { client, current, source, kind, id, slotMap, slotCounter, kept } = plan;
    if (plan.requiresConfirm && confirmDiscard !== true) return { ok: false, code: "confirm-discard", issues: [], kind, discards: plan.discards };
    if (kind === "clear") {
      return done(workspace, [put("clients", { ...client, currentProgramId: null, startingLoads: [] }),
        ...(current ? [remove("programs", current.id)] : [])], { kind, discards: plan.discards });
    }
    if (!iso(now)) return fail("invalid-time");
    const refresh = kind === "refresh";
    if (!refresh && (!validId(id) || own(workspace.programs, id))) return fail("invalid-id");
    const checked = validateProgramParts({ name: source.name, definition: remapSlots(source.definition, slotMap),
      customExercises: source.customExercises, settings: source.settings, language: source.language }, setupOptions);
    if (!checked.ok) return checked;
    const copy = {
      id,
      name: checked.value.program.name,
      definition: checked.value.program.definition,
      customExercises: checked.value.program.customExercises || [],
      settings: checked.value.settings,
      language: checked.value.language,
      createdAt: refresh ? current.createdAt : now,
      updatedAt: now,
      clientId, sourceProgramId: programId, slotMap, slotCounter, directEdits: false,
    };
    const changes = [put("programs", copy), put("clients", { ...client, currentProgramId: id,
      startingLoads: client.startingLoads.filter((entry) => kept.has(entry.slotId)) })];
    if (current && !refresh) changes.splice(0, 0, remove("programs", current.id));
    return done(workspace, changes, { id, kind, discards: plan.discards });
  }

  /** Replace a client's starting loads: [{ slotId, openingKg }], one per training slot at most. */
  function setStartingLoads(workspace, { clientId, startingLoads }) {
    const client = workspace.clients[clientId];
    if (!client) return fail("unknown-client");
    if (client.currentProgramId === null) return fail("no-current-program");
    const issues = [];
    validStartingLoads(startingLoads, new Set(trainingSlotIds(workspace.programs[client.currentProgramId].definition)), "startingLoads", issues);
    if (issues.length) return fail("invalid-starting-loads", issues);
    return done(workspace, [put("clients", { ...client, startingLoads: startingLoads.map((entry) => ({ slotId: entry.slotId, openingKg: entry.openingKg })) })]);
  }

  /**
   * Keep the message of an update for this client until its link is created
   * (the relay may be down when the trainer taps Create). An empty message
   * removes it. recordHandoff clears it once a link carries that message.
   */
  function setUpdateMessage(workspace, { clientId, message }) {
    const client = workspace.clients[clientId];
    if (!client) return fail("unknown-client");
    if (typeof message !== "string") return fail("invalid-message");
    const value = message.trim();
    const { updateMessage: _old, ...rest } = client;
    if (!value) return own(client, "updateMessage") ? done(workspace, [put("clients", rest)]) : done(workspace, []);
    if (!text(value, { max: Docs.LIMITS.messageChars, multiline: true })) return fail("invalid-message");
    return done(workspace, [put("clients", { ...rest, updateMessage: value })]);
  }

  /**
   * Build the program handoff for one client. Reads that client's current
   * program and starting loads, the message for this handoff and the trainer's
   * attribution, and nothing else: no client name or note, and nothing of any
   * other client. Returns the encoded document; nothing is stored or sent.
   */
  function buildHandoff(workspace, { clientId, message = "" }, setupOptions = {}) {
    const client = workspace.clients[clientId];
    if (!client) return fail("unknown-client");
    const program = client.currentProgramId === null ? null : workspace.programs[client.currentProgramId];
    if (!program) return fail("no-current-program");
    if (typeof message !== "string") return fail("invalid-message");
    const encoded = Docs.encodeProgramHandoff({
      program: { name: program.name, definition: clone(program.definition), customExercises: clone(program.customExercises) },
      settings: clone(program.settings),
      language: program.language,
      startingLoads: client.startingLoads.map((entry) => ({ slotId: entry.slotId, openingKg: entry.openingKg })),
      ...(message.trim() ? { message: message.trim() } : {}),
      ...(workspace.meta.trainer ? { trainer: clone(workspace.meta.trainer) } : {}),
    }, setupOptions);
    if (!encoded.ok) return encoded;
    return { ok: true, encoded, programId: program.id };
  }

  /**
   * Record a handoff the relay accepted. `sent` is the relay client's result;
   * only its record id and expiry are read, so the link and its key cannot be
   * stored even when the caller passes the whole result.
   */
  function recordHandoff(workspace, { id, clientId, programId, document, sent, now }) {
    if (!validId(id) || own(workspace.handoffs, id)) return fail("invalid-id");
    if (!workspace.clients[clientId]) return fail("unknown-client");
    if (Object.keys(workspace.handoffs).length >= LIMITS.handoffs) return fail("too-many-handoffs");
    const handoff = {
      id, rev: 1, clientId,
      programId: workspace.programs[programId] ? programId : null,
      recordId: sent?.id,
      expiresAt: sent?.expiresAt,
      sentAt: now,
      slotIds: trainingSlotIds(document?.program?.definition),
      startingLoads: Array.isArray(document?.startingLoads) ? document.startingLoads.map((entry) => ({ slotId: entry.slotId, openingKg: entry.openingKg })) : [],
      message: typeof document?.message === "string" ? document.message : "",
    };
    const issues = [];
    validateHandoff(handoff, id, workspace, issues);
    if (issues.length) return fail("invalid-handoff", issues);
    const changes = [put("handoffs", handoff)];
    // Clear only the draft carried by this handoff. A different draft may have been saved while the relay was busy.
    const client = workspace.clients[clientId];
    if (client.updateMessage === handoff.message) {
      const { updateMessage: _sent, ...rest } = client;
      changes.push(put("clients", rest));
    }
    return done(workspace, changes, { id });
  }

  /**
   * Which client an update belongs to. The document names no client, so the
   * only evidence is its program: the training slots of the update against the
   * slots of each handoff the trainer sent.
   *   exact      one client was sent a program with exactly these slots
   *   overlap    no exact client; one client was sent a program sharing slots
   *              (the client edited the program in their app)
   *   ambiguous  several clients fit equally; the trainer chooses
   *   unknown    no handoff shares a slot
   */
  function matchUpdate(workspace, slotIds) {
    const slots = new Set(slotIds);
    const best = new Map();
    const known = Object.values(workspace.handoffs).map((handoff) => [handoff.clientId, handoff.slotIds]);
    // A program the trainer said belongs to a client (an update assigned by hand) is known from then on.
    for (const client of Object.values(workspace.clients)) for (const set of client.adoptedSlotSets) known.push([client.id, set]);
    for (const [clientId, ids] of known) {
      if (!workspace.clients[clientId]) continue;
      const shared = ids.filter((id) => slots.has(id)).length;
      if (!shared) continue;
      const exact = shared === slots.size && ids.length === slots.size;
      const score = exact ? Infinity : shared;
      if (!best.has(clientId) || best.get(clientId) < score) best.set(clientId, score);
    }
    if (!best.size) return { clientId: null, match: "unknown", candidates: [] };
    const top = Math.max(...best.values());
    const leaders = [...best].filter(([, score]) => score === top).map(([clientId]) => clientId).sort();
    if (leaders.length === 1) return { clientId: leaders[0], match: top === Infinity ? "exact" : "overlap", candidates: [] };
    return { clientId: null, match: "ambiguous", candidates: leaders.slice(0, LIMITS.candidates) };
  }

  /**
   * Keep a received training update. `document` must be the value
   * trainer-documents.js validated; it is validated again here so nothing
   * unvalidated can be stored. An update whose sessions are all already held
   * (the same link opened twice) is reported as a duplicate and changes nothing.
   */
  function receiveUpdate(workspace, { id, document, recordId = null, expiresAt = null, now }, setupOptions = {}) {
    if (!validId(id) || own(workspace.updates, id)) return fail("invalid-id");
    if (!iso(now)) return fail("invalid-time");
    if (Object.keys(workspace.updates).length >= LIMITS.updates) return fail("too-many-updates");
    const checked = Docs.validateTrainingUpdate(document, setupOptions);
    if (!checked.ok) return fail(checked.code, checked.issues || []);
    const described = describeUpdateBody(checked.value);
    const incoming = JSON.stringify(described.sessionIds);
    const duplicate = Object.values(workspace.updates).find((update) => JSON.stringify(update.sessionIds) === incoming
      && JSON.stringify(update.slotIds) === JSON.stringify(described.slotIds)
      && own(update, "bodyDigest") && update.bodyDigest === described.bodyDigest);
    if (duplicate) return { ok: true, workspace, changes: [], id: duplicate.id, duplicate: true, clientId: duplicate.clientId, match: duplicate.match };
    const matched = matchUpdate(workspace, described.slotIds);
    const update = { id, rev: 1, ...matched, receivedAt: now, recordId, expiresAt, ...described };
    const issues = [];
    validateUpdate(update, id, workspace, issues);
    if (issues.length) return fail("invalid-update", issues);
    return done(workspace, [put("updates", update), { op: "put", store: "updateBodies", key: id, value: checked.value }],
      { id, duplicate: false, clientId: update.clientId, match: update.match });
  }

  /** The trainer says whose update this is (or that it is nobody's, with clientId null). */
  function assignUpdate(workspace, { id, clientId }) {
    const update = workspace.updates[id];
    if (!update) return fail("unknown-update");
    if (clientId !== null && !workspace.clients[clientId]) return fail("unknown-client");
    const changes = [put("updates", { ...update, clientId, match: clientId === null ? "unknown" : "assigned",
      candidates: clientId === null ? update.candidates : [] })];
    // Remember this program for the client, so their next update matches without asking.
    if (clientId !== null && update.slotIds.length) {
      const client = workspace.clients[clientId];
      const key = JSON.stringify(update.slotIds);
      if (!client.adoptedSlotSets.some((set) => JSON.stringify(set) === key)) {
        changes.push(put("clients", { ...client, adoptedSlotSets: [...client.adoptedSlotSets, [...update.slotIds]].slice(-LIMITS.adoptedSlotSets) }));
      }
    }
    return done(workspace, changes);
  }

  function removeUpdate(workspace, { id }) {
    if (!workspace.updates[id]) return fail("unknown-update");
    return done(workspace, [remove("updates", id), remove("updateBodies", id)]);
  }

  /* --------------------------------------------------------------- queries */

  function updatesForClient(workspace, clientId) {
    return Object.values(workspace.updates).filter((update) => update.clientId === clientId)
      .sort((left, right) => left.firstDate.localeCompare(right.firstDate) || left.receivedAt.localeCompare(right.receivedAt));
  }

  function unassignedUpdates(workspace) {
    return Object.values(workspace.updates).filter((update) => update.clientId === null)
      .sort((left, right) => left.receivedAt.localeCompare(right.receivedAt));
  }

  /** The trainer's own programs, without the clients' copies. */
  function trainerPrograms(workspace) {
    return Object.values(workspace.programs).filter((program) => program.clientId === null)
      .sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
  }

  /**
   * "update" when the client had sent sessions to this device before the
   * handoff was created (the trainer answered with an update), else "program".
   * Read from the records; nothing is stored for it.
   */
  function handoffKind(workspace, handoff) {
    return Object.values(workspace.updates).some((update) => update.clientId === handoff.clientId && update.receivedAt < handoff.sentAt)
      ? "update" : "program";
  }

  function sameDefinitionValue(left, right) {
    if (left === right) return true;
    if (left === undefined || right === undefined) return false;
    return JSON.stringify(Setup.canonicalize(left)) === JSON.stringify(Setup.canonicalize(right));
  }

  function definitionChanges(before, after, slotChanges) {
    const { days: oldDays, provenance: _oldProvenance, ...oldBlock } = before;
    const { days: newDays, provenance: _newProvenance, ...newBlock } = after;
    const oldById = new Map(oldDays.map((day) => [day.id, day]));
    const newById = new Map(newDays.map((day) => [day.id, day]));
    const changes = [...slotChanges];
    const orderedIds = (entries) => [...entries].sort((a, b) => a.order - b.order).map((slot) => slot.id);
    for (const { slots = [], ...day } of newDays) {
      if (!oldById.has(day.id)) {
        changes.push({ kind: "added", dayId: day.id });
        continue;
      }
      const { slots: previousSlots = [], ...previous } = oldById.get(day.id);
      const oldIds = orderedIds(previousSlots), newIds = orderedIds(slots);
      if (!sameDefinitionValue(previous, day)
        || !sameDefinitionValue(oldIds.filter((id) => newIds.includes(id)), newIds.filter((id) => oldIds.includes(id)))) {
        changes.push({ kind: "changed", dayId: day.id });
      }
    }
    for (const { id } of oldDays) {
      if (!newById.has(id)) changes.push({ kind: "removed", dayId: id });
    }
    // Derived provenance such as duration estimates shouldn't add a second row for a day or slot edit.
    if (!sameDefinitionValue(oldBlock, newBlock)
      || (!changes.length && !sameDefinitionValue(before, after))) changes.push({ kind: "changed" });
    return changes;
  }

  /** The trainer's preview includes day and block changes alongside the app's slot diff. */
  function updateChanges(before, after) {
    if (!before || !after) return [];
    const diff = Transition.diffProgramDefinitions(before.definition, after.definition);
    if (!diff.ok) return [];
    const changes = definitionChanges(before.definition, after.definition, diff.changes);
    if ((before.name?.trim() !== after.name?.trim() || !sameDefinitionValue(before.customExercises || [], after.customExercises || []))
      && !changes.some((change) => !change.dayId)) changes.push({ kind: "changed" });
    return changes;
  }

  function cycleTargets(cycle) {
    return (cycle?.sets || []).map(({ id, cycleIndex, provenance, ...rest }) => {
      const { deload, ...prov } = provenance || {};
      return { ...rest, provenance: prov };
    });
  }

  function trainerEditedExtendedSlot(baseSlot, trainerSlot, adjusted) {
    if (!baseSlot || !trainerSlot) return true;
    const prior = baseSlot.prescriptionsByCycle || [];
    const extended = (trainerSlot.prescriptionsByCycle || []).slice(prior.length);
    if (!extended.length) return false;
    const last = prior.at(-1);
    const deloadSet = new Set(adjusted.deloadCycles || []);
    return extended.some((cycle) => {
      const deload = deloadSet.has(cycle.cycleIndex);
      const matched = prior.findLast((entry) => deloadSet.has(entry.cycleIndex) === deload) || last;
      const targets = cycleTargets(cycle);
      return !sameDefinitionValue(targets, cycleTargets(matched))
        && !sameDefinitionValue(targets, cycleTargets(last));
    });
  }

  function resizePrescriptions(definition, adjusted, clientSlotChanges) {
    const slots = definition.days.flatMap((day) => day.slots || []);
    const trainerSlots = new Map(adjusted.days.flatMap((day) => day.slots || []).map((slot) => [slot.id, slot]));
    const setIds = (slot) => slot.prescriptionsByCycle.flatMap((cycle) => cycle.sets.map((set) => set.id));
    const usedSetIds = new Set([...slots, ...trainerSlots.values()].flatMap(setIds));
    for (const slot of slots) {
      const cycles = slot.prescriptionsByCycle;
      if (cycles.length === definition.cycles) continue;
      if (cycles.length > definition.cycles) {
        cycles.length = definition.cycles;
        continue;
      }
      const trainerSlot = trainerSlots.get(slot.id);
      if (trainerSlot && !clientSlotChanges.has(slot.id)) {
        cycles.push(...clone(trainerSlot.prescriptionsByCycle.slice(cycles.length)));
        continue;
      }
      // Extend a client-edited slot from its own prescriptions so new weeks keep its exercise and targets.
      const previous = [...cycles];
      while (cycles.length < definition.cycles) {
        const cycleIndex = cycles.length + 1;
        const deload = definition.deloadCycles.includes(cycleIndex);
        const source = previous.findLast((cycle) => definition.deloadCycles.includes(cycle.cycleIndex) === deload) || previous.at(-1);
        const sets = clone(source.sets);
        for (const set of sets) {
          let id = `${set.id}-cycle-${cycleIndex}`;
          while (usedSetIds.has(id)) id += "-";
          usedSetIds.add(id);
          Object.assign(set, { id, cycleIndex });
          set.provenance.deload = deload;
        }
        cycles.push({ cycleIndex, sets });
      }
    }
  }

  /**
   * Carry the trainer's changes that were never sent (`base` → `adjusted`) onto what the client trains now
   * (`received`, from their latest sessions), so an update starts from the client's program, their own changes
   * included, and still holds the trainer's. Slots pair by id, as the app pairs them.
   *   { ok: true, definition, name, carried }  the client's program with the trainer's changes on it
   *   { ok: false, code: "conflict", slots }   both changed the same exercise, day or block: nothing is carried and
   *                                            nothing is discarded; the caller keeps the trainer's copy as it is
   * Pure; the caller saves the result only after the compiler accepts it.
   */
  function rebaseAdjustments({ base, adjusted, received, names = {}, customExercises = [] }, setupOptions = {}) {
    const baseName = names.base?.trim(), trainerName = names.adjusted?.trim(), clientName = names.received?.trim();
    const renamed = trainerName !== baseName;
    if (renamed && clientName !== baseName && trainerName !== clientName) return fail("conflict");
    const name = renamed ? trainerName : clientName;
    const validate = setupOptions.validateProgramDefinition || Compiler.validateProgramDefinition;
    const accept = (definition, carried) => validate(definition, setupOptions.catalogSnapshot, customExercises).ok
      ? { ok: true, definition, name, carried } : fail("conflict");
    const trainer = Transition.diffProgramDefinitions(base, adjusted);
    const client = Transition.diffProgramDefinitions(base, received);
    if (!trainer.ok || !client.ok) return fail("invalid-program");
    const changes = definitionChanges(base, adjusted, trainer.changes);
    const titleChange = renamed && clientName !== trainerName && !changes.some((change) => !change.dayId);
    const carried = changes.length + Number(titleChange);
    if (sameDefinitionValue(base, received)) return accept(clone(adjusted), carried);
    if (sameDefinitionValue(base, adjusted)) return accept(clone(received), carried);
    const dayIds = (definition) => definition.days.map((day) => day.id);
    // Slot edits alone cannot reconstruct a trainer's added, removed or reordered days on a changed program.
    if (!sameDefinitionValue(dayIds(base), dayIds(adjusted))) return fail("conflict");
    const result = clone(received);
    const theirs = new Set(client.changes.map((change) => change.slotId));
    const conflicts = [];
    const locate = (definition, slotId) => {
      for (const day of definition.days || []) {
        if (day.kind !== "training") continue;
        const index = (day.slots || []).findIndex((slot) => slot.id === slotId);
        if (index >= 0) return { day, index, slot: day.slots[index] };
      }
      return null;
    };
    for (const change of trainer.changes) {
      if (theirs.has(change.slotId)) { conflicts.push(change.slotId); continue; }
      const now = locate(result, change.slotId);
      if (change.kind === "removed") { if (now) now.day.slots.splice(now.index, 1); continue; }
      const from = locate(adjusted, change.slotId);
      const day = (result.days || []).find((entry) => entry.id === from.day.id && entry.kind === "training");
      if (!day) { conflicts.push(change.slotId); continue; }
      day.slots = day.slots || [];
      if (now) now.day.slots.splice(now.index, 1);
      day.slots.splice(now && now.day === day ? now.index : Math.min(from.index, day.slots.length), 0, clone(from.slot));
    }
    // An order the trainer changed within a day, when the client kept the day's order.
    const ids = (day) => (day?.slots || []).map((slot) => slot.id);
    for (const day of adjusted.days || []) {
      if (day.kind !== "training") continue;
      const before = (base.days || []).find((entry) => entry.id === day.id), target = (result.days || []).find((entry) => entry.id === day.id);
      if (!before || !target) continue;
      const shared = (list, other) => list.filter((id) => other.includes(id));
      const was = shared(ids(before), ids(day)), wanted = shared(ids(day), ids(before));
      if (JSON.stringify(was) === JSON.stringify(wanted)) continue;
      const kept = shared(ids(before), ids((received.days || []).find((entry) => entry.id === day.id)));
      if (JSON.stringify(kept) !== JSON.stringify(shared(ids(before), kept))) { conflicts.push(day.id); continue; }
      const order = ids(day).filter((id) => ids(target).includes(id));
      const placed = target.slots.filter((slot) => order.includes(slot.id)).sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id));
      target.slots = target.slots.map((slot) => (order.includes(slot.id) ? placed.shift() : slot));
    }
    // Carry changes to day and program fields independently of the slot diff.
    const mergeFields = (before, wanted, theirs, target, ignored, conflict) => {
      for (const key of new Set([...Object.keys(before), ...Object.keys(wanted)])) {
        if (ignored.includes(key) || sameDefinitionValue(before[key], wanted[key])) continue;
        if (!target || (!sameDefinitionValue(theirs[key], before[key]) && !sameDefinitionValue(theirs[key], wanted[key]))) {
          conflicts.push(conflict ?? key);
        } else if (wanted[key] === undefined) {
          delete target[key];
        } else {
          target[key] = clone(wanted[key]);
        }
      }
    };
    for (const day of adjusted.days) {
      const before = base.days.find((entry) => entry.id === day.id);
      const theirDay = received.days.find((entry) => entry.id === day.id);
      const target = result.days.find((entry) => entry.id === day.id);
      mergeFields(before, day, theirDay, target, ["slots"], day.id);
    }
    mergeFields(base, adjusted, received, result, ["days", "provenance"]);
    // The editor updates duration estimates on every edit. They describe the merged days.
    mergeFields(base.provenance, adjusted.provenance, received.provenance, result.provenance, ["estimatedSessionSeconds"]);
    if (adjusted.cycles > base.cycles && received.cycles === base.cycles) {
      const baseSlots = new Map(base.days.flatMap((day) => day.slots || []).map((slot) => [slot.id, slot]));
      const trainerSlots = new Map(adjusted.days.flatMap((day) => day.slots || []).map((slot) => [slot.id, slot]));
      for (const slotId of theirs) {
        if (trainerEditedExtendedSlot(baseSlots.get(slotId), trainerSlots.get(slotId), adjusted)) conflicts.push(slotId);
      }
    }
    if (conflicts.length) return { ok: false, code: "conflict", slots: [...new Set(conflicts)] };
    if (adjusted.cycles !== base.cycles && received.cycles === base.cycles) resizePrescriptions(result, adjusted, theirs);
    for (const day of result.days || []) (day.slots || []).forEach((slot, index) => { if (Number.isInteger(slot.order)) slot.order = index + 1; });
    if (result.provenance.estimatedSessionSeconds) {
      result.provenance.estimatedSessionSeconds = Object.fromEntries(result.days.filter((day) => day.kind === "training")
        .map((day) => [day.name, Compiler.estimateDaySeconds(day, undefined, setupOptions.catalogSnapshot)]));
    }
    return accept(result, carried);
  }

  /**
   * Where adjusting a client's program starts (owner, 2026-11-29): from what the client trains now, the program of
   * their latest sessions with their own changes in it, so the update's changes are the trainer's alone.
   *   copy         the client's copy here: { name, definition, customExercises, updatedAt }
   *   trains       the program of the client's latest sessions, or null when none arrived
   *   received     every received program with when it arrived, oldest first: [{ receivedAt, program }]
   *   lastSentAt   when the last link for this client was created, or null
   * Returns
   *   { kind: "copy" }                                   the copy: no sessions yet, nothing differs, or it was adjusted
   *                                                      here after the latest sessions (so from them)
   *   { kind: "received", name, definition, customExercises }  the copy holds nothing unsent: start from what they train
   *   { kind: "rebased", name, definition, customExercises }   unsent changes carried onto what they train
   *   { kind: "kept", code }                             unsent changes that cannot be carried ("conflict") or have no
   *                                                      earlier program to carry them from ("no-base"): the copy stays
   */
  function adjustStart({ copy, trains, received = [], lastSentAt = null }, setupOptions = {}) {
    if (!copy || !trains) return { kind: "copy" };
    const sameProgram = (left, right) => left.name?.trim() === right.name?.trim()
      && sameDefinitionValue(left.definition, right.definition)
      && sameDefinitionValue(left.customExercises || [], right.customExercises || []);
    if (sameProgram(trains, copy)) return { kind: "copy" };
    const latest = received.at(-1);
    if (latest && copy.updatedAt > latest.receivedAt) return { kind: "copy" };
    const unsent = lastSentAt === null || copy.updatedAt > lastSentAt;
    const base = [...received].reverse().find((entry) => entry.receivedAt < copy.updatedAt);
    if (!unsent || (base && sameProgram(copy, base.program))) {
      return { kind: "received", name: trains.name?.trim(), definition: clone(trains.definition), customExercises: clone(trains.customExercises || []) };
    }
    if (!base) return { kind: "kept", code: "no-base" };
    const custom = [...(trains.customExercises || []), ...(copy.customExercises || []).filter((entry) => !(trains.customExercises || []).some((other) => other.id === entry.id))];
    const rebased = rebaseAdjustments({ base: base.program.definition, adjusted: copy.definition, received: trains.definition,
      names: { base: base.program.name, adjusted: copy.name, received: trains.name },
      customExercises: custom }, setupOptions);
    return rebased.ok ? { kind: "rebased", name: rebased.name, definition: rebased.definition, customExercises: clone(custom) } : { kind: "kept", code: rebased.code };
  }

  function handoffsForClient(workspace, clientId) {
    return Object.values(workspace.handoffs).filter((handoff) => handoff.clientId === clientId)
      .sort((left, right) => left.sentAt.localeCompare(right.sentAt));
  }

  const api = Object.freeze({
    SCHEMA, STORES, META_KEY, LIMITS, MATCHES,
    trainingSlotIds, validateSnapshot, validateUpdateBody, applyChanges, describeUpdateBody, sameDefinitionValue,
    createWorkspace, withCreation, setTrainer, markBackedUp, dismissBackupPrompt, withoutBackupPrompt,
    addClient, editClient, archiveClient, removeClient,
    saveProgram, copyProgram, removeProgram, previewAssign, assignProgram, setStartingLoads, setUpdateMessage, handoffKind,
    buildHandoff, recordHandoff, matchUpdate, receiveUpdate, assignUpdate, removeUpdate,
    updatesForClient, unassignedUpdates, handoffsForClient, trainerPrograms, remapSlots, rebaseAdjustments, adjustStart, updateChanges,
  });
  if (node) module.exports = api;
  else root.TauriferStudioModel = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
