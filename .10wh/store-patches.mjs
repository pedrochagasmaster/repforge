// Crude proof patches. Not production code: they show how much of the cost and of the size limit is really there.
const D = "durable-state.js", S = "state-schema.js", A = "app.js";
// Same answer as comparing canonical JSON texts, without building them.
const EQUAL = `
  const jv = (v) => typeof v === "number" ? (Number.isFinite(v) ? v : null) : (v === undefined || typeof v === "function" || typeof v === "symbol") ? undefined : v;
  function jsonEqual(a, b) {
    if (a === b) return true;
    a = jv(a); b = jv(b); if (a === b) return true;
    if (a == null || b == null || typeof a !== "object" || typeof b !== "object") return false;
    if (Array.isArray(a)) {
      if (!Array.isArray(b) || a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) { let x = a[i], y = b[i]; if (x === y) continue; x = jv(x); y = jv(y); if (x === undefined) x = null; if (y === undefined) y = null; if (x !== y && !jsonEqual(x, y)) return false; }
      return true;
    }
    if (Array.isArray(b)) return false;
    let n = 0;
    for (const k of Object.keys(a)) { const x = a[k]; if (jv(x) === undefined) continue; n++; if (!Object.prototype.hasOwnProperty.call(b, k)) return false; const y = b[k]; if (x !== y && !jsonEqual(x, y)) return false; }
    for (const k of Object.keys(b)) if (jv(b[k]) !== undefined) n--;
    return n === 0;
  }
`;
const TRIPLE = `
  // The journal keeps only the sessions that differ between base, live base and proposal. An equal session in all
  // three leaves the merge target untouched, so replay does not need it.
  const SESSION_MAPS = ["sessionEvents", "sessionTiming", "warmupObservations"];
  function sparseTriple(snaps) {
    const maps = [];
    for (const s of snaps) { const m = new Map(); for (const r of s.log || []) { if (!r || !r.session) return null; const k = String(r.session), g = m.get(k); if (g) g.push(r); else m.set(k, [r]); } maps.push(m); }
    const keep = new Set(), seen = new Set();
    for (const m of maps) for (const k of m.keys()) { if (seen.has(k)) continue; seen.add(k); const g = maps.map((x) => x.get(k)); if (!(g[0] && g[1] && g[2] && jsonEqual(g[0], g[1]) && jsonEqual(g[0], g[2]))) keep.add(k); }
    return snaps.map((s) => {
      const out = { ...s, log: (s.log || []).filter((r) => keep.has(String(r.session))) }; delete out[STORAGE_REV];
      for (const f of SESSION_MAPS) { if (!isPlainStateObject(out[f])) continue; const kept = Object.entries(out[f]).filter(([k, v]) => !snaps.every((x) => isPlainStateObject(x[f]) && hasOwn(x[f], k) && jsonEqual(x[f][k], v))); if (kept.length || f !== "warmupObservations") out[f] = Object.fromEntries(kept); else delete out[f]; }
      return out;
    });
  }
  /** The full state before a journaled change: the current head with the journal's changed sessions put back. */
  function denseRollback(j, head) {
    const changed = new Map(); for (const r of j.proposal.log) changed.set(String(r.session), []); for (const r of j.base.log) { const k = String(r.session); if (!changed.has(k)) changed.set(k, []); changed.get(k).push(r); }
    const out = { ...j.rollback, log: [] }, done = new Set();
    for (const r of head.log) { const k = String(r.session); if (!changed.has(k)) { out.log.push(r); continue; } if (!done.has(k)) { done.add(k); out.log.push(...changed.get(k)); } }
    for (const [k, rows] of changed) if (!done.has(k)) out.log.push(...rows);
    for (const f of SESSION_MAPS) { const now = isPlainStateObject(head[f]) ? { ...head[f] } : {}; for (const k of Object.keys(isPlainStateObject(j.proposal[f]) ? j.proposal[f] : {})) delete now[k]; Object.assign(now, isPlainStateObject(j.base[f]) ? j.base[f] : {}); if (Object.keys(now).length) out[f] = now; else if (!isPlainStateObject(j.base[f]) || f === "warmupObservations") delete out[f]; else out[f] = now; }
    return out;
  }
`;
export const SPARSE = [
  [D, "  // --- Three-Way State Rebase ---\n", EQUAL + TRIPLE + "  // --- Three-Way State Rebase ---\n"],
  [D, "version: 2, id, order: pendingJournalOrder(), base: unversionedSnapshot(base), liveBase: unversionedSnapshot(liveBase),\n      proposal: unversionedSnapshot(proposal), replace:", "version: 2, id, order: pendingJournalOrder(), ...(() => { const t = opts.replace ? null : sparseTriple([base, liveBase, proposal]); return t ? { base: t[0], liveBase: t[1], proposal: t[2], sparseLog: true } : { base: unversionedSnapshot(base), liveBase: unversionedSnapshot(liveBase), proposal: unversionedSnapshot(proposal) }; })(), replace:"],
  [D, "    return decodePendingJournal(key, raw);\n  }\n\n  /** @param {PendingJournalRecord | null} record @param {DurableSnapshot} snapshot @param {{ forceRollback", "    const record = decodePendingJournal(key, raw); if (record && journal.sparseLog) record.full = [base, liveBase]; return record;\n  }\n\n  /** @param {PendingJournalRecord | null} record @param {DurableSnapshot} snapshot @param {{ forceRollback"],
  [D, "!storageSnapshotsEqual(unversionedSnapshot(rollback), record.journal.base)", "!storageSnapshotsEqual(unversionedSnapshot(rollback), record.full ? unversionedSnapshot(record.full[0]) : record.journal.base)"],
  [D, "        parsed.value.proposal = unversionedSnapshot(proposal);\n        delete parsed.value.preflightPending;", "        const t = rec.full && sparseTriple([rec.full[0], rec.full[1], proposal]); if (t) { parsed.value.base = t[0]; parsed.value.liveBase = t[1]; parsed.value.proposal = t[2]; } else parsed.value.proposal = unversionedSnapshot(proposal);\n        delete parsed.value.preflightPending;"],
  [D, "if (dec) return { ok: true, record: dec }; }", "if (dec) { dec.full = rec.full; return { ok: true, record: dec }; } }"],
  [D, "transitionPayloadMalformed: rawTransitionMetadataMalformed(j.proposal), rollback,", "transitionPayloadMalformed: rawTransitionMetadataMalformed(j.proposal), rollback, sparseRollback: j.sparseLog === true && !hasOwn(j, \"rollback\") && !!rollback,"],
  [D, "    if (j.rollback && head) {\n      const cand", "    if (j.sparseRollback && head) { j.rollback = denseRollback(j, head); j.sparseRollback = false; }\n    if (j.rollback && head) {\n      const cand"],
];
export const FAST = [
  ...SPARSE,
  // 1. Compare values, not canonical texts; strip metadata from a shallow copy.
  [D, "const storageSnapshotsEqual = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(canonicalize(a)) === JSON.stringify(canonicalize(b));", "const storageSnapshotsEqual = (/** @type {unknown} */ a, /** @type {unknown} */ b) => jsonEqual(a, b);"],
  [D, "      const c = cloneSnapshot(s);\n      if (c && typeof c === \"object\") { delete c._storageRevision;", "      const c = s && typeof s === \"object\" ? { ...s } : s;\n      if (c && typeof c === \"object\") { delete c._storageRevision;"],
  // 2. Saved rows are never edited in place, so internal copies share them.
  [D, "const cloneSnapshot = (/** @type {unknown} */ s) => stateSchema().cloneDurableSnapshot(s);", `const cloneSnapshot = (/** @type {any} */ s) => {
    if (!s || typeof s !== "object" || !Array.isArray(s.log)) return stateSchema().cloneDurableSnapshot(s);
    const { log, _storageDraftTransaction: txn, ...rest } = s, out = stateSchema().cloneDurableSnapshot(rest); out.log = log.slice();
    if (txn) { const { previous, ...t } = txn; out._storageDraftTransaction = { ...stateSchema().cloneDurableSnapshot(t), previous: cloneSnapshot(previous) }; }
    return out;
  };`],
  [D, "const jsonClone = (/** @type {unknown} */ s) => (s == null ? s : JSON.parse(JSON.stringify(s)));", `const isRows = (s) => Array.isArray(s) && s.length > 0 && !!s[0] && typeof s[0] === "object" && "session" in s[0] && "exerciseId" in s[0];
  const jsonClone = (/** @type {any} */ s) => { if (s == null) return s; if (isRows(s)) return s.slice(); if (Array.isArray(s.log)) { const { log, ...rest } = s; return { ...JSON.parse(JSON.stringify(rest)), log: log.slice() }; } return JSON.parse(JSON.stringify(s)); };`],
  [D, "for (const r of snapshot.log) if (r?.day === from || (r?.session && sessions.has(r.session))) r.day = to;", "snapshot.log = snapshot.log.map((/** @type {any} */ r) => (r?.day === from || (r?.session && sessions.has(r.session))) ? { ...r, day: to } : r);"],
  [D, "if (targetDay != null) for (const r of rows) r.day = targetDay;", "if (targetDay != null && rows.some((r) => r.day !== targetDay)) snapshot.log = snapshot.log.map((/** @type {any} */ r) => r?.session === sid ? { ...r, day: targetDay } : r);"],
  [A, "function cloneSnapshot(s){return StateSchema.cloneSnapshot(s)}", "function cloneSnapshot(s){if(!s||!Array.isArray(s.log))return StateSchema.cloneSnapshot(s);const{log,...rest}=s;const out=StateSchema.cloneSnapshot(rest);out.log=log.slice();return out}"],
  // 3. A row that passed validation is not validated again while it is the same object.
  [S, "!Array.isArray(s.log)||!s.log.every(row=>isSafeLogRow(row,options)))return false;", "!Array.isArray(s.log)||!s.log.every(row=>checkedRows.has(row)||isSafeLogRow(row,options)&&!!checkedRows.add(row)))return false;"],
  [S, "  function isValidMuscleDomainTree(value,seen=new WeakSet()){\n    if(value===null||typeof value!==\"object\")return true;", "  const checkedRows=new WeakSet();\n  function isValidMuscleDomainTree(value,seen=new WeakSet()){\n    if(value===null||typeof value!==\"object\"||checkedRows.has(value))return true;"],
  [S, "previous:cloneDurableSnapshot(previous)}}", "previous:{...cloneDurableSnapshot({...previous,log:[]}),log:previous.log.slice()}}}"],
  // 4. Reading a replica back: the same text as last time is the same state; a copy equal to the head is the head.
  [D, "    const p = parseJson(r.raw);\n    return p.ok ? classifyReplicaValue(p.value, r.raw) : { status: \"invalid\", raw: r.raw, parsed: null };", `    if (key === KEY && lastLocal && lastLocal.raw === r.raw) return { ...lastLocal.read };
    const p = parseJson(r.raw), head = persistHead;
    const read = !p.ok ? { status: "invalid", raw: r.raw, parsed: null } : head && jsonEqual(p.value, head) ? asHead(head, r.raw) : classifyReplicaValue(p.value, r.raw);
    if (key === KEY) lastLocal = { raw: r.raw, read };
    return read;`],
  [D, "  /** @param {string} [key] @returns {ReplicaRead} */\n  function readLocalStatus(", "  let lastLocal = null;\n  const asHead = (head, raw) => ({ status: \"valid\", raw, parsed: cloneSnapshot(head), recoveryCarrierClassification: stateSchema().classifyRecoveryCarrier(head.recoveryTransitions) });\n  /** @param {string} [key] @returns {ReplicaRead} */\n  function readLocalStatus("],
  [D, ": classifyReplicaValue(parsed, parsed);", ": key === KEY && persistHead && jsonEqual(parsed, persistHead) ? asHead(persistHead, parsed) : classifyReplicaValue(parsed, parsed);"],
  [D, "      const wrote = lsSet(KEY, JSON.stringify(snapshot));", "      const raw = JSON.stringify(snapshot), wrote = lsSet(KEY, raw); if (wrote.ok) lastLocal = { raw, read: asHead(snapshot, raw) };"],
];
