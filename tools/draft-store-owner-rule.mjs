#!/usr/bin/env node
// The draft-store-owner rule of tools/check-architecture.mjs as a command: app.js only forwards to the DraftStore and
// the DraftV2 checkpoint that durable-state.js owns. `node tools/check-architecture.mjs` runs the same rule with
// all the others; this file exists to check one checkout's two files on their own.
//
//   node tools/draft-store-owner-rule.mjs
//   TAURIFER_DRAFT_STORE_ROOT=<checkout> node tools/draft-store-owner-rule.mjs

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { draftStoreProblems } from "./check-architecture.mjs";

const root = resolve(process.env.TAURIFER_DRAFT_STORE_ROOT || join(dirname(fileURLToPath(import.meta.url)), ".."));
const app = readFileSync(join(root, "app.js"), "utf8");
const durable = readFileSync(join(root, "durable-state.js"), "utf8");

// The first problem fails.
const [problem] = draftStoreProblems(app, durable);
if (problem) throw new Error(`draft-store ownership: ${problem}`);
console.log("draft-store ownership: ok");
