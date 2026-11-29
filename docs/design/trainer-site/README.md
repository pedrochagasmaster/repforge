# Trainer site · design candidates (Plan 086 slices 5 and 6)

**Status:** approved by the owner on 2026-11-29, after the shortlist ([`SHORTLIST.md`](SHORTLIST.md)); first proposed 2026-11-28. The judge session answered the navigation question, the advisor session added states, and the owner decided six points the same day (below); all are applied. Nothing here is shipped and the trainer site does not exist yet. No production file changes: the frames are the app's own page with this plan's content placed on it.

The flow follows the [concept mock](../trainer-loop-mock/README.md) that three trainers approved, and the method follows the [app-side candidates](../trainer-loop-app/README.md) (#841). The look comes from the app itself. `capture.mjs` opens a real catalog state through the screen catalog's own harness (`test/fixtures/catalog-state.mjs`: the same seed, clock and scenario as the catalog), adds `mock.css`, and draws one state from `states.mjs` with the app's existing components:

- the dock, with the site's three destinations;
- page titles, back links, list rows, fields, search, the empty state, steel and CTA buttons and text links;
- the import dialog (`#importChoice`);
- **the installed program editor itself**, wherever the site reuses the editor. Those frames are the real editor, driven for real: the day tab is tapped, the exercise sheet is opened, and the swap goes through the real picker. The site adds three things to it: whose program it is, the client's note under its exercise, and a "Swapped" line after a change.

Every frame is real `styles.css` and real fonts. Tokens drive light and dark, and `document.documentElement.style.fontSize = "200%"` drives large text, as in the browser suites. The laptop layout (a rail, the list, and a main pane) is new and lives in `mock.css`; it uses tokens only.

`sheets/<state>.webp` is the phone contact sheet for a state, with 16 frames in the #841 format. Columns are EN light, EN dark, PT light and PT dark. Rows are 390 wide at normal text, 390 at 200%, 320 × 568 at normal text, and 320 at 200%. `sheets/<state>-laptop.webp` is the laptop sheet: 1280 × 800 at full size, EN above PT, light beside dark, then two frames at 1024 × 768, the narrowest width the laptop layout serves. [`strings.md`](strings.md) lists every new string in EN and PT; all of them were approved on 2026-11-29.

The demo program is the catalog fixture's own three-day program, renamed "Full body", so the editor frames and the drawn screens show the same exercises. The client is Marina Souza and the trainer is Rafael Lima.

## Navigation

Three destinations: **Clients**, **Programs** and **Backup**.

- **Phone:** the app's dock with three tabs. Clients is home. A flow (add client, starting loads, handoff; open a sessions link, review, adjust, send) is a pushed full-screen page with the app's back link and its actions on a glass bar at the foot. Pushed pages hide the dock, as Settings does in the app. The editor opens as it does in the app.
- **Laptop (1024 wide and up):** a left rail with the same three destinations and the "stored on this device" line, then the list (clients or programs), then the selected item or the current step in the main pane. The same content is the pushed page on a phone and the main pane on a laptop, so slice 5 builds each screen once. Backup and first run are a single centred column. At 1024 the rail and list narrow; below 1024 the site uses the phone layout.
- The trainer's name and registration, set once at first run, sit on Programs as **Your name on programs**, where they describe what they affect. Language and appearance are quiet rows at the foot of Backup. There is no fourth destination and no settings screen. [backup-alt](sheets/backup-alt.webp) is kept only as a record of the rejected alternative, with the name inside Backup.
- Backup is never more than one tap from the client list: the list carries either the quiet "Last backup on Nov 26" line or, when there is no backup or it is old, one calm notice with **Back up now**. No alarm styling and no repeat prompts, as in the app.

## The screens

Each state links its phone sheet; the laptop sheet is the same name with `-laptop`.

| Slice | State | Sheets | What it decides |
| --- | --- | --- | --- |
| 5 | First run | [first-run](sheets/first-run.webp) · [laptop](sheets/first-run-laptop.webp) | What the site is in one sentence, where data is stored (no account, nothing syncs, another device starts empty), that clearing browser data erases it, then name and registration once (changed later on Programs). **Start**, or **I have a backup to import**. |
| 5 | First run on iPhone and iPad | [first-run-ios](sheets/first-run-ios.webp) · [laptop](sheets/first-run-ios-laptop.webp) | The same screen with one more section: add the site to the Home Screen, and why in one sentence (Safari can delete a site's data if you use Safari for seven days without opening it), and that a link tapped in a chat opens in Safari, so it is copied into the site or scanned from inside it (owner decisions 3 and 4). |
| 5 | Clients | [clients](sheets/clients.webp) · [laptop](sheets/clients-laptop.webp) | One row per client with a status line that states only what this device knows (below). Search is always visible. Until the first export the list carries the backup notice; afterwards it carries the quiet last-backup line. On a laptop nothing is selected yet. |
| 5 | Clients, searching | [clients-search](sheets/clients-search.webp) · [laptop](sheets/clients-search-laptop.webp) | The count becomes "1 of 6 clients"; the prompt gives way to results. |
| 5 | Clients, no results | [clients-search-none](sheets/clients-search-none.webp) · [laptop](sheets/clients-search-none-laptop.webp) | "No client matches", and **Clear search**. |
| 5 | Clients in a Safari tab | [clients-safari](sheets/clients-safari.webp) · [laptop](sheets/clients-safari-laptop.webp) | The standing line (owner, 2026-11-28): in Safari the site's data can be deleted if you use Safari for seven days without opening it; add it to the Home Screen to keep it. It stays until the site runs from the Home Screen and never blocks anything. |
| 5 | Clients, old backup | [clients-backup-old](sheets/clients-backup-old.webp) · [laptop](sheets/clients-backup-old-laptop.webp) | The calm reminder: when the last backup was, and that clients or sessions were added since. |
| 5 | Clients, data lost | [clients-lost](sheets/clients-lost.webp) · [laptop](sheets/clients-lost-laptop.webp) | The site opens empty in a browser that had clients before. It does not look like a first run: it says what happened, that Taurifer has no copy, and offers **Import backup** before **Start with an empty list**. |
| 5 | Any screen, tab out of date | [tab-stale](sheets/tab-stale.webp) · [laptop](sheets/tab-stale-laptop.webp) | Another tab changed the list, or a backup was imported. Nothing can be saved from this tab; **Reload**. |
| 5 | Clients, empty | [clients-empty](sheets/clients-empty.webp) · [laptop](sheets/clients-empty-laptop.webp) | **Add client**, or import a backup. |
| 5 | Add client | [client-add](sheets/client-add.webp) · [laptop](sheets/client-add-laptop.webp) | The name (it stays on this device and is not sent), then one of the trainer's programs or **Build a new program**. The client gets a copy. |
| 5 | Build or edit a program | [program-build](sheets/program-build.webp) · [laptop](sheets/program-build-laptop.webp) | The app's installed editor, unchanged, with "For Marina Souza" on its facts line. On a laptop it is the main pane. |
| 5 | Starting loads | [starting-loads](sheets/starting-loads.webp) · [laptop](sheets/starting-loads-laptop.webp) | One kilogram field per exercise, grouped by day, all optional; an empty one is found by the client in the first session. The optional message is on the same step. **Create link**. |
| 5 | Handoff, creating | [handoff-preparing](sheets/handoff-preparing.webp) · [laptop](sheets/handoff-preparing-laptop.webp) | One status line; Copy and Share wait. |
| 5 | Handoff | [handoff](sheets/handoff.webp) · [laptop](sheets/handoff-laptop.webp) | The QR code of the 90-character link (a real version 6-M code), who can scan it, the 7-day expiry with its date and the bearer sentence (the approved `relay.share.expiry`), what the link carries and that it carries nothing about other clients. Copy link and Share link. |
| 5 | Handoff, relay unavailable, fits a link | [handoff-unavailable-link](sheets/handoff-unavailable-link.webp) · [laptop](sheets/handoff-unavailable-link-laptop.webp) | The ADR 0026 fallback: the setup link, with what it does not carry. The client and program are already saved; Try again stays. |
| 5 | Handoff, relay unavailable, too large | [handoff-unavailable-file](sheets/handoff-unavailable-file.webp) · [laptop](sheets/handoff-unavailable-file-laptop.webp) | The fallback is the program file, in the app's shipped wording. |
| 5 | Client, program handed over | [client-handed](sheets/client-handed.webp) · [laptop](sheets/client-handed-laptop.webp) | "Program link created today · works until December 5", that the site cannot tell whether a link was opened, how sessions arrive, **Show the link again**, the program, starting loads, a new link, **Replace the program**, **Rename** and **Remove client**. |
| 5 | Client, replacing the program | [client-replace](sheets/client-replace.webp) · [laptop](sheets/client-replace-laptop.webp) | Replacing, refreshing or clearing a client's program discards the changes the trainer made only for that client. The dialog names the change that will be lost and says the received sessions stay. |
| 5 | Client, backup prompt | [client-handed-backup](sheets/client-handed-backup.webp) · [laptop](sheets/client-handed-backup-laptop.webp) | After each new client (owner, 2026-11-28): one notice that this client is saved on this device only, with **Back up now** and **Not now**. |
| 5 | Client, renaming | [client-rename](sheets/client-rename.webp) · [laptop](sheets/client-rename-laptop.webp) | The name field again; it stays on this device. |
| 5 | Client, removing | [client-remove](sheets/client-remove.webp) · [laptop](sheets/client-remove-laptop.webp) | The dialog says what is deleted from this device: the client's copy of the program, the record of the links, and the received sessions. Links already sent keep working until they expire. |
| 5 | Your programs | [programs](sheets/programs.webp) · [laptop](sheets/programs-laptop.webp) | The trainer's own library: name, days and weeks, and how many clients it was handed to. Changing one does not change a client's copy. **Your name on programs** is below the list. |
| 5 | Your programs, empty | [programs-empty](sheets/programs-empty.webp) · [laptop](sheets/programs-empty-laptop.webp) | **New program**. |
| 5 | A program, opened | [program-open](sheets/program-open.webp) · [laptop](sheets/program-open-laptop.webp) | The app's installed editor again, on Day 2. |
| 5 | Backup | [backup](sheets/backup.webp) · [laptop](sheets/backup-laptop.webp) | The plain warning first: the list exists only on this device, clearing browser data or changing browser or device erases it, and Taurifer has no copy. Then **Export backup** (the file is not encrypted), **Import backup**, which says before the tap that it replaces what is here, language and appearance, and the lost-device sentence the ADR requires. |
| 5 | Backup, rejected alternative | [backup-alt](sheets/backup-alt.webp) · [laptop](sheets/backup-alt-laptop.webp) | A record only: the trainer's name inside Backup. The owner chose Programs. |
| 5 | Backup, after an export | [backup-done](sheets/backup-done.webp) · [laptop](sheets/backup-done-laptop.webp) | "Last backup today · 6 clients, 3 programs". Export becomes the quiet button. |
| 5 | Backup, importing | [backup-import](sheets/backup-import.webp) · [laptop](sheets/backup-import-laptop.webp) | The app's import dialog: what the file has, what this device has, and that importing replaces everything. **Replace all**, **Export this device first**, **Cancel**. |
| 6 | Open a link | [link-open](sheets/link-open.webp) · [laptop](sheets/link-open-laptop.webp) | **Open a link** sits on Clients, above the list. Two ways in: **Scan a code** for the client standing next to the trainer, and a field to paste a link that arrived in a chat. This is how a link reaches a Home Screen site on iPhone and iPad (owner decisions 3 and 4). |
| 6 | Open a link, scanning | [link-scan](sheets/link-scan.webp) · [laptop](sheets/link-scan-laptop.webp) | The camera view, where to point it, and that no picture is saved or sent. |
| 6 | Open a link, camera refused | [link-camera-refused](sheets/link-camera-refused.webp) · [laptop](sheets/link-camera-refused-laptop.webp) | Allow the camera in the browser's settings, or paste the link. |
| 6 | Open a link, not a Taurifer code | [link-not-taurifer](sheets/link-not-taurifer.webp) · [laptop](sheets/link-not-taurifer-laptop.webp) | Nothing was opened; scan again or paste. |
| 6 | Open a link, not a link | [link-paste-invalid](sheets/link-paste-invalid.webp) · [laptop](sheets/link-paste-invalid-laptop.webp) | The pasted text stays in the field with what to copy instead. |
| 6 | Sessions link, in a browser with no list | [open-in-browser](sheets/open-in-browser.webp) · [laptop](sheets/open-in-browser-laptop.webp) | What Safari shows when a tapped link lands outside the Home Screen site. It is not a first run and saves nothing. It says only what the site can know (this browser has no client list), offers **Copy link** with where to paste it, and **Continue in this browser**. |
| 6 | Sessions link, opening | [open-opening](sheets/open-opening.webp) · [laptop](sheets/open-opening-laptop.webp) | Shown while the record downloads and decrypts. |
| 6 | Sessions link, known client | [open-matched](sheets/open-matched.webp) · [laptop](sheets/open-matched-laptop.webp) | A link normally matches its client and is saved at once. The screen says what it carried and how it was matched: the link has no name, so the match is the program this device handed over. **Review the sessions**, or **Not Marina? Move to another client**. |
| 6 | Sessions link, already saved | [open-already](sheets/open-already.webp) · [laptop](sheets/open-already-laptop.webp) | The same sessions can arrive twice, because the app can create the link again. Nothing is added twice. |
| 6 | Sessions link, unknown client | [open-unknown](sheets/open-unknown.webp) · [laptop](sheets/open-unknown-laptop.webp) | The exception: this device handed that program to no one, usually because it was shared from the app, or because this is a second device without the list. The sessions are held as **Unassigned sessions** at the top of the list until the trainer chooses a new client or an existing one; later sessions from that client then match automatically. It never creates a client by itself. |
| 6 | Sessions link, expired | [open-expired](sheets/open-expired.webp) · [laptop](sheets/open-expired-laptop.webp) | Nothing was saved; the client can create the link again in the app (open decision 4). |
| 6 | Sessions link, newer version | [open-newer](sheets/open-newer.webp) · [laptop](sheets/open-newer-laptop.webp) | Reload the site, then open the link again. |
| 6 | Sessions link, incomplete | [open-incomplete](sheets/open-incomplete.webp) · [laptop](sheets/open-incomplete-laptop.webp) | The fail-closed case for a truncated link or a wrong key, in the app's shipped wording. |
| 6 | Sessions link, relay unavailable | [open-unavailable](sheets/open-unavailable.webp) · [laptop](sheets/open-unavailable-laptop.webp) | Try again; the link works until it expires. |
| 6 | Sessions link, storage full | [open-full](sheets/open-full.webp) · [laptop](sheets/open-full-laptop.webp) | The sessions could not be saved, nothing was partly saved, and the link still works until its date. Try again. |
| 6 | Client review | [review](sheets/review.webp) · [laptop](sheets/review-laptop.webp) | Attendance by week (one row per week, one column per training day, "10 of 12 planned sessions"), then the client's notes, each headed by the exercise it is about. **Adjust program** is on the action bar. |
| 6 | Client review, scrolled | [review-loads](sheets/review-loads.webp) · [laptop](sheets/review-loads-laptop.webp) | Loads since the first week (week 1, now, up or unchanged; the exercise with a note is marked), effort as three counts of reps left, then **All 10 sessions** and the program. |
| 6 | All sessions | [sessions](sheets/sessions.webp) · [laptop](sheets/sessions-laptop.webp) | Newest first; one opened to every set as logged, with the note on its exercise. |
| 6 | Adjust | [adjust](sheets/adjust.webp) · [laptop](sheets/adjust-laptop.webp) | The app's installed editor with the client's note under the exercise it is about. |
| 6 | Adjust, the exercise | [adjust-exercise](sheets/adjust-exercise.webp) · [laptop](sheets/adjust-exercise-laptop.webp) | The editor's own exercise sheet with the note at its top. |
| 6 | Adjust, after a change | [adjust-changed](sheets/adjust-changed.webp) · [laptop](sheets/adjust-changed-laptop.webp) | A real swap through the real picker. The editor's own "1 edit made · Undo" and "Adjusted" appear; the site adds "Swapped" with the old name struck. |
| 6 | Update, message | [update-message](sheets/update-message.webp) · [laptop](sheets/update-message-laptop.webp) | The changes in the form of the app's update sheet (#841), the optional message, and that the client chooses whether to use it. **Create update link**. |
| 6 | Update, QR and link | [update-send](sheets/update-send.webp) · [laptop](sheets/update-send-laptop.webp) | The code, the link, the expiry and bearer sentence, and that the site cannot tell whether a link was opened. |
| 6 | Update, relay unavailable | [update-unavailable](sheets/update-unavailable.webp) · [laptop](sheets/update-unavailable-laptop.webp) | "Couldn't create the link. Nothing left this device." The changes and message are saved; Try again only. |
| 6 | Client, after sending | [client-updated](sheets/client-updated.webp) · [laptop](sheets/client-updated-laptop.webp) | "Update link created today · works until December 5", one change in it, and that the next sessions Marina sends show which program was used. **Show the link again**. Nothing says seen, opened or delivered. |

## What a status line may say

The site learns two things only: what the trainer did on this device, and what a sessions link carried. So a status line is one of:

- "Program link created today · works until Dec 5"
- "Program link expired Nov 20 · no sessions received"
- "10 sessions received yesterday", with **New** until the trainer opens the client
- "Update link created today · works until Dec 5"
- "No program handed over yet"

The concept mock's "not opened yet" and "using your update since today" are dropped. The honest signal is the next sessions link: it carries the client's current program, which shows whether the update is in use.

## Facts from the code that shape slice 6

- The training-update document carries the program and the sessions and nothing else (`trainer-documents.js`, `UPDATE_KEYS`): no client name and no message. "Matched to a known client" therefore means "this program is one this device handed over". The review draws no message from the client; slice 4 ships without that field.
- A trainer who opens the same link on a phone and on a laptop has two separate stores. The second device shows the unknown-client screen unless a backup was imported there. The screen says so.
- The foundation work makes matching exact for programs handed over from the site: each client's copy gets its own ids. So the unknown case should be rare.

## What was checked

Every frame was opened at full size, not only on the sheets: no clipped or overlapping text at 320 and 200%, both themes legible, the laptop pane within its column. Copy was read against `CONTEXT.md`: Taurifer is never a coach and never supervises; the trainer is "personal" and the client "aluno/aluna" in Portuguese; copy says "device"; no screen implies an account or sync, and no screen claims a link was seen or delivered. What that pass found and fixed: page titles written one letter per line beside an action at 320 and 200%; the app's dialog clipped above the screen at 200%; the loads table losing its figures to the app's 520px table minimum; and the single-column laptop pages collapsing the rail. A second pass over the laptop frames of the last twelve states found the rail's "stored on this device" line pushed below the window on long pages at 1024 wide; the rail now stays in the window, and every laptop frame was captured again.

One thing it found and left, because it is the app's own editor and not this plan's content: at 320 wide, 200% text and Portuguese, the editor sheet's header draws "Editar treino" over "Concluir" ([adjust](sheets/adjust.webp), bottom row). It is visible on every editor sheet here and should be fixed in the app before the site reuses the editor; the backlog carries it under "Bugs after alpha".

## Owner decisions (2026-11-28)

The owner answered these in the advisor session; the judge session relayed them. They are applied in the frames and are no longer open.

1. **Name on screen:** "Taurifer Studio".
2. **The trainer's name and registration** sit on Programs. [backup-alt](sheets/backup-alt.webp) records the rejected alternative.
3. **Safari data loss:** a trainer may use the site in a Safari tab. A standing line explains the risk until the site is added to the Home Screen ([clients-safari](sheets/clients-safari.webp)), and a backup is prompted after each new client ([client-handed-backup](sheets/client-handed-backup.webp)). Installing is never required.
4. **Bringing a link into the Home Screen site:** the first version has both paste and camera scan ([link-open](sheets/link-open.webp), [link-scan](sheets/link-scan.webp)), with camera refused, a code that is not a Taurifer link, and pasted text that is not a link. Scanning needs a vendored QR decoder, because Safari on iPhone and iPad has no detector of its own and `qr-code.js` only encodes; slice 6 chooses it.
5. **Backup import** replaces everything and never merges; the row and the dialog say so before the tap.
6. **Remove client** deletes that client's handoff records and received sessions, and the dialog says so before the tap.

## Decisions of 2026-11-29

The owner answered [`SHORTLIST.md`](SHORTLIST.md) on 2026-11-29: every recommendation below is accepted, and every string is approved. Three strings were reworded first: the seven-day sentence (`studio.safari.line`, `studio.first.ios`, `studio.lost.body`) now follows WebKit's documentation, seven days *of Safari use* without opening the site, with "can" and never "does"; `studio.backup.warning` no longer says that moving device erases the list; `studio.open.unknown.hint` is conditional. The app's "create the link again" is merged (#857), so item 4 is met. The list below is kept as the record of what was decided.

**Where there is a real choice, or where the candidate is least sure:**

1. **The seven-day sentence.** The standing line and the first run state as fact that Safari can delete a site's data if you use Safari for seven days without opening it. The foundation session is checking this against WebKit's documentation. *Recommendation: approve the wording only after that check; if the rule is narrower, the sentence changes, not the screens.* **Decided 2026-11-29:** the rule counts seven days of Safari use without opening the site; the three strings say that, with "can".
2. **The Safari landing screen** ([open-in-browser](sheets/open-in-browser.webp)). When a sessions link opens in a browser with no client list, the site cannot know whether a Home Screen site exists, so it says only that this browser has no list, offers **Copy link** with where to paste it, and **Continue in this browser**. *Recommendation: accept.* The alternative is to go straight to "Whose sessions are these?", which invites a trainer to rebuild their list in the wrong place.
3. **Sessions are saved on an exact match without a confirmation**, with **Move to another client** afterwards ([open-matched](sheets/open-matched.webp)). *Recommendation: accept.* Matching is exact for programs handed over from the site; a confirmation on every link would almost never change anything. The cost is that a wrong match is corrected after the save, not before.
4. **An expired sessions link.** The site says "Ask your client to create the link again in the app", which is true only once slice 4's "create the link again" ships. *Recommendation: accept, and do not ship the site before that app action.*
5. **The "data lost" screen** ([clients-lost](sheets/clients-lost.webp)) needs a marker that survives the loss, or the site cannot tell it from a first run. *Recommendation: accept the screen and let slice 5 report what marker is possible; if none is, the first run's "I have a backup to import" is the fallback.*
6. **Portuguese for the client.** "Alunos" for the tab, the list and plurals; "Adicionar aluno" on the button; "aluno ou aluna" where a sentence speaks of one unnamed person. *Recommendation: accept.* The site never knows a client's gender, so it never writes "aluna" for Marina. The cost is a few long sentences.
7. **The backup file is not encrypted**, as the app's backup is not, and the screen says so. It holds clients' notes, which may mention pain or injury. *Recommendation: accept for slice 5 and put a passphrase on the list for the legal review (ADR 0026, open item 1).*
8. **When a backup counts as old** for the calm reminder ([clients-backup-old](sheets/clients-backup-old.webp)). *Recommendation: when clients or sessions were added since the last export and seven days have passed.*
9. **Where Open a link lives:** a quiet text action above the client list, beside the last-backup line. *Recommendation: accept.* A Home Screen trainer uses it weekly and a browser-tab trainer never, so it is reachable but not a fourth destination.
10. **The editor on the site.** Reused as it is, with three additions: "For Marina Souza", the note under its exercise, and the "Swapped" line. The fixture's "Week 4 of 7" is the app's own line; a library program has no week, and slice 5 decides what that line says there. *Recommendation: accept the additions.*
11. **Strings where the wording is a choice:** `studio.first.title`, `studio.first.where`, `studio.backup.warning`, `studio.safari.line`, `studio.browser.*`, `studio.open.unknown.*`, `studio.client.cant_tell`, `studio.update.next_sessions`, `studio.remove.body`, `studio.replace.body`, and the status lines `studio.status.*`. The rest of [`strings.md`](strings.md) (189 new strings in all) names things the approved demo and #841 already named.

**Confirming the approved demo or an earlier decision:**

12. **Laptop layout:** rail, list and main pane from 1024 wide; the phone layout below (approved by the judge session).
13. **Unknown client:** held as unassigned until the trainer chooses; never created automatically; later sessions then match.
14. **Status lines** say only what this device knows, with **New** until the client is opened.
15. **Relay unavailable while sending an update:** Try again only, with the changes saved. A setup link is not a fallback: ADR 0007 never applies one over an existing program.
16. **Starting loads:** their own optional step, with the optional message on the same step.
17. **Replacing a client's program:** the dialog names the client-only changes that are discarded and says received sessions stay.
18. **Already-saved sessions:** opening the same link twice adds nothing.
19. **Attendance:** planned is days per week times the weeks spanned; an empty cell reads "Not logged", not "missed".
20. **Effort:** three counts of reps left; "last rep slow" stays out, as ADR 0026's first amendment says.
21. **QR codes** stay black on white in dark mode, as in #841.

## Out of scope here

Any production file, i18n keys, `sw.js` and the cache; hosting and DNS for `studio.taurifer.com`; withdrawing a link; moving a program from a client back into the library; the empty editor for a new program (the frame shows the editor with a program in it); laptop frames at 200% text. The loads, attendance and effort figures are a fixed example; slice 6 computes them from a real training update.

## Reproduce

```sh
python3 -m http.server 0 --bind 127.0.0.1            # from the repository root; note the port
REPFORGE_URL=http://127.0.0.1:<port>/ node docs/design/trainer-site/capture.mjs [--only clients,review] [--quick]
node docs/design/trainer-site/strings-table.mjs      # regenerates strings.md
```

`capture.mjs` needs the test dependencies (`test/node_modules`) and the relay's (`services/trainer-relay/node_modules`, for `qrcode`). Set `PW_CHROMIUM` to a Chromium binary when the Playwright under `test/` has no browser of its own. Every link and QR code is a sample of the measured length and points at no record.
