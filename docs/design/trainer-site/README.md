# Trainer site · design candidates (Plan 086 slices 5 and 6)

**Status:** candidates for owner approval, 2026-11-28. The judge session answered the navigation question and the advisor session added states the same day; both are applied. Nothing here is shipped and the trainer site does not exist yet. No production file changes: the frames are the app's own page with this plan's content placed on it.

The flow follows the [concept mock](../trainer-loop-mock/README.md) that three trainers approved, and the method follows the [app-side candidates](../trainer-loop-app/README.md) (#841). The look comes from the app itself. `capture.mjs` opens a real catalog state through the screen catalog's own harness (`test/fixtures/catalog-state.mjs`: the same seed, clock and scenario as the catalog), adds `mock.css`, and draws one state from `states.mjs` with the app's existing components:

- the dock, with the site's three destinations;
- page titles, back links, list rows, fields, search, the empty state, steel and CTA buttons and text links;
- the import dialog (`#importChoice`);
- **the installed program editor itself**, wherever the site reuses the editor. Those frames are the real editor, driven for real: the day tab is tapped, the exercise sheet is opened, and the swap goes through the real picker. The site adds three things to it: whose program it is, the client's note under its exercise, and a "Swapped" line after a change.

Every frame is real `styles.css` and real fonts. Tokens drive light and dark, and `document.documentElement.style.fontSize = "200%"` drives large text, as in the browser suites. The laptop layout (a rail, the list, and a main pane) is new and lives in `mock.css`; it uses tokens only.

`sheets/<state>.webp` is the phone contact sheet for a state, with 16 frames in the #841 format. Columns are EN light, EN dark, PT light and PT dark. Rows are 390 wide at normal text, 390 at 200%, 320 × 568 at normal text, and 320 at 200%. `sheets/<state>-laptop.webp` is the laptop sheet: 1280 × 800 at full size, EN above PT, light beside dark, then two frames at 1024 × 768, the narrowest width the laptop layout serves. [`strings.md`](strings.md) lists every new string in EN and PT; all of them need approval.

The demo program is the catalog fixture's own three-day program, renamed "Full body", so the editor frames and the drawn screens show the same exercises. The client is Marina Souza and the trainer is Rafael Lima.

## Navigation

Three destinations: **Clients**, **Programs** and **Backup**.

- **Phone:** the app's dock with three tabs. Clients is home. A flow (add client, starting loads, handoff; open a sessions link, review, adjust, send) is a pushed full-screen page with the app's back link and its actions on a glass bar at the foot. Pushed pages hide the dock, as Settings does in the app. The editor opens as it does in the app.
- **Laptop (1024 wide and up):** a left rail with the same three destinations and the "stored on this device" line, then the list (clients or programs), then the selected item or the current step in the main pane. The same content is the pushed page on a phone and the main pane on a laptop, so slice 5 builds each screen once. Backup and first run are a single centred column. At 1024 the rail and list narrow; below 1024 the site uses the phone layout.
- The trainer's name and registration, set once at first run, sit on Programs as **Your name on programs**, where they describe what they affect. Language and appearance are quiet rows at the foot of Backup. There is no fourth destination and no settings screen. [backup-alt](sheets/backup-alt.webp) draws the alternative, with the name inside Backup (decision 1).
- Backup is never more than one tap from the client list: the list carries either the quiet "Last backup on Nov 26" line or, when there is no backup or it is old, one calm notice with **Back up now**. No alarm styling and no repeat prompts, as in the app.

## The screens

Each state links its phone sheet; the laptop sheet is the same name with `-laptop`.

| Slice | State | Sheets | What it decides |
| --- | --- | --- | --- |
| 5 | First run | [first-run](sheets/first-run.webp) · [laptop](sheets/first-run-laptop.webp) | What the site is in one sentence, where data is stored (no account, nothing syncs, another device starts empty), that clearing browser data erases it, then name and registration once (changed later on Programs). **Start**, or **I have a backup to import**. |
| 5 | First run on iPhone and iPad | [first-run-ios](sheets/first-run-ios.webp) · [laptop](sheets/first-run-ios-laptop.webp) | The same screen with one more section: add the site to the Home Screen, and why in one sentence (Safari can delete a site's data after seven days without a visit), and that a link tapped in a chat opens in Safari, so it is copied into the site or scanned from inside it (decision 13). |
| 5 | Clients | [clients](sheets/clients.webp) · [laptop](sheets/clients-laptop.webp) | One row per client with a status line that states only what this device knows (below). Search is always visible. Until the first export the list carries the backup notice; afterwards it carries the quiet last-backup line. On a laptop nothing is selected yet. |
| 5 | Clients, searching | [clients-search](sheets/clients-search.webp) · [laptop](sheets/clients-search-laptop.webp) | The count becomes "1 of 6 clients"; the prompt gives way to results. |
| 5 | Clients, no results | [clients-search-none](sheets/clients-search-none.webp) · [laptop](sheets/clients-search-none-laptop.webp) | "No client matches", and **Clear search**. |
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
| 5 | Client, renaming | [client-rename](sheets/client-rename.webp) · [laptop](sheets/client-rename-laptop.webp) | The name field again; it stays on this device. |
| 5 | Client, removing | [client-remove](sheets/client-remove.webp) · [laptop](sheets/client-remove-laptop.webp) | The dialog says what is deleted from this device: the client's copy of the program, the record of the links, and the received sessions. Links already sent keep working until they expire. |
| 5 | Your programs | [programs](sheets/programs.webp) · [laptop](sheets/programs-laptop.webp) | The trainer's own library: name, days and weeks, and how many clients it was handed to. Changing one does not change a client's copy. **Your name on programs** is below the list. |
| 5 | Your programs, empty | [programs-empty](sheets/programs-empty.webp) · [laptop](sheets/programs-empty-laptop.webp) | **New program**. |
| 5 | A program, opened | [program-open](sheets/program-open.webp) · [laptop](sheets/program-open-laptop.webp) | The app's installed editor again, on Day 2. |
| 5 | Backup | [backup](sheets/backup.webp) · [laptop](sheets/backup-laptop.webp) | The plain warning first: the list exists only on this device, clearing browser data or changing browser or device erases it, and Taurifer has no copy. Then **Export backup** (the file is not encrypted), **Import backup**, which says before the tap that it replaces what is here, language and appearance, and the lost-device sentence the ADR requires. |
| 5 | Backup, alternative | [backup-alt](sheets/backup-alt.webp) · [laptop](sheets/backup-alt-laptop.webp) | The first placement: the trainer's name inside Backup instead of on Programs. |
| 5 | Backup, after an export | [backup-done](sheets/backup-done.webp) · [laptop](sheets/backup-done-laptop.webp) | "Last backup today · 6 clients, 3 programs". Export becomes the quiet button. |
| 5 | Backup, importing | [backup-import](sheets/backup-import.webp) · [laptop](sheets/backup-import-laptop.webp) | The app's import dialog: what the file has, what this device has, and that importing replaces everything. **Replace all**, **Export this device first**, **Cancel**. |
| 6 | Open a link | [link-open](sheets/link-open.webp) · [laptop](sheets/link-open-laptop.webp) | **Open a link** sits on Clients, above the list. Two ways in: **Scan a code** for the client standing next to the trainer, and a field to paste a link that arrived in a chat. This is how a link reaches a Home Screen site on iPhone and iPad (decision 13). |
| 6 | Open a link, scanning | [link-scan](sheets/link-scan.webp) · [laptop](sheets/link-scan-laptop.webp) | The camera view, where to point it, and that no picture is saved or sent. |
| 6 | Open a link, camera refused | [link-camera-refused](sheets/link-camera-refused.webp) · [laptop](sheets/link-camera-refused-laptop.webp) | Allow the camera in the browser's settings, or paste the link. |
| 6 | Open a link, not a Taurifer code | [link-not-taurifer](sheets/link-not-taurifer.webp) · [laptop](sheets/link-not-taurifer-laptop.webp) | Nothing was opened; scan again or paste. |
| 6 | Open a link, not a link | [link-paste-invalid](sheets/link-paste-invalid.webp) · [laptop](sheets/link-paste-invalid-laptop.webp) | The pasted text stays in the field with what to copy instead. |
| 6 | Sessions link, in a browser with no list | [open-in-browser](sheets/open-in-browser.webp) · [laptop](sheets/open-in-browser-laptop.webp) | What Safari shows when a tapped link lands outside the Home Screen site. It is not a first run and saves nothing. It says only what the site can know (this browser has no client list), offers **Copy link** with where to paste it, and **Continue in this browser**. |
| 6 | Sessions link, opening | [open-opening](sheets/open-opening.webp) · [laptop](sheets/open-opening-laptop.webp) | Shown while the record downloads and decrypts. |
| 6 | Sessions link, known client | [open-matched](sheets/open-matched.webp) · [laptop](sheets/open-matched-laptop.webp) | A link normally matches its client and is saved at once. The screen says what it carried and how it was matched: the link has no name, so the match is the program this device handed over. **Review the sessions**, or **Not Marina? Move to another client**. |
| 6 | Sessions link, already saved | [open-already](sheets/open-already.webp) · [laptop](sheets/open-already-laptop.webp) | The same sessions can arrive twice, because the app can create the link again. Nothing is added twice. |
| 6 | Sessions link, unknown client | [open-unknown](sheets/open-unknown.webp) · [laptop](sheets/open-unknown-laptop.webp) | The exception: this device handed that program to no one, usually because it was shared from the app, or because this is a second device without the list. The sessions are held as **Unassigned sessions** at the top of the list until the trainer chooses a new client or an existing one; later sessions from that client then match automatically. It never creates a client by itself. |
| 6 | Sessions link, expired | [open-expired](sheets/open-expired.webp) · [laptop](sheets/open-expired-laptop.webp) | Nothing was saved; the client can create the link again in the app (decision 7). |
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

Every frame was opened at full size, not only on the sheets: no clipped or overlapping text at 320 and 200%, both themes legible, the laptop pane within its column. Copy was read against `CONTEXT.md`: Taurifer is never a coach and never supervises; the trainer is "personal" and the client "aluno/aluna" in Portuguese; copy says "device"; no screen implies an account or sync, and no screen claims a link was seen or delivered. What that pass found and fixed: page titles written one letter per line beside an action at 320 and 200%; the app's dialog clipped above the screen at 200%; the loads table losing its figures to the app's 520px table minimum; and the single-column laptop pages collapsing the rail.

One thing it found and left, because it is the app's own editor and not this plan's content: at 320 wide, 200% text and Portuguese, the editor sheet's header draws "Editar treino" over "Concluir" ([adjust](sheets/adjust.webp), bottom row). It is visible on every editor sheet here and should be fixed in the app before the site reuses the editor; the backlog carries it under "Bugs after alpha".

## Decisions the candidates need from the owner

1. **Navigation, and where the trainer's name lives.** Three destinations (Clients, Programs, Backup) in the dock on a phone and in a rail on a laptop; the judge session approved this. The open choice is the trainer's name and registration: on Programs ([programs](sheets/programs.webp)) or inside Backup ([backup-alt](sheets/backup-alt.webp)). *Recommendation: Programs.* The name is printed on programs, and Backup then holds only what protects the list.
2. **The site's name on screen.** The frames say "Taurifer Studio". *Recommendation: accept.* It matches the address, reads the same in both languages and avoids "Pro", "portal" and "dashboard".
3. **Laptop layout.** Rail, list, main pane from 1024 wide, with every flow step in the main pane; the phone layout below 1024. *Recommendation: accept.* One screen serves both sizes.
4. **Received sessions are saved on an exact match, without a confirmation.** The screen then says what was saved and how it was matched, and offers **Move to another client**. *Recommendation: accept.* Matching is exact for programs handed over from the site, and a confirmation on every link would be a tap that almost never changes anything.
5. **Unknown client.** Held as unassigned until the trainer chooses an existing client or a new one; never created automatically; later sessions then match. *Recommendation: accept.*
6. **Status lines.** Only what this device knows, as listed above, with **New** until the client is opened. *Recommendation: accept the list and its wording.*
7. **An expired sessions link.** Slice 4 is adding "create the link again" to the app, so the site says "Ask your client to create the link again in the app", and a link opened twice shows "already saved" ([open-already](sheets/open-already.webp)). *Recommendation: accept; the site must not ship before that app action does, or the copy promises something the client cannot do.*
8. **Relay unavailable while sending an update.** Try again only, with the changes saved on the device. *Recommendation: accept.* A setup link is not a fallback here: ADR 0007 never applies a plain setup link over an existing program.
9. **Portuguese for the client.** "Alunos" for the tab, the list and plurals; "Adicionar aluno" on the button; "aluno ou aluna" where a sentence speaks of one unnamed person. *Recommendation: accept.* The site never knows a client's gender, so it never writes "aluna" for Marina.
10. **Backup file and import.** The export is one unencrypted file, as the app's backup is, with the sentence that says so. Import replaces everything on the device and never merges; the row and the dialog both say so before the tap, and the dialog offers **Export this device first**. *Recommendation: accept.*
11. **Starting loads.** Their own step after choosing the program, optional per exercise, with the optional message on the same step. *Recommendation: accept.*
12. **The backup reminder.** A quiet last-backup line on the client list at all times; one notice with **Back up now** when there is no backup, or when clients or sessions were added since the last one. *Recommendation: accept, and let slice 5 choose the age at which "old" starts; seven days is a reasonable first value.*
13. **Add to Home Screen on iPhone and iPad, and how a link reaches it.** Safari can delete a site's data after seven days without a visit (the foundation session is checking this against WebKit's documentation), so the first run recommends the Home Screen ([first-run-ios](sheets/first-run-ios.webp)). But a Home Screen site has its own storage, and a link tapped in a chat opens in Safari, on an empty list. The answer drawn here has three parts: **Open a link** on Clients, with scan and paste ([link-open](sheets/link-open.webp)); the Safari screen that offers **Copy link** and says where to paste it ([open-in-browser](sheets/open-in-browser.webp)); and one sentence about it at first run. *Recommendation: accept the three parts together, and do not ship the Home Screen recommendation without them.*
14. **Data lost.** When the browser had clients and now has none, the site says so and offers **Import backup** first. This needs a small marker that survives the loss, or the site cannot tell this from a first run; if nothing survives, the first run's **I have a backup to import** is the fallback. *Recommendation: accept the screen, and let slice 5 report what marker is possible.*
15. **Replacing a client's program.** The confirmation names the changes made only for that client and says they are discarded, and that received sessions stay. *Recommendation: accept.*
16. **Attendance.** "Planned" is the program's training days per week times the weeks the sessions span, and an empty cell reads "Not logged", not "missed". *Recommendation: accept.* The site knows what was logged, not why.
17. **Effort.** Three counts of reps left on working sets. "Last rep slow" stays out, as the ADR's first amendment says. *Recommendation: accept, and ask the three trainers in slice 7 whether they want more.*
18. **The editor on the site.** It is reused as it is. The site adds the "For Marina Souza" fact, the note under its exercise and the "Swapped" line. The fixture's "Week 4 of 7" is the app's own line; a library program has no week, and slice 5 decides what that line says there. *Recommendation: accept the three additions.*
19. **QR codes in dark mode** stay black on white, as approved for the app in #841. *Recommendation: accept.*
20. **Paste only, or paste and scanning, in the first version.** Paste needs nothing new. Scanning needs a QR decoder: the browser's own detector is missing in Safari on iPhone and iPad, which is the platform that needs it, so the site would vendor one, and the app has no application dependencies today (`qr-code.js` is an encoder only). *Recommendation: paste and scanning.* The trainer's main case is in person, with the client's code on a screen in front of them; with paste only, a trainer on the Home Screen site would have to ask the client to send the link by chat while standing next to them. If the owner does not want a vendored decoder yet, ship paste only and hold the Home Screen recommendation back with it.
21. **Removing a client** deletes the client's copy of the program, the record of the links and the received sessions from this device, and the dialog says so; links already sent keep working until they expire, because withdrawing a link is a later slice. *Recommendation: accept.*
22. **Where Open a link lives.** A quiet text action above the client list, beside the last-backup line, on every Clients screen. *Recommendation: accept.* It is used every week by a Home Screen trainer and never by a trainer in a browser tab, so it should be reachable but not a fourth destination.
23. **Strings.** All of [`strings.md`](strings.md): 186 new strings in EN and PT.

## Out of scope here

Any production file, i18n keys, `sw.js` and the cache; hosting and DNS for `studio.taurifer.com`; withdrawing a link; moving a program from a client back into the library; the empty editor for a new program (the frame shows the editor with a program in it); laptop frames at 200% text. The loads, attendance and effort figures are a fixed example; slice 6 computes them from a real training update.

## Reproduce

```sh
python3 -m http.server 0 --bind 127.0.0.1            # from the repository root; note the port
REPFORGE_URL=http://127.0.0.1:<port>/ node docs/design/trainer-site/capture.mjs [--only clients,review] [--quick]
node docs/design/trainer-site/strings-table.mjs      # regenerates strings.md
```

`capture.mjs` needs the test dependencies (`test/node_modules`) and the relay's (`services/trainer-relay/node_modules`, for `qrcode`). Set `PW_CHROMIUM` to a Chromium binary when the Playwright under `test/` has no browser of its own. Every link and QR code is a sample of the measured length and points at no record.
