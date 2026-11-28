# Trainer site (`studio.taurifer.com`)

The trainer's separate static site (ADR 0026, Plan 086 slices 5 and 6). This directory holds the site's own files. It is a foundation: there is no screen, no copy and no service worker yet. Each user-visible part waits for an approved design and EN/PT copy.

## What is here

| File | Responsibility |
| --- | --- |
| `studio-assets.js` | The one release inventory: what the site is made of. The assembly copies it, the page may load only what it names, and a later service worker precaches it. |
| `studio-model.js` | Pure data model and commands: clients, the trainer's programs, each client's own copy and starting loads, handoff records, received updates and how an update finds its client. |
| `studio-review.js` | Pure review data for one client: attendance by week, notes on their exercise, load per exercise by week since the first week, effort. |
| `studio-backup.js` | Pure backup export and import of everything the site stores, validated whole. |
| `studio-store.js` | Storage: IndexedDB `taurifer-studio`, one transaction per command, plus a memory store with the same contract for Node tests. |
| `studio-service.js` | Joins model, store, payload codecs and the relay client: send a handoff, receive an update, review, backup, storage status. |
| `studio-boot.js`, `index.html` | The empty page that boots the modules and opens the workspace. |
| `test/` | Node tests, run from the service lane (`test/install-transfer-service.mjs`). The browser proof is `test/studio-shell-browser.mjs`. |

## Layout and deployment

The page is written to be served from the root of its own origin. The app's shared modules resolve some URLs against the document (`exercise-catalog.js` fetches `./assets/exercise-catalog.json`), so the site cannot be served from a subdirectory without changing them.

`node scripts/build-studio-dist.mjs` assembles `dist-studio/` by copying, byte for byte, exactly the files `studio-assets.js` names: `studio/index.html` at the root, the site's modules under `studio/`, and the shared modules at their repository paths. Nothing is transformed. The build fails on a missing file, a file outside the inventory, a private repository path, or one of the app's own shell files. `test/dist.test.mjs` holds that boundary, and `test/pages-deploy-boundary.mjs` holds that the app's artifact does not gain this directory.

The two sites are separate: the trainer site is not in the app's `sw.js`, `ASSETS` or revision line, loads no `app.js`, `durable-state.js` or telemetry, and shares no storage with the app.

Hosting is a second Cloudflare Pages project. Nothing has been created. The steps, for whoever holds wrangler access, once the owner has chosen the mode:

1. `node scripts/build-studio-dist.mjs`
2. `npx wrangler pages project create taurifer-studio --production-branch main` (a project created this way is a Direct Upload project; Cloudflare's documentation says it cannot be switched to Git integration later. For a project that builds from `main`, create it in the dashboard instead: build command `node scripts/build-studio-dist.mjs`, output directory `dist-studio`, no framework preset.)
3. `npx wrangler pages deploy dist-studio --project-name taurifer-studio --branch preview`, and check the preview boots (`document.documentElement.dataset.studio === "ready"`).
4. `npx wrangler pages deploy dist-studio --project-name taurifer-studio --branch main`
5. Custom domain `studio.taurifer.com`: wrangler has no command for it. Add it in the dashboard (the project's Custom domains), which creates the CNAME to `taurifer-studio.pages.dev`. **Unverified:** the API equivalent is believed to be `POST /accounts/{account_id}/pages/projects/taurifer-studio/domains` with `{"name":"studio.taurifer.com"}`; check Cloudflare's API reference before using it.

No environment variables, bindings or secrets. The relay already allows the origin. A `*.pages.dev` preview cannot call the relay, so it proves boot and storage only.

## Service worker (decided, not built)

No service worker is registered in this slice. The slice that ships screens adds `studio/sw.js`, published at `/sw.js`, with these rules:

- cache name `taurifer-studio-v<REVISION>` from `studio-assets.js` (a new surface, so no `repforge` codename);
- precache is the inventory itself, read with `importScripts("studio/studio-assets.js")`; the worker keeps no list of its own;
- navigation is network-first with the cached page as the offline fallback; scripts and styles are served from the cache of the installed revision, so a release is one consistent set;
- only successful responses are stored;
- the relay (`relay.taurifer.com`) is never intercepted or cached;
- `REVISION` moves whenever an inventory file's bytes change. The site has its own revision line; it does not share the app's.

Until then the site needs a connection to load, and a release reaches the trainer on the next page load.

## Storage

- IndexedDB only. One training update is 170–600 KB of JSON, which `localStorage` cannot hold for a client list.
- Object stores: `meta`, `clients`, `programs`, `handoffs`, `updates` (metadata) and `updateBodies` (the validated update documents, loaded per client).
- A command is pure and returns the record writes that produce its result; the store applies them in one transaction. A refused or failed command changes neither memory nor the device.
- Every record has a revision, and every write names the revision it replaces. When the stored one differs (another tab wrote first), or the workspace was replaced by a backup import since this tab loaded it, the whole transaction is refused as `stale` and nothing is written; `studio.reload()` reads what is on the device. A screen still needs a cross-tab signal to reload by itself; until then a stale tab is refused, never silently wrong on the device.
- Schema `1` is the IndexedDB version and is recorded in `meta`. Data written by a newer site is not opened and not overwritten (`newer-schema`).
- Stored records are validated when the site opens. Records that fail are left exactly as they are and the site reports `invalid-stored-data`.
- A handoff record keeps the relay record id and expiry, for a later "withdraw this link". The link and its key exist only in the value returned to the caller.
- A full device (`QuotaExceededError`) aborts the transaction: `storage-full`, nothing partly written. A received update is not lost, because its link stays readable for seven days. Export only reads, so it still works.
- The same batch received again is not stored twice (compared on its sessions and program, not on the link). Overlapping updates are each stored whole and the review counts each session once, by the app's session id; when a session arrives again with different content, the most recently received copy is used. Stored duplication is not compacted (see the backlog).
- Backup is one JSON document (`taurifer-studio-backup`, version 1). Import validates the whole file and then replaces the stored workspace in one transaction; it does not merge. A corrupt or newer file is refused whole.

### Browsers delete site storage on their own

Safari deletes a site's script-writable storage, IndexedDB and `localStorage` included, "after seven days of Safari use without user interaction on the site" (WebKit, [Full Third-Party Cookie Blocking and More](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/), 2020). The days are days of Safari use, not calendar days. A web app added to the Home Screen has its own counter of days of use, and WebKit says it does "not expect the first-party in such a web application to have its website data deleted".

Since Safari 17 a site can ask for persistent storage; WebKit "grants a request based on heuristics like whether the website is opened as a Home Screen Web App", and by default data "can be evicted" (WebKit, [Updates to Storage Policy](https://webkit.org/blog/14403/updates-to-storage-policy/), 2023). That post does not say that persistent mode stops the seven-day deletion.

So a trainer who uses the site in a Safari tab and does not open it for a week of browsing can lose the client list. This was read from WebKit's posts, not reproduced on a device. The foundation exposes what a screen needs to act on it (`studio.storageStatus()`): whether data was here before and is gone, when the last backup was made, whether the browser granted persistence, and whether the site runs as an installed app. `studio.requestPersistence()` asks the browser after a user action. What the site says and does about it is a design decision.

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

- No module here logs, sends telemetry or makes a request of its own; only the relay client talks to the network.
- Failure results carry a code and field paths, never a name, note, link, key or record id.
- A handoff is built from one client's program, starting loads, the message and the trainer's attribution. It contains nothing of another client and nothing of the client list.
- The relay receives and stores ciphertext only.
