# Trainer loop field test · December 2026

Plan 086 slice 7: the owner runs the trainer loop on real phones with the three in-person personal trainers who reviewed the concept mock, and one client of each, in Portuguese (Brazil). This kit is prose only. It ships no code and changes no behavior.

## Goal

Show that the whole loop works on real devices and in the hands of real trainers and clients, and learn what they want next:

1. The trainer hands a program to the client in person by QR code.
2. The client trains (or logs a test session) and sends the sessions.
3. The trainer opens them, reviews them, adjusts one exercise and sends a program update.
4. The client uses the update and stays in the same week.

At least one pair must use an iPhone with the app added to the Home Screen. Browser automation does not count as physical iOS or Android validation (Plan 086, section 5).

## Who takes part

| Pair | Trainer | Trainer's device | Client | Client's device |
| --- | --- | --- | --- | --- |
| A | | iPhone / Android / laptop | | iPhone / Android |
| B | | | | |
| C | | | | |

Aim for at least one iPhone client and one Android client, and at least one trainer who keeps the site on an iPhone Home Screen. Write down the OS and browser version of every device on the day.

## The kit

| File | Language | For |
| --- | --- | --- |
| [`roteiro-personal.md`](roteiro-personal.md) | PT-BR | The trainer's step-by-step script |
| [`roteiro-aluno.md`](roteiro-aluno.md) | PT-BR | The client's step-by-step script |
| [`perguntas.md`](perguntas.md) | PT-BR, EN under each | The interview |
| [`consentimento.md`](consentimento.md) | PT-BR | The participant note. **Needs the owner's and the legal reviewer's approval before use.** |
| [`checklist.md`](checklist.md) | EN | What the owner verifies on each phone afterwards, and the results table |

The scripts quote the approved strings: the app's in [`docs/design/trainer-loop-app/strings.md`](../../design/trainer-loop-app/strings.md) and the trainer site's in [`docs/design/trainer-site/strings.md`](../../design/trainer-site/strings.md), plus existing app strings in `i18n-pt.json`. The trainer site's screens were not built when this kit was written. On the dry run, read every quoted line against the deployed screen and fix the script where the shipped wording or the order of screens differs; do not change the app to match the script.

## Must be ready before the session

Do not start the day unless every box is ticked.

- [ ] The app is deployed at `taurifer.com` with slices 2, 3 and 4 (handoff gate, program update sheet, Today card and Send). Reload once on each phone so the newest version is cached.
- [ ] `studio.taurifer.com` is live with slices 5 and 6: first run, clients, starting loads, handoff QR, Open a link with camera scan, review, adjust and the update link.
- [ ] The relay at `relay.taurifer.com` has creates on in production, the cost gate is below its threshold, and one create and one read succeed from a phone on mobile data and from the gym's Wi-Fi.
- [ ] The editor header bug at 320 wide, 200% text, Portuguese is fixed or noted (backlog, "Bugs after alpha"), so it does not distract on a small phone.
- [ ] The legal review (ADR 0026, open item 1) has cleared trainers holding client data, and `consentimento.md` is approved by the owner and the legal reviewer.
- [ ] A dry run of the whole loop by the owner on one iPhone and one Android phone, against production, with the scripts in hand.
- [ ] Each trainer has a real program in mind for their client (or will use one built on the day), and knows one exercise they might swap.
- [ ] Printed or shared copies of both scripts and the consent note; a charger; a second phone to film the screen if participants agree.

## Order of the day (about 90 minutes per pair)

| Time | Step | Who |
| --- | --- | --- |
| 0:00 | Consent note read and agreed | Both |
| 0:05 | Trainer installs the site and builds or chooses the program, sets starting loads | Trainer (`roteiro-personal.md`, parts 1–3) |
| 0:05 | Client installs the app (on iPhone: open in Safari, add to Home Screen) | Client (`roteiro-aluno.md`, part 1) |
| 0:20 | Handoff by QR code in person; client starts the program | Both |
| 0:30 | Client trains one session, or logs a short test session | Client (part 3) |
| 0:45 | Client sends the sessions; trainer scans them from inside the site | Both |
| 0:50 | Trainer reviews, adjusts one exercise, sends the update | Trainer (parts 5–6) |
| 1:00 | Client opens the update, uses it, checks the week | Client (part 5) |
| 1:05 | Interview, trainer and client separately | Owner (`perguntas.md`) |
| 1:25 | Owner runs `checklist.md` on each device | Owner |

If a session must be real training, run parts 1–3 on the first day and the rest at the next session, within seven days so the links still work.

## What to record

- Every checkbox in both scripts, with a note wherever someone hesitated, asked for help, tapped the wrong thing or read a line aloud with doubt.
- Exact wording people used when something confused them, in Portuguese.
- Each failure screen that appeared (expired, incomplete, relay unavailable, camera refused, link opened in the browser), and what the person did next.
- Time from "Criar link" to the client seeing "Começar este treino", and from "Enviar" to the trainer seeing "Sessões de …".
- The interview answers, verbatim where possible.
- The device checklist and the results table in `checklist.md`.

Record no workout values, notes or names in this repository. Keep raw notes and any recordings off the repository, on the owner's device, and delete them when the findings are written up. The results table uses pair letters, never names.

## How findings go to the backlog

1. Within a week, write the results table into a copy of `checklist.md` under this folder (`results.md`) with pair letters only.
2. For each finding, decide: a bug (goes under "Bugs after alpha" in [`docs/backlog.md`](../../backlog.md)), a product question (goes as a row under the trainer loop, citing the interview question it came from), or nothing to do (one line in `results.md` saying why).
3. Answer the open questions recorded in Plan 086 slice 7 and ADR 0026 (the "trainer sends it again" question, the optional message from the client, "last rep slow") in `results.md`, and amend the ADR or plan in the same PR when the owner settles one.
4. Mark slice 7 done in Plan 086 only when every box in "Must be ready" was ticked, every pair completed the loop, and an iPhone Home Screen install passed.
