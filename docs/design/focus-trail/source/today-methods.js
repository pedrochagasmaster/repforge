/* Hoje, the summary and their sheets, as methods of the prototype's component. They read the same plan, sets and predictions
   as the workout. today.js has the week, the days and the sentences they share. */
class HojeMetodos {
  /* ---- Hoje and the summary ---- */
  /* the exercises of a day of the program */
  doDia(i) { const E = this.fichas(); return DIAS[i]?.L ? DIAS[i].L.map((id) => id === 'supino' ? { ...E[id], n: 4 } : E[id]) : this._dia.L; }
  /* a recovery week: one set less, and two more reps left in each */
  recupera(e) { return { ...e, n: Math.max(1, e.n - 1), folga: (e.folga || 1) + 2, kg: e.ultima && e.passo ? e.ultima.kg : e.kg, recupera: true }; }
  duracao(L) { return Hoje.perto(Math.round(L.reduce((t, e) => t + this.dura(e, e.n), 0) / 60)); }
  /* From Hoje into the workout: the same figure comes closer. Back from it: nothing stops, the clock goes on. */
  entraFoco(m = {}) {
    const s = this.est(), L = this.lista(), novo = !s.comecou; this.toque(12); this.som(); const e = L[novo ? Math.max(0, this.seguinte(L, { ...s, ex: -1 })) : s.ex]; this._heroi = null; this._espera = Date.now() + 500;
    if (novo && this.temLente(e) && !this.quieto()) this._lente = { ex: e.id, kg: e.kg, fase: 'longe', h: 0, t0: 1e7, entra: 260, sai: null };   /* one move: the camera leaves the person and arrives at the load */
    this.passa({ hoje: false, olha: null, comecou: s.comecou || Date.now(), folha: null, ...(novo ? { ex: L.indexOf(e) } : {}), ...m });
  }
  paraHoje() { this.toque(8); this._rumo = -1; this.passa({ hoje: true, folha: null, olha: null }); }
  outroDia(i) { this.toque(12); const { aviso: _, ...antes } = this.est(); this.passa({ ...this.zera(), dia: i, hoje: true, salvo: false, comecou: null, parou: null, recadoFim: null, volta: { txt: 'Voltar para ' + DIAS[antes.dia ?? SEMANA.dia].nome.toLowerCase(), antes: { ...antes, dia: antes.dia ?? SEMANA.dia, comecou: antes.comecou ?? null, salvo: !!antes.salvo, folha: null } } }); }
  embreve(t) { this.avisa(t + ' ainda não foi redesenhado.'); }
  hojeVals(s, L, v) {
    const n = this.num.bind(this), dia = s.dia ?? SEMANA.dia, corre = !!s.comecou && !s.salvo, feito = !!s.salvo, H = { ...v }, W = this.semana(L), T = (x) => (s.feitos[x.id] || []).length, total = L.reduce((t, x) => t + x.n, 0), fez = L.reduce((t, x) => t + T(x), 0), primeira = L.every((x) => !x.hist.length), sem = (primeira ? 0 : W.feitos.length) + (feito ? 1 : 0), leve = s.leve, sN = leve ? W.leve : primeira ? 1 : W.n;
    const atual = feito || s.vazio ? null : corre ? L[s.exReal ?? s.ex] : L[0], onde = atual ? L.indexOf(atual) : -1, P = this.plano(), pulados = P.filter((p) => p.fora).map((p) => ({ ...this.ficha(p.id), n: p.n, fora: true })), todos = P.map((p) => L.find((x) => x.id === p.id) || pulados.find((x) => x.id === p.id)), abre = (x) => { this.toque(6); this.abre('figura', { olha: x.id }); };
    const M = new Map(L.map((x) => [x.id, Hoje.muda(this, x)])), diz = (x) => { const m = M.get(x.id); return m.novo ? primeira ? '' : 'primeira vez' : m.txt; }, sobe = L.filter((x) => M.get(x.id).d > 0), desce = L.filter((x) => M.get(x.id).d < 0), novos = L.filter((x) => M.get(x.id).novo), curto = (x) => this.curto(x), baixo = (x) => this.curto(x).toLowerCase();
    const linha = (x) => {
      const k = T(x), pronto = k >= x.n && !x.fora, aqui = corre && x === atual, d = x.fora ? '' : diz(x);
      return { foto: this._id + 'h-' + x.id, e: x, nome: x.nome, carga: x.fora || corre && (k || aqui) ? '' : Hoje.carga(this, x), pips: corre && !x.fora && (k || aqui) ? Array.from({ length: x.n }, (_, i) => ({ classe: 'pip ' + (i < k ? 'sim' : 'nao') })) : [], classe: 'linhaDia toca' + (x.fora ? ' some' : pronto ? ' pronta' : '') + (aqui ? ' aqui' : ''),
        sub: x.fora ? 'pulado hoje' : pronto ? 'feito' : aqui ? 'agora' : Hoje.series(x.n) + (d && !corre ? ', ' : ''), muda: x.fora || corre ? '' : d, abrir: x.fora ? () => this.vaiPara(x.id) : () => abre(x) };
    };
    let voz = '', base = '', principalTxt = 'Começar', principal = () => this.entraFoco(), botaoClasse = 'cheio', segundaTxt = '', segunda = () => {}, reps = '', repsUn = '', titulo = DIAS[dia].nome, sub = L.length + (L.length === 1 ? ' exercício, ' : ' exercícios, ') + 'cerca de ' + this.duracao(L) + ' minutos', rows = todos.filter((x) => x && x !== atual).map(linha);
    if (s.vazio) { titulo = 'Nenhum treino ainda'; sub = ''; rows = []; voz = 'Comece escolhendo um treino.'; base = 'A partir dele eu planejo cada sessão e cada carga.'; principalTxt = 'Configurar um treino'; principal = () => this.embreve('Configurar um treino'); }
    else if (feito) {
      const R = L.filter(T), N = R.map((x) => Hoje.comparado(this, x, s.feitos[x.id])).filter((q) => q.k === 'recorde').length, prox = DIAS[(dia + 1) % DIAS.length], q = this.doDia((dia + 1) % DIAS.length).length;
      titulo = 'Treino feito'; sub = Hoje.series(fez) + ', ' + this.soma1(R, s) + (N ? N === 1 ? ', 1 recorde' : ', ' + N + ' recordes' : ''); rows = this.resultado(R, s).map((r) => ({ ...r, foto: this._id + 'h-' + r.e.id }));
      voz = 'Nada mais para hoje.'; base = 'O próximo é ' + prox.nome.toLowerCase() + ', com ' + q + ' exercícios.'; principalTxt = 'Ver a sessão'; botaoClasse = 'contorno'; principal = () => this.embreve('Histórico'); segundaTxt = 'Fazer outro treino'; segunda = () => this.abre('semana');
    } else if (corre) {
      const x = atual, k = T(x), j = k >= x.n ? this.seguinte(L, s, x.id) : -1, y = j >= 0 ? L[j] : x, p = this.prever(y, s.feitos[y.id] || [], T(y)), faz = this.semCarga(y) ? this.tx(y, p.reps) : n(p.kg) + ' kg × ' + (y.tipo ? this.tx(y, p.reps) : p.reps), m = Math.max(1, Math.round((Date.now() - s.comecou) / 6e4));
      sub = fez + ' de ' + total + (total === 1 ? ' série, ' : ' séries, ') + m + (m === 1 ? ' minuto' : ' minutos'); principalTxt = 'Voltar ao treino';
      if (k >= x.n && j < 0) { voz = 'Falta só finalizar.'; base = fez === total ? 'Todas as séries estão feitas.' : ''; } else { voz = 'Série ' + (T(y) + 1) + ': ' + faz; base = y === x ? '' : y.nome; }
      if (s.resto != null && !s.pausa) { reps = this.rel(s.resto); repsUn = ' de descanso'; segundaTxt = 'Mais 30 segundos'; segunda = () => this.mexe(s.resto + 30); }
    } else {
      if (leve) { voz = 'Semana de recuperação.'; base = 'Menos séries, e mais reps sobrando em cada uma.'; }
      else if (primeira) { voz = 'Seu primeiro treino.'; base = 'Eu sugiro as cargas. O que você fizer acerta as próximas.'; }
      else {
        voz = sobe.length === 1 ? curto(sobe[0]) + (M.get(sobe[0].id).nua ? ' tem ' : ' ') + M.get(sobe[0].id).txt + ' hoje.' : sobe.length === 2 ? curto(sobe[0]) + ' e ' + baixo(sobe[1]) + ' sobem hoje.' : sobe.length ? sobe.length + ' exercícios sobem hoje.' : desce.length === 1 ? curto(desce[0]) + ' ' + M.get(desce[0].id).txt + ' hoje.' : 'Hoje você firma as mesmas cargas.';
        base = novos.length === 1 ? curto(novos[0]) + ' entra pela primeira vez.' : novos.length ? novos.length + ' exercícios entram pela primeira vez.' : sobe.length && sobe.length < L.length ? 'O resto repete a última vez.' : !sobe.length && !desce.length ? 'Falta pouco para a próxima subida.' : '';
      }
      if (s.volta) { segundaTxt = s.volta.txt; segunda = () => this.desfaz(); }
    }
    const jaDisse = !atual || corre || !diz(atual) || sobe.length === 1 && sobe[0] === atual;   /* the sheet says it: once is enough */
    const rec = corre || feito ? null : { semana: ['Semana passada: 3 de 4 treinos', 'semanaPassada'], enviar: ['2 treinos para enviar a Rafael', 'enviar'] }[s.recado], m0 = atual ? Hoje.muda(this, atual) : null, pA = atual ? this.prever(atual, s.feitos[atual.id] || [], Math.min(T(atual), atual.n - 1)) : null;
    Object.assign(this._quadro, { fig: s.olha != null && s.folha === 'figura' ? L[s.ex] : null, e: null, h: atual ? { e: atual, kg: pA.kg, base: atual.kg } : s.vazio || feito ? { descansa: true } : null, lista: [], fotos: [...rows.map((r) => ({ cid: r.foto, e: r.e })), ...this._quadro.fotos], resto: null });
    const seg = corre ? L.map((x) => ({ w: (T(x) / x.n * 100).toFixed(0) + '%' })) : Array.from({ length: W.treinos }, (_, i) => ({ w: i < sem ? '100%' : '0%' }));
    return { ...H, temHoje: true, temVoltar: false, temAnel: true, anel: (s.vazio || primeira ? 0 : 62) * 1.131, anelCor: s.vazio || primeira ? 'transparent' : 'var(--laranja)', temBarro: false, temLista: false, temTrilha: false, temPalco: false, mioloClasse: 'miolo rola dia' + (s.vazio ? ' vazio' : feito ? ' feito' : ''), papelClasse: 'papel comDoca' + (voz ? '' : ' so'), docaClasse: 'doca', passoId: ['hoje', dia, corre ? s.exReal ?? s.ex : '-', feito, corre && s.resto != null, !!s.volta, L.length, !!rec].join('.'),
      nome: Hoje.maiu(W.nomes[W.hoje - 1]) + ', 12 de março', nomeClasse: 'nome', lugar: s.vazio ? 'Hoje' : 'Semana ' + sN + ' de ' + W.total + (feito ? ', ' + sem + ' de ' + W.treinos + ' treinos' : ', treino ' + (sem + 1) + ' de ' + W.treinos), passos: s.vazio ? [] : seg, passosRot: corre ? fez + ' de ' + total + ' séries feitas' : sem + ' de ' + W.treinos + ' treinos da semana', temToqueNome: !s.vazio, retratoRot: 'Ver a semana', abrirRetrato: () => this.abre('semana'),
      titulo, trocaDia: () => this.abre('semana'), temTrocaDia: !corre && !feito && !s.vazio, temTitulo: corre || feito || !!s.vazio, diaSub: sub, temHeroi: !!this._quadro.h, heroiToca: () => atual ? abre(atual) : null, heroiRot: atual ? atual.nome : 'Figura sentada', temLegenda: !!atual, hNome: atual ? atual.nome : '', hCarga: atual ? corre ? '' : Hoje.carga(this, atual) + (this.semCarga(atual) || atual.tipo === 'longo' ? '' : ' × ' + (atual.tipo ? this.tx(atual, pA.reps) : pA.reps)) : '', hMuda: jaDisse ? '' : diz(atual), temHMuda: !jaDisse,
      temRows: rows.length > 0, rowsTit: feito ? 'Na próxima vez' : '', temRowsTit: feito, rows, temRecado: !!rec, recado: rec ? rec[0] : '', abreRecado: rec ? () => this.abre(rec[1]) : null,
      temVoz: !!voz, voz, base, temBase: !!base, temElo: false, elo: null, temReps: !!reps, reps, repsUn, temPips: !!reps, pips: [], pipsRot: '', temMotivos: false, temLenta: false, temTeclado: false, pergunta: false, temBotao: true, principalTxt, principal, botaoClasse, temSegunda: !!segundaTxt, segundaTxt, segunda, temSegunda2: false, temLinks: !!segundaTxt, tudo: false, temMais: true, maisClasse: 'toca menu', abrirMais: () => this.abre(corre ? 'mais' : 'hojeMais'),
      temDuplo: false, doca: this.doca(s, 0), nomeFig: v.nomeFig };
  }
  /* an exercise seen from Hoje: what it is, why this load, and what can be done about it before or during the workout */
  figuraHoje(F, s, L, e, p, k) {
    const linha = (nome, abrir, sub = '') => ({ nome, abrir, sub, classe: 'opcao', foto: '', pips: [], pega: '', pegaRot: '' }), corre = !!s.comecou && !s.salvo, pronto = k >= e.n, aqui = corre && s.ex === s.exReal;
    F.linhas = s.salvo ? [] : [...(corre ? [aqui ? linha('Voltar ao treino', () => this.entraFoco()) : linha(pronto ? 'Corrigir uma série' : 'Fazer este agora', () => this.agora(e.id))] : []), ...(p.lim != null && !pronto ? [linha('Por que essa carga', () => this.abre('porque'))] : []), ...(pronto ? [] : [linha('Trocar por outro', () => this.abre('trocar'))])];
    F.link2 = F.link; F.link = s.salvo || pronto ? null : ['Pular hoje', () => this.pula(e.id, 'pulado')]; if (!F.link) { F.link = F.link2; F.link2 = null; }
  }
  /* straight from the list into that exercise */
  agora(id) { const s = this.est(), L = this.lista(), i = L.findIndex((x) => x.id === id); this.toque(12); this.passa({ hoje: false, folha: null, olha: null, ex: i, kg: null, conf: null, ...this.chega(L[i], s), resto: null }); }
  /* what one exercise did today, as a headline: the number, its unit, and how far from before */
  marcaDe(c, f) {
    const x = c.x, n = this.num.bind(this), t = f.find((y) => y.kg === (x.ajuda ? Math.min : Math.max)(...f.map((z) => z.kg))), nua = this.semCarga(x), q = c.d, M = { selo: '', voz: '', sob: '', kg: t.kg, ganho: 0 };
    if (x.tipo === 'longo') { M.numero = n(f[0].km); M.un = 'km em ' + f[0].reps + ' minutos'; } else if (nua) { const m = Math.max(...f.map((y) => Math.floor(y.reps))); M.numero = this.med(x, m); M.un = this.un(x, m); } else { M.numero = n(t.kg); M.un = (x.ajuda ? 'kg de ajuda × ' : 'kg × ') + (x.tipo ? this.tx(x, t.reps) : Math.floor(t.reps)); }
    if (c.k === 'recorde') { M.selo = 'Recorde'; M.voz = x.tipo === 'longo' ? n(q) + ' km além do seu melhor.' : nua ? this.tx(x, q).replace(/ s$/, ' segundos') + ' além do seu melhor.' : x.ajuda ? n(q) + ' kg de ajuda a menos que no seu melhor.' : n(q) + ' kg acima do seu melhor.'; }
    else if (c.k === 'melhor') { M.selo = 'Melhorou'; if (c.un === 'kg') M.voz = n(q) + ' kg a mais que na última vez.'; else { M.numero = '+' + q; M.un = (q === 1 ? 'rep' : 'reps') + (nua ? '' : ' com ' + n(t.kg) + ' kg'); M.voz = q + (q === 1 ? ' rep' : ' reps') + ' a mais que na última vez.'; } }
    else if (c.k === 'novo') M.selo = 'Primeira vez';
    if (x.hist.length && !nua && !x.tipo) { const de = x.hist[0]; M.ganho = Math.round((x.ajuda ? de - t.kg : t.kg - de) * 100) / 100; if (M.ganho > 0 && M.ganho !== q) M.sob = x.ajuda ? 'menos ' + n(M.ganho) + ' kg de ajuda desde a semana 1' : 'mais ' + n(M.ganho) + ' kg desde a semana 1'; }
    return M;
  }
  /* ---- the summary ---- One thing first: the best of the day, with the person who did it. Then what the session changed in the next one. */
  fimVals(s, L, v) {
    const n = this.num.bind(this), W = this.semana(L), dia = s.dia ?? W.dia, R = L.filter((x) => (s.feitos[x.id] || []).length), S = (x) => s.feitos[x.id], C = R.map((x) => ({ x, ...Hoje.comparado(this, x, S(x)) })), total = R.reduce((t, x) => t + S(x).length, 0), sem = W.feitos.length + 1, curto = (x) => this.curto(x), baixo = (x) => this.curto(x).toLowerCase();
    const peso = (q) => q.d / Math.max(1, q.un === 'kg' ? S(q.x)[0].kg : q.un === 'km' ? S(q.x)[0].km : 12), melhor = (k) => C.filter((q) => q.k === k).sort((a, b) => peso(b) - peso(a))[0], rec = melhor('recorde'), mais = rec || melhor('melhor'), primeira = C.length && C.every((q) => q.k === 'novo'), pior = C.filter((q) => q.k === 'pior'), nRec = C.filter((q) => q.k === 'recorde').length, rows = this.resultado(R, s).map((r) => ({ ...r, foto: this._id + 'h-' + r.e.id })), sobem = R.filter((x) => !x.manual && this.proxima(x, S(x)).dif > 0).length;
    let selo = '', numero = String(primeira ? 1 : sem), un = primeira ? 'treino feito' : 'de ' + W.treinos + ' treinos nesta semana', voz, base, sob = '', h = { descansa: true }, hk = null;
    if (mais) {
      const M = this.marcaDe(mais, S(mais.x)); ({ numero, un, voz, sob } = M); selo = rec && nRec > 1 ? nRec + ' recordes' : M.selo; h = { e: mais.x, kg: M.kg, base: M.kg };
      base = sobem ? sobem === 1 ? '1 exercício sobe na próxima vez.' : sobem + ' exercícios sobem na próxima vez.' : 'As cargas da próxima vez já estão prontas.';
    } else if (primeira) { voz = 'Seu primeiro treino está feito.'; base = 'Na próxima vez eu já sei por onde começar.'; }
    else if (pior.length * 2 > C.length) { voz = 'Hoje pesou mais que o previsto.'; base = 'Já ajustei a próxima vez, para você voltar a subir.'; }
    else { voz = 'Você manteve suas cargas.'; base = sobem ? sobem === 1 ? '1 exercício sobe na próxima vez.' : sobem + ' exercícios sobem na próxima vez.' : 'Falta pouco para a próxima subida.'; }
    const resta = L.filter((x) => (s.feitos[x.id] || []).length < x.n).map(baixo), m = Math.max(1, Math.round(((s.parou || Date.now()) - (s.comecou || Date.now() - 52 * 6e4)) / 6e4)), prox = (dia + 1) % DIAS.length, D = this.doDia(prox), pill = { novidade: ['Aprendi algo sobre você hoje', 'novidade'], copia: ['Seu histórico fica só neste celular', 'copia'] }[s.recadoFim];
    if (resta.length) base = 'Ficou para outro dia: ' + Hoje.junta(resta) + '.';
    Object.assign(this._quadro, { fig: null, e: null, h, lista: [], fotos: [...rows.map((r) => ({ cid: r.foto, e: r.e })), { cid: this._id + 'prox', e: D[0] }, ...this._quadro.fotos] });
    return { temHoje: false, temFim: true, temLista: false, temBarro: false, temPalco: false, temTrilha: false, mioloClasse: 'miolo rola dia fim', papelClasse: 'papel', passoId: ['fim', R.length, total, !!pill, s.salvo].join('.'), nome: 'Sessão concluída', lugar: (s.ontem ? 'Ontem, ' : Hoje.maiu(W.nomes[W.hoje - 1]) + ', ') + '12 de março', passos: Array.from({ length: W.treinos }, (_, i) => ({ w: i < sem ? '100%' : '0%' })), passosRot: sem + ' de ' + W.treinos + ' treinos da semana', temToqueNome: false,
      temSelo: !!selo, selo, casas: this.casas(numero), numero, un, temHeroi: true, heroiRot: h.e ? h.e.nome : 'Figura sentada', heroiToca: () => h.e && rows.find((r) => r.e.id === h.e.id)?.abrir(), temLegenda: !!h.e, hNome: h.e ? h.e.nome : '', hCarga: '', hMuda: sob, temHMuda: !!sob,
      trio: [{ a: String(total), b: total === 1 ? 'série' : 'séries' }, ...[this.soma1(R, s)].map((t) => ({ a: t, b: 'no total' })), { a: String(m), b: m === 1 ? 'minuto' : 'minutos' }], rows, temRows: rows.length > 0, temRecado: !!pill, recado: pill ? pill[0] : '', abreRecado: pill ? () => this.abre(pill[1]) : null,
      proxFoto: this._id + 'prox', proxNome: DIAS[prox].nome, proxSub: 'próximo treino, ' + D.length + ' exercícios', abreProx: () => this.abre('dia', { verDia: prox }), verSessao: () => this.embreve('Histórico'),
      temVoz: true, voz, base, temBase: !!base, temElo: false, elo: null, temPips: false, temReps: false, temMotivos: false, temLenta: false, temTeclado: false, pergunta: false, temBotao: true, temDuplo: true, duploTxt: 'Compartilhar', duplo: () => this.abreCartao(), principalTxt: 'Concluir', botaoClasse: 'cheio', principal: () => { this.toque(12); this.passa({ salvo: true, hoje: true, folha: null, olha: null, volta: null, parou: s.parou || Date.now() }); },
      temSegunda: resta.length > 0, segundaTxt: resta.length ? 'Voltar ao treino' : '', segunda: () => this.voltaTreino(), temLinks: resta.length > 0, temSegunda2: false, tudo: false, voltar: () => this.voltaTreino(), voltarRot: 'Voltar ao treino', temVoltar: true };
  }
  /* nothing was closed yet: the workout is still there, where it stopped */
  voltaTreino() { const s = this.est(), L = this.lista(), i = this.seguinte(L, { ...s, ex: -1 }); this.toque(8); this._rumo = -1; this.passa(i >= 0 ? { modo: 'antes', ex: i, kg: null, conf: null, folha: null, volta: null } : { modo: 'fecho', ex: L.reduce((a, x, j) => (s.feitos[x.id] || []).length ? j : a, 0), resto: null, folha: null, volta: null }); }
  fala(t) { const a = this.lb ? Idioma.lb(t) : t; return this.ingles ? Idioma.en(a) : a; }
  abreCartao() { this.toque(8); this.setState({ cartao: {}, folha: null }); }
  /* what the session gives to the cards, and the drawings on them: the load of the record, or the person when there is no load */
  cartao(el) {
    if (el.firstChild) return; const s = this.est(), L = this.lista(), W = this.semana(L), v = this.fimVals(s, L, {}), n = this.num.bind(this), R = L.filter((x) => (s.feitos[x.id] || []).length), h = this._quadro.h, quieto = this.quieto(), raiz = el.parentNode, diaNome = DIAS[s.dia ?? W.dia].nome, C = R.map((x) => ({ x, ...Hoje.comparado(this, x, s.feitos[x.id]) })), nRec = C.filter((c) => c.k === 'recorde').length; this._preso = true; [...raiz.children].forEach((c) => { if (c !== el && !c.matches('.aviso')) c.inert = true; });
    /* which exercise is on the card: the best of the day first, and any other by choice */
    const um = (c) => { const M = this.marcaDe(c, s.feitos[c.x.id]), pts = M.ganho > 0 && !c.x.ajuda ? c.x.hist.concat(M.kg) : null; return { id: c.x.id, nome: c.x.nome, curto: this.curto(c.x), selo: M.selo || diaNome, numero: M.numero, un: M.un, pts, ganho: '+' + n(M.ganho) + ' kg', h: { e: c.x, kg: M.kg } }; };
    const O = C.map(um); if (h.e) O.sort((a, b) => (b.id === h.e.id) - (a.id === h.e.id)); else O.unshift({ id: '', nome: diaNome, curto: 'O treino', selo: v.numero === '1' && v.un === 'treino feito' ? 'Primeira vez' : 'Nesta semana', numero: v.numero, un: v.un.replace(' nesta semana', ''), pts: null, ganho: '', h });
    const fora = () => { const fim = () => { [...raiz.children].forEach((c) => { c.inert = false; }); this._preso = false; this.setState({ cartao: null }); }; if (quieto) fim(); else el.animate([{ transform: 'none' }, { transform: 'translateY(100%)' }], { duration: 280, easing: 'cubic-bezier(.4,0,.9,.6)', fill: 'forwards' }).onfinish = fim; };
    Cartao.abre(el, { dia: diaNome, data: '12 de março', opcoes: O, nums: [nRec ? [String(nRec), nRec === 1 ? 'recorde' : 'recordes'] : [String(R.length), R.length === 1 ? 'exercício' : 'exercícios'], [v.trio[2].a, v.trio[2].b], [v.trio[0].a, v.trio[0].b], [W.feitos.length + 1 + ' de ' + W.treinos, 'treinos na semana']], lifts: R.map((x) => { const f = s.feitos[x.id], t = f.reduce((a, y) => y.kg > a.kg ? y : a); return [this.curto(x), x.tipo === 'longo' ? n(t.km) + ' km' : this.semCarga(x) ? this.tx(x, Math.floor(t.reps)) : n(t.kg) + ' kg × ' + (x.tipo ? this.tx(x, t.reps) : Math.floor(t.reps))]; }) },
      { ...(s.cartao || {}), diz: (t) => this.fala(t), toque: (q) => this.toque(q), avisa: (t) => this.avisa(t), fecha: fora, arte: (t, tipo, w, a, fundo, forma, refaz, q) => this.arteCartao(t, tipo, w, a, fundo, forma, refaz, q) });
    if (!quieto) el.animate([{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: 520, easing: 'cubic-bezier(.22,1,.36,1)' }); el.tabIndex = -1; el.focus({ preventScroll: true });
  }
  arteCartao(t, tipo, w, h, fundo, forma, refaz, q) {
    const e = q.e, mini = tipo === 'mini', perto = e && !e.corpo2d && e.passo && !mini, quad = forma === 'quadrado', T = Cartao.TONS[fundo];
    if (perto) {
      const A = quad ? h * 0.9 : h * 0.62, f = (quad ? e.pilha ? 0.6 : 0.5 : 0.86) * w / 250, [k0] = this.palcoDe(e, 390), k = k0 * f * (e.pilha ? 0.92 : e.halter ? 0.94 : 1), ox = e.pilha ? w * (quad ? 0.76 : 0.5) : e.halter ? w * (quad ? 0.7 : 0.5) : w * (quad ? 0.7 : 0.4), oy = e.pilha ? A * (quad ? 0.9 : 0.84) : e.halter ? A * (quad ? 0.7 : 0.66) : A * (quad ? 0.63 : 0.46);
      t.style.width = w + 'px'; t.style.height = A + 'px'; Cena.mostra(t, this.arma(e, q.kg, q.kg, 390), MAPA, URLS, k, ox, oy, w, A, refaz); return;
    }
    const L = mini ? w * 0.21 : w, A = mini ? w * 0.21 : quad ? h * 0.66 : h * 0.56, x = e || { linha: Catalogo.linha('Push-up'), kg: 0 }, r = e ? Catalogo.receita(e.linha) : Repouso.sentado, esc = T.esc && !mini, lar = fundo === 'laranja' && !mini; t.style.width = L + 'px'; t.style.height = A + 'px'; if (quad && !mini) { t.style.width = w * 0.62 + 'px'; t.style.left = 'auto'; t.style.right = '0'; } else { t.style.left = t.style.right = ''; }
    Figura.mostra(t, r, e ? Catalogo.pose(e.linha) : 0, { W: quad && !mini ? w * 0.62 : L, H: A, margem: 0.05, perto: mini, pe: mini ? 0 : w * 0.16, menor: 1230, cor: e ? esc ? '#CDB79F' : '#CBB398' : esc ? '#EFE9DF' : '#2B2621', laranja: lar ? '#6B2105' : esc ? '#F2703B' : '#E04E14', tom: esc ? 'escuro' : 'claro', placas: e && e.barra != null ? this.somaFig(e, q.kg) : [], cinto: { placas: e && e.cinto ? this.noCinto(q.kg) : [], giro: 0 }, kg: this.quilos(q.kg || 0), refaz });
  }
  /* the sheets that open from Hoje */
  folhasHoje(s, L, e, { linha, foto, fecha, vazio }) {
    const W = this.semana(L), dia = s.dia ?? W.dia, corre = !!s.comecou && !s.salvo, sem = W.feitos.length + (s.salvo ? 1 : 0), fotoDe = (x, o = {}) => linha(x.nome, () => {}, { classe: 'opcao comFoto parada', foto: foto(x), e: x, ...o }), some = () => { this.toque(8); this._base.recado = null; this.setState({ recado: null, folha: null }); };
    if (s.folha === 'hojeMais') return { ...vazio, titulo: 'O que você quer mudar?', linhas: [linha('Treinar outro dia', () => this.abre('semana')), ...(s.salvo ? [] : [linha('Estou com pouco tempo', () => this.abre('tempo', { min: null })), linha('Mudar a ordem', () => this.abre('treino'))]),
      linha('Seu perfil', () => this.abre('perfil'), { classe: 'opcao quieta corte', sub: 'O que eu já sei sobre você' }), linha('Seu treino', () => this.embreve('Treino'), { classe: 'opcao quieta', sub: 'Semana ' + W.n + ' de ' + W.total }), linha('Ajustes', () => this.embreve('Ajustes'), { classe: 'opcao quieta' })] };
    if (s.folha === 'semana') return { ...vazio, titulo: 'Semana ' + (s.leve ? W.leve : W.n) + ' de ' + W.total, dias: W.dias.map((d, i) => ({ l: this.ingles ? 'MTWTFSS'[i] : d, classe: 'diaS' + (W.feitos.includes(i + 1) || s.salvo && i + 1 === W.hoje ? ' sim' : i + 1 === W.hoje ? ' hoje' : ''), aria: W.nomes[i] + (W.feitos.includes(i + 1) || s.salvo && i + 1 === W.hoje ? ', treino feito' : i + 1 === W.hoje ? ', hoje' : '') })), diasRot: sem + ' de ' + W.treinos + ' treinos da semana',
      itens: [!sem ? 'Nenhum treino nesta semana ainda.' : sem + ' de ' + W.treinos + ' treinos nesta semana. ' + (s.salvo ? 'O último foi hoje.' : 'O último foi na terça.')],
      linhas: DIAS.map((d, i) => { const D = this.doDia(i), hoje = i === dia; return linha(d.nome, () => this.abre('dia', { verDia: i }), { classe: 'opcao comFoto' + (hoje && !s.salvo ? ' aqui' : ''), foto: this._id + '-d' + i, e: D[0], sub: hoje ? s.salvo ? 'feito hoje' : corre ? 'agora' : 'hoje' : i < W.dia && W.feitos.length ? 'feito na terça' : D.length + ' exercícios, ' + this.duracao(D) + ' minutos' }); }), link: ['Revisar o bloco', () => this.embreve('Revisão do bloco')] };
    if (s.folha === 'dia') {
      const i = s.verDia ?? dia, D = this.doDia(i), hoje = i === dia;
      return { ...vazio, titulo: DIAS[i].nome, itens: [D.length + ' exercícios, cerca de ' + this.duracao(D) + ' minutos.' + (corre && !hoje && s.modo !== 'fim' ? ' Dá para trocar depois de encerrar o treino de hoje.' : '')], linhas: D.map((x) => fotoDe(x, { sub: Hoje.series(x.n) + ', ' + Hoje.carga(this, x) + (x.hist.length || !x.reps ? '' : ' para começar') })),
        botao: s.modo === 'fim' && corre ? null : corre ? hoje ? ['Voltar ao treino', () => this.entraFoco()] : null : hoje && !s.salvo ? ['Começar', () => this.entraFoco()] : ['Treinar este hoje', () => this.outroDia(i)], link: ['Ver a semana', () => this.abre('semana')] };
    }
    if (s.folha === 'perfil') {
      const grau = (x) => x.hist.length > 2 ? 2 : x.hist.length ? 1 : 0, bem = L.filter((x) => grau(x) === 2).length;
      return { ...vazio, titulo: 'O que eu já sei sobre você', itens: [!bem ? 'Ainda estou conhecendo você. Cada série salva me ensina.' : bem === L.length ? 'Conheço bem todos os exercícios de hoje.' : 'Conheço bem ' + bem + ' dos ' + L.length + ' exercícios de hoje. Cada série salva me ensina.'],
        linhas: L.map((x) => fotoDe(x, { sub: ['primeira vez', 'aprendendo', 'conheço bem'][grau(x)], pips: Array.from({ length: 5 }, (_, i) => ({ classe: 'pip ' + (i < [0, 2, 4][grau(x)] ? 'sim' : 'nao') })), classe: 'opcao comFoto parada plano' })), link: ['Ver o perfil completo', () => this.embreve('Perfil')] };
    }
    if (s.folha === 'resultado') {
      const f = s.feitos[e.id] || [], q = this.proxima(e, f), c = Hoje.comparado(this, e, f), nua = this.semCarga(e), km = e.tipo === 'longo', r = this.resultado([e], s)[0], u = e.ultima, antes = u ? Hoje.feito(this, e, u.reps.map((x) => ({ kg: u.kg, reps: x }))) : '', fecho = () => this.passa({ hoje: false, salvo: false, modo: 'fecho', ex: L.indexOf(e), resto: null, folha: null, olha: null, volta: null });
      return { ...vazio, titulo: e.nome, itens: [!e.hist.length ? 'Primeira vez. Da próxima eu já comparo com hoje.' : c.k === 'recorde' ? 'Seu melhor até hoje.' : q.dif > 0 ? 'Suas séries de hoje mostram força para subir.' : q.dif < 0 ? 'Hoje pesou mais que o previsto. Um passo atrás para voltar a subir.' : 'Falta pouco para a próxima subida.'],
        dados: [['Hoje', Hoje.feito(this, e, f)], ...(antes ? [['Última vez', antes]] : []), ...(c.k === 'recorde' && e.hist.length ? [['Recorde', (km ? this.num(c.d) + ' km' : nua ? this.tx(e, c.d) : this.num(c.d) + ' kg') + (e.ajuda ? ' de ajuda a menos' : ' acima do anterior')]] : []), ['Próxima', r.carga + (nua || km ? '' : ' × ' + (e.tipo ? this.tx(e, q.reps) : q.reps)) + ', ' + r.porque]].map(([a, b]) => ({ a, b })),
        linhas: [linha('Corrigir uma série', fecho), linha('Ver a evolução', () => this.embreve('Progresso')), linha('Ver seu perfil', () => this.abre('perfil'), { classe: 'opcao quieta', sub: ['primeira vez', 'aprendendo', 'conheço bem'][e.hist.length > 2 ? 2 : e.hist.length ? 1 : 0] })] };
    }
    if (s.folha === 'novidade') { const x = L.find((y) => !y.hist.length) || L[0], resta = L.filter((y) => y.hist.length && y.hist.length < 3).length, some2 = () => this.setState({ recadoFim: null, folha: null }); return { ...vazio, titulo: 'O que aprendi hoje', linhas: [fotoDe(x, { sub: 'suas séries agora dizem a carga' })], texto: 'Nas próximas vezes eu parto do que você fez, e não de uma estimativa.' + (resta ? ' Faltam ' + resta + ' exercícios para conhecer bem.' : ''), botao: ['Entendi', some2], link: ['Ver seu perfil', () => this.abre('perfil')] }; }
    if (s.folha === 'copia') { const some2 = () => this.setState({ recadoFim: null, folha: null }); return { ...vazio, titulo: 'Salvar uma cópia?', itens: ['Seu histórico de treino fica salvo só neste celular. Com uma cópia, você traz tudo de volta se trocar ou perder o aparelho.'], botao: ['Salvar uma cópia', () => { some2(); this.avisa('Cópia salva.'); }], link: ['Agora não', some2] }; }
    if (s.folha === 'semanaPassada') return { ...vazio, titulo: 'Semana passada', itens: ['3 de 4 treinos feitos.'], dados: [['Melhoraram', 'agachamento, supino e remada'], ['Sem avanço', 'desenvolvimento, há três sessões'], ['Dor relatada', 'puxada, trocada por remada']].map(([a, b]) => ({ a, b })), botao: ['Revisar a semana', () => { some(); this.embreve('Revisão da semana'); }], link: ['Agora não', some] };
    if (s.folha === 'enviar') return { ...vazio, titulo: 'Enviar para Rafael', itens: ['2 treinos desde 5 de março.'], dados: [['Vai', 'exercícios, cargas, reps, esforço e notas'], ['Fica aqui', 'seu peso, suas respostas e o que veio antes deste treino']].map(([a, b]) => ({ a, b })), texto2: 'Uma cópia criptografada fica guardada por até 7 dias. Quem tiver o link pode abrir.', botao: ['Enviar', () => { this.toque(12); this.abre('enviado', { recado: null }); }], link: ['Agora não', some] };
    if (s.folha === 'enviado') return { ...vazio, titulo: 'Pronto para Rafael', qr: true, texto2: 'Mostre este código ou envie o link. Ele funciona por 7 dias, até 19 de março.', botao: ['Enviar o link', () => this.avisa('Aqui abre o menu de enviar do celular.')], link: ['Copiar o link', () => this.avisa('Link copiado.')] };
    if (s.folha === 'novo') { const F = this.fichas(); return { ...vazio, titulo: 'Rafael atualizou seu treino', itens: ['3 mudanças. Você continua na semana 4 de 6.'], linhas: [fotoDe(F.agacha, { sub: 'de 3 para 4 séries' }), fotoDe(F.afundoTras, { sub: 'no lugar de cadeira flexora' }), fotoDe(F.martelo, { sub: 'novo, 3 séries' })], texto2: 'Seu histórico e o treino anterior continuam guardados.', botao: ['Usar a atualização', () => { this.toque(12); this.setState({ folha: null, plano: [{ id: 'agacha', n: 4 }, { id: 'afundoTras', n: 3 }, { id: 'rosca', n: 3 }, { id: 'desenv', n: 3 }, { id: 'martelo', n: 3 }] }); this.avisa('Treino atualizado.'); }], link: ['Manter o atual', fecha], link2: ['Ver tudo', () => this.abre('dia', { verDia: W.dia })] }; }
    if (s.folha === 'linkErro') { const q = { expirou: ['Este link expirou.', 'Links de treino funcionam por 7 dias. Peça um novo a Rafael.', null], semRede: ['Não consegui abrir o treino de Rafael.', 'Confira sua conexão. Nada mudou no seu treino.', 'Tentar de novo'], versao: ['Este treino precisa de um Taurifer mais novo.', 'Atualize o aplicativo e abra o link de novo.', 'Atualizar'] }[s.erroLink || 'expirou']; return { ...vazio, titulo: q[0], itens: [q[1]], botao: q[2] ? [q[2], () => this.abre('novo')] : ['Entendi', fecha], link: q[2] ? ['Agora não', fecha] : null }; }
    return null;
  }
  /* a first workout is the first of its week too */
  semana(L) { return L.every((x) => !x.hist.length) ? { ...SEMANA, n: 1, feitos: [] } : SEMANA; }
  doca(s, aqui) { return [['Hoje', 'casa'], ['Progresso', 'barras'], ['Histórico', 'volta'], ['Treino', 'plano']].map(([rot, ic], i) => ({ rot, classe: 'toca aba' + (i === aqui ? ' aqui' : ''), ic: 'ic i-' + ic, vez: i === aqui ? 'page' : 'false', vai: () => i === aqui ? 0 : s.comecou && !s.salvo ? this.saiFoco() : this.embreve(rot) })); }
  /* everything lifted, as one number */
  carregado(R, s) { return Math.round(R.reduce((t, x) => t + (x.tipo || x.ajuda ? 0 : s.feitos[x.id].reduce((a, y) => a + (this.semCarga(x) ? 0 : y.kg * (x.halter && !x.so ? 2 : 1) * Math.floor(y.reps) * (x.lado ? 2 : 1)), 0)), 0)); }
  milhar(q) { return String(q).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  soma1(R, s) { const q = this.carregado(R, s); return q ? this.milhar(q) + ' kg' : R.reduce((t, x) => t + (x.tipo ? 0 : s.feitos[x.id].reduce((a, y) => a + Math.floor(y.reps), 0)), 0) + ' reps'; }
  /* each exercise of the session: how it went, and what it changed in the next one */
  resultado(R, s) {
    const n = this.num.bind(this);
    return R.map((x) => {
      const f = s.feitos[x.id], q = this.proxima(x, f), d = q.dif, km = x.tipo === 'longo', nu = this.semCarga(x), c = Hoje.comparado(this, x, f), mais = km ? n(d) + ' km' : this.tx(x, d || 1);
      const porque = x.manual ? 'você escolhe' : !x.hist.length ? 'sua carga' : d === 0 ? 'mantém' : km || nu ? (d > 0 ? mais + ' a mais' : this.tx(x, -d) + ' a menos') : x.ajuda ? n(Math.abs(d)) + ' kg a ' + (d > 0 ? 'menos' : 'mais') : (d > 0 ? 'sobe ' : 'desce ') + n(Math.abs(d)) + ' kg';
      return { e: x, nome: x.nome, sub: (c.k === 'novo' ? '' : c.t + ': ') + Hoje.feito(this, x, f), muda: '', recorde: c.k === 'recorde', carga: km ? n(q.km) + ' km' : nu ? this.tx(x, q.reps) : n(q.kg) + ' kg', porque, temPorque: true, cor: !x.manual && (d > 0 || !x.hist.length) ? 'var(--link)' : 'var(--suave)', classe: 'linhaDia toca fez', pips: [], abrir: () => { this.toque(6); this.abre('resultado', { olha: x.id }); } };
    });
  }
}
