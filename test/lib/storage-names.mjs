/**
 * The persisted storage names a suite needs on the Node side: localStorage keys, the IndexedDB database and store,
 * and the state-write lock. Each is read from the production owner that exports it, so a rename there reaches every
 * suite at once. These names are compatibility contracts (an installed device keeps its data under them): a suite
 * must keep the literal only where the value runs inside the page (`page.evaluate`, `addInitScript`, source strings
 * shipped to the browser), which cannot see a Node import. Pass the name in as an argument there.
 *
 * `UI_KEY` and `DRAFT_WRITE_LOCK` are the two names no module exports yet; each is declared next to its owner's code
 * (app.js `INSTALL_UI_KEY`, near the install-transfer keys; durable-state.js `DRAFT_WRITE_LOCK`, beside `STORAGE_LOCK`),
 * and `test/ci.mjs` fails if the owner stops declaring the literal. Replace each with an import when the owner exports it.
 */
import { createRequire } from "node:module";

const durable = createRequire(import.meta.url)("../../durable-state.js");

export const STATE_KEY = durable.KEY;
export const DRAFT_KEY = durable.DRAFT;
export const INSTALLED_EDITOR_DRAFT_KEY = "repforge_installed_editor_draft_v1";
export const HISTORY_EDIT_DRAFT_KEY = "repforge_history_edit_draft_v1";
export const DRAFT_CHECKPOINT_KEY = durable.DRAFT_V2_CHECKPOINT;
export const DRAFT_PENDING_PREFIX = durable.DRAFT_PENDING_PREFIX;
export const DRAFT_CLOSE_PREFIX = durable.DRAFT_CLOSE_PREFIX;
export const PENDING_KEY = durable.PENDING;
export const PENDING_PREFIX = durable.PENDING_PREFIX;
export const DB_NAME = durable.DB;
export const STORE_NAME = durable.STORE;
export const STATE_WRITE_LOCK = durable.STORAGE_LOCK;
export const UI_KEY = "repforge_ui_v1";
/**
 * The draft-write lock, nested inside the state-write lock for DraftV2 writes. Its owner is durable-state.js
 * (`DRAFT_WRITE_LOCK`, near `STORAGE_LOCK`), which does not export it; `test/ci.mjs` fails if that file stops declaring
 * this literal. Replace it with an import when the owner exports it.
 */
export const DRAFT_WRITE_LOCK = "repforge:draft-write";
