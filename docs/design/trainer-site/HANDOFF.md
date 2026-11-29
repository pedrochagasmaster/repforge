# Trainer site candidates · handoff

**Update, 2026-11-29:** the "Partly done" items below are finished. The twelve states' laptop frames and their 320-wide, 200%, Portuguese phone frames were viewed at full size; the one fault (the rail's footer pushed off long pages at 1024) is fixed in `mock.css` and every laptop frame was recaptured. The owner's shortlist is [`SHORTLIST.md`](SHORTLIST.md). The owner answered the shortlist the same day: everything approved as recommended, three strings reworded, and the seven-day sentence now follows WebKit's documentation, so its "Not started" item is closed. The other "Not started" items are unchanged.

Written 2026-11-28 at head `0035488`, when the owner moved this work to another session. The working tree was clean: nothing half-finished is left uncommitted. Draft PR: #858.

## Done

Everything on the list the judge session gave, all captured and in `sheets/`:

- Open a link on Clients, with scan and paste: `link-open`, `link-scan`, `link-camera-refused`, `link-not-taurifer`, `link-paste-invalid`.
- A sessions link opened in a browser with no client list: `open-in-browser`.
- `first-run-ios` made consistent with that route (`studio.first.ios_links`).
- `client-remove`, `client-rename`, `clients-search-none`, `open-already`.
- The owner's Safari standing line (`clients-safari`) and the backup prompt after each new client (`client-handed-backup`).
- Open decision 4 (the expired link) reworded for the app's "create the link again".
- The backlog line for the editor header overlap at 320 wide, 200% text, Portuguese.
- The six owner decisions of 2026-11-28 recorded in `README.md`; the open ones are shortlisted there.
- 54 states, 1,188 frames, 108 sheets; 189 new strings in `strings.md`.

## Partly done

- **Full-size check of the last additions.** The twelve states added after the first report were viewed at 320 wide with 200% text in Portuguese and at 390 in dark. Their laptop frames (1280 and 1024) were not viewed. Open `sheets/<state>-laptop.webp` for: `link-open`, `link-scan`, `link-camera-refused`, `link-not-taurifer`, `link-paste-invalid`, `open-in-browser`, `open-already`, `client-remove`, `client-rename`, `clients-search-none`, `clients-safari`, `client-handed-backup`.
- **`ci` on `0035488`** was still running when this was written. `ci` was green on the previous head, `386d95e`; the only non-design change since is one line in `docs/backlog.md`.
- **The final report to the judge session** (head, counts, shortlist) was not sent. The shortlist is "Decisions still open", items 1 to 11, in `README.md`.

## Not started

- Withdrawing a link.
- Moving a client's program back into the library.
- The empty editor for a new program (the frame shows the editor with a program in it).
- Laptop frames at 200% text.
- The seven-day Safari sentence is unverified: `studio.safari.line`, `studio.first.ios` and `studio.lost.body` state it as fact, pending the foundation session's check against WebKit's documentation.

## Running the harness for only some states

```sh
(cd test && npm ci) && (cd services/trainer-relay && npm ci)   # once
python3 -m http.server 8765 --bind 127.0.0.1 &                 # from the repository root
export REPFORGE_URL=http://127.0.0.1:8765/
export PW_CHROMIUM=/opt/pw-browsers/chromium                   # only if test/'s Playwright has no browser of its own

# one frame per width (EN, light, normal text), no sheets: a quick look
node docs/design/trainer-site/capture.mjs --quick --out /tmp/ts --only link-open,link-scan

# the full matrix for chosen states, and their sheets
node docs/design/trainer-site/capture.mjs --out /tmp/ts --only link-open,link-scan

# narrower: only the 200% frames, or only some widths
node docs/design/trainer-site/capture.mjs --out /tmp/ts --only client-remove --text text200
node docs/design/trainer-site/capture.mjs --out /tmp/ts --only backup --width 1280,1024

# rebuild every sheet from the frames already in --out
node docs/design/trainer-site/capture.mjs --out /tmp/ts --sheets-only

node docs/design/trainer-site/strings-table.mjs                # after editing strings.mjs
```

Notes for whoever continues:

- Sheets are laid out from every frame found in `--out`, so keep one `--out` directory across runs. A run with `--only` rebuilds only those states' sheets. A fresh directory needs one full run (about 25 minutes) before `--sheets-only` is complete.
- A change to the client list (`clientList` in `states.mjs`) appears in almost every laptop frame, so it needs a full run.
- One failed frame stops the whole run; rerun with `--only` for the states that are short of 22 frames.
- A new state is one entry in `STATES` (`states.mjs`); a new string goes in `NEW` (`strings.mjs`) and must match a group in `strings-table.mjs`, which fails if a string is in no group.
- The local server sometimes dies between runs; `curl -sI $REPFORGE_URL` before a long run.
