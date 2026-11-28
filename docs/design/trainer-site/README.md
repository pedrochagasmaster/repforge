# Trainer site · design candidates (Plan 086 slices 5 and 6)

**Status:** candidates for owner approval, 2026-11-28. Nothing here is shipped and the trainer site does not exist yet. No production file changes: the frames are the app's own page with this plan's content placed on it.

The flow follows the [concept mock](../trainer-loop-mock/README.md) that three trainers approved, and the method follows the [app-side candidates](../trainer-loop-app/README.md) (#841). The look comes from the app itself. `capture.mjs` opens a real catalog state through the screen catalog's own harness (`test/fixtures/catalog-state.mjs`: the same seed, clock and scenario as the catalog), adds `mock.css`, and draws one state from `states.mjs` with the app's existing components:

- the dock, with the site's three destinations;
- page titles, back links, list rows, fields, search, the empty state, steel and CTA buttons and text links;
- the import dialog (`#importChoice`);
- **the installed program editor itself**, wherever the site reuses the editor. Those frames are the real editor, driven for real: the day tab is tapped, the exercise sheet is opened, and the swap goes through the real picker. The site adds three things to it: whose program it is, the client's note under its exercise, and a "Swapped" line after a change.

Every frame is real `styles.css` and real fonts. Tokens drive light and dark, and `document.documentElement.style.fontSize = "200%"` drives large text, as in the browser suites. The laptop layout (a rail, the list, and a main pane) is new and lives in `mock.css`; it uses tokens only.

`sheets/<state>.webp` is the phone contact sheet for a state, with 16 frames in the #841 format. Columns are EN light, EN dark, PT light and PT dark. Rows are 390 wide at normal text, 390 at 200%, 320 × 568 at normal text, and 320 at 200%. `sheets/<state>-laptop.webp` is the laptop sheet: 1280 × 800 at full size, EN above PT, light beside dark. [`strings.md`](strings.md) lists every new string in EN and PT; all of them need approval.

The demo program is the catalog fixture's own three-day program, renamed "Full body", so the editor frames and the drawn screens show the same exercises. The client is Marina Souza and the trainer is Rafael Lima.

## Navigation

Three destinations: **Clients**, **Programs** and **Backup**.

- **Phone:** the app's dock with three tabs. Clients is home. A flow (add client, starting loads, handoff; open a sessions link, review, adjust, send) is a pushed full-screen page with the app's back link and its actions on a glass bar at the foot. Pushed pages hide the dock, as Settings does in the app. The editor opens as it does in the app.
- **Laptop:** a left rail with the same three destinations and the "stored on this device" line, then the list (clients or programs), then the selected item or the current step in the main pane. The same content is the pushed page on a phone and the main pane on a laptop, so slice 5 builds each screen once. Backup and first run are a single centred column.
- The trainer's name and registration, set once at first run, sit in Backup as **Your name on programs**, with language and appearance. There is no fourth destination and no settings screen.

## The screens

Each state links its phone sheet; the laptop sheet is the same name with `-laptop`.

| Slice | State | Sheets | What it decides |
| --- | --- | --- | --- |
| 5 | First run | [first-run](sheets/first-run.webp) · [laptop](sheets/first-run-laptop.webp) | What the site is in one sentence, where data is stored (no account, nothing syncs, another device starts empty), that clearing browser data erases it, then name and registration once. **Start**, or **I have a backup to import**. |
| 5 | Clients | [clients](sheets/clients.webp) · [laptop](sheets/clients-laptop.webp) | One row per client with a status line that states only what this device knows (below). Search is always visible. Until the first export the list carries the backup prompt. On a laptop nothing is selected yet. |
| 5 | Clients, searching | [clients-search](sheets/clients-search.webp) · [laptop](sheets/clients-search-laptop.webp) | The count becomes "3 of 6 clients"; the prompt gives way to results. |
| 5 | Clients, empty | [clients-empty](sheets/clients-empty.webp) · [laptop](sheets/clients-empty-laptop.webp) | **Add client**, or import a backup. |
| 5 | Add client | [client-add](sheets/client-add.webp) · [laptop](sheets/client-add-laptop.webp) | The name (it stays on this device and is not sent), then one of the trainer's programs or **Build a new program**. The client gets a copy. |
| 5 | Build or edit a program | [program-build](sheets/program-build.webp) · [laptop](sheets/program-build-laptop.webp) | The app's installed editor, unchanged, with "For Marina Souza" on its facts line. On a laptop it is the main pane. |
| 5 | Starting loads | [starting-loads](sheets/starting-loads.webp) · [laptop](sheets/starting-loads-laptop.webp) | One kilogram field per exercise, grouped by day, all optional; an empty one is found by the client in the first session. The optional message is on the same step. **Create link**. |
| 5 | Handoff, creating | [handoff-preparing](sheets/handoff-preparing.webp) · [laptop](sheets/handoff-preparing-laptop.webp) | One status line; Copy and Share wait. |
| 5 | Handoff | [handoff](sheets/handoff.webp) · [laptop](sheets/handoff-laptop.webp) | The QR code of the 90-character link (a real version 6-M code), who can scan it, the 7-day expiry with its date and the bearer sentence (the approved `relay.share.expiry`), what the link carries and that it carries nothing about other clients. Copy link and Share link. |
| 5 | Handoff, relay unavailable, fits a link | [handoff-unavailable-link](sheets/handoff-unavailable-link.webp) · [laptop](sheets/handoff-unavailable-link-laptop.webp) | The ADR 0026 fallback: the setup link, with what it does not carry. The client and program are already saved; Try again stays. |
| 5 | Handoff, relay unavailable, too large | [handoff-unavailable-file](sheets/handoff-unavailable-file.webp) · [laptop](sheets/handoff-unavailable-file-laptop.webp) | The fallback is the program file, in the app's shipped wording. |
| 5 | Client, program handed over | [client-handed](sheets/client-handed.webp) · [laptop](sheets/client-handed-laptop.webp) | "Program link created today · works until December 5", that the site cannot tell whether a link was opened, how sessions arrive, **Show the link again**, the program, starting loads, a new link. |
| 5 | Your programs | [programs](sheets/programs.webp) · [laptop](sheets/programs-laptop.webp) | The trainer's own library: name, days and weeks, and how many clients it was handed to. Changing one does not change a client's copy. |
| 5 | Your programs, empty | [programs-empty](sheets/programs-empty.webp) · [laptop](sheets/programs-empty-laptop.webp) | **New program**. |
| 5 | A program, opened | [program-open](sheets/program-open.webp) · [laptop](sheets/program-open-laptop.webp) | The app's installed editor again, on Day 2. |
| 5 | Backup | [backup](sheets/backup.webp) · [laptop](sheets/backup-laptop.webp) | The plain warning first: the list exists only on this device, clearing browser data or changing browser or device erases it, and Taurifer has no copy. Then **Export backup** (the file is not encrypted), **Import backup**, the trainer's name, language and appearance, and the lost-device sentence the ADR requires. |
| 5 | Backup, after an export | [backup-done](sheets/backup-done.webp) · [laptop](sheets/backup-done-laptop.webp) | "Last backup today · 6 clients, 3 programs". Export becomes the quiet button. |
| 5 | Backup, importing | [backup-import](sheets/backup-import.webp) · [laptop](sheets/backup-import-laptop.webp) | The app's import dialog: what the file has, what this device has, and that importing replaces everything. **Replace all**, **Export this device first**, **Cancel**. |
| 6 | Sessions link, opening | [open-opening](sheets/open-opening.webp) · [laptop](sheets/open-opening-laptop.webp) | Shown while the record downloads and decrypts. |
| 6 | Sessions link, known client | [open-matched](sheets/open-matched.webp) · [laptop](sheets/open-matched-laptop.webp) | What the link carries, and how it was matched: the link has no name, so the match is the program this device handed over. **Save to Marina**, **Choose another client**, **Don't save**. |
| 6 | Sessions link, unknown client | [open-unknown](sheets/open-unknown.webp) · [laptop](sheets/open-unknown-laptop.webp) | This device handed that program to no one, which is what a second device without the list sees. It says to import a backup first if the list is elsewhere, then offers a new client or an existing one. It never creates a client by itself. |
| 6 | Sessions link, expired | [open-expired](sheets/open-expired.webp) · [laptop](sheets/open-expired-laptop.webp) | Nothing was saved; ask the client to send again (see decision 7). |
| 6 | Sessions link, newer version | [open-newer](sheets/open-newer.webp) · [laptop](sheets/open-newer-laptop.webp) | Reload the site, then open the link again. |
| 6 | Sessions link, incomplete | [open-incomplete](sheets/open-incomplete.webp) · [laptop](sheets/open-incomplete-laptop.webp) | The fail-closed case for a truncated link or a wrong key, in the app's shipped wording. |
| 6 | Sessions link, relay unavailable | [open-unavailable](sheets/open-unavailable.webp) · [laptop](sheets/open-unavailable-laptop.webp) | Try again; the link works until it expires. |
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

- The training-update document carries the program and the sessions and nothing else (`trainer-documents.js`, `UPDATE_KEYS`): no client name and no message. "Matched to a known client" therefore means "this program is one this device handed over". The review draws no message from the client (decision 12).
- A trainer who opens the same link on a phone and on a laptop has two separate stores. The second device shows the unknown-client screen unless a backup was imported there. The screen says so.

## What was checked

Every frame was opened at full size, not only on the sheets: no clipped or overlapping text at 320 and 200%, both themes legible, the laptop pane within its column. Copy was read against `CONTEXT.md`: Taurifer is never a coach and never supervises; the trainer is "personal" and the client "aluno/aluna" in Portuguese; copy says "device"; no screen implies an account or sync, and no screen claims a link was seen or delivered. Findings from that pass are listed in the PR description.

## Decisions the candidates need from the owner

1. **Navigation.** Three destinations (Clients, Programs, Backup) in the dock on a phone and in a rail on a laptop, with the trainer's name, language and appearance inside Backup. *Recommendation: accept.* The alternative, two tabs and a gear that holds Backup, hides the one action that protects the client list.
2. **The site's name on screen.** The frames say "Taurifer Studio". *Recommendation: accept.* It matches the address, reads the same in both languages and avoids "Pro", "portal" and "dashboard".
3. **Laptop layout.** Rail, list, main pane, with every flow step in the main pane. *Recommendation: accept.* One screen serves both sizes.
4. **Saving received sessions.** The site shows what a link carries and waits for **Save to Marina**. *Recommendation: keep the confirmation.* The match is inferred from the program, the link names no one, and ADR 0026 persists nothing before validation.
5. **Unknown client.** Choose an existing client or a new one; never create one automatically; suggest importing a backup first. *Recommendation: accept.*
6. **Status lines.** Only what this device knows, as listed above, with **New** until the client is opened. *Recommendation: accept the list and its wording.*
7. **An expired sessions link loses those sessions today.** When a client sends, the app moves its "since the last send" mark at once. If the trainer opens the link after seven days, the next send does not include those sessions. The site can only say "ask your client to send again". *Recommendation: decide in slice 4 that the app can create a new link for its last send, and until then keep this copy.* This needs an app change, so it is not drawn here.
8. **Relay unavailable while sending an update.** Try again only, with the changes saved on the device. *Recommendation: accept.* A setup link is not a fallback here: ADR 0007 never applies a plain setup link over an existing program.
9. **Portuguese for the client.** "Alunos" for the tab, the list and plurals; "Adicionar aluno" on the button; "aluno ou aluna" where a sentence speaks of one unnamed person. *Recommendation: accept.* The site never knows a client's gender, so it never writes "aluna" for Marina.
10. **Backup file and import.** The export is one unencrypted file, as the app's backup is, with the sentence that says so; import replaces everything on the device and offers **Export this device first**. *Recommendation: accept for slice 5 and leave merging two lists for later.* A merge needs rules for the same client on two devices that no one has asked for yet.
11. **Starting loads.** Their own step after choosing the program, optional per exercise, with the optional message on the same step. *Recommendation: accept.*
12. **The client's message.** The app-side send sheet (#841) shows an optional message, but version 1 of the training-update document has no field for it. *Recommendation: remove the field from the app's send sheet in slice 4, or add it as document version 2; do not ship a field whose text goes nowhere.*
13. **No Home Screen install for the site in slices 5 and 6.** A sessions link opens in the browser, and on iOS a Home Screen copy has separate storage, so the link would open on an empty client list. *Recommendation: the site offers no install prompt and no install guide until that handoff is designed.*
14. **Attendance.** "Planned" is the program's training days per week times the weeks the sessions span, and an empty cell reads "Not logged", not "missed". *Recommendation: accept.* The site knows what was logged, not why.
15. **Effort.** Three counts of reps left on working sets. "Last rep slow" stays out, as the ADR's first amendment says. *Recommendation: accept, and ask the three trainers in slice 7 whether they want more.*
16. **The editor on the site.** It is reused as it is. The site adds the "For Marina Souza" fact, the note under its exercise and the "Swapped" line. The fixture's "Week 4 of 7" is the app's own line; a library program has no week, and slice 5 decides what that line says there. *Recommendation: accept the three additions.*
17. **QR codes in dark mode** stay black on white, as approved for the app in #841. *Recommendation: accept.*
18. **Strings.** All of [`strings.md`](strings.md): 138 new strings in EN and PT.

## Out of scope here

Any production file, i18n keys, `sw.js` and the cache; hosting and DNS for `studio.taurifer.com`; withdrawing a link; the confirmation for **Remove client**; renaming a client; moving a program from a client back into the library. The loads, attendance and effort figures are a fixed example; slice 6 computes them from a real training update.

## Reproduce

```sh
python3 -m http.server 0 --bind 127.0.0.1            # from the repository root; note the port
REPFORGE_URL=http://127.0.0.1:<port>/ node docs/design/trainer-site/capture.mjs [--only clients,review] [--quick]
node docs/design/trainer-site/strings-table.mjs      # regenerates strings.md
```

`capture.mjs` needs the test dependencies (`test/node_modules`) and the relay's (`services/trainer-relay/node_modules`, for `qrcode`). Set `PW_CHROMIUM` to a Chromium binary when the Playwright under `test/` has no browser of its own. Every link and QR code is a sample of the measured length and points at no record.
