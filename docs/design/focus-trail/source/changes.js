/* What the lifter can say when the plan no longer fits, as methods of the prototype's component. It expects this.est(), this.passa()
   and the other methods of the prototype. */
class QuandoMuda {
  /* When something changes. The lifter says what happened, not which function they want, and Taurifer answers with a plan that
     is already done. Nothing asks for confirmation: the way back stays on the sheet until the next set. */
  plano() { return this.est().plano || this.treino().map((e) => ({ id: e.id, n: e.n })); }
  ficha(id) { return this.treino().find((e) => e.id === id) || this.fichas()[id]; }
  /* the ones that can take its place: first those the lifter knows, then the closest in the catalog */
  parecidos(e, n) {
    const tem = new Set(this.plano().map((p) => this.ficha(p.id).linha)), L = (e.parecidos || []).map((id) => this.fichas()[id]).filter((x) => !tem.has(x.linha)); L.forEach((x) => tem.add(x.linha));
    for (const i of Catalogo.parecidos(e.linha)) { if (L.length >= n) break; if (!tem.has(i)) L.push(this.herda(this.daLinha(i), e)); } return L.slice(0, n);
  }
  /* the whole catalog, over the workout: a tap there is the swap itself, and the way back stays on the sheet as always */
  livro(el, linha) {
    const raiz = el.parentNode, s = this.est(), e = this.lista()[s.ex], quieto = this.props.parado || globalThis.matchMedia?.('(prefers-reduced-motion:reduce)').matches; if (el.firstChild) return;
    const cx = document.createElement('div'); cx.style.cssText = 'width:100%;height:100%'; el.appendChild(cx); [...raiz.children].forEach((c) => { if (c !== el) c.inert = true; });
    let indo = false; const fora = (m) => { if (indo) return; indo = true; const fim = () => { [...raiz.children].forEach((c) => { c.inert = false; }); this.setState({ livro: false }); m(); }; if (quieto) fim(); else el.animate([{ transform: 'none' }, { transform: 'translateY(100%)' }], { duration: 280, easing: 'cubic-bezier(.4,0,.9,.6)', fill: 'forwards' }).onfinish = fim; };
    Biblio.abre(cx, { escuro: this.props.escuro, parado: this.props.parado, ...(this.ingles ? { diz: Idioma.en } : {}), igualA: e.linha, nome: this.curto(e).toLowerCase(), titulo: 'Trocar exercício', fora: new Set(this.plano().map((p) => this.ficha(p.id).linha)), busca: this.props.busca || '', fecha: () => fora(() => this.abre('trocar')),
      escolhe: (i) => { const x = this.daLinha(i); this.toque(10); fora(() => { if (x.id === e.id) return; if (this.plano().some((p) => p.id === x.id)) this.vaiPara(x.id); else { this.herda(x, e); this.troca(x.id); } }); } });
    if (!quieto) el.animate([{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: 520, easing: 'cubic-bezier(.22,1,.36,1)' }); cx.querySelector('.sai')?.focus({ preventScroll: true });
  }
  curto(e) { return this.ingles ? Idioma.curto(e.nome) : e.nome.replace(/ livre\b| \d+°/g, '').split(/ com | na (?:máquina|polia|barra)| no (?:Smith|landmine|GHD)| pegadas? | em pé| sentad[oa]| unilateral| ajoelhad[oa]/)[0]; }
  muda2(plano, id, volta, { diz, ...m } = {}) {
    const { volta: _, aviso: __, ...antes } = this.est(), L = plano.filter((p) => !p.fora); this.toque(12);
    if (antes.hoje) {                                                                                       /* seen from Hoje, a change does not move you from where you are */
      const eu = antes.comecou ? this.lista()[antes.exReal ?? antes.ex]?.id : null; antes.ex = antes.exReal ?? antes.ex; delete antes.exReal; antes.olha = null;
      if (eu && L.some((p) => p.id === eu)) { id = eu; m = {}; } else if (!antes.comecou) { id = L[0]?.id; m = {}; } m.olha = null;
    }
    if (m.modo && antes.modo === 'conferir' && !m.feitos) { const x = antes.feitos[this.lista()[antes.ex].id][antes.conf]; if (x.sobra == null) m.feitos = this.muda({ sobra: 'nao-sei' }); } if (m.modo) m = { lado: 0, t0: null, fixo: null, ...m };
    this.passa({ plano, ex: Math.max(0, L.findIndex((p) => p.id === id)), folha: null, ...(m.modo ? { kg: null, conf: null } : {}), digita: null, min: null, volta: { txt: volta, diz, antes: { ...antes, folha: null } }, ...m });
  }
  desfaz() { const v = this.est().volta; this.toque(12); if (v) { this._rumo = -1; this.passa({ ...v.antes, volta: null }); } }
  /* what comes next: the first exercise with sets to do, from here on and then from the top */
  seguinte(L, s, deixa) { const falta = (e) => e.id !== deixa && (s.feitos[e.id] || []).length < e.n, i = L.findIndex((e, j) => j > s.ex && falta(e)); return i >= 0 ? i : L.findIndex(falta); }
  chega(e, s) { return (s.feitos[e.id] || []).length >= e.n ? { modo: 'fecho', resto: null } : { modo: 'antes' }; }
  depois() {
    const s = this.est(), L = this.lista(), e = L[s.ex], i = this.seguinte(L, s, e.id); if (i < 0) return;
    const P = this.plano().slice(), a = P.findIndex((p) => p.id === e.id), [x] = P.splice(a, 1); P.splice(P.findIndex((p) => p.id === L[i].id) + 1, 0, x);
    this.muda2(P, L[i].id, 'Voltar para ' + this.curto(e), { modo: 'antes', resto: s.modo === 'descanso' ? s.resto : null });
  }
  troca(id) {
    const s = this.est(), e = this.lista()[s.ex], k = (s.feitos[e.id] || []).length, P = [];
    this.plano().forEach((p) => { if (p.id !== e.id) { if (p.id !== id) P.push(p); return; } if (k) P.push({ ...p, n: k }); P.push({ id, n: Math.max(1, p.n - k), noLugar: e.noLugar || e.id }); });
    this.muda2(P, id, 'Voltar para ' + this.curto(e), { modo: 'antes', resto: s.modo === 'descanso' ? s.resto : null });
  }
  pula(id, motivo) {
    const s = this.est(), L = this.lista(), k = (s.feitos[id] || []).length, i = this.seguinte(L, s, id), prox = L[i];
    const P = this.plano().map((p) => p.id !== id ? p : k ? { ...p, n: k } : { ...p, fora: motivo || 'pulado' });
    this.muda2(P, prox ? prox.id : id, 'Voltar para ' + this.curto(this.ficha(id)), prox ? { ...this.chega(prox, s), resto: null } : { modo: 'fim', resto: null });
  }
  maisUma() { const s = this.est(), e = this.lista()[s.ex], P = this.plano().map((p) => p.id === e.id ? { ...p, n: p.n + 1 } : p); this.muda2(P, e.id, 'Tirar essa série', s.modo === 'fecho' ? { modo: s.resto ? 'descanso' : 'antes' } : {}); }
  vaiPara(id) { const s = this.est(), O = this.plano(); this._rumo = O.findIndex((p) => p.id === id) < O.findIndex((p) => p.id === this.lista()[s.ex].id) ? -1 : 1; const L = this.plano().map((p) => p.id === id ? { ...p, fora: undefined } : p), e = this.ficha(id); this.muda2(L, id, 'Voltar para ' + this.curto(this.lista()[s.ex]), { ...this.chega({ ...e, n: L.find((p) => p.id === id).n }, s), resto: null }); }
  /* Little time: a set less from whoever has the most, starting from the end of the session; then whole exercises, last one first. */
  dura(e, r) { return r ? r * ((e.tipo === 'longo' ? e.alvo * 60 : e.tipo === 'tempo' ? 50 * (e.lado ? 2 : 1) : 40) + e.descanso) + 60 : 0; }
  cabe(min) {
    const s = this.est(), L = this.lista().map((e, i) => ({ e, k: (s.feitos[e.id] || []).length, i })), r = L.map((x) => Math.max(0, x.e.n - x.k)), soma = () => L.reduce((t, x, i) => t + this.dura(x.e, r[i]), 0), tudo = soma();
    if (min != null) while (soma() > min * 60) { const m = Math.max(...r); if (m > 1) r[r.lastIndexOf(m)]--; else { const u = r.lastIndexOf(1); if (u < 0 || r.filter(Boolean).length === 1) break; r[u] = 0; } }
    return { L, r, tudo: Math.round(tudo / 60), usa: Math.round(soma() / 60) };
  }
  encurta() {
    const s = this.est(), c = this.cabe(s.min), P = this.plano().map((p) => { const i = c.L.findIndex((x) => x.e.id === p.id); if (i < 0) return p; const n = c.L[i].k + c.r[i]; return n ? { ...p, n } : { ...p, fora: 'tempo' }; });
    const id = this.lista()[s.ex].id, fica = P.find((p) => p.id === id && !p.fora) ? id : P.find((p) => !p.fora).id, e = { ...this.ficha(fica), n: P.find((p) => p.id === fica).n };
    this.muda2(P, fica, 'Voltar ao treino inteiro', { diz: 'Agora cabe em cerca de ' + c.usa + ' minutos.', ...((s.feitos[fica] || []).length >= e.n ? { modo: 'fecho', resto: null } : {}) });
  }
  /* The keypad takes the place of the sheet; the number being typed is the one on the screen. */
  tecla(t) { const d = this.est().digita ?? ''; this.toque(6); this._salto = Date.now() + 90; this.setState({ digita: t === 'apaga' ? d.slice(0, -1) : t === ',' ? d.includes(',') ? d : (d || '0') + ',' : (d + t).replace(/^0(\d)/, '$1').slice(0, d.includes(',') ? 6 : 3) }); }
  digitou(v) {
    const s = this.est(), e = this.lista()[s.ex]; if (!(v > 0)) { this.passa({ digita: null }); return; }
    if (e.falta === 'peso' && s.modo === 'antes') { this.passa({ digita: null, pesoCorpo: Math.max(this.lb ? 66 : 30, Math.min(this.lb ? 550 : 250, v)) }); return; }
    if (s.modo === 'conferir') { this.passa({ digita: null, feitos: this.muda(e.tipo === 'longo' ? { km: v } : { reps: Math.max(1, v / this.por(e)) }) }); return; }
    const [de, ate] = this.faixa(e), P = this.pesos(), kg = e.halter && (this.lb || e.passo === 2) ? P.reduce((a, b) => Math.abs(b - v) < Math.abs(a - v) ? b : a) : Math.max(de, Math.min(ate, de + Math.round((v - de) / e.passo) * e.passo)); this.passa({ digita: null, kg });
    if (Math.abs(kg - v) > 0.01) this.avisa('O mais perto que dá para montar é ' + this.num(kg) + ' kg.');
  }
  faixa(e) { const P = this.pesos(); if (this.lb) return e.pilha ? [10, 125] : e.halter ? [e.minimo || P[0], P[P.length - 1]] : e.cinto ? [5, 90] : e.barra != null ? [e.barra || e.passo, e.barra + 660] : [e.passo, 220]; return e.pilha ? [5, 62.5] : e.halter ? [e.minimo || P[0], P[P.length - 1]] : e.cinto ? [2.5, 40] : e.barra != null ? [e.barra || e.passo, e.barra + 300] : [e.passo, 100]; }
  sobe(e, kg, n) {
    const [de, ate] = this.faixa(e), P = this.pesos(); if (!e.passo) return 0; if (!e.halter || e.passo !== 2 && !this.lb) { while (n && (kg + n * e.passo > ate || kg + n * e.passo < de)) n -= Math.sign(n); return kg + n * e.passo; }
    const i = P.indexOf(P.reduce((a, b) => Math.abs(b - kg) < Math.abs(a - kg) ? b : a)); return Math.max(de, P[Math.max(0, Math.min(P.length - 1, i + n))]);
  }
  /* one sheet becomes the next: it keeps its place at the bottom and changes height */
  abre(folha, m = {}) {
    const raiz = document.querySelector('[data-raiz="' + this._id + '"]'), h = raiz?.querySelector(':scope > .folha')?.offsetHeight, quieto = this.props.parado || globalThis.matchMedia?.('(prefers-reduced-motion:reduce)').matches;
    if (h && !quieto && globalThis.MutationObserver) {
      const o = new MutationObserver(() => { o.disconnect(); const b = raiz.querySelector(':scope > .folha'), n = b?.offsetHeight; if (!b) return; b.scrollTop = 0; b.getAnimations().forEach((a) => a.cancel()); b.style.animation = 'none'; b.animate([{ height: h + 'px', overflow: 'hidden' }, { height: n + 'px', overflow: 'hidden' }], { duration: 520, easing: Passagem.mola() }); [...b.children].forEach((k) => k.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' })); });
      o.observe(raiz, { subtree: true, attributes: true, attributeFilter: ['data-folha'] }); setTimeout(() => o.disconnect(), 600);
    }
    this.setState({ folha, ...m, vez: (this.est().vez || 0) + 1 }); if (raiz) this.pinta();
  }
  /* what each sheet says */
  folhas(s, L, e) {
    const n = this.num.bind(this), fecha = () => this.setState({ folha: null, min: null }), vazio = { titulo: '', texto: '', linhas: [], chips: [], botao: null, link: null, campos: false }, k = (s.feitos[e.id] || []).length;
    const linha = (nome, abrir, o = {}) => ({ nome, abrir, sub: '', classe: 'opcao', foto: '', pips: [], pega: '', pegaRot: '', ...o });
    const carga = (x) => { const p = this.prever(x, s.feitos[x.id] || [], (s.feitos[x.id] || []).length); return this.semCarga(x) ? this.tx(x, p.reps) : n(p.kg) + ' kg' + (x.ajuda ? ' de ajuda' : '') + (p.reps == null ? x.faixaR ? ' × ' + x.faixaR.join('–') : '' : x.tipo ? ' por ' + this.tx(x, p.reps) : ' × ' + p.reps); };
    const foto = (x) => this._id + '-' + x.id, prox = L[this.seguinte(L, s, e.id)], F = this.fichas(), iguais = s.folha === 'trocar' || s.folha === 'dor' ? this.parecidos(e, 3) : [];
    const trocas = iguais.map((x) => linha(x.nome, () => this.troca(x.id), { classe: 'opcao comFoto', foto: foto(x), e: x, sub: x.hist.length ? carga(x) : 'primeira vez, comece com ' + (this.semCarga(x) ? this.tx(x, x.reps) : n(x.kg) + ' kg') }));
    const separa = (nome) => linha(nome, () => {}, { classe: 'grupo' });
    if (s.folha === 'mais') {
      const fim = s.modo === 'fim', feitos = L.filter((x) => (s.feitos[x.id] || []).length >= x.n).length, nota = s.nota[e.id] ?? e.nota;
      return { ...vazio, titulo: fim ? 'Sessão' : 'O que mudou?', tiles: !fim, linhas: [...(fim ? [] : [linha('Não dá para fazer este agora', () => this.abre('trocar'), { classe: 'opcao tile', ic: 'M4 8h13l-3.5-3.5M20 16H7l3.5 3.5' }), linha('Algo está doendo', () => this.abre('dor', { dor: { ...s.dor, [e.id]: true } }), { classe: 'opcao tile', ic: 'M4.6 12.5l7.9-7.9a4.9 4.9 0 0 1 6.9 6.9l-7.9 7.9a4.9 4.9 0 0 1-6.9-6.9zM8.6 8.5l6.9 6.9M12 10.2v.01M12 13.8v.01M10.2 12h.01M13.8 12h.01' }), linha('Estou com pouco tempo', () => this.abre('tempo', { min: null }), { classe: 'opcao tile', ic: 'M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l2.5 2M9.5 2h5' }), linha('Quero mais uma série', () => this.maisUma(), { classe: 'opcao tile', ic: 'M12 5v14M5 12h14' })]),
        linha('Treino de hoje', () => this.abre('treino'), { ic: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01', classe: 'opcao quieta' + (fim ? '' : ' corte'), sub: feitos + ' de ' + L.length + ' exercícios feitos' }), linha('Notas, peso e data', () => this.abre('notas'), { ic: 'M4 20l1-4.5L16.5 4l3.5 3.5L8.5 19z', classe: 'opcao quieta', sub: nota || '' }), ...(fim ? [] : [linha('Encerrar o treino', () => this.abre('encerrar'), { ic: 'M6 21V4h11l-2 4 2 4H6', classe: 'opcao quieta corte sai' })])] };
    }
    if (s.folha === 'trocar') return { ...vazio, titulo: s.dor[e.id] || s.hoje ? 'Trocar ' + this.curto(e) : 'Tudo bem. O que fazemos?', linhas: [
      ...(e.noLugar ? [linha('Voltar para ' + this.curto(this.ficha(e.noLugar)), () => this.troca(e.noLugar), { classe: 'opcao comFoto', foto: foto(this.ficha(e.noLugar)), e: this.ficha(e.noLugar), sub: 'o exercício do seu treino' })] : []),
      ...(prox && !s.dor[e.id] ? [linha(this.curto(prox) + ' primeiro', () => this.depois(), { classe: 'opcao comFoto', foto: foto(prox), e: prox, sub: 'e ' + this.curto(e).toLowerCase() + ' logo depois' })] : []),
      ...(trocas.length ? [separa('Ou trocar por'), ...trocas] : [])], link: ['Pular hoje', () => this.pula(e.id, 'pulado')], link2: ['Ver todos', () => { this.toque(8); this.sai(); this.setState({ folha: null, livro: true }); }] };
    if (s.folha === 'dor') return { ...vazio, titulo: 'Melhor parar este exercício.', texto: 'Anotei, e lembro você na próxima vez. Se a dor for forte ou não passar, procure um profissional de saúde.', linhas: [
      ...(trocas.length ? [linha('Trocar por outro exercício', () => this.abre('trocar'))] : []), ...(prox ? [linha('Ir para ' + this.curto(prox), () => this.pula(e.id, 'dor'))] : []), linha('Encerrar o treino', () => this.abre('encerrar'))], link: ['Vou continuar', fecha], link2: ['Não era nada', () => { const d = { ...s.dor }; delete d[e.id]; this._base.dor = {}; this.setState({ dor: d, folha: null }); }] };
    if (s.folha === 'tempo') {
      const c = this.cabe(s.min), passo = c.tudo > 36 ? 10 : 5, foi = s.min != null, fora = c.L.filter((x, i) => !c.r[i] && !x.k);
      return { ...vazio, titulo: 'Quanto tempo você tem?', texto: foi ? (c.usa >= c.tudo ? 'Cabe tudo: cerca de ' + c.usa + ' minutos.' : 'Fica em cerca de ' + c.usa + ' minutos' + (fora.length ? ', sem ' + fora.map((x) => this.curto(x.e).toLowerCase()).join(' e ') : '') + '.') : 'O treino inteiro ainda leva cerca de ' + c.tudo + ' minutos.',
        linhas: c.L.filter((x) => x.k < x.e.n).map((x) => { const i = x.i; return linha(this.curto(x.e), () => {}, { classe: 'opcao plano' + (c.r[i] || x.k ? '' : ' some'), pips: Array.from({ length: x.e.n }, (_, j) => ({ classe: 'pip ' + (j < x.k ? 'sim' : 'nao') + (j >= x.k + c.r[i] ? ' corta' : '') })) }); }),
        chips: [1, 2, 3, 4, 5, 6].map((v) => ({ rot: String(v * passo), aria: v * passo + ' minutos', classe: 'chip toca so' + (s.min === v * passo ? ' escolhido' : ''), escolher: () => { this.toque(8); this.setState({ min: v * passo }); } })), unidade: 'minutos',
        botao: foi ? ['Fazer assim', () => this.encurta()] : null, link: s.hoje && !s.comecou ? null : ['Encerrar agora', () => this.abre('encerrar', { motivo: 'Sem tempo' })] };
    }
    if (s.folha === 'treino') {
      const P = this.plano(), parado = s.hoje && !s.comecou, atual = parado ? '' : e.id;
      return { ...vazio, titulo: 'Treino de hoje', linhas: P.map((p) => { const x = { ...this.ficha(p.id), n: p.n }, f = (s.feitos[p.id] || []).length, feito = f >= p.n, aqui = p.id === atual && s.modo !== 'fim', solto = !p.fora && !feito && !aqui;
        return linha(x.nome, () => aqui ? fecha() : parado && !p.fora ? this.abre('figura', { olha: p.id }) : this.vaiPara(p.id), { classe: 'opcao comFoto ex' + (p.fora ? ' some' : '') + (aqui ? ' aqui' : ''), foto: foto(x), e: x, pega: solto ? p.id : '', pegaRot: 'Mover ' + x.nome, sub: p.fora ? 'fora de hoje, toque para voltar' : aqui ? 'agora, série ' + Math.min(f + 1, p.n) + ' de ' + p.n : feito ? (f === 1 ? '1 série feita' : f + ' séries feitas') : (f ? f + ' de ' : '') + p.n + (p.n === 1 ? ' série, ' : ' séries, ') + (x.hist.length || !x.reps ? carga(x) : n(x.kg) + ' kg × ' + x.reps) }); }), link: parado ? null : ['Encerrar o treino', () => this.abre('encerrar')] };
    }
    if (s.folha === 'notas') return { ...vazio, titulo: 'Notas', campos: true, botao: ['Pronto', fecha] };
    if (s.folha === 'encerrar') {
      const T = L.reduce((t, x) => t + (s.feitos[x.id] || []).length, 0), falta = L.filter((x) => (s.feitos[x.id] || []).length < x.n).map((x) => this.curto(x).toLowerCase()), nomes = falta.join(', ').replace(/, ([^,]*)$/, ' e $1');
      return { ...vazio, titulo: T ? 'Encerrar por hoje?' : 'Encerrar sem nenhuma série?', texto: T ? (T === 1 ? 'A série que você fez fica salva' : 'As ' + T + ' séries que você fez ficam salvas') + (falta.length ? (T === 1 ? ' e já conta' : ' e já contam') + ' para a próxima vez. ' + (falta.length === 1 ? 'Ficou para depois: ' : 'Ficaram para depois: ') + nomes + '.' : '.') : 'Não há nada para salvar ainda.', botao: T ? ['Salvar e encerrar', () => this.passa({ modo: 'fim', resto: null, folha: null, conf: null, kg: null })] : ['Encerrar', () => { this.toque(8); this.passa({ ...this.zera(), hoje: true, comecou: null }); }], link: T ? ['Encerrar sem salvar', () => this.apaga()] : null };
    }
    return this.folhasHoje(s, L, e, { linha, foto, fecha, vazio }) || vazio;
  }
  zera() { return { ex: 0, feitos: {}, kg: null, conf: null, modo: 'antes', resto: null, folha: null, aq: {}, prova: {}, plano: null, volta: null, digita: null, parc: false, dor: {}, min: null, hora: false, fadiga: false, sei: {}, adj: 0, ritmo: {}, padrao: {}, soHoje: null, motivo: null, antesDe: null, acabou: null, passou: 0, viuMenu: false, livro: false, ontem: false, aba: false, perda: null, pausa: false }; }
  /* a row picked up by its handle: it lifts, the others make room, and it lands where the gap is */
  arrasta() {
    document.querySelectorAll('[data-raiz="' + this._id + '"] [data-pega]').forEach((g) => {
      if (g._liga) return; g._liga = true; let y0 = 0, R = null, i = 0, j = 0;
      const pos = () => { R.forEach((r, k) => { if (k !== i) r.el.style.transform = k > i && k <= j ? `translateY(${-R[i].h}px)` : k < i && k >= j ? `translateY(${R[i].h}px)` : ''; }); };
      const move = (a, b) => { const P = this.plano().slice(), [x] = P.splice(a, 1); P.splice(b, 0, x); const id = this.lista()[this.est().ex].id; this.setState({ plano: P, ex: P.filter((p) => !p.fora).findIndex((p) => p.id === id) }); };
      const solto = (r) => !!r.el.querySelector('[data-pega]:not([data-pega=""])');
      g.addEventListener('pointerdown', (ev) => { if (!g.dataset.pega) return; ev.preventDefault(); try { g.setPointerCapture(ev.pointerId); } catch (e) { /* synthetic pointer */ } R = [...g.closest('.linhas').querySelectorAll('.ex')].map((el) => ({ el, y: el.offsetTop, h: el.offsetHeight })); i = j = R.findIndex((r) => r.el.contains(g)); y0 = ev.clientY; R[i].el.classList.add('naMao'); R.forEach((r, k) => { if (k !== i) r.el.classList.add('abre'); }); this.toque(8); });
      g.addEventListener('pointermove', (ev) => {
        if (!R) return; const z = g.getBoundingClientRect().width / g.offsetWidth || 1, a = R.findIndex(solto), b = R.length - 1 - [...R].reverse().findIndex(solto), d = Math.max(R[a].y - R[i].y, Math.min(R[b].y + R[b].h - R[i].y - R[i].h, (ev.clientY - y0) / z)), meio = R[i].y + R[i].h / 2 + d, de = j;
        R[i].el.style.transform = `translateY(${d}px)`; j = i; for (let k = i + 1; k <= b; k++) if (solto(R[k]) && meio > R[k].y + R[k].h / 2 - R[i].h / 2 + 6) j = k; for (let k = i - 1; k >= a; k--) if (solto(R[k]) && meio < R[k].y + R[k].h / 2 + R[i].h / 2 - 6) j = k; if (de !== j) this.toque(5); pos();
      });
      const larga = () => {
        if (!R) return; const Q = R, a = i, b = j, d = b > a ? Q.slice(a + 1, b + 1).reduce((t, r) => t + r.h, 0) : -Q.slice(b, a).reduce((t, r) => t + r.h, 0), el = Q[a].el; R = null; el.classList.add('pousa'); el.style.transform = `translateY(${d}px)`;
        setTimeout(() => { Q.forEach((r) => { r.el.classList.remove('naMao', 'pousa', 'abre'); r.el.style.transform = ''; }); if (a !== b) { this.toque(10); move(a, b); } }, 230);
      };
      g.addEventListener('pointerup', larga); g.addEventListener('pointercancel', larga);
      g.addEventListener('keydown', (ev) => { const d = { ArrowUp: -1, ArrowDown: 1 }[ev.key]; if (!d || !g.dataset.pega) return; ev.preventDefault(); const l = [...g.closest('.linhas').querySelectorAll('.ex')], a = l.findIndex((x) => x.contains(g)), v = l[a + d]?.querySelector('[data-pega]'); if (v?.dataset.pega) { move(a, a + d); v.focus(); } });
    });
    /* a sheet has a handle: it follows the finger down and leaves, or goes back to its place */
    document.querySelectorAll('[data-raiz="' + this._id + '"] .folha > .alca').forEach((a) => {
      if (a._liga) return; a._liga = true; const f = a.parentNode; let y0 = 0, d = 0, t0 = 0, mao = false;
      a.addEventListener('pointerdown', (ev) => { mao = true; d = 0; y0 = ev.clientY; t0 = performance.now(); try { a.setPointerCapture(ev.pointerId); } catch (e) { /* synthetic pointer */ } f.style.transition = 'none'; });
      a.addEventListener('pointermove', (ev) => { if (!mao) return; const z = f.getBoundingClientRect().width / f.offsetWidth || 1; d = (ev.clientY - y0) / z; f.style.translate = `0 ${d > 0 ? d : d / 6}px`; });
      const larga = (ev) => { if (!mao) return; mao = false; if (ev.type === 'pointerup' && (d > 90 || d > 24 && d / (performance.now() - t0) > 0.45)) { this.toque(6); f.previousElementSibling.click(); return; } f.style.transition = 'translate .45s var(--mola)'; f.style.translate = ''; };
      a.addEventListener('pointerup', larga); a.addEventListener('pointercancel', larga);
    });
    /* the notes: plain fields, written straight into the session */
    document.querySelectorAll('[data-raiz="' + this._id + '"] [data-campo]').forEach((c) => { const s = this.est(), e = this.lista()[s.ex], [de, id] = c.dataset.campo.split('.'); if (document.activeElement !== c) c.value = de === 'ex' ? s.nota[e.id] ?? e.nota ?? '' : de === 'dia' ? s.notaDia || '' : de === 'data' ? s.data || new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10) : this.num(s.pesoCorpo); if (c._liga) return; c._liga = true; c.addEventListener('input', () => { const t = this.est(), x = this.lista()[t.ex]; this.setState(de === 'ex' ? { nota: { ...t.nota, [x.id]: c.value } } : de === 'dia' ? { notaDia: c.value } : de === 'data' ? { data: c.value } : { pesoCorpo: parseFloat(c.value.replace(',', '.')) || t.pesoCorpo }); }); });
  }
  /* The app's own rule for a swap: between two exercises that start from the same share of body weight on the same equipment, the load
     you already use is where the new one starts. Where the table only holds a floor or a guess, nothing is carried. */
  herda(x, de) {
    const A = Catalogo.linhas[x.linha], B = Catalogo.linhas[de.linha], kg = de.ultima?.kg ?? de.hist.at(-1), chao = { a: 20, s: 20, p: 10, h: 6, u: 8, m: 20, c: 10 }[A[4][0]];
    if (kg && x.id === 'x' + x.linha && !x.hist.length && !x.tipo && !de.tipo && 'awsmphuc'.includes(A[4][0]) && A[4] === B[4] && A[5] === B[5] && A[5] !== chao) x.kg = kg; return x;
  }
}
