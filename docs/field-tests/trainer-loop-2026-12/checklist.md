# Device checklist and results

The owner runs this on every device after the pair finishes, before the participants leave. Use pair letters, never names. Record no workout values or notes here.

## Per device

Device: pair __ · trainer / client · model ______ · OS ______ · browser ______

### iPhone and iPad

- [ ] **Safari vs Home Screen storage.** Open `taurifer.com` (client) or `studio.taurifer.com` (trainer) in a Safari tab. It does not show the program or client list that the Home Screen copy holds: they are separate stores. Note what the tab shows.
- [ ] **Studio in a Safari tab** (if the trainer used one): the standing line `studio.safari.line` is shown and blocks nothing.
- [ ] **Studio from the Home Screen:** the standing line is gone; the client list is there after closing and reopening the site.
- [ ] **Cookie handoff, first program.** The program scanned in Safari opened in the Home Screen app without scanning again, at the gate with "De …".
- [ ] **Cookie cleared after start.** After "Começar este treino" in the Home Screen app, open the same `#r=` link's site in Safari: the tab does not reopen the program for the Home Screen app.
- [ ] **Cookie handoff, program update.** The update scanned in Safari opened in the Home Screen app as "Atualização do treino", not as a new program at the gate. The Safari tab was left untouched.
- [ ] **No link opened in the wrong place:** a sessions link tapped or scanned outside the Home Screen Studio showed "Este link abriu no navegador." and saved nothing.

### Android

- [ ] The app installed from Chrome (banner or menu) and opens full screen.
- [ ] The scanned link opened in Chrome or in the installed app; note which. The program is the same in both.
- [ ] The update link opened as "Atualização do treino".

### Every device

- [ ] **QR at arm's length.** Each scan (handoff, sessions, update) read at about an arm's length, in gym lighting, on the first try. Note tries and distance for any that failed.
- [ ] **Studio camera scan:** the permission prompt appeared once; "Ler um código" read the client's code.
- [ ] **Week kept.** After "Usar a atualização" the client's Today shows the same week as before, the swapped exercise, and the earlier session in History.
- [ ] **Starting loads** arrived: the first set of an exercise with a starting load suggested it.
- [ ] **Offline after opening.** Airplane mode on: the client's program still opens and a set can be saved.
- [ ] **Backup** (trainer): the exported file opened in Files/Downloads; size noted.
- [ ] **Failure screens seen**, if any: which, and what the person did next.
- [ ] Large text or a 320-wide phone: anything clipped or overlapping. Screenshot it.

## Results table

| Pair | Device (role, model, OS) | Install path | Handoff QR | Gate shows trainer | Session logged | Send + Studio scan | Review read | Swap + update link | Update used, week kept | Cookie handoff (iOS) | Safari vs Home Screen | Failures seen | Time: link → gate | Time: send → review |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A | trainer, | | | n/a | n/a | | | | n/a | | | | | |
| A | client, | | | | | | n/a | n/a | | | | | | |
| B | trainer, | | | n/a | n/a | | | | n/a | | | | | |
| B | client, | | | | | | n/a | n/a | | | | | | |
| C | trainer, | | | n/a | n/a | | | | n/a | | | | | |
| C | client, | | | | | | n/a | n/a | | | | | | |

Mark each cell **pass**, **fail** (with a footnote), **help** (passed only with the owner's help) or **n/a**.

## Open questions answered

| Question (source) | Pair A | Pair B | Pair C | Owner decision |
| --- | --- | --- | --- | --- |
| Is "the trainer sends it again" enough, given an update keeps no copy of the previous version? (Plan 086 slice 7; ADR 0026, 2026-11-28) | | | | |
| Do trainers want an optional message from the client with the sessions? (Plan 086 slice 4 and 7) | | | | |
| Do trainers want "last rep slow"? (ADR 0026, first amendment) | | | | |
| Does the review answer what trainers want to know about solo sessions? | | | | |
| Was the Safari data warning understood? | | | | |
| Did starting loads work as trainers expected? | | | | |
| What would they pay for, and who pays? (ADR 0026, open item 3) | | | | |

## Findings

| # | Pair | What happened | Kind (bug / product question / none) | Backlog line or reason |
| --- | --- | --- | --- | --- |
| 1 | | | | |
