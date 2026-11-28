// Proposed copy for the trainer site (Plan 086 slices 5 and 6), EN and PT, for owner approval.
// Keys are working names; the slice that ships a string gives it its final key.
// Vocabulary follows CONTEXT.md: the trainer is the professional and Taurifer is their tool (never a coach,
// never supervising); the PT generic word for the trainer is "personal" and the client is "aluno/aluna";
// copy says device, never phone; "atualização" belongs to the program update and the training update is
// named by its sessions. Nothing here says a link was seen, opened or delivered: the site cannot know.

export const NEW = {
  // Shell
  "studio.name": ["Taurifer Studio", "Taurifer Studio"],
  "studio.nav.clients": ["Clients", "Alunos"],
  "studio.nav.programs": ["Programs", "Treinos"],
  "studio.nav.backup": ["Backup", "Backup"],
  "studio.rail.local": ["No account. Everything here is stored on this device.", "Sem conta. Tudo aqui fica guardado neste dispositivo."],
  "studio.back.clients": ["‹ Clients", "‹ Alunos"],
  "studio.back.client": ["‹ {name}", "‹ {name}"],

  // Slice 5 · first run
  "studio.first.title": ["Your clients and their programs, on your own device.", "Seus alunos e os treinos deles, no seu próprio dispositivo."],
  "studio.first.what": ["Write a program, hand it to a client by QR code or link, and read the sessions they choose to send you.", "Monte um treino, entregue por QR code ou link e leia as sessões que cada aluno ou aluna decidir enviar."],
  "studio.first.where_title": ["Where it is stored", "Onde fica guardado"],
  "studio.first.where": ["There is no account and nothing syncs. Your client list, your programs and the sessions you receive are stored in this browser, on this device. Another device starts empty.", "Não há conta e nada sincroniza. Sua lista de alunos, seus treinos e as sessões que você recebe ficam neste navegador, neste dispositivo. Outro dispositivo começa vazio."],
  "studio.first.loss": ["Clearing this browser's data erases them. Export a backup regularly; you can import it here or on another device.", "Apagar os dados deste navegador apaga tudo isso. Exporte um backup com frequência; você pode importá-lo aqui ou em outro dispositivo."],
  "studio.first.you_title": ["Your name on programs", "Seu nome nos treinos"],
  "studio.first.you_note": ["Clients see this on every program you hand over. Taurifer doesn't check names or registrations. You can change it later in Backup.", "Aparece em todo treino que você entregar. O Taurifer não confere nomes nem registros. Dá para mudar depois em Backup."],
  "studio.first.start": ["Start", "Começar"],
  "studio.first.import": ["I have a backup to import", "Tenho um backup para importar"],

  // Slice 5 · client list
  "studio.clients.count.one": ["1 client · stored on this device", "1 aluno · guardado neste dispositivo"],
  "studio.clients.count.other": ["{n} clients · stored on this device", "{n} alunos · guardados neste dispositivo"],
  "studio.clients.search": ["Search clients", "Buscar alunos"],
  "studio.clients.search_count.other": ["{n} of {m} clients", "{n} de {m} alunos"],
  "studio.clients.add": ["Add client", "Adicionar aluno"],
  "studio.clients.pick": ["Choose a client to see their program and sessions.", "Escolha um aluno ou uma aluna para ver o treino e as sessões."],
  "studio.clients.empty.title": ["No clients yet", "Nenhum aluno ainda"],
  "studio.clients.empty.body": ["Add a client to hand over their first program.", "Adicione um aluno ou uma aluna para entregar o primeiro treino."],
  "studio.status.received.one": ["1 session received {when}", "1 sessão recebida {when}"],
  "studio.status.received.other": ["{n} sessions received {when}", "{n} sessões recebidas {when}"],
  "studio.status.new": ["New", "Novas"],
  "studio.status.handoff_link": ["Program link created {when} · works until {date}", "Link do treino criado {when} · funciona até {date}"],
  "studio.status.update_link": ["Update link created {when} · works until {date}", "Link da atualização criado {when} · funciona até {date}"],
  "studio.status.link_expired": ["Program link expired {date} · no sessions received", "O link do treino expirou em {date} · nenhuma sessão recebida"],
  "studio.status.no_link": ["No program handed over yet", "Nenhum treino entregue ainda"],
  "studio.backup.prompt_never": ["No backup yet. Clearing this browser's data erases your client list.", "Nenhum backup ainda. Apagar os dados deste navegador apaga sua lista de alunos."],

  // Slice 5 · add client, choose or build a program
  "studio.add.name": ["Client's name", "Nome do aluno ou da aluna"],
  "studio.add.name_note": ["Stays on this device. It isn't sent with the program.", "Fica neste dispositivo. Não vai junto com o treino."],
  "studio.add.program_label": ["Program", "Treino"],
  "studio.add.build": ["Build a new program", "Montar um treino novo"],
  "studio.add.copy_note": ["The client gets their own copy. Changing it later doesn't change your program.", "Cada aluno recebe uma cópia. Mudar essa cópia depois não muda o seu treino."],
  "studio.add.next": ["Continue", "Continuar"],
  "studio.program.meta": ["{d} days per week · {w} weeks", "{d} dias por semana · {w} semanas"],
  "studio.editor.for": ["For {name}", "Para {name}"],

  // Slice 5 · starting loads
  "studio.loads.title": ["Starting loads", "Cargas iniciais"],
  "studio.loads.lede": ["Set the load for the first session of each exercise. Leave one empty and {name} finds it in the first session.", "Defina a carga da primeira sessão de cada exercício. Se deixar em branco, {name} encontra a carga na primeira sessão."],
  "studio.loads.kg_aria": ["Starting load for {exercise}, in kg", "Carga inicial de {exercise}, em kg"],
  "studio.loads.set_count": ["{n} of {m} set", "{n} de {m} definidas"],
  "studio.message_to": ["Message to {name} (optional)", "Recado para {name} (opcional)"],

  // Slice 5 · handoff
  "studio.handoff.title": ["Hand over to {name}", "Entregar para {name}"],
  "studio.handoff.qr_hint": ["{name} can scan this code with a device's camera. The program opens in the browser.", "{name} pode ler este código com a câmera do dispositivo. O treino abre no navegador."],
  "studio.handoff.scope": ["Carries the program, its settings, the starting loads, your message and your name. Nothing about your other clients.", "Leva o treino, os ajustes, as cargas iniciais, seu recado e seu nome. Nada sobre seus outros alunos."],
  "studio.handoff.unavailable_fits": ["Couldn't create an encrypted link right now. This setup link carries the whole program instead. It isn't encrypted, and it doesn't carry your name, message or starting loads.", "Não foi possível criar um link criptografado agora. Este link de configuração leva o treino inteiro. Ele não é criptografado e não leva seu nome, recado nem cargas iniciais."],
  "studio.handoff.unavailable_saved": ["{name} and the program are saved on this device. You can create the encrypted link later.", "{name} e o treino estão salvos neste dispositivo. Você pode criar o link criptografado depois."],

  // Slice 5 · a client with a program handed over, before any sessions arrive
  "studio.client.show_link": ["Show the link again", "Mostrar o link de novo"],
  "studio.client.new_link": ["Create a new link", "Criar um link novo"],
  "studio.client.waiting": ["Sessions appear here after {name} taps Send in the app and gives you the link or the code.", "As sessões aparecem aqui depois que {name} tocar em Enviar no app e passar o link ou o código para você."],
  "studio.client.cant_tell": ["Taurifer Studio can't tell whether a link was opened.", "O Taurifer Studio não sabe se um link foi aberto."],
  "studio.client.program_row": ["Program", "Treino"],
  "studio.client.loads_row.other": ["Starting loads set for {n} of {m} exercises", "Cargas iniciais definidas em {n} de {m} exercícios"],
  "studio.client.remove": ["Remove client", "Remover aluno"],

  // Slice 5 · your programs
  "studio.programs.title": ["Your programs", "Seus treinos"],
  "studio.programs.lede": ["Programs you reuse. Each client gets a copy, so changing one here doesn't change what a client already has.", "Treinos que você reaproveita. Cada aluno recebe uma cópia; mudar um treino aqui não muda o que já foi entregue."],
  "studio.programs.new": ["New program", "Novo treino"],
  "studio.programs.used.none": ["Not handed over yet", "Ainda não entregue"],
  "studio.programs.used.one": ["Handed to 1 client", "Entregue a 1 aluno"],
  "studio.programs.used.other": ["Handed to {n} clients", "Entregue a {n} alunos"],
  "studio.programs.pick": ["Choose a program to open it in the editor.", "Escolha um treino para abrir no editor."],
  "studio.programs.empty.title": ["No programs yet", "Nenhum treino ainda"],
  "studio.programs.empty.body": ["Build a program once and hand it to any client.", "Monte um treino uma vez e entregue a qualquer aluno."],

  // Slice 5 · backup
  "studio.backup.warning_title": ["This list exists only on this device", "Esta lista só existe neste dispositivo"],
  "studio.backup.warning": ["Clearing this browser's data, or moving to another browser or device, erases your clients, programs and received sessions. Taurifer has no copy and can't recover them.", "Apagar os dados deste navegador, ou trocar de navegador ou de dispositivo, apaga seus alunos, treinos e sessões recebidas. O Taurifer não tem cópia e não consegue recuperar."],
  "studio.backup.last": ["Last backup {when} · {n} clients, {p} programs", "Último backup {when} · {n} alunos, {p} treinos"],
  "studio.backup.export": ["Export backup", "Exportar backup"],
  "studio.backup.export_sub": ["One file with your clients, programs, received sessions and your name. It isn't encrypted, so keep it somewhere only you can open.", "Um arquivo com seus alunos, treinos, sessões recebidas e seu nome. Ele não é criptografado; guarde onde só você consiga abrir."],
  "studio.backup.import": ["Import backup", "Importar backup"],
  "studio.backup.import_sub": ["Bring a backup file to this device. It replaces what is here.", "Traga um arquivo de backup para este dispositivo. Ele substitui o que está aqui."],
  "studio.backup.device": ["Anyone who can unlock this device can read your clients' sessions and notes. Keep it locked.", "Quem conseguir desbloquear este dispositivo consegue ler as sessões e as notas dos seus alunos. Mantenha o bloqueio ativo."],
  "studio.backup.import_body": ["This backup, exported {date}, has {n} clients and {p} programs.\nThis device has {m} clients and {q} programs.\n\nImporting replaces everything on this device with the backup. You can't undo it.", "Este backup, exportado em {date}, tem {n} alunos e {p} treinos.\nEste dispositivo tem {m} alunos e {q} treinos.\n\nImportar substitui tudo neste dispositivo pelo backup. Você não pode desfazer."],
  "studio.backup.export_first": ["Export this device first", "Exportar este dispositivo antes"],
  "studio.backup.site_title": ["This site", "Este site"],

  // Slice 6 · opening a client's sessions link
  "studio.open.opening": ["Opening the sessions…", "Abrindo as sessões…"],
  "studio.open.opening_note": ["Downloading and decrypting on this device. This needs a connection.", "Baixando e descriptografando neste dispositivo. Isso precisa de internet."],
  "studio.open.matched.title": ["Sessions from {name}", "Sessões de {name}"],
  "studio.open.summary.other": ["{n} sessions of {program}, {from} to {to}.", "{n} sessões de {program}, de {from} a {to}."],
  "studio.open.matched.body": ["The link carries no name. This device matched it to {name} by the program you handed over.", "O link não leva nome. Este dispositivo ligou as sessões a {name} pelo treino que você entregou."],
  "studio.open.save_note": ["Saving keeps the sessions on this device. The link works until {date}, so you can also open it on another device.", "Salvar guarda as sessões neste dispositivo. O link funciona até {date}, então você também pode abrir em outro dispositivo."],
  "studio.open.save": ["Save to {name}", "Salvar em {name}"],
  "studio.open.other": ["Choose another client", "Escolher outro aluno"],
  "studio.open.discard": ["Don't save", "Não salvar"],
  "studio.open.unknown.title": ["Whose sessions are these?", "De quem são estas sessões?"],
  "studio.open.unknown.body": ["The link carries no name, and this device hasn't handed that program to anyone.", "O link não leva nome, e este dispositivo não entregou esse treino a ninguém."],
  "studio.open.unknown.hint": ["This happens on a device that doesn't have your client list. If the list is on another device, import a backup first.", "Isso acontece em um dispositivo que não tem sua lista de alunos. Se a lista está em outro dispositivo, importe um backup antes."],
  "studio.open.unknown.choose": ["Save to", "Salvar em"],
  "studio.open.unknown.new": ["A new client", "Um novo aluno"],
  "studio.open.expired.title": ["This sessions link has expired.", "Este link de sessões expirou."],
  "studio.open.expired.sub": ["Links work for 7 days. Nothing was saved.", "Links funcionam por 7 dias. Nada foi salvo."],
  "studio.open.expired.hint": ["Ask your client to send their sessions again.", "Peça para enviar as sessões de novo."],
  "studio.open.newer.title": ["These sessions need a newer Taurifer Studio.", "Estas sessões precisam de um Taurifer Studio mais novo."],
  "studio.open.newer.sub": ["They were sent from a newer version of the app. Nothing was saved.", "Elas foram enviadas de uma versão mais nova do app. Nada foi salvo."],
  "studio.open.newer.hint": ["Reload this page to update it, then open the link again. It works until it expires.", "Recarregue esta página para atualizar e abra o link de novo. Ele funciona até expirar."],
  "studio.open.reload": ["Reload Taurifer Studio", "Recarregar o Taurifer Studio"],
  "studio.open.incomplete.title": ["This sessions link is incomplete.", "Este link de sessões está incompleto."],
  "studio.open.unavailable.title": ["Can't open these sessions right now.", "Não foi possível abrir estas sessões agora."],
  "studio.open.unavailable.sub": ["Taurifer Studio couldn't reach the service that holds them. Nothing was saved.", "O Taurifer Studio não conseguiu acessar o serviço que guarda as sessões. Nada foi salvo."],
  "studio.open.to_clients": ["Go to your clients", "Ir para seus alunos"],

  // Slice 6 · client review
  "studio.review.range": ["{n} sessions · {from} to {to}", "{n} sessões · de {from} a {to}"],
  "studio.review.attendance": ["Attendance by week", "Frequência por semana"],
  "studio.review.att_total": ["{n} of {m} planned sessions", "{n} de {m} sessões previstas"],
  "studio.review.week_short": ["W{n}", "S{n}"],
  "studio.review.att_done": ["Logged", "Registrada"],
  "studio.review.att_missed": ["Not logged", "Sem registro"],
  "studio.review.notes": ["Notes from {name}", "Notas de {name}"],
  "studio.review.note_meta": ["{day} · {date}", "{day} · {date}"],
  "studio.review.session_note": ["Whole session", "Sessão inteira"],
  "studio.review.loads": ["Loads since the first week (kg)", "Cargas desde a primeira semana (kg)"],
  "studio.review.col_exercise": ["Exercise", "Exercício"],
  "studio.review.w1": ["Week 1", "Semana 1"],
  "studio.review.now": ["Now", "Agora"],
  "studio.review.loads_note": ["Heaviest working set of the week. ↑ went up, = unchanged.", "Série de trabalho mais pesada da semana. ↑ subiu, = igual."],
  "studio.review.has_note": ["1 note", "1 nota"],
  "studio.review.effort": ["Effort", "Esforço"],
  "studio.review.effort_sub": ["Reps left, as {name} logged them on {n} working sets", "Repetições sobrando, como {name} registrou em {n} séries de trabalho"],
  "studio.review.effort_0": ["0 or 1 left", "0 ou 1 sobrando"],
  "studio.review.effort_2": ["2 or 3 left", "2 ou 3 sobrando"],
  "studio.review.effort_4": ["4 or more left", "4 ou mais sobrando"],
  "studio.review.sets": ["{n} sets", "{n} séries"],
  "studio.review.all.other": ["All {n} sessions", "Todas as {n} sessões"],
  "studio.review.adjust": ["Adjust program", "Ajustar treino"],

  // Slice 6 · all sessions
  "studio.sessions.title": ["Sessions", "Sessões"],
  "studio.sessions.row_sub": ["{e} exercises · {s} sets", "{e} exercícios · {s} séries"],
  "studio.sessions.left": ["{n} left", "{n} sobrando"],

  // Slice 6 · adjust and send the update
  "studio.adjust.note_label": ["{name}'s note · {date}", "Nota de {name} · {date}"],
  "studio.update.title": ["Update for {name}", "Atualização para {name}"],
  "studio.update.count.one": ["1 change", "1 mudança"],
  "studio.update.count.other": ["{n} changes", "{n} mudanças"],
  "studio.update.choice_note": ["{name} sees what changed and chooses whether to use it. History on {name}'s device stays either way.", "{name} vê o que mudou e decide se usa a atualização. O histórico no dispositivo de {name} continua de qualquer forma."],
  "studio.update.create": ["Create update link", "Criar link da atualização"],
  "studio.update.qr_hint": ["{name} can scan this code, or you can send the link. It opens in the app as a program update.", "{name} pode ler este código, ou você pode enviar o link. Ele abre no app como atualização do treino."],
  "studio.update.next_sessions": ["Taurifer Studio can't tell whether a link was opened. The next sessions {name} sends show which program was used.", "O Taurifer Studio não sabe se um link foi aberto. As próximas sessões que {name} enviar mostram qual treino foi usado."],
  "studio.update.unavailable_saved": ["Your changes and message are saved on this device.", "Suas mudanças e o recado estão salvos neste dispositivo."],
  "studio.update.sent_changes.one": ["1 change in this update", "1 mudança nesta atualização"],
};

/** Strings the owner approved in the app-side candidates (#841, docs/design/trainer-loop-app/strings.mjs) that the
 *  site reuses word for word. Read from that file at capture time, so the two never drift. */
export const APPROVED = [
  "relay.update.tag.swapped", "relay.send.unavailable", "relay.send.unavailable_hint",
];

/** Current i18n keys the mocks reuse unchanged (values are read from i18n-*.json at capture time). */
export const EXISTING = [
  "relay.share.name_label", "relay.share.registration_label", "relay.share.registration_placeholder",
  "relay.share.create", "relay.share.preparing", "relay.share.expiry", "relay.share.unavailable_file", "relay.retry",
  "relay.open.incomplete.sub", "relay.open.incomplete.hint", "relay.open.unavailable.hint",
  "program.share_setup_copy", "program.share_setup_share", "program.share_setup_file",
  "settings.storage.last_backup_never", "settings.storage.backup_now",
  "settings.language", "settings.appearance", "settings.appearance.system",
  "dialog.import.title", "dialog.import.replace_all", "dialog.import.cancel", "dialog.done",
  "program.editor.keep_editing",
];

/** Mock data only. Never copy. Exercise names come from the catalogue (exercises.js) at capture time. */
export const DEMO = {
  trainer: ["Rafael Lima", "Rafael Lima"],
  registration: ["CREF 012345-G/SP", "CREF 012345-G/SP"],
  client: ["Marina Souza", "Marina Souza"],
  language: ["English", "Português"],
  program: ["Full body", "Corpo inteiro"],
  p2: ["Upper/Lower", "Superior/Inferior"],
  p3: ["Glute focus", "Foco em glúteos"],
  day1: ["Day 1", "Dia 1"], day2: ["Day 2", "Dia 2"], day3: ["Day 3", "Dia 3"],
  message: ["Start light in week 1. Tell me how the hack squat feels after the second session.", "Começa leve na semana 1. Me conta como ficou o agachamento hack depois da segunda sessão."],
  updMessage: ["We swap the machine press until your shoulder settles. Tell me how the dumbbells feel.", "Trocamos o desenvolvimento na máquina até o ombro melhorar. Me conta como fica com halteres."],
  note1: ["Shoulder pinched on the last reps.", "Senti o ombro beliscar nas últimas repetições."],
  note2: ["Short on time, skipped the last two exercises.", "Sem tempo, pulei os dois últimos exercícios."],
  expires: ["December 5", "5 de dezembro"],
  expiresShort: ["Dec 5", "5 de dez."],
  today: ["today", "hoje"],
  yesterday: ["yesterday", "ontem"],
  from: ["November 2", "2 de novembro"],
  to: ["November 24", "24 de novembro"],
  noteDate: ["November 19", "19 de novembro"],
  note2Date: ["November 21", "21 de novembro"],
  backupDate: ["November 12", "12 de novembro"],
  c2: ["Carlos Menezes", "Carlos Menezes"], c2when: ["on Nov 26", "em 26 de nov."], c2until: ["Dec 3", "3 de dez."],
  c3: ["Júlia Andrade", "Júlia Andrade"], c3when: ["on Nov 13", "em 13 de nov."],
  c4: ["Paulo Ferreira", "Paulo Ferreira"], c4date: ["Nov 20", "20 de nov."],
  c5: ["Renata Lopes", "Renata Lopes"], c5when: ["on Nov 23", "em 23 de nov."],
  c6: ["Thiago Nunes", "Thiago Nunes"],
  query: ["an", "an"],
  s1: ["Mon, Nov 24 · Day 1", "seg., 24 de nov. · Dia 1"],
  s2: ["Fri, Nov 21 · Day 3", "sex., 21 de nov. · Dia 3"],
  s3: ["Wed, Nov 19 · Day 2", "qua., 19 de nov. · Dia 2"],
  s4: ["Mon, Nov 17 · Day 1", "seg., 17 de nov. · Dia 1"],
  s5: ["Wed, Nov 12 · Day 2", "qua., 12 de nov. · Dia 2"],
  s6: ["Mon, Nov 10 · Day 1", "seg., 10 de nov. · Dia 1"],
};
