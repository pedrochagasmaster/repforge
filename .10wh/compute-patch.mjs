// Patched copies of the checkout for the compute-* proofs. Every replacement must match exactly once.
import { cpSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs"; import { join } from "node:path"; import { tmpdir } from "node:os";
import { BASE } from "./lib.mjs";
export function patched(name, edits, from = BASE) {
  const dir = join(mkdtempSync(join(tmpdir(), "cmp-")), name); cpSync(from, dir, { recursive: true, filter: (p) => !/node_modules|\.git$/.test(p) });
  for (const [file, before, after] of edits) { const path = join(dir, file), text = readFileSync(path, "utf8"), n = text.split(before).length - 1; if (n !== 1) throw new Error(`${name}: ${file} matched ${n} times: ${before.slice(0, 80)}`); writeFileSync(path, text.replace(before, () => after)); }
  return dir;
}
/** The editor compares documents by walking them and stopping at the first difference, instead of building two sorted JSON texts. */
export const EDITOR_COMPARE = [
  ["program-editor.js", "const equal = (a, b) => laxCanonicalJson(a) === laxCanonicalJson(b);", `const equal = (a, b) => {
    if (a === b) return true;
    if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return laxCanonicalJson(a) === laxCanonicalJson(b);
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) return a.length === b.length && a.every((item, index) => equal(item, b[index]));
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(key => Object.prototype.hasOwnProperty.call(b, key) && equal(a[key], b[key]));
  };`],
  ["program-editor.js", "const draftSignature = (identity, doc, editList) => laxCanonicalJson({", "const draftSignature = (identity, doc, editList) => ({"],
  ["program-editor.js", "if (sig === lastPersistedDraftSig) return;", "if (lastPersistedDraftSig && equal(sig, lastPersistedDraftSig)) return;"],
  ["program-editor.js", "        lastPersistedDraftSig = sig;\n", "        lastPersistedDraftSig = clone(sig);\n"],
  ["program-editor.js", "lastPersistedDraftSig = draftSignature(baseIdentity, document, edits);", "lastPersistedDraftSig = clone(draftSignature(baseIdentity, document, edits));"],
];
/** Copies made only to be copied again by the next owner. */
export const EDITOR_CLONES = [
  ["program-editor.js", "          document: clone(document),\n          edits: clone(edits),\n          savedAt: new Date().toISOString(),", "          document,\n          edits,\n          savedAt: new Date().toISOString(),"],
  ["program-editor.js", "adapter.commit({ expectedToken: clone(token), nextDocument: clone(document), intent: intent(edit.kind, edit) })", "adapter.commit({ expectedToken: clone(token), nextDocument: document, intent: intent(edit.kind, edit) })"],
  ["program-editor.js", "const accepted = clone(returnedDocument);", "const accepted = returnedDocument;"],
];
/** The setup draft is normalized once per edit instead of three times, the footer drawn once instead of twice, and activation draws once instead of twice. */
export const REVIEW = [
  ["app.js", "envelope=ProgramEntry.advanceSetupDraftEnvelope(handle.envelope,queuedState,setupDraftOwnerId)", "envelope={schemaVersion:handle.envelope.schemaVersion,draftId:queuedState.draftId,revision:handle.envelope.revision+1,ownerId:setupDraftOwnerId,state:queuedState}"],
  ["app.js", "edits:review.edits});\n    syncEntryAdjustFooter()}", "edits:review.edits})}"],
  ["app.js", "setOnboardingOrigin(null);resetDayToFirst();LandingUi.closeFirstRun();closeOnboarding();\n  if(destination===\"program-edit\"){", "setOnboardingOrigin(null);resetDayToFirst();LandingUi.closeFirstRun();window.__oneRender=true;closeOnboarding();window.__oneRender=false;\n  if(destination===\"program-edit\"){"],
  ["app.js", "    log.classList.add(\"active\")}\n  render()}", "    log.classList.add(\"active\")}\n  if(!window.__oneRender)render()}"],
];
