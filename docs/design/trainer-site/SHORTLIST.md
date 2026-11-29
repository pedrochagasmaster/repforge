# Trainer site candidates · shortlist for the owner

**Answered by the owner on 2026-11-29: approved as recommended, items 1 to 8, with the three rewordings below applied to the strings and the frames.** Every string in [`strings.md`](strings.md) is now approved.

Ten minutes: eight answers, then one line of confirmations. Each item links its sheet; the laptop sheet has the same name with `-laptop`. The full string list is [`strings.md`](strings.md); the reasoning per screen is in [`README.md`](README.md).

Already decided on 2026-11-28 and shown in the frames, so not asked again: the name "Taurifer Studio"; your name and registration at the top of Programs; a Safari tab is allowed, with a standing line until the site is on the Home Screen and a backup prompt after each new client; links come in by paste and by camera scan; importing a backup replaces everything; removing a client deletes that client's handoff records and received sessions.

## Answers (decided 2026-11-29)

**1. The seven-day Safari sentence.** It appears in three strings, as fact. It has not been checked against WebKit's documentation yet.

- `studio.safari.line` ([clients-safari](sheets/clients-safari.webp)): "In Safari, this site's data can be deleted after seven days without a visit. Add Taurifer Studio to the Home Screen to keep it." / "No Safari, os dados deste site podem ser apagados depois de sete dias sem visita. Adicione o Taurifer Studio à Tela de Início para manter."
- `studio.first.ios` ([first-run-ios](sheets/first-run-ios.webp)): "Add this site to the Home Screen. Safari can delete a site's data after seven days without a visit; a site on the Home Screen keeps it." / "Adicione este site à Tela de Início. O Safari pode apagar os dados de um site depois de sete dias sem visita; um site na Tela de Início mantém os dados."
- `studio.lost.body` ([clients-lost](sheets/clients-lost.webp)): "…Browsers can clear a site's data, and Safari does after seven days without a visit. Taurifer has no copy." / "…Navegadores podem apagar os dados de um site, e o Safari faz isso depois de sete dias sem visita. O Taurifer não tem cópia."

*Recommendation:* approve the screens now and the sentence only after the check. `studio.lost.body` is the strongest ("Safari does"); if the rule turns out narrower, soften it first, to "can".

**Decided:** WebKit's documentation (cited in `studio/README.md`, #856) counts seven days *of Safari use* without opening the site, and Home Screen web apps keep their own count. All three strings now say so, with "can", never "does". `studio.safari.line`: "In Safari, this site's data can be deleted if you use Safari for seven days without opening it. Add Taurifer Studio to the Home Screen to keep it." / "No Safari, os dados deste site podem ser apagados se você usar o Safari por sete dias sem abri-lo. Adicione o Taurifer Studio à Tela de Início para manter." `studio.first.ios` and `studio.lost.body` use the same words.

**2. The backup warning says moving device "erases" the list.** `studio.backup.warning` ([backup](sheets/backup.webp)): "Clearing this browser's data, or moving to another browser or device, erases your clients, programs and received sessions. Taurifer has no copy and can't recover them." / "Apagar os dados deste navegador, ou trocar de navegador ou de dispositivo, apaga seus alunos, treinos e sessões recebidas. O Taurifer não tem cópia e não consegue recuperar."

Moving does not erase anything; the other browser starts empty. *Recommendation:* reword to "Clearing this browser's data erases your clients, programs and received sessions, and another browser or device starts empty. Taurifer has no copy and can't recover them." / "Apagar os dados deste navegador apaga seus alunos, treinos e sessões recebidas, e outro navegador ou dispositivo começa vazio. O Taurifer não tem cópia e não consegue recuperar."

**Decided:** the rewording, applied.

**3. The unknown-client screen gives two explanations.** [open-unknown](sheets/open-unknown.webp)

- `studio.open.unknown.body`: "The link carries no name, and this device hasn't handed that program to anyone. That usually means it was shared from the app." / "O link não leva nome, e este dispositivo não entregou esse treino a ninguém. Isso costuma acontecer quando o treino foi compartilhado pelo app."
- `studio.open.unknown.hint`: "This happens on a device that doesn't have your client list. If the list is on another device, import a backup first." / "Isso acontece em um dispositivo que não tem sua lista de alunos. Se a lista está em outro dispositivo, importe um backup antes."

The hint reads as the only cause right after the body gave another. *Recommendation:* make the hint conditional: "It also happens on a device without your client list. If your list is on another device, import a backup there first." / "Também acontece em um dispositivo sem sua lista de alunos. Se a lista está em outro dispositivo, importe um backup antes."

**Decided:** the conditional rewording, applied.

**4. The Safari landing screen** ([open-in-browser](sheets/open-in-browser.webp)). The site cannot know whether a Home Screen site exists, so it says only what it knows and offers **Copy link** and **Continue in this browser**. `studio.browser.title`: "This link opened in the browser." / "Este link abriu no navegador." `studio.browser.body`: "This browser has no client list, so nothing was saved here." / "Este navegador não tem lista de alunos, então nada foi salvo aqui."

*Recommendation:* accept. The alternative, going straight to "Whose sessions are these?", invites rebuilding the list in the wrong place. The title describes this device only and claims nothing about the client.

**5. Sessions saved on an exact match without asking** ([open-matched](sheets/open-matched.webp)), with **Not Marina? Move to another client** / **Não é Marina? Mover para outro aluno** afterwards. *Recommendation:* accept. Matching is exact for programs handed over from the site; the cost is that a wrong match is fixed after the save.

**6. Portuguese for one unnamed client.** "Alunos" on the tab and list, "Adicionar aluno", "Renomear aluno" and "Remover aluno" on buttons and titles, "aluno ou aluna" in sentences ("Nome do aluno ou da aluna", "Escolha um aluno ou uma aluna…"). *Recommendation:* accept. The site never knows a client's gender; the cost is a few long sentences and the 200% label "NOME DO ALUNO OU DA ALUNA" on two lines at 320 wide ([client-rename](sheets/client-rename.webp)).

**7. The backup file is not encrypted** and says so. `studio.backup.export_sub`: "One file with your clients, programs, received sessions and your name. It isn't encrypted, so keep it somewhere only you can open." / "Um arquivo com seus alunos, treinos, sessões recebidas e seu nome. Ele não é criptografado; guarde onde só você consiga abrir." Clients' notes may mention pain or injury. *Recommendation:* accept for slice 5; add a passphrase to the legal review list (ADR 0026, open item 1).

**8. Small calls the frames assume.**

- When a backup counts as old ([clients-backup-old](sheets/clients-backup-old.webp)). *Recommendation:* clients or sessions added since the last export, and seven days passed.
- The "data lost" screen ([clients-lost](sheets/clients-lost.webp)) needs a marker that survives the loss. *Recommendation:* accept; slice 5 reports what marker is possible, else the first run's "I have a backup to import" is the fallback.
- An expired sessions link says "Ask your client to create the link again in the app." / "Peça para criar o link de novo no app." *Recommendation:* accept, and do not ship the site before the app's "create the link again". (That action is merged, #857, so the copy can ship.)
- "Week 4 of 7" on the editor's facts line comes from the app; a library program has no week. *Recommendation:* slice 5 drops the line for library programs.

**Decided, items 4 to 8:** accepted as recommended.

## Confirms the approved demo

Navigation (Clients, Programs, Backup; rail, list and pane from 1024 wide), status lines that say only what this device knows, "can't tell whether a link was opened" (`studio.client.cant_tell`, `studio.update.next_sessions`), handoff and update QR screens, starting loads as their own optional step, the replace and remove dialogs, unknown sessions held as unassigned, already-saved sessions added once, attendance with "Not logged", effort as three counts, relay-unavailable fallbacks, Open a link above the client list, the three editor additions, QR black on white in dark mode: all confirm the approved demo.

## Follow-ups, not designed here

- Withdrawing a link.
- Moving a client's program back into the library.
- The empty editor for a new program.
- Laptop frames at 200% text.
- The app's editor header at 320 wide, 200% text, Portuguese draws "Editar treino" over "Concluir" (in the backlog under "Bugs after alpha").
