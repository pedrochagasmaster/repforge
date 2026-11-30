// Writes strings.md: every proposed string in EN and PT, grouped by slice and screen, for owner approval.
//   node docs/design/trainer-site/strings-table.mjs
import { writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { NEW, APPROVED, EXISTING } from "./strings.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../..");
const en = JSON.parse(readFileSync(join(root, "i18n-en.json"), "utf8")), pt = JSON.parse(readFileSync(join(root, "i18n-pt.json"), "utf8"));
const cell = (s) => s.replaceAll("|", "\\|").replaceAll("\n", "<br>");
const starts = (...prefixes) => (k) => prefixes.some((p) => k.startsWith(p));
const groups = [
  ["Shell · navigation on a phone and a laptop", starts("studio.name", "studio.nav.", "studio.rail.", "studio.back.")],
  ["Slice 5 · first run", starts("studio.first.")],
  ["Slice 5 · client list", starts("studio.clients.", "studio.status.", "studio.when.", "studio.count.", "studio.backup.prompt_", "studio.lost.", "studio.stale.", "studio.safari.")],
  ["Slice 5 · add client, choose or build a program", starts("studio.add.", "studio.new.", "studio.program.", "studio.editor.")],
  ["Slice 5 · starting loads and the message", starts("studio.loads.", "studio.message_to")],
  ["Slice 5 · handoff", starts("studio.handoff.")],
  ["Slice 5 · a client with a program handed over", starts("studio.client.", "studio.replace.", "studio.remove.")],
  ["Slice 5 · your programs", starts("studio.programs.")],
  ["Slice 5 · backup", (k) => k.startsWith("studio.backup.") && !k.startsWith("studio.backup.prompt_")],
  ["Slice 6 · opening a client's sessions link", starts("studio.open.", "studio.link.", "studio.browser.")],
  ["Slice 6 · client review", starts("studio.review.")],
  ["Slice 6 · all sessions", starts("studio.sessions.")],
  ["Slice 6 · adjust and send the update", starts("studio.adjust.", "studio.update.")],
];
let out = "# Trainer site · strings (EN and PT)\n\nGenerated from `strings.mjs` by `strings-table.mjs`; edit the source, not this file. Keys are working names: the slice that ships a string gives it its final key. **Every row in the slice tables is new and was approved by the owner on 2026-11-29**, with three rewordings from the shortlist (`studio.safari.line`, `studio.first.ios` and `studio.lost.body` for the seven-day sentence; `studio.backup.warning`; `studio.open.unknown.hint`). Five were added and approved the same day for gaps slice 5 found: `studio.stale.newer`, `studio.when.date`, `studio.replace.body.other`, `studio.replace.confirm.other` and `studio.backup.invalid`, with `studio.replace.body` and `studio.replace.confirm` renamed to their `.one` forms. The app's shipped strings the site also reuses beyond the table at the end (`toast.storage_full`, `toast.program_save_failed`, `relay.share.attribution_note`, `settings.appearance.light` and `.dark`, `untitled_program`, `program.default.day`, `rest.inline.label`, the picker's `picker.*` strings and the review editor's own strings) were approved as they are on the same day. Later that day the owner approved the singular and zero forms (`studio.count.*`, `studio.open.summary.one`, `studio.open.already.body.one`, `studio.remove.body.one` and `.none`), the words for the two other pages that cannot open a list (`studio.stale.storage`, `studio.stale.invalid`), and the reuse of the app's shipped `draft.recovery.copied` after Copy link. For slice 6 the owner approved the singular forms (`studio.review.range.one`, `studio.review.all.one`, `studio.review.sets.one`, `studio.review.effort_sub.one`, `studio.count.set.*`), the plurals `studio.review.has_note.other` and `studio.update.sent_changes.other`, and the legend `studio.review.loads_note.down` with its ↓ mark, the same day, and starting a program from one of the trainer's programs (`studio.new.*`, with the app's shipped `setup.shared.create` for the empty start), the import line that counts received sessions (`studio.backup.import_device_sessions`, `studio.count.received_session.*`) and the warning when the trainer's unsent changes cannot be carried (`studio.adjust.client_changed`). `{name}` is a person's name (the client's first name in titles and buttons), `{program}` a program's name, `{date}`, `{from}` and `{to}` localized dates, `{when}` a relative day (\"today\", \"yesterday\", \"on Nov 23\").\n\nPortuguese uses \"personal\" for the trainer and \"aluno/aluna\" for the client; the plural and the tab are \"Alunos\", and the singular is written \"aluno ou aluna\" where no name is known (decision 6 of 2026-11-29 in the README). No string says a link was seen, opened or delivered.\n";
let count = 0;
for (const [title, test] of groups) {
  const keys = Object.keys(NEW).filter(test);
  out += `\n## ${title}\n\n| Key | Status | EN | PT |\n| --- | --- | --- | --- |\n`;
  for (const k of keys) { out += `| \`${k}\` | approved 2026-11-29 | ${cell(NEW[k][0])} | ${cell(NEW[k][1])} |\n`; count++; }
}
if (count !== Object.keys(NEW).length) throw new Error("a string is in no group, or in two");
out += `\n## Approved in the app-side candidates (#841), reused word for word\n\nFrozen at the values the owner approved for the site (\`APPROVED\` in \`strings.mjs\`); the app's candidates file may have moved on since.\n\n| Key | EN | PT |\n| --- | --- | --- |\n`;
for (const [k, [en, pt]] of Object.entries(APPROVED)) out += `| \`${k}\` | ${cell(en)} | ${cell(pt)} |\n`;
out += `\n## Existing app strings reused unchanged\n\n| Key | EN | PT |\n| --- | --- | --- |\n`;
for (const k of EXISTING) { if (en[k] == null || pt[k] == null) throw new Error(`no i18n ${k}`); out += `| \`${k}\` | ${cell(en[k])} | ${cell(pt[k])} |\n`; }
writeFileSync(join(here, "strings.md"), out);
console.log(`${count} new strings, ${Object.keys(APPROVED).length} approved in #841, ${EXISTING.length} reused`);
