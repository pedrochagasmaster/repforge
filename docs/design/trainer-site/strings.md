# Trainer site · proposed strings (EN and PT)

Generated from `strings.mjs` by `strings-table.mjs`; edit the source, not this file. Keys are working names: the slice that ships a string gives it its final key. **Every row in the slice tables is new and needs approval.** `{name}` is a person's name (the client's first name in titles and buttons), `{program}` a program's name, `{date}`, `{from}` and `{to}` localized dates, `{when}` a relative day ("today", "yesterday", "on Nov 23").

Portuguese uses "personal" for the trainer and "aluno/aluna" for the client; the plural and the tab are "Alunos", and the singular is written "aluno ou aluna" where no name is known (open decision 6 in the README). No string says a link was seen, opened or delivered.

## Shell · navigation on a phone and a laptop

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.name` | **new, needs approval** | Taurifer Studio | Taurifer Studio |
| `studio.nav.clients` | **new, needs approval** | Clients | Alunos |
| `studio.nav.programs` | **new, needs approval** | Programs | Treinos |
| `studio.nav.backup` | **new, needs approval** | Backup | Backup |
| `studio.rail.local` | **new, needs approval** | No account. Everything here is stored on this device. | Sem conta. Tudo aqui fica guardado neste dispositivo. |
| `studio.back.clients` | **new, needs approval** | ‹ Clients | ‹ Alunos |
| `studio.back.client` | **new, needs approval** | ‹ {name} | ‹ {name} |

## Slice 5 · first run

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.first.title` | **new, needs approval** | Your clients and their programs, on your own device. | Seus alunos e os treinos deles, no seu próprio dispositivo. |
| `studio.first.what` | **new, needs approval** | Write a program, hand it to a client by QR code or link, and read the sessions they choose to send you. | Monte um treino, entregue por QR code ou link e leia as sessões que cada aluno ou aluna decidir enviar. |
| `studio.first.where_title` | **new, needs approval** | Where it is stored | Onde fica guardado |
| `studio.first.where` | **new, needs approval** | There is no account and nothing syncs. Your client list, your programs and the sessions you receive are stored in this browser, on this device. Another device starts empty. | Não há conta e nada sincroniza. Sua lista de alunos, seus treinos e as sessões que você recebe ficam neste navegador, neste dispositivo. Outro dispositivo começa vazio. |
| `studio.first.loss` | **new, needs approval** | Clearing this browser's data erases them. Export a backup regularly; you can import it here or on another device. | Apagar os dados deste navegador apaga tudo isso. Exporte um backup com frequência; você pode importá-lo aqui ou em outro dispositivo. |
| `studio.first.you_title` | **new, needs approval** | Your name on programs | Seu nome nos treinos |
| `studio.first.you_note` | **new, needs approval** | Clients see this on every program you hand over. Taurifer doesn't check names or registrations. You can change it later in Programs. | Aparece em todo treino que você entregar. O Taurifer não confere nomes nem registros. Dá para mudar depois em Treinos. |
| `studio.first.ios_title` | **new, needs approval** | On iPhone and iPad | No iPhone e no iPad |
| `studio.first.ios` | **new, needs approval** | Add this site to the Home Screen. Safari can delete a site's data after seven days without a visit; a site on the Home Screen keeps it. | Adicione este site à Tela de Início. O Safari pode apagar os dados de um site depois de sete dias sem visita; um site na Tela de Início mantém os dados. |
| `studio.first.ios_how` | **new, needs approval** | Tap Share, then Add to Home Screen. | Toque em Compartilhar e depois em Adicionar à Tela de Início. |
| `studio.first.ios_links` | **new, needs approval** | A link you tap in a chat opens in Safari, not in the Home Screen site. Copy it and use Open a link there, or scan your client's code from inside the site. | Um link tocado numa conversa abre no Safari, não no site da Tela de Início. Copie o link e use Abrir um link por lá, ou leia o código do aluno ou da aluna de dentro do site. |
| `studio.first.start` | **new, needs approval** | Start | Começar |
| `studio.first.import` | **new, needs approval** | I have a backup to import | Tenho um backup para importar |

## Slice 5 · client list

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.clients.count.one` | **new, needs approval** | 1 client · stored on this device | 1 aluno · guardado neste dispositivo |
| `studio.clients.count.other` | **new, needs approval** | {n} clients · stored on this device | {n} alunos · guardados neste dispositivo |
| `studio.clients.search` | **new, needs approval** | Search clients | Buscar alunos |
| `studio.clients.search_count.other` | **new, needs approval** | {n} of {m} clients | {n} de {m} alunos |
| `studio.clients.add` | **new, needs approval** | Add client | Adicionar aluno |
| `studio.clients.pick` | **new, needs approval** | Choose a client to see their program and sessions. | Escolha um aluno ou uma aluna para ver o treino e as sessões. |
| `studio.clients.empty.title` | **new, needs approval** | No clients yet | Nenhum aluno ainda |
| `studio.clients.empty.body` | **new, needs approval** | Add a client to hand over their first program. | Adicione um aluno ou uma aluna para entregar o primeiro treino. |
| `studio.status.received.one` | **new, needs approval** | 1 session received {when} | 1 sessão recebida {when} |
| `studio.status.received.other` | **new, needs approval** | {n} sessions received {when} | {n} sessões recebidas {when} |
| `studio.status.new` | **new, needs approval** | New | Novas |
| `studio.status.handoff_link` | **new, needs approval** | Program link created {when} · works until {date} | Link do treino criado {when} · funciona até {date} |
| `studio.status.update_link` | **new, needs approval** | Update link created {when} · works until {date} | Link da atualização criado {when} · funciona até {date} |
| `studio.status.link_expired` | **new, needs approval** | Program link expired {date} · no sessions received | O link do treino expirou em {date} · nenhuma sessão recebida |
| `studio.status.no_link` | **new, needs approval** | No program handed over yet | Nenhum treino entregue ainda |
| `studio.backup.prompt_never` | **new, needs approval** | No backup yet. Clearing this browser's data erases your client list. | Nenhum backup ainda. Apagar os dados deste navegador apaga sua lista de alunos. |
| `studio.backup.prompt_old` | **new, needs approval** | Last backup {when}. You have added clients or sessions since. | Último backup {when}. Você adicionou alunos ou sessões desde então. |
| `studio.clients.last_backup` | **new, needs approval** | Last backup {when} | Último backup {when} |
| `studio.clients.unassigned` | **new, needs approval** | Unassigned sessions | Sessões não atribuídas |
| `studio.lost.title` | **new, needs approval** | Your client list isn't in this browser any more. | Sua lista de alunos não está mais neste navegador. |
| `studio.lost.body` | **new, needs approval** | This browser had clients before and now has none. Browsers can clear a site's data, and Safari does after seven days without a visit. Taurifer has no copy. | Este navegador já teve alunos e agora não tem nenhum. Navegadores podem apagar os dados de um site, e o Safari faz isso depois de sete dias sem visita. O Taurifer não tem cópia. |
| `studio.lost.hint` | **new, needs approval** | If you exported a backup, import it to get the list back. | Se você exportou um backup, importe para recuperar a lista. |
| `studio.lost.empty` | **new, needs approval** | Start with an empty list | Começar com a lista vazia |
| `studio.stale.title` | **new, needs approval** | This tab is out of date. | Esta aba está desatualizada. |
| `studio.stale.body` | **new, needs approval** | Your client list changed in another tab, or a backup was imported. Nothing can be saved from this tab. | Sua lista de alunos mudou em outra aba, ou um backup foi importado. Nada pode ser salvo a partir desta aba. |
| `studio.stale.reload` | **new, needs approval** | Reload | Recarregar |
| `studio.safari.line` | **new, needs approval** | In Safari, this site's data can be deleted after seven days without a visit. Add Taurifer Studio to the Home Screen to keep it. | No Safari, os dados deste site podem ser apagados depois de sete dias sem visita. Adicione o Taurifer Studio à Tela de Início para manter. |
| `studio.safari.how` | **new, needs approval** | How to add it | Como adicionar |
| `studio.backup.prompt_added` | **new, needs approval** | {name} is saved on this device only. Back up now, so the list survives if this browser's data is cleared. | {name} está só neste dispositivo. Faça um backup agora, para a lista sobreviver se os dados deste navegador forem apagados. |
| `studio.clients.none` | **new, needs approval** | No client matches "{q}". | Nenhum aluno corresponde a "{q}". |
| `studio.clients.clear_search` | **new, needs approval** | Clear search | Limpar busca |

## Slice 5 · add client, choose or build a program

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.add.name` | **new, needs approval** | Client's name | Nome do aluno ou da aluna |
| `studio.add.name_note` | **new, needs approval** | Stays on this device. It isn't sent with the program. | Fica neste dispositivo. Não vai junto com o treino. |
| `studio.add.program_label` | **new, needs approval** | Program | Treino |
| `studio.add.build` | **new, needs approval** | Build a new program | Montar um treino novo |
| `studio.add.copy_note` | **new, needs approval** | The client gets their own copy. Changing it later doesn't change your program. | Cada aluno recebe uma cópia. Mudar essa cópia depois não muda o seu treino. |
| `studio.add.next` | **new, needs approval** | Continue | Continuar |
| `studio.program.meta` | **new, needs approval** | {d} days per week · {w} weeks | {d} dias por semana · {w} semanas |
| `studio.editor.for` | **new, needs approval** | For {name} | Para {name} |

## Slice 5 · starting loads and the message

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.loads.title` | **new, needs approval** | Starting loads | Cargas iniciais |
| `studio.loads.lede` | **new, needs approval** | Set the load for the first session of each exercise. Leave one empty and {name} finds it in the first session. | Defina a carga da primeira sessão de cada exercício. Se deixar em branco, {name} encontra a carga na primeira sessão. |
| `studio.loads.kg_aria` | **new, needs approval** | Starting load for {exercise}, in kg | Carga inicial de {exercise}, em kg |
| `studio.loads.set_count` | **new, needs approval** | {n} of {m} set | {n} de {m} definidas |
| `studio.message_to` | **new, needs approval** | Message to {name} (optional) | Recado para {name} (opcional) |

## Slice 5 · handoff

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.handoff.title` | **new, needs approval** | Hand over to {name} | Entregar para {name} |
| `studio.handoff.qr_hint` | **new, needs approval** | {name} can scan this code with a device's camera. The program opens in the browser. | {name} pode ler este código com a câmera do dispositivo. O treino abre no navegador. |
| `studio.handoff.scope` | **new, needs approval** | Carries the program, its settings, the starting loads, your message and your name. Nothing about your other clients. | Leva o treino, os ajustes, as cargas iniciais, seu recado e seu nome. Nada sobre seus outros alunos. |
| `studio.handoff.unavailable_fits` | **new, needs approval** | Couldn't create an encrypted link right now. This setup link carries the whole program instead. It isn't encrypted, and it doesn't carry your name, message or starting loads. | Não foi possível criar um link criptografado agora. Este link de configuração leva o treino inteiro. Ele não é criptografado e não leva seu nome, recado nem cargas iniciais. |
| `studio.handoff.unavailable_saved` | **new, needs approval** | {name} and the program are saved on this device. You can create the encrypted link later. | {name} e o treino estão salvos neste dispositivo. Você pode criar o link criptografado depois. |

## Slice 5 · a client with a program handed over

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.client.show_link` | **new, needs approval** | Show the link again | Mostrar o link de novo |
| `studio.client.new_link` | **new, needs approval** | Create a new link | Criar um link novo |
| `studio.client.waiting` | **new, needs approval** | Sessions appear here after {name} taps Send in the app and gives you the link or the code. | As sessões aparecem aqui depois que {name} tocar em Enviar no app e passar o link ou o código para você. |
| `studio.client.cant_tell` | **new, needs approval** | Taurifer Studio can't tell whether a link was opened. | O Taurifer Studio não sabe se um link foi aberto. |
| `studio.client.program_row` | **new, needs approval** | Program | Treino |
| `studio.client.loads_row.other` | **new, needs approval** | Starting loads set for {n} of {m} exercises | Cargas iniciais definidas em {n} de {m} exercícios |
| `studio.client.replace_row` | **new, needs approval** | Replace the program | Substituir o treino |
| `studio.replace.title` | **new, needs approval** | Replace {name}'s program? | Substituir o treino de {name}? |
| `studio.replace.body` | **new, needs approval** | {name}'s copy of {program} has 1 change you made only for {name}:<br>{change}<br><br>Replacing it with {other} discards that change. The sessions you received stay. | A cópia de {program} de {name} tem 1 mudança que você fez só para {name}:<br>{change}<br><br>Substituir por {other} descarta essa mudança. As sessões recebidas continuam. |
| `studio.replace.confirm` | **new, needs approval** | Replace and discard the change | Substituir e descartar a mudança |
| `studio.client.rename` | **new, needs approval** | Rename | Renomear |
| `studio.client.rename_title` | **new, needs approval** | Rename client | Renomear aluno |
| `studio.client.save` | **new, needs approval** | Save | Salvar |
| `studio.remove.title` | **new, needs approval** | Remove {name}? | Remover {name}? |
| `studio.remove.body` | **new, needs approval** | This deletes from this device {name}'s copy of {program}, the record of the links you created and the {n} sessions you received.<br><br>Links you already sent keep working until they expire. You can't undo this. | Isso apaga deste dispositivo a cópia de {program} de {name}, o registro dos links que você criou e as {n} sessões recebidas.<br><br>Os links já enviados continuam funcionando até expirar. Você não pode desfazer. |
| `studio.remove.confirm` | **new, needs approval** | Remove and delete the sessions | Remover e apagar as sessões |
| `studio.client.remove` | **new, needs approval** | Remove client | Remover aluno |

## Slice 5 · your programs

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.programs.title` | **new, needs approval** | Your programs | Seus treinos |
| `studio.programs.lede` | **new, needs approval** | Programs you reuse. Each client gets a copy, so changing one here doesn't change what a client already has. | Treinos que você reaproveita. Cada aluno recebe uma cópia; mudar um treino aqui não muda o que já foi entregue. |
| `studio.programs.new` | **new, needs approval** | New program | Novo treino |
| `studio.programs.used.none` | **new, needs approval** | Not handed over yet | Ainda não entregue |
| `studio.programs.used.one` | **new, needs approval** | Handed to 1 client | Entregue a 1 aluno |
| `studio.programs.used.other` | **new, needs approval** | Handed to {n} clients | Entregue a {n} alunos |
| `studio.programs.pick` | **new, needs approval** | Choose a program to open it in the editor. | Escolha um treino para abrir no editor. |
| `studio.programs.empty.title` | **new, needs approval** | No programs yet | Nenhum treino ainda |
| `studio.programs.empty.body` | **new, needs approval** | Build a program once and hand it to any client. | Monte um treino uma vez e entregue a qualquer aluno. |

## Slice 5 · backup

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.backup.warning_title` | **new, needs approval** | This list exists only on this device | Esta lista só existe neste dispositivo |
| `studio.backup.warning` | **new, needs approval** | Clearing this browser's data, or moving to another browser or device, erases your clients, programs and received sessions. Taurifer has no copy and can't recover them. | Apagar os dados deste navegador, ou trocar de navegador ou de dispositivo, apaga seus alunos, treinos e sessões recebidas. O Taurifer não tem cópia e não consegue recuperar. |
| `studio.backup.last` | **new, needs approval** | Last backup {when} · {n} clients, {p} programs | Último backup {when} · {n} alunos, {p} treinos |
| `studio.backup.export` | **new, needs approval** | Export backup | Exportar backup |
| `studio.backup.export_sub` | **new, needs approval** | One file with your clients, programs, received sessions and your name. It isn't encrypted, so keep it somewhere only you can open. | Um arquivo com seus alunos, treinos, sessões recebidas e seu nome. Ele não é criptografado; guarde onde só você consiga abrir. |
| `studio.backup.import` | **new, needs approval** | Import backup | Importar backup |
| `studio.backup.import_sub` | **new, needs approval** | Bring a backup file to this device. It replaces what is here. | Traga um arquivo de backup para este dispositivo. Ele substitui o que está aqui. |
| `studio.backup.device` | **new, needs approval** | Anyone who can unlock this device can read your clients' sessions and notes. Keep it locked. | Quem conseguir desbloquear este dispositivo consegue ler as sessões e as notas dos seus alunos. Mantenha o bloqueio ativo. |
| `studio.backup.import_body` | **new, needs approval** | This backup, exported {date}, has {n} clients and {p} programs.<br>This device has {m} clients and {q} programs.<br><br>Importing replaces everything on this device with the backup. You can't undo it. | Este backup, exportado em {date}, tem {n} alunos e {p} treinos.<br>Este dispositivo tem {m} alunos e {q} treinos.<br><br>Importar substitui tudo neste dispositivo pelo backup. Você não pode desfazer. |
| `studio.backup.export_first` | **new, needs approval** | Export this device first | Exportar este dispositivo antes |
| `studio.backup.site_title` | **new, needs approval** | This site | Este site |

## Slice 6 · opening a client's sessions link

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.link.title` | **new, needs approval** | Open a link | Abrir um link |
| `studio.link.lede` | **new, needs approval** | Open the sessions a client sent you: scan the code on their device, or paste the link they sent. | Abra as sessões que um aluno ou uma aluna enviou: leia o código no dispositivo da pessoa ou cole o link recebido. |
| `studio.link.scan` | **new, needs approval** | Scan a code | Ler um código |
| `studio.link.paste_label` | **new, needs approval** | Or paste the link | Ou cole o link |
| `studio.link.open` | **new, needs approval** | Open | Abrir |
| `studio.link.scan_hint` | **new, needs approval** | Point the camera at the code on your client's device. | Aponte a câmera para o código no dispositivo do aluno ou da aluna. |
| `studio.link.scan_local` | **new, needs approval** | The camera is used only to read the code. No picture is saved or sent. | A câmera é usada só para ler o código. Nenhuma imagem é salva ou enviada. |
| `studio.link.camera_refused` | **new, needs approval** | Taurifer Studio can't use the camera. | O Taurifer Studio não pode usar a câmera. |
| `studio.link.camera_refused_hint` | **new, needs approval** | Allow the camera for this site in the browser's settings, or paste the link instead. | Permita a câmera para este site nos ajustes do navegador, ou cole o link. |
| `studio.link.not_taurifer` | **new, needs approval** | That code isn't a Taurifer link. Nothing was opened. | Esse código não é um link do Taurifer. Nada foi aberto. |
| `studio.link.scan_again` | **new, needs approval** | Scan again | Ler de novo |
| `studio.link.paste_invalid` | **new, needs approval** | That isn't a Taurifer link. Copy the whole link, from https:// to the end, and paste it again. | Isso não é um link do Taurifer. Copie o link inteiro, de https:// até o fim, e cole de novo. |
| `studio.browser.title` | **new, needs approval** | This link opened in the browser. | Este link abriu no navegador. |
| `studio.browser.body` | **new, needs approval** | This browser has no client list, so nothing was saved here. | Este navegador não tem lista de alunos, então nada foi salvo aqui. |
| `studio.browser.hint` | **new, needs approval** | If you use Taurifer Studio from the Home Screen, copy the link, open Taurifer Studio there and choose Open a link on Clients. | Se você usa o Taurifer Studio pela Tela de Início, copie o link, abra o Taurifer Studio por lá e escolha Abrir um link em Alunos. |
| `studio.browser.continue` | **new, needs approval** | Continue in this browser | Continuar neste navegador |
| `studio.open.already.body` | **new, needs approval** | These {n} sessions are already saved to {name}. Nothing was added twice. | Estas {n} sessões já estão salvas em {name}. Nada foi adicionado em dobro. |
| `studio.open.opening` | **new, needs approval** | Opening the sessions… | Abrindo as sessões… |
| `studio.open.opening_note` | **new, needs approval** | Downloading and decrypting on this device. This needs a connection. | Baixando e descriptografando neste dispositivo. Isso precisa de internet. |
| `studio.open.matched.title` | **new, needs approval** | Sessions from {name} | Sessões de {name} |
| `studio.open.summary.other` | **new, needs approval** | {n} sessions of {program}, {from} to {to}. | {n} sessões de {program}, de {from} a {to}. |
| `studio.open.matched.body` | **new, needs approval** | Saved to {name} on this device. The link carries no name; it was matched by the program you handed over. | Salvas em {name} neste dispositivo. O link não leva nome; a ligação foi feita pelo treino que você entregou. |
| `studio.open.save_note` | **new, needs approval** | The link works until {date}, so you can also open it on another device. | O link funciona até {date}, então você também pode abrir em outro dispositivo. |
| `studio.open.review` | **new, needs approval** | Review the sessions | Ver as sessões |
| `studio.open.move` | **new, needs approval** | Not {name}? Move to another client | Não é {name}? Mover para outro aluno |
| `studio.open.save` | **new, needs approval** | Save to {name} | Salvar em {name} |
| `studio.open.later` | **new, needs approval** | Decide later | Decidir depois |
| `studio.open.unknown.held` | **new, needs approval** | Until you choose, these sessions stay on this device as unassigned. After you choose, later sessions from this client match automatically. | Até você escolher, estas sessões ficam neste dispositivo como não atribuídas. Depois da escolha, as próximas sessões deste aluno ou aluna são ligadas automaticamente. |
| `studio.open.full.title` | **new, needs approval** | Couldn't save these sessions. | Não foi possível salvar estas sessões. |
| `studio.open.full.sub` | **new, needs approval** | This browser has no storage left for Taurifer Studio. Nothing was partly saved. | Este navegador não tem mais espaço para o Taurifer Studio. Nada foi salvo pela metade. |
| `studio.open.full.hint` | **new, needs approval** | The link works until {date}. Free some space on this device, then try again. | O link funciona até {date}. Libere espaço neste dispositivo e tente de novo. |
| `studio.open.unknown.title` | **new, needs approval** | Whose sessions are these? | De quem são estas sessões? |
| `studio.open.unknown.body` | **new, needs approval** | The link carries no name, and this device hasn't handed that program to anyone. That usually means it was shared from the app. | O link não leva nome, e este dispositivo não entregou esse treino a ninguém. Isso costuma acontecer quando o treino foi compartilhado pelo app. |
| `studio.open.unknown.hint` | **new, needs approval** | This happens on a device that doesn't have your client list. If the list is on another device, import a backup first. | Isso acontece em um dispositivo que não tem sua lista de alunos. Se a lista está em outro dispositivo, importe um backup antes. |
| `studio.open.unknown.choose` | **new, needs approval** | Save to | Salvar em |
| `studio.open.unknown.new` | **new, needs approval** | A new client | Um novo aluno |
| `studio.open.expired.title` | **new, needs approval** | This sessions link has expired. | Este link de sessões expirou. |
| `studio.open.expired.sub` | **new, needs approval** | Links work for 7 days. Nothing was saved. | Links funcionam por 7 dias. Nada foi salvo. |
| `studio.open.expired.hint` | **new, needs approval** | Ask your client to create the link again in the app. | Peça para criar o link de novo no app. |
| `studio.open.newer.title` | **new, needs approval** | These sessions need a newer Taurifer Studio. | Estas sessões precisam de um Taurifer Studio mais novo. |
| `studio.open.newer.sub` | **new, needs approval** | They were sent from a newer version of the app. Nothing was saved. | Elas foram enviadas de uma versão mais nova do app. Nada foi salvo. |
| `studio.open.newer.hint` | **new, needs approval** | Reload this page to update it, then open the link again. It works until it expires. | Recarregue esta página para atualizar e abra o link de novo. Ele funciona até expirar. |
| `studio.open.reload` | **new, needs approval** | Reload Taurifer Studio | Recarregar o Taurifer Studio |
| `studio.open.incomplete.title` | **new, needs approval** | This sessions link is incomplete. | Este link de sessões está incompleto. |
| `studio.open.unavailable.title` | **new, needs approval** | Can't open these sessions right now. | Não foi possível abrir estas sessões agora. |
| `studio.open.unavailable.sub` | **new, needs approval** | Taurifer Studio couldn't reach the service that holds them. Nothing was saved. | O Taurifer Studio não conseguiu acessar o serviço que guarda as sessões. Nada foi salvo. |
| `studio.open.to_clients` | **new, needs approval** | Go to your clients | Ir para seus alunos |

## Slice 6 · client review

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.review.range` | **new, needs approval** | {n} sessions · {from} to {to} | {n} sessões · de {from} a {to} |
| `studio.review.attendance` | **new, needs approval** | Attendance by week | Frequência por semana |
| `studio.review.att_total` | **new, needs approval** | {n} of {m} planned sessions | {n} de {m} sessões previstas |
| `studio.review.week_short` | **new, needs approval** | W{n} | S{n} |
| `studio.review.att_done` | **new, needs approval** | Logged | Registrada |
| `studio.review.att_missed` | **new, needs approval** | Not logged | Sem registro |
| `studio.review.notes` | **new, needs approval** | Notes from {name} | Notas de {name} |
| `studio.review.note_meta` | **new, needs approval** | {day} · {date} | {day} · {date} |
| `studio.review.session_note` | **new, needs approval** | Whole session | Sessão inteira |
| `studio.review.loads` | **new, needs approval** | Loads since the first week (kg) | Cargas desde a primeira semana (kg) |
| `studio.review.col_exercise` | **new, needs approval** | Exercise | Exercício |
| `studio.review.w1` | **new, needs approval** | Week 1 | Semana 1 |
| `studio.review.now` | **new, needs approval** | Now | Agora |
| `studio.review.loads_note` | **new, needs approval** | Heaviest working set of the week. ↑ went up, = unchanged. | Série de trabalho mais pesada da semana. ↑ subiu, = igual. |
| `studio.review.has_note` | **new, needs approval** | 1 note | 1 nota |
| `studio.review.effort` | **new, needs approval** | Effort | Esforço |
| `studio.review.effort_sub` | **new, needs approval** | Reps left, as {name} logged them on {n} working sets | Repetições sobrando, como {name} registrou em {n} séries de trabalho |
| `studio.review.effort_0` | **new, needs approval** | 0 or 1 left | 0 ou 1 sobrando |
| `studio.review.effort_2` | **new, needs approval** | 2 or 3 left | 2 ou 3 sobrando |
| `studio.review.effort_4` | **new, needs approval** | 4 or more left | 4 ou mais sobrando |
| `studio.review.sets` | **new, needs approval** | {n} sets | {n} séries |
| `studio.review.all.other` | **new, needs approval** | All {n} sessions | Todas as {n} sessões |
| `studio.review.adjust` | **new, needs approval** | Adjust program | Ajustar treino |

## Slice 6 · all sessions

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.sessions.title` | **new, needs approval** | Sessions | Sessões |
| `studio.sessions.row_sub` | **new, needs approval** | {e} exercises · {s} sets | {e} exercícios · {s} séries |
| `studio.sessions.left` | **new, needs approval** | {n} left | {n} sobrando |

## Slice 6 · adjust and send the update

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `studio.adjust.note_label` | **new, needs approval** | {name}'s note · {date} | Nota de {name} · {date} |
| `studio.update.title` | **new, needs approval** | Update for {name} | Atualização para {name} |
| `studio.update.count.one` | **new, needs approval** | 1 change | 1 mudança |
| `studio.update.count.other` | **new, needs approval** | {n} changes | {n} mudanças |
| `studio.update.choice_note` | **new, needs approval** | {name} sees what changed and chooses whether to use it. History on {name}'s device stays either way. | {name} vê o que mudou e decide se usa a atualização. O histórico no dispositivo de {name} continua de qualquer forma. |
| `studio.update.create` | **new, needs approval** | Create update link | Criar link da atualização |
| `studio.update.qr_hint` | **new, needs approval** | {name} can scan this code, or you can send the link. It opens in the app as a program update. | {name} pode ler este código, ou você pode enviar o link. Ele abre no app como atualização do treino. |
| `studio.update.next_sessions` | **new, needs approval** | Taurifer Studio can't tell whether a link was opened. The next sessions {name} sends show which program was used. | O Taurifer Studio não sabe se um link foi aberto. As próximas sessões que {name} enviar mostram qual treino foi usado. |
| `studio.update.unavailable_saved` | **new, needs approval** | Your changes and message are saved on this device. | Suas mudanças e o recado estão salvos neste dispositivo. |
| `studio.update.sent_changes.one` | **new, needs approval** | 1 change in this update | 1 mudança nesta atualização |

## Approved in the app-side candidates (#841), reused word for word

Not yet in the i18n files; read from `../trainer-loop-app/strings.mjs`.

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
