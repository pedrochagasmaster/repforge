# Trainer site · what slice 5 leaves for slice 6

Slice 5 (PR #874) is complete. Its rulings, the strings approved for it, the deviations and their disposition, and its verification are in the PR body. This file keeps only what the next slice needs.

## Not started (slice 6)

- Client review, all sessions, adjust (the client's note under its exercise, "Swapped"), the update's message, QR and send, the client after sending, the "open in browser" landing screen.
- The open-in-browser screen for a sessions link opened in a browser with no client list. Today such a link waits in the address through the first run (or the data-lost screen) and opens once the device has a list; slice 6's landing screen may replace that.
- "Review the sessions" on the matched and already-saved screens (deviation 3 of slice 5).
- Exercise art in the editor (`tile` returns nothing) and the app's full picker.

## Waiting for the owner

- **"Start from one of your programs"** (a judge ruling for "Build a new program") is not built: no approved or shipped string offers the choice or names the copy. `openEditor({ template })` in `studio-ui.js` is the hook. Strings to approve (proposed):
  - section label: "Start from one of your programs" / "Começar de um dos seus treinos";
  - the empty choice: the app's shipped `setup.shared.create`, "Create a program from scratch" / "Criar um treino do zero", or a new "Start empty" / "Começar vazio";
  - the copy's name: "{program} (copy)" / "{program} (cópia)";
  - a note: "Your program doesn't change." / "O seu treino não muda."
- **Words for two refusal pages**, which offer Reload only: IndexedDB unavailable (`storage-unavailable`) and a list whose stored records fail validation (`invalid-stored-data`) (`mountRefusal` in `studio-ui.js`; `docs/backlog.md`).
- **Singular forms** for `studio.program.meta`, `studio.backup.last`, `studio.backup.import_body`, `studio.open.summary`, `studio.open.already.body`, `studio.remove.body` and `studio.client.loads_row`. `counted()` in `studio-ui.js` already uses a key's `.one` form when the count is 1 and that form exists, so approved text drops into `strings.mjs` and `studio-strings.js` with no code change. The count that picks the form: days for `program.meta`, clients for `backup.last` and `backup.import_body`, sessions for `open.summary`, `open.already.body` and `remove.body`, and exercises (`{m}`) for `client.loads_row`.
- A visible "copied" confirmation after Copy link.

## Fidelity

Slice 5's frames were compared at full size for EN light at 390 and 1280, and for 320/200%/PT dark, in every state that `tools/studio-capture.mjs` draws; not every one of the 682 frames was opened individually. The capture tool has no frames for the open-* states (matched, unknown and moving, already saved, newer, storage full, incomplete, unavailable), and those states have no approved sheets either; the screens suite covers them. Adding them to the capture tool means seeding a relay record per state, as the suite's `updateLink` does. Regenerate with the capture command below.

## How to run

```sh
(cd test && npm ci) && (cd services/trainer-relay && npm ci)          # once
node --test studio/test/*.test.mjs                                     # model, store, service, dist, strings, revision
python3 -m http.server 8812 --bind 127.0.0.1 &                         # the app preview the shell suite compares origins with
REPFORGE_URL=http://127.0.0.1:8812/ node test/studio-shell-browser.mjs
REPFORGE_URL=http://127.0.0.1:8812/ node test/studio-screens-browser.mjs
node tools/studio-capture.mjs --out /tmp/studio-frames [--only id,id] [--text text200] [--quick]
node docs/design/trainer-site/strings-table.mjs                        # strings.md from strings.mjs
node --test test/ci.mjs && node tools/run-tests.mjs --check             # inventory and ledger
```

Set `REPFORGE_CHROME` to a Chromium binary when the Playwright under `test/` has no browser of its own. After changing any file the site precaches, move `REVISION` in `studio/studio-assets.js` and record the new fingerprint in `studio/test/sw.test.mjs` (the test prints both). `studio/studio-strings.js` has no generator: add an approved string to `docs/design/trainer-site/strings.mjs` and to both tables of `studio-strings.js`; `studio/test/strings.test.mjs` holds them equal.
