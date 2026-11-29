# Trainer site slice 5 · handoff

Written 2026-11-29 when the owner moved the remaining trainer-loop work to another agent. Branch `feat/trainer-site-slice5`, draft PR #874. Work in progress: the code is complete for slice 5 as scoped below and green locally, but `ci` has not yet passed on the current head (see "Partly done").

## Rulings this work follows (judge, 2026-11-29)

- **QR decoder:** jsQR 1.4.0, vendored byte for byte under `studio/vendor/jsqr-1.4.0/` with its LICENSE and README, hash pinned in `studio/test/dist.test.mjs`, attribution in `NOTICE.md`. Loaded only on Scan a code (and only where the browser has no `BarcodeDetector`), precached by the site's worker (`lazy` in `studio-assets.js`), never in the app.
- **Editor:** option B, `mountProgramReview` from `program-review.js`. Extracting the installed editor's host code from `app.js` (option A) waits for #850 and is in `docs/backlog.md`.
- **Build a new program:** starts from a minimal valid definition, one empty training day plus six rest days (`emptyDefinition` in `studio-ui.js`), using the editor's own add. It is stored once it validates.
- **Open-* screens are in this slice:** opening, matched (saved, with Move), unknown with the assign step, already saved, expired, newer, incomplete, unavailable, storage full. The review, sessions list, adjust and sending an update stay in slice 6.
- **Strings:** approved site strings only (`docs/design/trainer-site/strings.mjs`); the app's shipped strings are reused where the meaning is the same, copied from `i18n-*.json` because `i18n.js` is not part of the site. Anything with no equivalent is kept out of the UI and listed below.

## Done

- Screens, phone and laptop layout: `studio/studio-ui.js`, `studio/studio.css`, `studio/studio-theme.js`, `studio/index.html`, `studio/studio-boot.js`.
- Copy: `studio/studio-strings.js` (generated from the approved strings and the app's JSON; `studio/test/strings.test.mjs` holds both equal).
- Service worker: `studio/sw.js` (cache `taurifer-studio-v2`, precache is the inventory), registered in `studio-boot.js`; `studio/test/sw.test.mjs` pins the inventory fingerprint to `REVISION`.
- Data layer, additive only: `studio-service.js` `receiveUpdate` also returns the link's expiry (both outcomes) and the program name (success).
- Inventory and build: `studio/studio-assets.js` (`program-review.js` replaces `program-editor.js`; `lazy`, `decoder`), `scripts/build-studio-dist.mjs` (copies `lazy`).
- Tests: `test/studio-screens-browser.mjs` (106 checks, every state against a fake relay on the site's own origin, including jsQR decoding a code from a fake camera and the service worker offline); `test/studio-shell-browser.mjs` updated; `studio/test/*` (67). Wired in `test/suites.mjs`, `tools/test-selection.mjs` (studio changes select both browser suites) and `docs/test-retirement-ledger.json`.
- Catalog frames: `tools/studio-capture.mjs` draws the slice 5 states in the design's matrix and lays out the design's contact sheets (682 frames were drawn and compared side by side with the approved sheets; not committed).
- Docs: `studio/README.md`, `CLAUDE.md` ownership row, `docs/backlog.md` (editor extraction, missing copy), `NOTICE.md`.

## Partly done

- **`ci` on the final head.** The first run (head `1f57894`) failed only on the ledger count (`test/ci.mjs`), fixed in `ffb2ca0`. No run had started for the later heads when work stopped; check the PR's checks first.
- **Fidelity review.** Frames were compared at full size for EN light at 390 and 1280, and 320/200%/PT dark for every state. Not every one of the 682 frames was opened individually. Regenerate with the command below.
- **The judge report** (head, verification, deviations) was not sent; the PR body carries the content.

## Not started

- Slice 6: client review, all sessions, adjust (client's note under its exercise, "Swapped"), the update's message, QR and send, client after sending, the "open in browser" landing screen.
- The open-in-browser screen for a sessions link opened in a browser with no client list (currently a link in the address is opened only when the site already has a list).
- Exercise art in the editor (`tile` returns nothing) and the app's full picker.

## Deviations from the approved sheets (for the owner)

1. Editor screens use the review editor, not the installed editor's sheet: no Cancel/Done header (every edit saves), no exercise art; "For {client}" sits above the editor.
2. The empty-program editor was not designed.
3. Matched and already-saved have no "Review the sessions" (slice 6).
4. "Show the link again" lasts only in the tab that created the link, until a reload (links are never stored).
5. The backup prompt after a new client is held in memory; a reload drops it.
6. Data lost shows only on a partial loss (the marker outlived the database); after a full Safari deletion the first run's "I have a backup to import" is the path.
7. Laptop fix: the bar's Done was covered by the page title in the mock's CSS; it is now on top.

## Strings needed that are not approved

- Workspace written by a newer site or stored records that fail validation: the page shows only Reload. Proposed: "This list was saved by a newer Taurifer Studio. Reload to update it." / "Esta lista foi salva por um Taurifer Studio mais novo. Recarregue para atualizar."
- A plural form of `studio.replace.body` ("1 change"); with several changes it names the first.
- Dates older than six days in status lines and the backup line show the browser's short date without "on" / "em"; recent ones use the browser's own "today", "yesterday", "3 days ago".
- Reused shipped app strings that the design did not list: `toast.import_invalid`, `toast.storage_full`, `toast.program_save_failed`, `relay.share.attribution_note` (trainer-name page, not designed), `settings.appearance.light`/`dark`, `untitled_program`, `program.default.day`, `rest.inline.label`, the picker titles and the review editor's own strings.

## How to run

```sh
(cd test && npm ci) && (cd services/trainer-relay && npm ci)          # once
node --test studio/test/*.test.mjs                                     # model, store, service, dist, strings, revision
python3 -m http.server 8812 --bind 127.0.0.1 &                         # the app preview the shell suite compares origins with
REPFORGE_URL=http://127.0.0.1:8812/ node test/studio-shell-browser.mjs
REPFORGE_URL=http://127.0.0.1:8812/ node test/studio-screens-browser.mjs
node tools/studio-capture.mjs --out /tmp/studio-frames [--only id,id] [--text text200] [--quick]
node --test test/ci.mjs && node tools/run-tests.mjs --check             # inventory and ledger
```

Set `REPFORGE_CHROME` to a Chromium binary when the Playwright under `test/` has no browser of its own. After changing any file the site precaches, move `REVISION` in `studio/studio-assets.js` and record the new fingerprint in `studio/test/sw.test.mjs` (the test prints both).
