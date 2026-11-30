# Trainer site · strings (EN and PT)

Generated from `strings.mjs` by `strings-table.mjs`; edit the source, not this file. Keys are working names: the slice that ships a string gives it its final key. **Every row in the slice tables is new and was approved by the owner on 2026-11-29**, with three rewordings from the shortlist (`studio.safari.line`, `studio.first.ios` and `studio.lost.body` for the seven-day sentence; `studio.backup.warning`; `studio.open.unknown.hint`). Five were added and approved the same day for gaps slice 5 found: `studio.stale.newer`, `studio.when.date`, `studio.replace.body.other`, `studio.replace.confirm.other` and `studio.backup.invalid`, with `studio.replace.body` and `studio.replace.confirm` renamed to their `.one` forms. The app's shipped strings the site also reuses beyond the table at the end (`toast.storage_full`, `toast.program_save_failed`, `relay.share.attribution_note`, `settings.appearance.light` and `.dark`, `untitled_program`, `program.default.day`, `rest.inline.label`, the picker's `picker.*` strings and the review editor's own strings) were approved as they are on the same day. Later that day the owner approved the singular and zero forms (`studio.count.*`, `studio.open.summary.one`, `studio.open.already.body.one`, `studio.remove.body.one` and `.none`), the words for the two other pages that cannot open a list (`studio.stale.storage`, `studio.stale.invalid`), and the reuse of the app's shipped `draft.recovery.copied` after Copy link. For slice 6 the owner approved the singular forms (`studio.review.range.one`, `studio.review.all.one`, `studio.review.sets.one`, `studio.review.effort_sub.one`, `studio.count.set.*`), the plurals `studio.review.has_note.other` and `studio.update.sent_changes.other`, and the legend `studio.review.loads_note.down` with its ↓ mark, the same day, and starting a program from one of the trainer's programs (`studio.new.*`, with the app's shipped `setup.shared.create` for the empty start), the import line that counts received sessions (`studio.backup.import_device_sessions`, `studio.count.received_session.*`) and the warning when the trainer's unsent changes cannot be carried (`studio.adjust.client_changed`). `{name}` is a person's name (the client's first name in titles and buttons), `{program}` a program's name, `{date}`, `{from}` and `{to}` localized dates, `{when}` a relative day ("today", "yesterday", "on Nov 23").

Portuguese uses "personal" for the trainer and "aluno/aluna" for the client; the plural and the tab are "Alunos", and the singular is written "aluno ou aluna" where no name is known (decision 6 of 2026-11-29 in the README). No string says a link was seen, opened or delivered.

## Shell · navigation on a phone and a laptop

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.name` | approved 2026-11-29 | Taurifer Studio | Taurifer Studio |
| `studio.nav.clients` | approved 2026-11-29 | Clients | Alunos |
| `studio.nav.programs` | approved 2026-11-29 | Programs | Treinos |
| `studio.nav.backup` | approved 2026-11-29 | Backup | Backup |
| `studio.rail.local` | approved 2026-11-29 | No account. Everything here is stored on this device. | Sem conta. Tudo aqui fica guardado neste dispositivo. |
| `studio.back.clients` | approved 2026-11-29 | ‹ Clients | ‹ Alunos |
| `studio.back.client` | approved 2026-11-29 | ‹ {name} | ‹ {name} |

## Slice 5 · first run

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.first.title` | approved 2026-11-29 | Your clients and their programs, on your own device. | Seus alunos e os treinos deles, no seu próprio dispositivo. |
| `studio.first.what` | approved 2026-11-29 | Write a program, hand it to a client by QR code or link, and read the sessions they choose to send you. | Monte um treino, entregue por QR code ou link e leia as sessões que cada aluno ou aluna decidir enviar. |
| `studio.first.where_title` | approved 2026-11-29 | Where it is stored | Onde fica guardado |
| `studio.first.where` | approved 2026-11-29 | There is no account and nothing syncs. Your client list, your programs and the sessions you receive are stored in this browser, on this device. Another device starts empty. | Não há conta e nada sincroniza. Sua lista de alunos, seus treinos e as sessões que você recebe ficam neste navegador, neste dispositivo. Outro dispositivo começa vazio. |
| `studio.first.loss` | approved 2026-11-29 | Clearing this browser's data erases them. Export a backup regularly; you can import it here or on another device. | Apagar os dados deste navegador apaga tudo isso. Exporte um backup com frequência; você pode importá-lo aqui ou em outro dispositivo. |
| `studio.first.you_title` | approved 2026-11-29 | Your name on programs | Seu nome nos treinos |
| `studio.first.you_note` | approved 2026-11-29 | Clients see this on every program you hand over. Taurifer doesn't check names or registrations. You can change it later in Programs. | Aparece em todo treino que você entregar. O Taurifer não confere nomes nem registros. Dá para mudar depois em Treinos. |
| `studio.first.ios_title` | approved 2026-11-29 | On iPhone and iPad | No iPhone e no iPad |
| `studio.first.ios` | approved 2026-11-29 | Add this site to the Home Screen. Safari can delete a site's data if you use Safari for seven days without opening the site; a site on the Home Screen keeps it. | Adicione este site à Tela de Início. O Safari pode apagar os dados de um site se você usar o Safari por sete dias sem abrir o site; um site na Tela de Início mantém os dados. |
| `studio.first.ios_how` | approved 2026-11-29 | Tap Share, then Add to Home Screen. | Toque em Compartilhar e depois em Adicionar à Tela de Início. |
| `studio.first.ios_links` | approved 2026-11-29 | A link you tap in a chat opens in Safari, not in the Home Screen site. Copy it and use Open a link there, or scan your client's code from inside the site. | Um link tocado numa conversa abre no Safari, não no site da Tela de Início. Copie o link e use Abrir um link por lá, ou leia o código do aluno ou da aluna de dentro do site. |
| `studio.first.start` | approved 2026-11-29 | Start | Começar |
| `studio.first.import` | approved 2026-11-29 | I have a backup to import | Tenho um backup para importar |

## Slice 5 · client list

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.clients.count.one` | approved 2026-11-29 | 1 client · stored on this device | 1 aluno · guardado neste dispositivo |
| `studio.clients.count.other` | approved 2026-11-29 | {n} clients · stored on this device | {n} alunos · guardados neste dispositivo |
| `studio.clients.search` | approved 2026-11-29 | Search clients | Buscar alunos |
| `studio.clients.search_count.other` | approved 2026-11-29 | {n} of {m} clients | {n} de {m} alunos |
| `studio.clients.add` | approved 2026-11-29 | Add client | Adicionar aluno |
| `studio.clients.pick` | approved 2026-11-29 | Choose a client to see their program and sessions. | Escolha um aluno ou uma aluna para ver o treino e as sessões. |
| `studio.clients.empty.title` | approved 2026-11-29 | No clients yet | Nenhum aluno ainda |
| `studio.clients.empty.body` | approved 2026-11-29 | Add a client to hand over their first program. | Adicione um aluno ou uma aluna para entregar o primeiro treino. |
| `studio.status.received.one` | approved 2026-11-29 | 1 session received {when} | 1 sessão recebida {when} |
| `studio.status.received.other` | approved 2026-11-29 | {n} sessions received {when} | {n} sessões recebidas {when} |
| `studio.status.new` | approved 2026-11-29 | New | Novas |
| `studio.status.handoff_link` | approved 2026-11-29 | Program link created {when} · works until {date} | Link do treino criado {when} · funciona até {date} |
| `studio.status.update_link` | approved 2026-11-29 | Update link created {when} · works until {date} | Link da atualização criado {when} · funciona até {date} |
| `studio.status.link_expired` | approved 2026-11-29 | Program link expired {date} · no sessions received | O link do treino expirou em {date} · nenhuma sessão recebida |
| `studio.status.no_link` | approved 2026-11-29 | No program handed over yet | Nenhum treino entregue ainda |
| `studio.backup.prompt_never` | approved 2026-11-29 | No backup yet. Clearing this browser's data erases your client list. | Nenhum backup ainda. Apagar os dados deste navegador apaga sua lista de alunos. |
| `studio.backup.prompt_old` | approved 2026-11-29 | Last backup {when}. You have added clients or sessions since. | Último backup {when}. Você adicionou alunos ou sessões desde então. |
| `studio.clients.last_backup` | approved 2026-11-29 | Last backup {when} | Último backup {when} |
| `studio.clients.unassigned` | approved 2026-11-29 | Unassigned sessions | Sessões não atribuídas |
| `studio.lost.title` | approved 2026-11-29 | Your client list isn't in this browser any more. | Sua lista de alunos não está mais neste navegador. |
| `studio.lost.body` | approved 2026-11-29 | This browser had clients before and now has none. Browsers can clear a site's data, and Safari can if you use Safari for seven days without opening the site. Taurifer has no copy. | Este navegador já teve alunos e agora não tem nenhum. Navegadores podem apagar os dados de um site, e o Safari pode fazer isso se você usar o Safari por sete dias sem abrir o site. O Taurifer não tem cópia. |
| `studio.lost.hint` | approved 2026-11-29 | If you exported a backup, import it to get the list back. | Se você exportou um backup, importe para recuperar a lista. |
| `studio.lost.empty` | approved 2026-11-29 | Start with an empty list | Começar com a lista vazia |
| `studio.stale.title` | approved 2026-11-29 | This tab is out of date. | Esta aba está desatualizada. |
| `studio.stale.body` | approved 2026-11-29 | Your client list changed in another tab, or a backup was imported. Nothing can be saved from this tab. | Sua lista de alunos mudou em outra aba, ou um backup foi importado. Nada pode ser salvo a partir desta aba. |
| `studio.stale.reload` | approved 2026-11-29 | Reload | Recarregar |
| `studio.stale.newer` | approved 2026-11-29 | This list was saved by a newer Taurifer Studio. Reload to update it. | Esta lista foi salva por um Taurifer Studio mais novo. Recarregue para atualizar. |
| `studio.stale.storage` | approved 2026-11-29 | Taurifer Studio can't use this browser's storage. Check that private browsing is off, then reload. | O Taurifer Studio não consegue usar o armazenamento deste navegador. Verifique se a navegação privada está desativada e recarregue. |
| `studio.stale.invalid` | approved 2026-11-29 | This list can't be read. Reload, or import a backup. | Não foi possível ler esta lista. Recarregue ou importe um backup. |
| `studio.when.date` | approved 2026-11-29 | on {date} | em {date} |
| `studio.count.day_per_week.one` | approved 2026-11-29 | 1 day per week | 1 dia por semana |
| `studio.count.day_per_week.other` | approved 2026-11-29 | {count} days per week | {count} dias por semana |
| `studio.count.week.one` | approved 2026-11-29 | 1 week | 1 semana |
| `studio.count.week.other` | approved 2026-11-29 | {count} weeks | {count} semanas |
| `studio.count.client.one` | approved 2026-11-29 | 1 client | 1 aluno |
| `studio.count.client.other` | approved 2026-11-29 | {count} clients | {count} alunos |
| `studio.count.program.one` | approved 2026-11-29 | 1 program | 1 treino |
| `studio.count.program.other` | approved 2026-11-29 | {count} programs | {count} treinos |
| `studio.count.exercise.one` | approved 2026-11-29 | 1 exercise | 1 exercício |
| `studio.count.exercise.other` | approved 2026-11-29 | {count} exercises | {count} exercícios |
| `studio.count.set.one` | approved 2026-11-29 | 1 set | 1 série |
| `studio.count.set.other` | approved 2026-11-29 | {count} sets | {count} séries |
| `studio.count.received_session.one` | approved 2026-11-29 | 1 received session | 1 sessão recebida |
| `studio.count.received_session.other` | approved 2026-11-29 | {count} received sessions | {count} sessões recebidas |
| `studio.safari.line` | approved 2026-11-29 | In Safari, this site's data can be deleted if you use Safari for seven days without opening it. Add Taurifer Studio to the Home Screen to keep it. | No Safari, os dados deste site podem ser apagados se você usar o Safari por sete dias sem abri-lo. Adicione o Taurifer Studio à Tela de Início para manter. |
| `studio.safari.how` | approved 2026-11-29 | How to add it | Como adicionar |
| `studio.backup.prompt_added` | approved 2026-11-29 | {name} is saved on this device only. Back up now, so the list survives if this browser's data is cleared. | {name} está só neste dispositivo. Faça um backup agora, para a lista sobreviver se os dados deste navegador forem apagados. |
| `studio.clients.none` | approved 2026-11-29 | No client matches "{q}". | Nenhum aluno corresponde a "{q}". |
| `studio.clients.clear_search` | approved 2026-11-29 | Clear search | Limpar busca |

## Slice 5 · add client, choose or build a program

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.add.name` | approved 2026-11-29 | Client's name | Nome do aluno ou da aluna |
| `studio.add.name_note` | approved 2026-11-29 | Stays on this device. It isn't sent with the program. | Fica neste dispositivo. Não vai junto com o treino. |
| `studio.add.program_label` | approved 2026-11-29 | Program | Treino |
| `studio.add.build` | approved 2026-11-29 | Build a new program | Montar um treino novo |
| `studio.new.from_label` | approved 2026-11-29 | Start from one of your programs | Começar de um dos seus treinos |
| `studio.new.copy_name` | approved 2026-11-29 | {program} (copy) | {program} (cópia) |
| `studio.new.copy_note` | approved 2026-11-29 | Your program doesn't change. | O seu treino não muda. |
| `studio.add.copy_note` | approved 2026-11-29 | The client gets their own copy. Changing it later doesn't change your program. | Cada aluno recebe uma cópia. Mudar essa cópia depois não muda o seu treino. |
| `studio.add.next` | approved 2026-11-29 | Continue | Continuar |
| `studio.program.meta` | approved 2026-11-29 | {d} days per week · {w} weeks | {d} dias por semana · {w} semanas |
| `studio.editor.for` | approved 2026-11-29 | For {name} | Para {name} |

## Slice 5 · starting loads and the message

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.loads.title` | approved 2026-11-29 | Starting loads | Cargas iniciais |
| `studio.loads.lede` | approved 2026-11-29 | Set the load for the first session of each exercise. Leave one empty and {name} finds it in the first session. | Defina a carga da primeira sessão de cada exercício. Se deixar em branco, {name} encontra a carga na primeira sessão. |
| `studio.loads.kg_aria` | approved 2026-11-29 | Starting load for {exercise}, in kg | Carga inicial de {exercise}, em kg |
| `studio.loads.set_count` | approved 2026-11-29 | {n} of {m} set | {n} de {m} definidas |
| `studio.message_to` | approved 2026-11-29 | Message to {name} (optional) | Recado para {name} (opcional) |

## Slice 5 · handoff

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.handoff.title` | approved 2026-11-29 | Hand over to {name} | Entregar para {name} |
| `studio.handoff.qr_hint` | approved 2026-11-29 | {name} can scan this code with a device's camera. The program opens in the browser. | {name} pode ler este código com a câmera do dispositivo. O treino abre no navegador. |
| `studio.handoff.scope` | approved 2026-11-29 | Carries the program, its settings, the starting loads, your message and your name. Nothing about your other clients. | Leva o treino, os ajustes, as cargas iniciais, seu recado e seu nome. Nada sobre seus outros alunos. |
| `studio.handoff.unavailable_fits` | approved 2026-11-29 | Couldn't create an encrypted link right now. This setup link carries the whole program instead. It isn't encrypted, and it doesn't carry your name, message or starting loads. | Não foi possível criar um link criptografado agora. Este link de configuração leva o treino inteiro. Ele não é criptografado e não leva seu nome, recado nem cargas iniciais. |
| `studio.handoff.unavailable_saved` | approved 2026-11-29 | {name} and the program are saved on this device. You can create the encrypted link later. | {name} e o treino estão salvos neste dispositivo. Você pode criar o link criptografado depois. |

## Slice 5 · a client with a program handed over

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.client.show_link` | approved 2026-11-29 | Show the link again | Mostrar o link de novo |
| `studio.client.new_link` | approved 2026-11-29 | Create a new link | Criar um link novo |
| `studio.client.waiting` | approved 2026-11-29 | Sessions appear here after {name} taps Send in the app and gives you the link or the code. | As sessões aparecem aqui depois que {name} tocar em Enviar no app e passar o link ou o código para você. |
| `studio.client.cant_tell` | approved 2026-11-29 | Taurifer Studio can't tell whether a link was opened. | O Taurifer Studio não sabe se um link foi aberto. |
| `studio.client.program_row` | approved 2026-11-29 | Program | Treino |
| `studio.client.loads_row.other` | approved 2026-11-29 | Starting loads set for {n} of {m} exercises | Cargas iniciais definidas em {n} de {m} exercícios |
| `studio.client.replace_row` | approved 2026-11-29 | Replace the program | Substituir o treino |
| `studio.replace.title` | approved 2026-11-29 | Replace {name}'s program? | Substituir o treino de {name}? |
| `studio.replace.body.one` | approved 2026-11-29 | {name}'s copy of {program} has 1 change you made only for {name}:<br>{change}<br><br>Replacing it with {other} discards that change. The sessions you received stay. | A cópia de {program} de {name} tem 1 mudança que você fez só para {name}:<br>{change}<br><br>Substituir por {other} descarta essa mudança. As sessões recebidas continuam. |
| `studio.replace.body.other` | approved 2026-11-29 | {name}'s copy of {program} has {n} changes you made only for {name}:<br>{changes}<br><br>Replacing it with {other} discards those changes. The sessions you received stay. | A cópia de {program} de {name} tem {n} mudanças que você fez só para {name}:<br>{changes}<br><br>Substituir por {other} descarta essas mudanças. As sessões recebidas continuam. |
| `studio.replace.confirm.one` | approved 2026-11-29 | Replace and discard the change | Substituir e descartar a mudança |
| `studio.replace.confirm.other` | approved 2026-11-29 | Replace and discard the changes | Substituir e descartar as mudanças |
| `studio.client.rename` | approved 2026-11-29 | Rename | Renomear |
| `studio.client.rename_title` | approved 2026-11-29 | Rename client | Renomear aluno |
| `studio.client.save` | approved 2026-11-29 | Save | Salvar |
| `studio.remove.title` | approved 2026-11-29 | Remove {name}? | Remover {name}? |
| `studio.remove.body` | approved 2026-11-29 | This deletes from this device {name}'s copy of {program}, the record of the links you created and the {n} sessions you received.<br><br>Links you already sent keep working until they expire. You can't undo this. | Isso apaga deste dispositivo a cópia de {program} de {name}, o registro dos links que você criou e as {n} sessões recebidas.<br><br>Os links já enviados continuam funcionando até expirar. Você não pode desfazer. |
| `studio.remove.body.one` | approved 2026-11-29 | This deletes from this device {name}'s copy of {program}, the record of the links you created and the 1 session you received.<br><br>Links you already sent keep working until they expire. You can't undo this. | Isso apaga deste dispositivo a cópia de {program} de {name}, o registro dos links que você criou e a 1 sessão recebida.<br><br>Os links já enviados continuam funcionando até expirar. Você não pode desfazer. |
| `studio.remove.body.none` | approved 2026-11-29 | This deletes from this device {name}'s copy of {program} and the record of the links you created.<br><br>Links you already sent keep working until they expire. You can't undo this. | Isso apaga deste dispositivo a cópia de {program} de {name} e o registro dos links que você criou.<br><br>Os links já enviados continuam funcionando até expirar. Você não pode desfazer. |
| `studio.remove.confirm` | approved 2026-11-29 | Remove and delete the sessions | Remover e apagar as sessões |
| `studio.client.remove` | approved 2026-11-29 | Remove client | Remover aluno |

## Slice 5 · your programs

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.programs.title` | approved 2026-11-29 | Your programs | Seus treinos |
| `studio.programs.lede` | approved 2026-11-29 | Programs you reuse. Each client gets a copy, so changing one here doesn't change what a client already has. | Treinos que você reaproveita. Cada aluno recebe uma cópia; mudar um treino aqui não muda o que já foi entregue. |
| `studio.programs.new` | approved 2026-11-29 | New program | Novo treino |
| `studio.programs.used.none` | approved 2026-11-29 | Not handed over yet | Ainda não entregue |
| `studio.programs.used.one` | approved 2026-11-29 | Handed to 1 client | Entregue a 1 aluno |
| `studio.programs.used.other` | approved 2026-11-29 | Handed to {n} clients | Entregue a {n} alunos |
| `studio.programs.pick` | approved 2026-11-29 | Choose a program to open it in the editor. | Escolha um treino para abrir no editor. |
| `studio.programs.empty.title` | approved 2026-11-29 | No programs yet | Nenhum treino ainda |
| `studio.programs.empty.body` | approved 2026-11-29 | Build a program once and hand it to any client. | Monte um treino uma vez e entregue a qualquer aluno. |

## Slice 5 · backup

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.backup.warning_title` | approved 2026-11-29 | This list exists only on this device | Esta lista só existe neste dispositivo |
| `studio.backup.warning` | approved 2026-11-29 | Clearing this browser's data erases your clients, programs and received sessions, and another browser or device starts empty. Taurifer has no copy and can't recover them. | Apagar os dados deste navegador apaga seus alunos, treinos e sessões recebidas, e outro navegador ou dispositivo começa vazio. O Taurifer não tem cópia e não consegue recuperar. |
| `studio.backup.last` | approved 2026-11-29 | Last backup {when} · {n} clients, {p} programs | Último backup {when} · {n} alunos, {p} treinos |
| `studio.backup.export` | approved 2026-11-29 | Export backup | Exportar backup |
| `studio.backup.export_sub` | approved 2026-11-29 | One file with your clients, programs, received sessions and your name. It isn't encrypted, so keep it somewhere only you can open. | Um arquivo com seus alunos, treinos, sessões recebidas e seu nome. Ele não é criptografado; guarde onde só você consiga abrir. |
| `studio.backup.import` | approved 2026-11-29 | Import backup | Importar backup |
| `studio.backup.import_sub` | approved 2026-11-29 | Bring a backup file to this device. It replaces what is here. | Traga um arquivo de backup para este dispositivo. Ele substitui o que está aqui. |
| `studio.backup.device` | approved 2026-11-29 | Anyone who can unlock this device can read your clients' sessions and notes. Keep it locked. | Quem conseguir desbloquear este dispositivo consegue ler as sessões e as notas dos seus alunos. Mantenha o bloqueio ativo. |
| `studio.backup.import_body` | approved 2026-11-29 | This backup, exported {date}, has {n} clients and {p} programs.<br>This device has {m} clients and {q} programs.<br><br>Importing replaces everything on this device with the backup. You can't undo it. | Este backup, exportado em {date}, tem {n} alunos e {p} treinos.<br>Este dispositivo tem {m} alunos e {q} treinos.<br><br>Importar substitui tudo neste dispositivo pelo backup. Você não pode desfazer. |
| `studio.backup.import_device_sessions` | approved 2026-11-29 | This device has {m} clients, {q} programs and {s} received sessions. | Este dispositivo tem {m} alunos, {q} treinos e {s} sessões recebidas. |
| `studio.backup.export_first` | approved 2026-11-29 | Export this device first | Exportar este dispositivo antes |
| `studio.backup.site_title` | approved 2026-11-29 | This site | Este site |
| `studio.backup.invalid` | approved 2026-11-29 | That file isn't a valid Taurifer Studio backup. | Esse arquivo não é um backup válido do Taurifer Studio. |

## Slice 6 · opening a client's sessions link

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.link.title` | approved 2026-11-29 | Open a link | Abrir um link |
| `studio.link.lede` | approved 2026-11-29 | Open the sessions a client sent you: scan the code on their device, or paste the link they sent. | Abra as sessões que um aluno ou uma aluna enviou: leia o código no dispositivo da pessoa ou cole o link recebido. |
| `studio.link.scan` | approved 2026-11-29 | Scan a code | Ler um código |
| `studio.link.paste_label` | approved 2026-11-29 | Or paste the link | Ou cole o link |
| `studio.link.open` | approved 2026-11-29 | Open | Abrir |
| `studio.link.scan_hint` | approved 2026-11-29 | Point the camera at the code on your client's device. | Aponte a câmera para o código no dispositivo do aluno ou da aluna. |
| `studio.link.scan_local` | approved 2026-11-29 | The camera is used only to read the code. No picture is saved or sent. | A câmera é usada só para ler o código. Nenhuma imagem é salva ou enviada. |
| `studio.link.camera_refused` | approved 2026-11-29 | Taurifer Studio can't use the camera. | O Taurifer Studio não pode usar a câmera. |
| `studio.link.camera_refused_hint` | approved 2026-11-29 | Allow the camera for this site in the browser's settings, or paste the link instead. | Permita a câmera para este site nos ajustes do navegador, ou cole o link. |
| `studio.link.not_taurifer` | approved 2026-11-29 | That code isn't a Taurifer link. Nothing was opened. | Esse código não é um link do Taurifer. Nada foi aberto. |
| `studio.link.scan_again` | approved 2026-11-29 | Scan again | Ler de novo |
| `studio.link.paste_invalid` | approved 2026-11-29 | That isn't a Taurifer link. Copy the whole link, from https:// to the end, and paste it again. | Isso não é um link do Taurifer. Copie o link inteiro, de https:// até o fim, e cole de novo. |
| `studio.browser.title` | approved 2026-11-29 | This link opened in the browser. | Este link abriu no navegador. |
| `studio.browser.body` | approved 2026-11-29 | This browser has no client list, so nothing was saved here. | Este navegador não tem lista de alunos, então nada foi salvo aqui. |
| `studio.browser.hint` | approved 2026-11-29 | If you use Taurifer Studio from the Home Screen, copy the link, open Taurifer Studio there and choose Open a link on Clients. | Se você usa o Taurifer Studio pela Tela de Início, copie o link, abra o Taurifer Studio por lá e escolha Abrir um link em Alunos. |
| `studio.browser.continue` | approved 2026-11-29 | Continue in this browser | Continuar neste navegador |
| `studio.open.already.body` | approved 2026-11-29 | These {n} sessions are already saved to {name}. Nothing was added twice. | Estas {n} sessões já estão salvas em {name}. Nada foi adicionado em dobro. |
| `studio.open.already.body.one` | approved 2026-11-29 | This session is already saved to {name}. Nothing was added twice. | Esta sessão já está salva em {name}. Nada foi adicionado em dobro. |
| `studio.open.opening` | approved 2026-11-29 | Opening the sessions… | Abrindo as sessões… |
| `studio.open.opening_note` | approved 2026-11-29 | Downloading and decrypting on this device. This needs a connection. | Baixando e descriptografando neste dispositivo. Isso precisa de internet. |
| `studio.open.matched.title` | approved 2026-11-29 | Sessions from {name} | Sessões de {name} |
| `studio.open.summary.other` | approved 2026-11-29 | {n} sessions of {program}, {from} to {to}. | {n} sessões de {program}, de {from} a {to}. |
| `studio.open.summary.one` | approved 2026-11-29 | 1 session of {program}, {date}. | 1 sessão de {program}, {date}. |
| `studio.open.matched.body` | approved 2026-11-29 | Saved to {name} on this device. The link carries no name; it was matched by the program you handed over. | Salvas em {name} neste dispositivo. O link não leva nome; a ligação foi feita pelo treino que você entregou. |
| `studio.open.save_note` | approved 2026-11-29 | The link works until {date}, so you can also open it on another device. | O link funciona até {date}, então você também pode abrir em outro dispositivo. |
| `studio.open.review` | approved 2026-11-29 | Review the sessions | Ver as sessões |
| `studio.open.move` | approved 2026-11-29 | Not {name}? Move to another client | Não é {name}? Mover para outro aluno |
| `studio.open.save` | approved 2026-11-29 | Save to {name} | Salvar em {name} |
| `studio.open.later` | approved 2026-11-29 | Decide later | Decidir depois |
| `studio.open.unknown.held` | approved 2026-11-29 | Until you choose, these sessions stay on this device as unassigned. After you choose, later sessions from this client match automatically. | Até você escolher, estas sessões ficam neste dispositivo como não atribuídas. Depois da escolha, as próximas sessões deste aluno ou aluna são ligadas automaticamente. |
| `studio.open.full.title` | approved 2026-11-29 | Couldn't save these sessions. | Não foi possível salvar estas sessões. |
| `studio.open.full.sub` | approved 2026-11-29 | This browser has no storage left for Taurifer Studio. Nothing was partly saved. | Este navegador não tem mais espaço para o Taurifer Studio. Nada foi salvo pela metade. |
| `studio.open.full.hint` | approved 2026-11-29 | The link works until {date}. Free some space on this device, then try again. | O link funciona até {date}. Libere espaço neste dispositivo e tente de novo. |
| `studio.open.unknown.title` | approved 2026-11-29 | Whose sessions are these? | De quem são estas sessões? |
| `studio.open.unknown.body` | approved 2026-11-29 | The link carries no name, and this device hasn't handed that program to anyone. That usually means it was shared from the app. | O link não leva nome, e este dispositivo não entregou esse treino a ninguém. Isso costuma acontecer quando o treino foi compartilhado pelo app. |
| `studio.open.unknown.hint` | approved 2026-11-29 | It also happens on a device without your client list. If your list is on another device, import a backup there first. | Também acontece em um dispositivo sem sua lista de alunos. Se a lista está em outro dispositivo, importe um backup antes. |
| `studio.open.unknown.choose` | approved 2026-11-29 | Save to | Salvar em |
| `studio.open.unknown.new` | approved 2026-11-29 | A new client | Um novo aluno |
| `studio.open.expired.title` | approved 2026-11-29 | This sessions link has expired. | Este link de sessões expirou. |
| `studio.open.expired.sub` | approved 2026-11-29 | Links work for 7 days. Nothing was saved. | Links funcionam por 7 dias. Nada foi salvo. |
| `studio.open.expired.hint` | approved 2026-11-29 | Ask your client to create the link again in the app. | Peça para criar o link de novo no app. |
| `studio.open.newer.title` | approved 2026-11-29 | These sessions need a newer Taurifer Studio. | Estas sessões precisam de um Taurifer Studio mais novo. |
| `studio.open.newer.sub` | approved 2026-11-29 | They were sent from a newer version of the app. Nothing was saved. | Elas foram enviadas de uma versão mais nova do app. Nada foi salvo. |
| `studio.open.newer.hint` | approved 2026-11-29 | Reload this page to update it, then open the link again. It works until it expires. | Recarregue esta página para atualizar e abra o link de novo. Ele funciona até expirar. |
| `studio.open.reload` | approved 2026-11-29 | Reload Taurifer Studio | Recarregar o Taurifer Studio |
| `studio.open.incomplete.title` | approved 2026-11-29 | This sessions link is incomplete. | Este link de sessões está incompleto. |
| `studio.open.unavailable.title` | approved 2026-11-29 | Can't open these sessions right now. | Não foi possível abrir estas sessões agora. |
| `studio.open.unavailable.sub` | approved 2026-11-29 | Taurifer Studio couldn't reach the service that holds them. Nothing was saved. | O Taurifer Studio não conseguiu acessar o serviço que guarda as sessões. Nada foi salvo. |
| `studio.open.to_clients` | approved 2026-11-29 | Go to your clients | Ir para seus alunos |

## Slice 6 · client review

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.review.range.one` | approved 2026-11-29 | 1 session · {from} | 1 sessão · {from} |
| `studio.review.range` | approved 2026-11-29 | {n} sessions · {from} to {to} | {n} sessões · de {from} a {to} |
| `studio.review.attendance` | approved 2026-11-29 | Attendance by week | Frequência por semana |
| `studio.review.att_total` | approved 2026-11-29 | {n} of {m} planned sessions | {n} de {m} sessões previstas |
| `studio.review.week_short` | approved 2026-11-29 | W{n} | S{n} |
| `studio.review.att_done` | approved 2026-11-29 | Logged | Registrada |
| `studio.review.att_missed` | approved 2026-11-29 | Not logged | Sem registro |
| `studio.review.notes` | approved 2026-11-29 | Notes from {name} | Notas de {name} |
| `studio.review.note_meta` | approved 2026-11-29 | {day} · {date} | {day} · {date} |
| `studio.review.session_note` | approved 2026-11-29 | Whole session | Sessão inteira |
| `studio.review.loads` | approved 2026-11-29 | Loads since the first week (kg) | Cargas desde a primeira semana (kg) |
| `studio.review.col_exercise` | approved 2026-11-29 | Exercise | Exercício |
| `studio.review.w1` | approved 2026-11-29 | Week 1 | Semana 1 |
| `studio.review.now` | approved 2026-11-29 | Now | Agora |
| `studio.review.loads_note` | approved 2026-11-29 | Heaviest working set of the week. ↑ went up, = unchanged. | Série de trabalho mais pesada da semana. ↑ subiu, = igual. |
| `studio.review.loads_note.down` | approved 2026-11-29 | ↓ went down | ↓ desceu |
| `studio.review.has_note` | approved 2026-11-29 | 1 note | 1 nota |
| `studio.review.has_note.other` | approved 2026-11-29 | {n} notes | {n} notas |
| `studio.review.effort` | approved 2026-11-29 | Effort | Esforço |
| `studio.review.effort_sub` | approved 2026-11-29 | Reps left, as {name} logged them on {n} working sets | Repetições sobrando, como {name} registrou em {n} séries de trabalho |
| `studio.review.effort_sub.one` | approved 2026-11-29 | Reps left, as {name} logged them on 1 working set | Repetições sobrando, como {name} registrou em 1 série de trabalho |
| `studio.review.effort_0` | approved 2026-11-29 | 0 or 1 left | 0 ou 1 sobrando |
| `studio.review.effort_2` | approved 2026-11-29 | 2 or 3 left | 2 ou 3 sobrando |
| `studio.review.effort_4` | approved 2026-11-29 | 4 or more left | 4 ou mais sobrando |
| `studio.review.sets.one` | approved 2026-11-29 | 1 set | 1 série |
| `studio.review.sets` | approved 2026-11-29 | {n} sets | {n} séries |
| `studio.review.all.one` | approved 2026-11-29 | 1 session | 1 sessão |
| `studio.review.all.other` | approved 2026-11-29 | All {n} sessions | Todas as {n} sessões |
| `studio.review.adjust` | approved 2026-11-29 | Adjust program | Ajustar treino |

## Slice 6 · all sessions

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.sessions.title` | approved 2026-11-29 | Sessions | Sessões |
| `studio.sessions.row_sub` | approved 2026-11-29 | {e} exercises · {s} sets | {e} exercícios · {s} séries |
| `studio.sessions.left` | approved 2026-11-29 | {n} left | {n} sobrando |

## Slice 6 · adjust and send the update

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.adjust.client_changed` | approved 2026-11-29 | {name} changed the program in the app after your changes. Check what changed before you send. | {name} mudou o treino no app depois das suas mudanças. Confira o que mudou antes de enviar. |
| `studio.adjust.note_label` | approved 2026-11-29 | {name}'s note · {date} | Nota de {name} · {date} |
| `studio.update.title` | approved 2026-11-29 | Update for {name} | Atualização para {name} |
| `studio.update.count.one` | approved 2026-11-29 | 1 change | 1 mudança |
| `studio.update.count.other` | approved 2026-11-29 | {n} changes | {n} mudanças |
| `studio.update.choice_note` | approved 2026-11-29 | {name} sees what changed and chooses whether to use it. History on {name}'s device stays either way. | {name} vê o que mudou e decide se usa a atualização. O histórico no dispositivo de {name} continua de qualquer forma. |
| `studio.update.create` | approved 2026-11-29 | Create update link | Criar link da atualização |
| `studio.update.qr_hint` | approved 2026-11-29 | {name} can scan this code, or you can send the link. It opens in the app as a program update. | {name} pode ler este código, ou você pode enviar o link. Ele abre no app como atualização do treino. |
| `studio.update.next_sessions` | approved 2026-11-29 | Taurifer Studio can't tell whether a link was opened. The next sessions {name} sends show which program was used. | O Taurifer Studio não sabe se um link foi aberto. As próximas sessões que {name} enviar mostram qual treino foi usado. |
| `studio.update.unavailable_saved` | approved 2026-11-29 | Your changes and message are saved on this device. | Suas mudanças e o recado estão salvos neste dispositivo. |
| `studio.update.sent_changes.one` | approved 2026-11-29 | 1 change in this update | 1 mudança nesta atualização |
| `studio.update.sent_changes.other` | approved 2026-11-29 | {n} changes in this update | {n} mudanças nesta atualização |

## Approved in the app-side candidates (#841), reused word for word

Frozen at the values the owner approved for the site (`APPROVED` in `strings.mjs`); the app's candidates file may have moved on since.

| Key | EN | PT |
| --- | --- | --- |
| `relay.update.tag.swapped` | Swapped | Trocado |
| `relay.send.unavailable` | Couldn't create the link. Nothing left this device. | Não foi possível criar o link. Nada saiu deste dispositivo. |
| `relay.send.unavailable_hint` | Check your connection and try again. | Confira sua conexão e tente de novo. |

## Existing app strings reused unchanged

| Key | EN | PT |
| --- | --- | --- |
| `relay.share.name_label` | Your name | Seu nome |
| `relay.share.registration_label` | Registration (optional) | Registro profissional (opcional) |
| `relay.share.registration_placeholder` | For example, CREF 012345-G/SP | Por exemplo, CREF 012345-G/SP |
| `relay.share.create` | Create link | Criar link |
| `relay.share.preparing` | Encrypting the program and creating the link… | Criptografando o treino e criando o link… |
| `relay.share.expiry` | Works for 7 days, until {date}. It's encrypted on this device, and anyone with the link can open the program. | Funciona por 7 dias, até {date}. Ele é criptografado neste dispositivo, e quem tiver o link pode abrir o treino. |
| `relay.share.unavailable_file` | Couldn't create an encrypted link right now, and this program is too large for a setup link. Share it as a program file; the other person opens Import and chooses the file. | Não foi possível criar um link criptografado agora, e este treino é grande demais para um link de configuração. Compartilhe como arquivo de treino; a outra pessoa abre Importar e escolhe o arquivo. |
| `relay.retry` | Try again | Tentar de novo |
| `relay.open.incomplete.sub` | Part of the link is missing, which happens when it's copied by hand. Nothing was saved. | Falta uma parte do link, o que acontece quando ele é copiado à mão. Nada foi salvo. |
| `relay.open.incomplete.hint` | Ask for the link again, or scan the code. | Peça o link de novo ou leia o código. |
| `relay.open.unavailable.hint` | Check your connection and try again. The link works until it expires. | Confira sua conexão e tente de novo. O link funciona até expirar. |
| `program.share_setup_copy` | Copy link | Copiar link |
| `program.share_setup_share` | Share link | Compartilhar link |
| `program.share_setup_file` | Share as file | Compartilhar como arquivo |
| `settings.storage.last_backup_never` | No backup exported yet. | Nenhum backup exportado. |
| `settings.storage.backup_now` | Back up now | Fazer backup agora |
| `summary.backup.dismiss` | Not now | Agora não |
| `settings.language` | Language | Idioma |
| `settings.appearance` | Appearance | Aparência |
| `settings.appearance.system` | System | Sistema |
| `dialog.import.title` | Import backup | Importar backup |
| `dialog.import.replace_all` | Replace all | Substituir tudo |
| `dialog.import.cancel` | Cancel | Cancelar |
| `dialog.done` | Done | Concluir |
| `program.editor.keep_editing` | Keep editing | Continuar editando |
