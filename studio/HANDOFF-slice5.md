# Trainer site · what slice 5 leaves for slice 6

Slice 5 (PR #874) is complete. Its rulings, the strings approved for it, the deviations and their disposition, and its verification are in the PR body. This file keeps only what the next slice needs.

## Not started (slice 6)

- Client review, all sessions, adjust (the client's note under its exercise, "Swapped"), the update's message, QR and send, the client after sending, the "open in browser" landing screen.
- The open-in-browser screen for a sessions link opened in a browser with no client list (today a link in the address is opened only when the site already has a list).
- "Review the sessions" on the matched and already-saved screens (deviation 3 of slice 5).
- Exercise art in the editor (`tile` returns nothing) and the app's full picker.

## Still without approved words

- A list whose stored records fail validation (`invalid-stored-data`): the page offers Reload only (`mountRefusal` in `studio-ui.js`; `docs/backlog.md`).

## Fidelity

Slice 5's frames were compared at full size for EN light at 390 and 1280, and for 320/200%/PT dark in every state; not every one of the 682 frames was opened individually. Regenerate with the capture command below.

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
