# Trainer site (`studio.taurifer.com`)

The trainer's separate static site (ADR 0026, Plan 086 slices 5 and 6). This directory holds the site's own files. Slice 5 adds the screens of the approved design (`docs/design/trainer-site`, owner, 2026-11-29) for the client list, program handoff, the library, backup and opening a sessions link, and the site's service worker. Slice 6 adds the client review, all sessions, adjusting the program, sending the update and the landing for a sessions link opened in a browser with no client list.

## What is here

| File | Responsibility |
| --- | --- |
| `studio-assets.js` | The one release inventory: what the site is made of. The assembly copies it, the page may load only what it names (`lazy` files only when needed), and the service worker precaches it. |
| `studio-model.js` | Pure data model and commands: clients, the trainer's programs, each client's own copy and starting loads, handoff records, received updates and how an update finds its client. |
| `studio-review.js` | Pure review data for one client: attendance by week, notes on their exercise, load per exercise by week since the first week, effort. |
| `studio-backup.js` | Pure backup export and import of everything the site stores, validated whole. |
| `studio-store.js` | Storage: IndexedDB `taurifer-studio`, one transaction per command, plus a memory store with the same contract for Node tests. |
| `studio-service.js` | Joins model, store, payload codecs and the relay client: send a handoff, receive an update, review, backup, storage status. |
| `studio-boot.js`, `index.html` | The page: boots the modules, opens the workspace, draws the screens and registers the service worker. |
| `studio-ui.js`, `studio.css`, `studio-theme.js` | The screens, drawn from state; the site's styles on top of the app's `styles.css` (carried over from the design's `mock.css`); the theme before the first paint. |
| `studio-strings.js` | Every word: the approved site strings, and the app's shipped strings the site reuses, copied (the app's `i18n.js` is not part of the site). `test/strings.test.mjs` holds both equal to their sources. |
| `sw.js` | The site's service worker, published at `/sw.js` (below). |
| `vendor/jsqr-1.4.0/` | The QR decoder for Scan a code (Apache-2.0, pinned by hash; see its README). |
| `test/` | Node tests, run from the service lane (`test/install-transfer-service.mjs`). The browser proofs are `test/studio-shell-browser.mjs` (layout, storage, relay) and `test/studio-screens-browser.mjs` (every slice 5 screen); `tools/studio-capture.mjs` draws the catalog frames in the design's matrix. |

## Screens (slice 6)

- **Review:** a client who sent sessions opens on the review (attendance by week with one column per training day of the program they trained with last, their notes newest first, loads since the first week, effort as three counts of reps left, then All sessions, the program and the client's actions). It is read from the device per client (`studio.reviewClient`) and kept while the client's updates are unchanged. Session dates are calendar days on the client's device and are shown as such, never shifted by the trainer's time zone.
- **Adjust:** the client's own copy in the review editor (`program-review.js`, as in slice 5), with the client's latest note under the exercise it is about and on top of its sheet, and "Swapped" with the old name struck where the copy now differs from the program the client trained with last. **Done** leads to the update when there is a change.
- **The update:** what changed is `diffProgramDefinitions` from `program-transition.js` (the app's own diff for a received program) between the program the client trained with last and the copy now, so the trainer sees the changes the client's app will show. The update is a program handoff of the client's copy (`sendHandoff`); its message is kept on the client record (`updateMessage`) from the tap on **Create update link** until a link exists, so a relay that is down loses nothing. There is no setup-link fallback for an update (ADR 0007 never applies one over an existing program): Try again only.
- **After sending:** the review's status says the update link was created and until when, how many changes it carried, and that the next sessions show which program was used. A handoff is an update link when the client had sent sessions before it was created (`handoffKind`); nothing is stored for it. Nothing says seen, opened or delivered.
- **A link in a browser with no client list:** the landing says only that this browser has no list, shows the link with **Copy link**, and **Continue in this browser** opens it here. It stores nothing until the trainer continues.

- **Sets as logged:** a set the app logged with metrics (per-side reps and load, assistance, time) carries its figures in `metricValues` and leaves its plain load and reps empty. `setFigures` in `studio-review.js` reads them by the catalogue's metric ids (`exercise-metrics.js`). All sessions writes them the way the app's History does, with its shipped words ("Load per side: 20 kg · Reps per side: 8") and partial reps as "+2". The loads table compares like with like: a per-side lift by its heaviest side, an assisted lift by its least assistance, each named under the exercise.
- **The client's own changes** (owner, 2026-11-29): Adjust starts from what the client trains now, the program their latest sessions carry, their own changes (a swap, say) included, and the update's changes are the difference between that and the trainer's result. Changing the client's swap back is the trainer's change. `adjustStart` in `studio-model.js` decides: with no sessions yet, the trainer's copy; with nothing unsent here, the client's program; with changes made here and never sent, `rebaseAdjustments` carries them onto the client's program by slot id; when they cannot be carried (both changed the same exercise, or there is no earlier program they were made against), the copy is kept as it is, nothing is discarded, and the editor and the update say "{name} changed the program in the app after your changes. Check what changed before you send." until the update is sent. A copy changed here and not sent yet shows its change count on the Program row.
- **Large text and focus:** at 200% text the loads become one exercise per row (name, then Week 1 → Now) and attendance scrolls inside its own block; words wrap at word boundaries and the page never scrolls sideways. A redraw keeps focus on the same control, or on the page's heading; an action that removed the control focuses the new page's heading, never `<body>`.
- **A new program from one of yours** (owner, 2026-11-29): with programs in the library, Build a new program / New program asks first: Create a program from scratch, or Start from one of your programs. Starting from one stores a new program of the trainer's named "{program} (copy)" (`copyProgram`), opened in the editor; the source and every client's copy stay as they are.
- **Records that can't be read:** a review whose stored sessions do not load shows slice 5's page for an unreadable list (`mountRefusal`), not an older screen.

## Layout and deployment

The page is written to be served from the root of its own origin. The app's shared modules resolve some URLs against the document (`exercise-catalog.js` fetches `./assets/exercise-catalog.json`), so the site cannot be served from a subdirectory without changing them.

`node scripts/build-studio-dist.mjs` assembles `dist-studio/` by copying, byte for byte, exactly the files `studio-assets.js` names: `studio/index.html` at the root, the site's modules under `studio/`, and the shared modules at their repository paths. Nothing is transformed. The build fails on a missing file, a file outside the inventory, a private repository path, or one of the app's own shell files. `test/dist.test.mjs` holds that boundary, and `test/pages-deploy-boundary.mjs` holds that the app's artifact does not gain this directory.

The two sites are separate: the trainer site is not in the app's `sw.js`, `ASSETS` or revision line, loads no `app.js`, `durable-state.js` or telemetry, and shares no storage with the app.

Hosting is a second Cloudflare Pages project, `taurifer-studio`, and the site is live at `studio.taurifer.com`:

- The project is Git-integrated (the same GitHub repository as the app). It was created through the Cloudflare API on 2026-11-29.
- Production branch `main`. Build command `node scripts/build-studio-dist.mjs`, output directory `dist-studio`. Previews are built only for `preview/*` branches.
- Creating the project through the API did not start a first deployment; one was started explicitly.
- The custom domain `studio.taurifer.com` was added with one proxied CNAME to `taurifer-studio.pages.dev`.

No environment variables, bindings or secrets. The relay already allows the origin. A `*.pages.dev` preview cannot call the relay, so it proves boot and storage only.

The `taurifer.com` zone has Cloudflare Web Analytics with automatic setup, so Cloudflare's page analytics applies to `studio.taurifer.com` too. The owner decided on 2026-11-29 to keep it. That is the hosting zone's analytics, set up outside this repository; the site's own code sends no telemetry (below).

## Service worker

`studio/sw.js`, published at `/sw.js` and registered by the boot, follows these rules:

- cache name `taurifer-studio-v<REVISION>` from `studio-assets.js` (a new surface, so no `repforge` codename);
- precache is the inventory itself, read with `importScripts("studio/studio-assets.js")`; the worker keeps no list of its own;
- navigation is network-first with the cached page as the offline fallback; scripts and styles are served from the cache of the installed revision, so a release is one consistent set;
- only successful responses are stored;
- the relay (`relay.taurifer.com`) is never intercepted or cached;
- `REVISION` moves whenever an inventory file's bytes change. The site has its own revision line; it does not share the app's.

A new worker installs the whole inventory or nothing, takes over at once and deletes only older `taurifer-studio-v*` caches; it never touches the app's.

## Screens (slice 5)

- **Layout:** the app's dock with Clients, Programs and Backup below 1024 wide, where a flow is a pushed page without the dock; from 1024 wide, a rail, the list and the main pane. The same markup serves both.
- **Words:** only approved strings; a missing one is listed for the owner (`docs/backlog.md`), never written here. Language and appearance are kept in `localStorage` (`taurifer_studio_prefs_v1`), written only when the trainer changes them.
- **Editor:** programs are edited with the app's review editor (`program-review.js`, Onboarding B's), which edits a `ProgramDefinition` directly; the installed editor of the approved sheets needs host code that lives in `app.js` (judge, 2026-11-29; backlog). Every edit is saved at once. A new program starts as one empty training day and is stored once it is a valid program. The exercise picker is the site's own searchable list of the catalogue the editor accepts.
- **Links:** a relay link exists only in this tab's memory ("Show the link again" lasts until a reload). A sessions link arrives by paste, by scan (the camera's frames are decoded on the device, `BarcodeDetector` where the browser has one, else the vendored jsQR) or in the address; the address is cleared before the link is opened. On a first run or after lost data, a link in the address waits there until the device has a list (Start, an empty list or an import), and opens then. Opening saves on an exact match without asking, holds an unknown program as unassigned sessions until the trainer chooses, and never creates a client by itself. "Move to another client" opens the same assign step without the client the sessions are with; they stay with that client until the trainer chooses.
- **Another tab:** every committed write is announced on a `BroadcastChannel` that carries no data; another open tab then says it is out of date and offers Reload, as a `stale` refusal does.
- **Data lost:** shown only when the marker outlived the database (below); after a full Safari deletion the site shows the first run, which offers "I have a backup to import".

## Storage

- IndexedDB only. One training update is 170–600 KB of JSON, which `localStorage` cannot hold for a client list.
- Object stores: `meta`, `clients`, `programs`, `handoffs`, `updates` (metadata) and `updateBodies` (the validated update documents, loaded per client).
- A command is pure and returns the record writes that produce its result; the store applies them in one transaction. A refused or failed command changes neither memory nor the device.
- A client record may carry `updateMessage` (slice 6, additive and optional): the message of an update whose link is not created yet. It is validated like a handoff message, and `recordHandoff` removes it in the same transaction that records the link.
- Every record has a revision, and every write names the revision it replaces. When the stored one differs (another tab wrote first), or the workspace was replaced by a backup import since this tab loaded it, the whole transaction is refused as `stale` and nothing is written; `studio.reload()` reads what is on the device. A screen still needs a cross-tab signal to reload by itself; until then a stale tab is refused, never silently wrong on the device.
- Schema `1` is the IndexedDB version and is recorded in `meta`. Data written by a newer site is not opened and not overwritten (`newer-schema`).
- Stored records are validated when the site opens. Records that fail are left exactly as they are and the site reports `invalid-stored-data`.
- A handoff record keeps the relay record id and expiry, for a later "withdraw this link". The link and its key exist only in the value returned to the caller.
- A full device (`QuotaExceededError`) aborts the transaction: `storage-full`, nothing partly written. A received update is not lost, because its link stays readable for seven days. Export only reads, so it still works.
- The same batch received again is not stored twice (compared on its sessions and program, not on the link). Overlapping updates are each stored whole and the review counts each session once, by the app's session id; when a session arrives again with different content, the most recently received copy is used. Stored duplication is not compacted (see the backlog).
- Backup is one JSON document (`taurifer-studio-backup`, version 1). Import validates the whole file and then replaces the stored workspace in one transaction; it does not merge. A corrupt or newer file is refused whole.
- The backup prompt after a new client (owner, 2026-11-29: stored, not held in memory) is `backupPrompt: true` on that client's record, written in the same transaction that creates the client, so it survives a reload. "Not now" removes it from that client. Exporting a backup removes every prompt in the same transaction that records the backup time, so within one tab the two cannot disagree. Across tabs they can differ: the file is made from what is on the device, and a tab that is out of date (another tab wrote since it loaded) still gets the file but records no backup time, answers no prompt and shows the out-of-date page. A client another tab adds after the export keeps its prompt, because it is in no backup. A backup file carries no prompt: every client in it is in that backup. Import drops any prompt a file holds, so a restored device has none, and the clients the import replaced are gone with their prompts. The field is optional, so records stored before it existed still load.

### Browsers delete site storage on their own

Safari deletes a site's script-writable storage, IndexedDB and `localStorage` included, "after seven days of Safari use without user interaction on the site" (WebKit, [Full Third-Party Cookie Blocking and More](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/), 2020). The days are days of Safari use, not calendar days. A web app added to the Home Screen has its own counter of days of use, and WebKit says it does "not expect the first-party in such a web application to have its website data deleted".

Since Safari 17 a site can ask for persistent storage; WebKit "grants a request based on heuristics like whether the website is opened as a Home Screen Web App", and by default data "can be evicted" (WebKit, [Updates to Storage Policy](https://webkit.org/blog/14403/updates-to-storage-policy/), 2023). That post does not say that persistent mode stops the seven-day deletion.

So a trainer who uses the site in a Safari tab and does not open it for a week of browsing can lose the client list. This was read from WebKit's posts, not reproduced on a device. The foundation exposes what a screen needs to act on it (`studio.storageStatus()`): whether data was here before and is gone, when the last backup was made, whether the browser granted persistence, and whether the site runs as an installed app. `studio.requestPersistence()` asks the browser after a user action. What the site says and does about it is a design decision.

**Importing over received sessions says so.** The replace-all confirmation counts the sessions this device holds ("This device has {m} clients, {q} programs and {s} received sessions."); with none, the line is slice 5's.

**A loss stays in view until it is answered.** When the trainer continues on such a device (a sessions link opened before any import), the new workspace is written with `lost: true` in the marker, so the restore-your-backup notice stays beside what arrives, also after a reload, until a backup is imported or the trainer chooses to start with an empty list (`studio.lostBefore`, `studio.dismissLost()`).

**The marker does not survive that deletion.** The marker that records "data was here" (`taurifer_studio_marker_v1`) lives in `localStorage`, and Safari's seven-day deletion removes `localStorage` together with the database. After it, the site looks like a first visit and `hadDataBefore` is false. Only a partial loss (the database evicted or cleared, `localStorage` kept) is detected. A screen must not present `hadDataBefore: false` as proof that nothing was lost.

## Which client an update belongs to

A training update names no client and a program definition has no id. So each client's program is a copy with training-slot ids of its own (`assignProgram`), and an incoming update is matched on the slot ids of the programs handed to each client:

- the same program given to two clients yields two distinct id sets, and each update matches its own client exactly;
- refreshing a client's copy from the trainer's edited program keeps the id of every slot that is still there, so the client's app pairs the update with its history;
- a refresh rebuilds the copy from the trainer's program, so changes the trainer made to that client's copy by hand would be lost. The copy records that state (`directEdits`), `previewAssignProgram` reports what an assignment would discard (direct edits, slots, starting loads), and `assignProgram` is refused with `confirm-discard` unless `confirmDiscard: true` is passed;
- a program the client edited in their app still matches by the slots it shares;
- an update for a program the site never sent (shared from the app, for example) is held as unknown and applied to nobody. When the trainer assigns it, the site remembers that program for the client and the next update matches.

No wire format changed.

## Privacy rules the tests hold

- No module here logs, sends telemetry or makes a request of its own; only the relay client talks to the network. (The hosting zone's Cloudflare Web Analytics, above, is not part of the site's code.)
- Failure results carry a code and field paths, never a name, note, link, key or record id.
- A handoff is built from one client's program, starting loads, the message and the trainer's attribution. It contains nothing of another client and nothing of the client list.
- The relay receives and stores ciphertext only.
