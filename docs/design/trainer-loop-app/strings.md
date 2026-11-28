# Trainer loop · proposed strings (EN and PT)

Generated from `strings.mjs` by `strings-table.mjs`; edit the source, not this file. Keys are working names: the slice that ships a string gives it its final i18n key. The owner approved the strings on 2026-11-26 with edits. **Status** says which rows revision 2 edited to the owner's wording and which it added; only **new, needs approval** rows are still open. `{name}` is the trainer's display name (first name in titles and buttons), `{program}` the program's name, `{date}` a localized date.

## Slice 2 · sharing a program through the relay

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `relay.share.who_row` | **new, needs approval** | Add your name and a message | Adicionar seu nome e um recado |
| `relay.share.who_row_sub` | **new, needs approval** | Optional · shown when they open the program | Opcional · aparece quando a pessoa abrir o treino |
| `relay.share.who_lede` | approved | Add who it's from. Everything here is optional. | Diga de quem é. Tudo aqui é opcional. |
| `relay.share.name_label` | approved | Your name | Seu nome |
| `relay.share.registration_label` | approved | Registration (optional) | Registro profissional (opcional) |
| `relay.share.registration_placeholder` | approved | For example, CREF 012345-G/SP | Por exemplo, CREF 012345-G/SP |
| `relay.share.message_label` | approved | Message (optional) | Recado (opcional) |
| `relay.share.attribution_note` | approved | Shown when they open the program. Taurifer doesn't check names or registrations. | Aparece quando a pessoa abrir o treino. O Taurifer não confere nomes nem registros. |
| `relay.share.create` | approved | Create link | Criar link |
| `relay.share.preparing` | approved | Encrypting the program and creating the link… | Criptografando o treino e criando o link… |
| `relay.share.scope` | approved | Program, settings, starting loads and app language · no workout history | Treino, ajustes, cargas iniciais e idioma do app · sem histórico de sessões |
| `relay.share.qr_hint` | approved, edited to your wording | They can scan this code with their device's camera. | A pessoa pode ler este código com a câmera do dispositivo. |
| `relay.share.qr_aria` | approved | QR code for the program link | QR code do link do treino |
| `relay.share.expiry` | approved, edited to your wording | Works for 7 days, until {date}. It's encrypted on this device, and anyone with the link can open the program. | Funciona por 7 dias, até {date}. Ele é criptografado neste dispositivo, e quem tiver o link pode abrir o treino. |
| `relay.share.unavailable_fits` | approved | Couldn't create an encrypted link right now. This setup link carries the whole program instead. It isn't encrypted, and it doesn't carry your name, message or starting loads. | Não foi possível criar um link criptografado agora. Este link de configuração leva o treino inteiro. Ele não é criptografado e não leva seu nome, recado nem cargas iniciais. |
| `relay.share.unavailable_file` | approved | Couldn't create an encrypted link right now, and this program is too large for a setup link. Share it as a program file; the other person opens Import and chooses the file. | Não foi possível criar um link criptografado agora, e este treino é grande demais para um link de configuração. Compartilhe como arquivo de treino; a outra pessoa abre Importar e escolhe o arquivo. |
| `relay.retry` | approved | Try again | Tentar de novo |

## Slice 2 · opening a relay link (the first-run gate, and the same errors for an existing client)

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `relay.gate.from` | approved | From {name} | De {name} |
| `relay.gate.body` | approved, edited to your wording | This link carries a program, its settings and the starting loads {name} set. No history comes with it. Nothing changes on this device until you start the program. | Este link leva um treino, os ajustes e as cargas iniciais definidas por {name}. Nenhum histórico vem junto. Nada muda neste dispositivo até você começar o treino. |
| `relay.gate.body_anon` | approved, edited to your wording | This link carries a program, its settings and starting loads. No history comes with it. Nothing changes on this device until you start the program. | Este link leva um treino, os ajustes e as cargas iniciais. Nenhum histórico vem junto. Nada muda neste dispositivo até você começar o treino. |
| `relay.message_from` | approved | Message from {name} | Recado de {name} |
| `relay.gate.opening` | approved | Opening the program… | Abrindo o treino… |
| `relay.gate.opening_note` | approved | This needs a connection once. After that, the program works offline. | Isso precisa de internet uma vez. Depois, o treino funciona sem conexão. |
| `relay.open.unavailable.title` | approved | Can't open this program right now. | Não foi possível abrir este treino agora. |
| `relay.open.unavailable.sub` | approved | Taurifer couldn't reach the service that holds it. Nothing was saved. | O Taurifer não conseguiu acessar o serviço que guarda o treino. Nada foi salvo. |
| `relay.open.unavailable.hint` | approved | Check your connection and try again. The link works until it expires. | Confira sua conexão e tente de novo. O link funciona até expirar. |
| `relay.open.expired.title` | approved | This program link has expired. | Este link de treino expirou. |
| `relay.open.expired.sub` | approved | Program links work for 7 days. Nothing was saved. | Links de treino funcionam por 7 dias. Nada foi salvo. |
| `relay.open.expired.hint` | approved | Ask the person who sent it for a new link. | Peça um link novo a quem enviou. |
| `relay.open.newer.title` | approved | This program needs a newer Taurifer. | Este treino precisa de um Taurifer mais novo. |
| `relay.open.newer.sub` | approved | It was sent from a newer version of the app. Nothing was saved. | Ele foi enviado de uma versão mais nova do app. Nada foi salvo. |
| `relay.open.newer.hint` | approved | Reload Taurifer to update it, then open the link again. It works until it expires. | Recarregue o Taurifer para atualizar e abra o link de novo. Ele funciona até expirar. |
| `relay.open.reload` | approved | Reload Taurifer | Recarregar o Taurifer |
| `relay.open.incomplete.title` | approved | This program link is incomplete. | Este link de treino está incompleto. |
| `relay.open.incomplete.sub` | approved | Part of the link is missing, which happens when it's copied by hand. Nothing was saved. | Falta uma parte do link, o que acontece quando ele é copiado à mão. Nada foi salvo. |
| `relay.open.incomplete.hint` | approved | Ask for the link again, or scan the code. | Peça o link de novo ou leia o código. |

## Slice 3 · program update

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `relay.update.title` | approved | Program update | Atualização do treino |
| `relay.update.title_new` | approved | New program | Treino novo |
| `relay.update.sub` | approved | From {name} · {program} · sent {date} | De {name} · {program} · enviada em {date} |
| `relay.update.count.one` | approved | 1 change to your program | 1 mudança no seu treino |
| `relay.update.count.other` | approved | {n} changes to your program | {n} mudanças no seu treino |
| `relay.update.tag.swapped` | approved | Swapped | Trocado |
| `relay.update.tag.changed` | approved | Changed | Alterado |
| `relay.update.tag.added` | approved | Added | Incluído |
| `relay.update.tag.removed` | approved | Removed | Removido |
| `relay.update.see_all` | approved | See the whole program | Ver o treino inteiro |
| `relay.update.history` | approved 2026-11-28 | Your history and past programs stay. | Seu histórico e os treinos anteriores continuam. |
| `relay.update.history_draft` | **shipped, needs approval** | Your workout in progress stays as it is, and your history stays. | Sua sessão em andamento continua como está, e seu histórico continua. |
| `relay.update.week.same` | approved 2026-11-28 | You stay in week {n} of {total}. The update starts with your next session. | Você continua na semana {n} de {total}. A atualização vale a partir da próxima sessão. |
| `relay.update.week.length` | approved 2026-11-28 | You stay in week {n}. Your block is now {total} weeks. | Você continua na semana {n}. Seu bloco agora tem {total} semanas. |
| `relay.update.week.deload` | approved 2026-11-28 | Deload is now in week {weeks}. | O deload agora é na semana {weeks}. |
| `relay.update.week.deload_many` | **shipped, needs approval** | Deload is now in weeks {weeks}. | O deload agora é nas semanas {weeks}. |
| `relay.update.week.no_deload` | approved 2026-11-28 | There is no deload week left in this block. | Não há mais semana de deload neste bloco. |
| `relay.update.week.restart` | approved 2026-11-28 | This update has {total} weeks and you are in week {n}, so it starts a new block at week 1. | Esta atualização tem {total} semanas e você está na semana {n}, então ela começa um bloco novo na semana 1. |
| `relay.update.week.new` | approved 2026-11-28 | This program starts a new block at week 1. | Este treino começa um bloco novo na semana 1. |
| `relay.update.use` | approved | Use the update | Usar a atualização |
| `relay.update.keep` | approved | Keep my current program | Manter meu treino atual |

## Slice 4 · sending your sessions

| Key | Status | EN | PT |
| --- | --- | --- | --- |
| `relay.send.card_label` | approved | For {name} | Para {name} |
| `relay.send.card_body.one` | approved, edited to your wording | 1 session since your last send | 1 sessão desde o último envio |
| `relay.send.card_body.other` | approved, edited to your wording | {n} sessions since your last send | {n} sessões desde o último envio |
| `relay.send.card_body_first.one` | **new, needs approval** | 1 session since you started this program | 1 sessão desde que você começou este treino |
| `relay.send.card_body_first.other` | **new, needs approval** | {n} sessions since you started this program | {n} sessões desde que você começou este treino |
| `relay.send.card_action` | approved | Send to {name} | Enviar para {name} |
| `relay.send.card_dismiss` | approved | Not now | Agora não |
| `relay.send.row_title` | **new, needs approval** | Send your sessions to {name} | Enviar suas sessões para {name} |
| `relay.send.row_none` | **new, needs approval** | No new sessions since your last send | Nenhuma sessão nova desde o último envio |
| `relay.send.sub` | approved | {program} · since {date} | {program} · desde {date} |
| `relay.send.sub_first` | approved | {program} · since you started it | {program} · desde o início |
| `relay.send.goes` | approved | What goes | O que vai |
| `relay.send.stays` | approved, edited to your wording | What stays on this device | O que fica neste dispositivo |
| `relay.send.go_sessions` | approved | {n} sessions since {date}: exercises, loads, reps, effort and notes | {n} sessões desde {date}: exercícios, cargas, repetições, esforço e notas |
| `relay.send.go_program` | approved | Your current program | Seu treino atual |
| `relay.send.stay_history` | approved | Everything from before this program | Tudo de antes deste treino |
| `relay.send.stay_sent` | approved | Sessions you already sent | Sessões que você já enviou |
| `relay.send.stay_personal` | approved | Body weight, your setup answers and app settings | Peso corporal, suas respostas da configuração e ajustes do app |
| `relay.send.disclosure` | approved | An encrypted copy is kept for up to 7 days. Anyone with the link can open it. | Uma cópia criptografada fica guardada por até 7 dias. Quem tiver o link pode abrir. |
| `relay.send.send` | approved | Send | Enviar |
| `relay.send.ready_title` | approved | Ready for {name} | Pronto para {name} |
| `relay.send.ready_body` | approved | Send the link, or let {name} scan the code. It works for 7 days, until {date}. | Envie o link ou deixe {name} ler o código. Ele funciona por 7 dias, até {date}. |
| `relay.send.status` | approved | Link for {name} created {when} | Link para {name} criado {when} |
| `relay.send.too_many` | approved | That's {n} sessions, and one send carries at most 120. | São {n} sessões, e cada envio leva no máximo 120. |
| `relay.send.too_many_action` | approved | Send the first 120 | Enviar as primeiras 120 |
| `relay.send.too_many_rest` | approved | The other {m} go in your next send. | As outras {m} vão no próximo envio. |
| `relay.send.too_many_rest.one` | approved 2026-11-28 | The other 1 goes in your next send. | A outra vai no próximo envio. |
| `relay.send.unavailable` | approved 2026-11-28 | Couldn't create the link. Your trainer received nothing. | Não foi possível criar o link. Seu personal não recebeu nada. |
| `relay.send.go_sessions.one` | approved 2026-11-28 | 1 session since {date}: exercises, loads, reps, effort and notes | 1 sessão desde {date}: exercícios, cargas, repetições, esforço e notas |
| `relay.send.again` | approved 2026-11-28 | Create the link again | Criar o link de novo |
| `relay.send.unavailable_hint` | approved | Check your connection and try again. | Confira sua conexão e tente de novo. |
| `relay.send.nothing` | approved | No new sessions since you last sent, on {date}. | Nenhuma sessão nova desde o último envio, em {date}. |
| `relay.send.nothing_hint` | approved | Finish a session of this program, then send again. | Termine uma sessão deste treino e envie de novo. |

## Existing strings reused unchanged

| Key | EN | PT |
| --- | --- | --- |
| `program.share_setup_title` | Share program setup | Compartilhar configuração do treino |
| `program.share_setup_copy` | Copy link | Copiar link |
| `program.share_setup_share` | Share link | Compartilhar link |
| `program.share_setup_file` | Share as file | Compartilhar como arquivo |
| `setup.shared.title` | Start this program | Começar este treino |
| `setup.shared.view` | See the program | Ver o treino |
| `setup.shared.create` | Create a program from scratch | Criar um treino do zero |
| `landing.shared.eyebrow` | Program received | Treino recebido |
| `dialog.close` | Close | Fechar |
