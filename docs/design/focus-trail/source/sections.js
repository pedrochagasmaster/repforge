/* The rest of the app, in the language of Hoje and Focus: a cream ground with one thing on it, and a white sheet with the rest.
   Each section keeps its own pages, one over the other; a page is a function in Telas that returns what it shows. The words come from the
   app's own copy in both languages (TEXTOS), and the ones that are new are in phrases-sections.txt, waiting for approval. */
const Telas = {};
const Fluxos = {};
const faltaTexto = new Set();
class Secao {
  constructor(c, el) {
    this.c = c; this.el = el; this.corpos = new Map(); this.P = c._pilhas ||= { 0: [], 1: [{ r: 'progresso' }], 2: [{ r: 'historico' }], 3: [{ r: 'treino' }] };
    this.t = (pt, p = {}) => { let m = pt; if (c.ingles) { m = TEXTOS[pt]; if (m == null) { faltaTexto.add(pt); m = pt; } } return m.replace(/\{(\w+)\}/g, (q, k) => p[k] ?? q); };
    this.n = (v) => { const a = String(Math.round(v * 100) / 100); return c.ingles ? a : a.replace('.', ','); };
    el.addEventListener('click', (ev) => this.clica(ev)); el.addEventListener('input', (ev) => this.digita(ev)); el.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); this.fo ? this.fecha() : this.volta(); } }); this.dedo();
  }
  get un() { return this.c.lb ? 'lb' : 'kg'; }
  get quieto() { return this.c.quieto(); }
  get calmo() { return !this.c.props.parado && this.c.quieto(); }
  get alt() { return this.el.clientHeight || 844; }
  get larg() { return this.el.clientWidth || 390; }
  get livro() { return Livro.le(this.c); }
  get corre() { const s = this.c.est(); return !!s.fora || !!s.comecou && !s.salvo; }
  /* an exercise by its name in the catalog, or by its id in the program */
  ex(id) { const i = Catalogo.linha(id); return i != null ? this.c.daLinha(i) : this.c.ficha(id); }
  /* ---- words ---- */
  /* a name the person wrote, as a title: a long one takes a smaller size, so what comes after it stays on the first screen */
  h1(x) { x = String(x); return `<h1${x.length > 30 || /\S{17}/.test(x) ? ' class="longoH"' : ''}>${this.esc(x)}</h1>`; }
  esc(x) { return String(x).replace(/[&<>"]/g, (q) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[q]); }
  nome(e) { return this.c.ingles ? Idioma.en(e.nome) : e.nome; }
  curto(e) { const a = this.c.curto(e); return this.c.ingles ? Idioma.en(a) : a; }
  dia(i) { const a = DIAS[i].nome; return this.c.ingles ? Idioma.en(a) : a; }
  musc(m) { const a = MUSC_NOME[m]; return this.c.ingles ? a[1] : a[0]; }
  peso(v) { return this.n(v) + '\u00a0' + this.un; }
  junta(L) { const e = this.c.ingles ? ' and ' : ' e '; return L.length < 2 ? L.join('') : L.slice(0, -1).join(', ') + e + L[L.length - 1]; }
  min(a) { return a.charAt(0).toLowerCase() + a.slice(1); }
  data(t, longo) { const d = new Date(t), D = d.getUTCDate(), M = d.getUTCMonth(), en = this.c.ingles, m = MES[en ? 1 : 0][M]; return longo ? en ? m + ' ' + D : D + ' de ' + m : en ? m.slice(0, 3) + ' ' + D : D + ' ' + m.slice(0, 3); }
  semana(t, curta) { const i = (new Date(t).getUTCDay() + 6) % 7, a = SEM_DIA[this.c.ingles ? 1 : 0][i]; return curta ? a.slice(0, 3) : a; }
  feito(e, f) { return this.c.fala(Hoje.feito(this.c, e, f.filter((y) => !y.aq).map((y) => ({ ...y })))); }
  palavra(k) { const t = this.t; return { melhor: t('Melhorou'), igual: t('Manteve'), pior: t('Regressou'), outra: t('Carga alterada'), novo: t('Novo') }[k]; }
  ses(n) { return n === 1 ? this.t('{n} sessão', { n }) : this.t('{n} sessões', { n }); }
  ser(n) { return n === 1 ? this.t('{n} série', { n: this.n(n) }) : this.t('{n} séries', { n: this.n(n) }); }
  /* ---- pieces ---- */
  ic(n, l = 22) { return `<svg class="icS" width="${l}" height="${l}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONES[n]}"/></svg>`; }
  vai() { return '<svg class="vaiS" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 6l6 6-6 6"/></svg>'; }
  sobe(d) { return `<svg class="vaiH${d < 0 ? ' desce menos' : ''}" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V6M6.5 11.5L12 6l5.5 5.5"/></svg>`; }
  fig(e, lado = 60, larg = lado, perto = true) { return `<canvas data-fig="${e.id}" data-l="${lado}" data-w="${larg}" data-p="${perto ? 1 : ''}" aria-hidden="true"></canvas>`; }
  move(e) { return `<canvas data-filme1="${this.esc(e.id)}" aria-hidden="true"></canvas>`; }
  retrato(e, marca = '') { return `<span class="retrato${marca ? ' comMarca' : ''}">${this.fig(e)}${marca === 'ouro' ? '<span class="marcaR ouro"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg></span>' : ''}</span>`; }
  corpo(q, cls = '') { const k = 'c' + this.corpos.size + '-' + (this._k = (this._k || 0) + 1); this.corpos.set(k, q); return `<canvas class="corpoC ${cls}" data-corpo="${k}" style="width:${q.W}px;height:${q.H}px" aria-hidden="true"></canvas>`; }
  /* one row: a picture, a name with a line under it, and a number at the end */
  linha({ a, cara = '', nome, sub = '', num = '', un = '', fim = '', cls = '', seta, rot }) { const M = a ? 'button' : 'div'; return `<${M}${a ? ` type="button" data-a="${a}"` : ''} class="linhaH linhaS${a ? ' toca' : ''} ${cls}"${rot ? ` aria-label="${this.esc(rot)}"` : ''}>${cara}<span class="dizH"><span class="l1"><span class="quemH"><span class="nomeH">${nome}</span>${sub ? `<span class="subH">${sub}</span>` : ''}</span>${num || fim ? `<span class="fimS">${num ? `<span class="pesoH">${num}<span class="unH">${un ? '\u00a0' + un : ''}</span></span>` : ''}${fim ? `<span class="subH">${fim}</span>` : ''}</span>` : ''}</span></span>${seta ? this.vai() : ''}</${M}>`; }
  tit(x, a, rot) { return `<div class="titS"><h2>${x}</h2>${a ? `<button type="button" class="linkS toca" data-a="${a}">${rot}</button>` : ''}</div>`; }
  chaves(k, O, v, rot, cls = '') { return `<div class="chaves ${cls}" role="radiogroup" aria-label="${rot}">${O.map(([x, r]) => `<button type="button" role="radio" aria-checked="${x === v}" class="chave toca${x === v ? ' aquiS' : ''}" data-a="st:${k}:${x}">${r}</button>`).join('')}</div>`; }
  botao(r, a, cls = 'cheio') { return `<div class="acao"><button type="button" class="principal toca ${cls}" data-a="${a}"><span>${r}</span></button></div>`; }
  busca(k, v, rot) { return `<label class="buscaS">${this.ic('busca', 20)}<input type="search" data-campo1="${k}" value="${this.esc(v || '')}" placeholder="${rot}" aria-label="${rot}" autocomplete="off" enterkeyhint="search">${v ? `<button type="button" class="limpa toca" data-a="st:${k}:">${this.t('Limpar')}</button>` : ''}</label>`; }
  /* ---- pages ---- */
  get aba() { return this._aba; }
  get topo() { const p = this.P[this._aba]; return p[p.length - 1]; }
  st() { return this.topo.e ||= {}; }
  mostra() {
    const s = this.c.est(), q = s.secao || { aba: 1 }; this.el.classList.toggle('corre', this.corre);
    if (!this.pag) { this._aba = q.aba; if (q.r) this.P[q.aba] = q.pilha || (q.r === this.P[q.aba][0]?.r ? [{ r: q.r, a: q.a }] : [...this.P[q.aba].slice(0, 1), { r: q.r, a: q.a }]); this._v = q.v; this._corria = this.corre; this.poe(this.faz(this.topo), 'surge'); if (q.f) { const [k, ...z] = q.f.split(':'); this.fluxo(k, z.length ? { [z[0]]: z[1] } : {}); } return; }
    if (q.v !== this._v) { this._v = q.v; const igual = q.aba === this._aba; this._aba = q.aba; if (q.r) this.P[q.aba].push({ r: q.r, a: q.a }); this.poe(this.faz(this.topo), igual ? 'vai' : 'troca'); } else if (this._corria !== this.corre) this.refaz();
    this._corria = this.corre;
  }
  faz(q) {
    this.corpos.clear(); q.e ||= {}; const V = this.v = Telas[q.r](this, q.a, q.e), d = document.createElement('div'); d.className = 'pagS ' + (V.cls || ''); d.dataset.rota = q.r; d.setAttribute('role', 'region'); d.setAttribute('aria-label', V.titulo);
    d.innerHTML = this.miolo(V); d._q = q; d._V = V; return d;
  }
  miolo(V) {
    const fundo = this.P[this._aba].length > 1 || this._aba === 0 || V.volta;
    return `<div class="topoS">${fundo ? `<button type="button" class="redS toca" data-a="volta" aria-label="${this.t('Voltar')}">${this.ic('volta')}</button>` : ''}<span class="tituloS" aria-hidden="true">${V.titulo}</span><span class="acoesS">${(V.topo || []).map(([ic, rot, a, txt]) => `<button type="button" class="${txt ? 'pilulaT' : 'redS'} toca" data-a="${a}" aria-label="${rot}">${txt ? rot : this.ic(ic)}</button>`).join('')}</span></div><div class="rolaS">${V.html}</div>${V.pe ? `<div class="peS">${V.pe}</div>` : ''}`;
  }
  /* the next page comes from the right and the one behind it follows more slowly; going back is the same move, returned */
  poe(nova, modo) {
    const velha = this.pag, el = this.el, irma = [...el.querySelectorAll(':scope > .pagS')].find((x) => x !== velha && x !== nova && x._q === nova._q), de = irma && Gesto.onde(irma, false), sai = velha ? Gesto.onde(velha, false) : 0, fim = () => { velha?.remove(); }; el.querySelectorAll(':scope > .pagS').forEach((x) => { if (x !== velha && x !== nova) x.remove(); }); this.fecha(true); if (velha) velha._q.y = velha.querySelector('.rolaS').scrollTop;
    this.pag = nova; el.insertBefore(nova, modo === 'volta' && velha ? velha : this.docaEl || null); this.doca(); const r = nova.querySelector('.rolaS'); this.liga(nova); if (nova._q.y) r.scrollTop = nova._q.y; this.rolou(nova); if (velha) velha.inert = true;
    const sem = this.quieto || !velha && modo !== 'surge'; if (sem) { fim(); if (this.calmo) nova.animate({ opacity: [0, 1] }, { duration: 160, easing: 'ease-out' }); } else {
      const W = this.larg, x = (q) => ({ transform: `translateX(${q}px)` }), T = { vai: [W, -0.24 * W], volta: [-0.24 * W, W] }[modo];
      if (T) { const o = { resposta: 0.4, fica: true }; Gesto.solta(nova, x, de ?? T[0], 0, 0, { resposta: 0.4 }); Gesto.solta(velha, x, sai, T[1], 0, o).onfinish = fim; }
      else { nova.animate({ opacity: [0, 1] }, { duration: 160, easing: 'ease-out' }); if (velha) velha.animate({ opacity: [1, 0] }, { duration: 120, easing: 'ease-out', fill: 'forwards' }).onfinish = fim; }
    }
    nova._V.depois?.(nova, true); this.desenha(nova); if (velha) { const h = nova.querySelector('[data-a="volta"]') || nova.querySelector('h1'); if (h) { if (h.tagName === 'H1') h.tabIndex = -1; h.focus({ preventScroll: true }); } }
  }
  /* the page that was waiting behind becomes the one you are on */
  assume(a) { a.getAnimations().forEach((q) => q.cancel()); a.style.transform = ''; a.inert = false; this.pag = a; this.v = a._V; this.corpos = new Map(a._corpos); this.liga(a); this.rolou(a); this.doca(); a._V.depois?.(a, true); a.querySelector('[data-a="volta"]')?.focus({ preventScroll: true }); }
  /* the same page with other answers: it stays where it is */
  refaz() {
    const d = this.pag; if (!d) return; const r = d.querySelector('.rolaS'), y = r.scrollTop, f = document.activeElement, k = d.contains(f) ? f.dataset.campo1 || f.dataset.a : null, sel = f?.selectionStart; this.corpos.clear(); const q = d._q, V = this.v = d._V = Telas[q.r](this, q.a, q.e);
    d.className = 'pagS ' + (V.cls || ''); d.innerHTML = this.miolo(V); this.liga(d); d.querySelector('.rolaS').scrollTop = y; this.rolou(d); V.depois?.(d, false); this.desenha(d); this.doca();
    if (k) { const g = d.querySelector(`[data-campo1="${k}"]`) || d.querySelector(`[data-a="${CSS.escape(k)}"]`); g?.focus({ preventScroll: true }); if (g?.dataset.campo1 && sel != null) try { g.setSelectionRange(sel, sel); } catch (e) { /* not a text field */ } }
    
  }
  liga(d) { d.querySelector('.rolaS').addEventListener('scroll', () => this.rolou(d), { passive: true }); }
  rolou(d) { const y = d.querySelector('.rolaS').scrollTop, lim = d._V.some ?? 64; d.toggleAttribute('data-rolou', y > lim); d.toggleAttribute('data-saiu', y > 6); }
  vaiPara(r, a) { this.c.toque(6); this.topo.y = this.pag.querySelector('.rolaS').scrollTop; this.P[this._aba].push({ r, a }); this.poe(this.faz(this.topo), 'vai'); }
  troca(r, a) { this.P[this._aba].pop(); this.P[this._aba].push({ r, a }); this.poe(this.faz(this.topo), 'vai'); }
  volta(solto) {
    if (this.v.antesDeSair && !solto && this.v.antesDeSair() === false) return; this.c.toque(6); const p = this.P[this._aba]; if (this.v.voltar) return this.v.voltar(); if (p.length < 2) { if (this.v.cls?.includes('entradaS')) return; if (this._aba === 0) { p.length = 0; this.sai(0); } return; } p.pop(); this.poe(this.faz(this.topo), 'volta');
  }
  raiz() { const p = this.P[this._aba]; p.length = 1; this.poe(this.faz(this.topo), 'volta'); }
  sai(i) { this.c.vaiAba(i); }
  irAba(i) {
    if (this.v.antesDeSair && this.v.antesDeSair(() => this.irAba2(i)) === false) return; this.irAba2(i);
  }
  irAba2(i) { const p = this.P[this._aba]; if (i !== this._aba) return this.c.vaiAba(i); if (i === 0) { p.length = 0; return this.sai(0); } if (p.length > 1) return this.volta(true); this.pag.querySelector('.rolaS').scrollTo({ top: 0, behavior: this.quieto ? 'auto' : 'smooth' }); }
  /* the sections stay where they are while pages move above them */
  doca() {
    const h = this.v.semDoca ? '' : this.c.doca(this.c.est(), this._aba).map((d, i) => `<button type="button" class="${d.classe}" data-a="aba:${i}"${i === this._aba ? ' aria-current="page"' : ''}><span class="${d.ic}"></span><span>${this.c.ingles ? Idioma.en(d.rot) : d.rot}</span></button>`).join('');
    if (!this.docaEl) { this.docaEl = document.createElement('nav'); this.docaEl.setAttribute('aria-label', this.t('Seções')); this.docaEl.className = 'doca hjAbas docaS'; this.el.appendChild(this.docaEl); } if (h) { if (this._h !== h) { this.docaEl.innerHTML = h; this._h = h; } } this.docaEl.classList.toggle('fora', !h); this.el.classList.toggle('semDoca', !h);
  }
  /* ---- touch ---- */
  clica(ev) {
    const b = ev.target.closest('[data-a]'); if (!b || !this.el.contains(b) || b.disabled) return; if (b.tagName !== 'INPUT') ev.preventDefault(); const [n, ...z] = b.dataset.a.split(':'), arg = z.join(':'), V = this.fo?._V?.faz?.[n] ? this.fo._V : this.v;
    if (V.faz?.[n]) return V.faz[n](arg, b); if (n === 'volta') return this.volta(); if (n === 'fecha') return this.fecha(); if (n === 'vai') { this.fecha(); return this.vaiPara(z[0], z.slice(1).join(':') || undefined); } if (n === 'aba') return this.irAba(+arg);
    if (n === 'fluxo') return this.fluxo(z[0], z[1] ? { [z[1]]: z.slice(2).join(':') } : {}); if (n === 'st' && this.fo?._V.e) { this.c.toque(5); this.fo._V.e[z[0]] = z.slice(1).join(':'); return this.fo._V.re(); }
    if (n === 'st') { this.c.toque(5); this.st()[z[0]] = z.slice(1).join(':'); return this.refaz(); } if (n === 'abre') { const e = this.st(), k = z[0], v = z.slice(1).join(':'); this.c.toque(5); e[k] = e[k] === v ? '' : v; return this.refaz(); }
  }
  digita(ev) { const k = ev.target.dataset?.campo1; if (!k) return; const V = this.fo?.contains(ev.target) ? this.fo._V : this.v; if (V.digita) return V.digita(k, ev.target.value, ev.target); this.st()[k] = ev.target.value; this.refaz(); }
  /* from the left edge, a finger pulls the page away and shows the one behind */
  dedo() {
    let x0 = null, atras = null, d = 0, id = null, m = null; const el = this.el;
    el.addEventListener('pointerdown', (ev) => { const p = this.P[this._aba]; if (id != null || ev.clientX - el.getBoundingClientRect().left > 22 || p.length < 2 || this.fo || this.v.antesDeSair || this.v.voltar) return; id = ev.pointerId; x0 = ev.clientX; d = 0; m = Gesto.mede(0, ev.timeStamp); });
    el.addEventListener('pointermove', (ev) => { if (x0 == null || ev.pointerId !== id) return; d = Math.max(0, ev.clientX - x0); m.poe(d, ev.timeStamp); if (d < 8 && !atras) return; if (!atras) { const p = this.P[this._aba], V = this.v; atras = this.faz(p[p.length - 2]); this.v = V; atras.inert = true; el.insertBefore(atras, this.pag); atras.querySelector('.rolaS').scrollTop = atras._q.y || 0; this.desenha(atras); } this.pag.style.transform = `translateX(${d}px)`; atras.style.transform = `translateX(${-24 + 24 * d / this.larg}%)`; });
    const solta = (ev) => {
      if (x0 == null || ev.pointerId !== id) return; x0 = id = null; if (!atras) return; const a = atras, p = this.pag, W = this.larg, v = ev.type === 'pointerup' ? m.v(ev.timeStamp) : 0, vai = ev.type === 'pointerup' && Gesto.pousa(d, v) > W * 0.5, de = d, ate = vai ? W : 0; atras = null;
      const fim = () => { if (vai) { p.remove(); this.P[this._aba].pop(); this.assume(a); } else { a.remove(); p.style.transform = ''; } }; if (this.quieto) return fim();
      Gesto.solta(p, (x) => ({ transform: `translateX(${x}px)` }), de, ate, v, { resposta: 0.32, fica: vai }).onfinish = fim; if (!vai) p.style.transform = ''; Gesto.solta(a, (x) => ({ transform: `translateX(${-24 + 24 * x / W}%)` }), de, ate, v, { resposta: 0.32, fica: true });
    };
    el.addEventListener('pointerup', solta); el.addEventListener('pointercancel', solta);
  }
  /* ---- pictures ---- drawn a few at a time, so a page opens in the frame of the tap */
  desenha(d = this.pag) {
    if (!d) return; const E = this.livro.E, parado = this.c.props.parado, caixa = this.el.getBoundingClientRect(), refaz = d._refaz ||= () => { if (d._pede || !d.isConnected) return; d._pede = true; requestAnimationFrame(() => { d._pede = false; um(); }); };
    const um = () => {
      const L = [...d.querySelectorAll('canvas[data-fig]:not([data-ok]),canvas[data-corpo]:not([data-ok])')].map((t) => [t, t.getBoundingClientRect()]).filter(([t, r]) => parado || r.top < caixa.bottom + 200 && r.bottom > caixa.top - 200).sort((a, b) => a[1].top - b[1].top); let gasto = performance.now();
      for (const [t] of L) { const q = t.dataset.corpo && (this.corpos.get(t.dataset.corpo) || d._corpos?.get(t.dataset.corpo)); if (q && !parado && !d._viu && !this.c._fotos?.has(this.c.chaveCorpo(q))) { requestAnimationFrame(() => requestAnimationFrame(() => { d._viu = true; um(); })); return; }   /* a body not drawn yet does not hold the page back */
        const ok = t.dataset.corpo ? this.c.corpos(t, q, refaz) : this.c.mini(t, E[t.dataset.fig] || this.ex(t.dataset.fig), refaz, +t.dataset.l, false, +t.dataset.w, !!t.dataset.p); if (!ok) return; t.dataset.ok = 1; t._antes = 0; if (!parado && performance.now() - gasto > 9) { refaz(); return; } }
    };
    this.filme(d); d._corpos = new Map(this.corpos); d.querySelector('.rolaS')?.addEventListener('scroll', refaz, { passive: true }); um();
  }
  /* the movement itself, for as long as it is on the screen */
  filme(d) {
    const T = [...d.querySelectorAll('canvas[data-filme1]')]; if (!T.length || d._filme) return; d._filme = true; const esc = this.c.props.escuro, parado = this.quieto; let t0 = 0;
    const quadro = (t) => { d._filme = d.isConnected; if (!d.isConnected) return; if (d.closest('[inert]') && !parado) { requestAnimationFrame(quadro); return; } if (!t0) t0 = t; let falta = false; T.forEach((x) => { if (!x.isConnected) return; const e = this.ex(x.dataset.filme1), r = Catalogo.receita(e.linha), v = x.getBoundingClientRect(), fora = v.bottom < 0 || v.top > innerHeight; if (fora && x.dataset.ok) return; const u = parado ? Catalogo.pose(e.linha) : Boneco.momento(r, (t - t0) / 1000), refaz = () => parado && requestAnimationFrame(quadro), M = this.c.comCarga(e, u, 390, refaz); if (M && Figura.mostra(x, M.r, u, { ...M, r: undefined, W: x.clientWidth || this.larg, H: x.clientHeight || 230, margem: 0.05, fresta: 2, pe: 0, cor: esc ? '#CDB79F' : '#CBB398', laranja: esc ? '#F2703B' : '#E04E14', tom: esc ? 'escuro' : 'claro', placas: e.barra != null ? this.c.somaFig(e, e.kg) : [], cinto: { placas: e.cinto ? this.c.noCinto(e.kg) : [], giro: 0 }, kg: this.c.quilos(e.kg), refaz })) x.dataset.ok = 1; else falta = true; }); if (!parado) requestAnimationFrame(quadro); };
    if (this.c.props.parado) quadro(0); else requestAnimationFrame(quadro);
  }
  /* ---- what comes over a page ---- */
  /* a few questions in a row stay in one sheet, which takes the size of each answer */
  fluxo(nome, e = {}) { const faz = () => { const V = Fluxos[nome](this, e); V.e = e; V.re = faz; this.folha(V); }; faz(); }
  folha(V) {
    const tinha = this.fo, h = tinha?.offsetHeight, y = tinha ? Math.max(0, Gesto.onde(tinha)) : 0; this.c.toque(6); const d = document.createElement('section'); d.className = 'folha folhaS ' + (V.cls || ''); d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', V.titulo); d._V = V;
    d.innerHTML = `<span class="alca" aria-hidden="true"></span><h2>${V.titulo}</h2>${V.sub ? `<p class="sobS">${V.sub}</p>` : ''}${V.html || ''}${V.botao ? this.botao(V.botao[0], V.botao[1], V.botao[2] || 'cheio') : ''}${V.link ? `<div class="links depois"><button type="button" class="segunda toca" data-a="${V.link[1]}">${V.link[0]}</button></div>` : ''}`;
    if (!tinha) { this._foco = document.activeElement; this.veu = document.createElement('button'); this.veu.type = 'button'; this.veu.className = 'veu'; this.veu.dataset.a = 'fecha'; this.veu.setAttribute('aria-label', this.t('Fechar')); this.el.appendChild(this.veu); this.pag.inert = this.docaEl.inert = true; } else { tinha.remove(); }
    this.el.appendChild(d); this.fo = d; if (tinha && !this.quieto) { d.style.animation = 'none'; const n = d.offsetHeight; if (y > 1) Gesto.solta(d, (q) => ({ transform: `translateY(${q}px)` }), y, 0); d.animate([{ height: h + 'px', overflow: 'hidden' }, { height: n + 'px', overflow: 'hidden' }], { duration: 420, easing: 'cubic-bezier(.22,1,.36,1)' }); }
    this.puxa(d); V.depois?.(d); this.desenha2(d); d.tabIndex = -1; (d.querySelector('[autofocus]') || d).focus({ preventScroll: true });
  }
  desenha2(d) { const q = d; q._corpos = this.corpos; this.desenha(q); }
  puxa(f) { Gesto.folha(f, f.querySelector('.alca'), { veu: () => this.fo === f ? this.veu : null, quieto: () => this.quieto, fecha: (v) => { this._solto = v; this.fecha(); this._solto = 0; } }); }
  /* the page behind answers again in the instant the sheet begins to leave */
  fecha(ja) {
    const f = this.fo, v = this.veu; if (!f) return; if (!ja && f._V.antes?.() === false) return; this.fo = this.veu = null; if (this.pag) this.pag.inert = false; if (this.docaEl) this.docaEl.inert = false; if (this._foco?.isConnected) this._foco.focus({ preventScroll: true });
    if (ja || this.quieto) { f.remove(); v.remove(); return; } const y = Math.max(0, Gesto.onde(f)), claro = +getComputedStyle(v).opacity; f.inert = v.inert = true; f.style.pointerEvents = v.style.pointerEvents = 'none'; f.style.animation = v.style.animation = 'none';
    v.animate({ opacity: [claro, 0] }, { duration: 220, easing: 'ease-out', fill: 'forwards' }); Gesto.solta(f, (q) => ({ transform: `translateY(${q}px)` }), y, f.offsetHeight + 8, this._solto || 0, { resposta: 0.3, fica: true }).onfinish = () => { f.remove(); v.remove(); };
  }
  avisa(txt, desfaz, rot) {
    this._av?.remove(); clearTimeout(this._at); const d = this._av = document.createElement('div'); d.className = 'avisoS'; d.setAttribute('role', 'status'); d.innerHTML = `<span>${txt}</span>${desfaz ? `<button type="button" class="toca">${rot || this.t('Desfazer')}</button>` : ''}`; if (desfaz) d.querySelector('button').onclick = () => { d.remove(); desfaz(); };
    this.el.appendChild(d); const some = () => { if (this.quieto) d.remove(); else d.animate({ opacity: [1, 0], transform: ['none', 'translateY(12px)'] }, { duration: 180, fill: 'forwards' }).onfinish = () => d.remove(); }; this._at = setTimeout(some, rot ? 15000 : desfaz ? 6000 : 2800);
  }
}
const MES = [['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'], ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']];
const SEM_DIA = [['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'], ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']];
const MUSC_NOME = { peito: ['Peito', 'Chest'], dorsal: ['Costas', 'Back'], deltoide: ['Ombros', 'Shoulders'], gluteo: ['Glúteos', 'Glutes'], abdomen: ['Abdômen', 'Abs'], trapezio: ['Trapézio', 'Traps'], lombar: ['Lombar', 'Lower back'], manguito: ['Manguito rotador', 'Rotator cuff'], biceps: ['Bíceps', 'Biceps'], triceps: ['Tríceps', 'Triceps'], antebraco: ['Antebraço', 'Forearms'], quadriceps: ['Quadríceps', 'Quads'], posterior: ['Posterior da coxa', 'Hamstrings'], panturrilha: ['Panturrilha', 'Calves'], tibial: ['Canela', 'Shins'], adutor: ['Adutores', 'Adductors'], abdutor: ['Abdutores', 'Abductors'], flexor: ['Flexores do quadril', 'Hip flexors'], obliquo: ['Oblíquos', 'Obliques'], pescoco: ['Pescoço', 'Neck'] };
const ICONES = { sobe: 'M12 19V6M6.5 11.5L12 6l5.5 5.5', desce: 'M12 5v13M6.5 12.5L12 18l5.5-5.5', progresso: 'M6 19v-6M12 19V5M18 19v-9', esq: 'M14.5 6l-6 6 6 6', dir: 'M9.5 6l6 6-6 6', vai: 'M5 12h14M13 6l6 6-6 6', volta: 'M14.5 5.5L8 12l6.5 6.5', busca: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L20 20', mais: 'M12 5v14M5 12h14', menos: 'M5 12h14', x: 'M6.5 6.5l11 11M17.5 6.5l-11 11', calendario: 'M5 6.5h14a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7.5a1 1 0 0 1 1-1zM8 3.5v5M16 3.5v5M4 11h16', envia: 'M12 15V4M7.5 8L12 3.5 16.5 8M5 12.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6.5', baixa: 'M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 19.5h14', pena: 'M4.5 19.5l1-4.1L16 4.9a1.9 1.9 0 0 1 2.7 0l.4.4a1.9 1.9 0 0 1 0 2.7L8.6 18.5zM13.8 7.2l3 3', troca: 'M7.5 4L4 7.5 7.5 11M4 7.5h13M16.5 13l3.5 3.5-3.5 3.5M20 16.5H7', lixo: 'M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7M10.3 11v5M13.7 11v5', visto: 'M5.5 12.5l4.3 4.3L18.5 7.8', ajustes: 'M5 7h8M17 7h2M5 12h2M11 12h8M5 17h6M15 17h4M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM9 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM13 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', pontos: 'M6 12h.01M12 12h.01M18 12h.01', sino: 'M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5H5zM10 20.5h4', cabo: 'M4 9h16M4 15h16', desfaz: 'M8 5L4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11h-4', link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1', arquivo: 'M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10.5A.5.5 0 0 1 6.5 20V4a.5.5 0 0 1 .5-.5zM13.5 3.5V8H18', cadeado: 'M6.5 11h11v8.5h-11zM8.5 11V8a3.5 3.5 0 0 1 7 0v3', pessoa: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20a7 7 0 0 1 14 0', info: 'M12 11v5.5M12 7.5h.01M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', copia: 'M9 9h10v11H9zM5 15V4h10', lista: 'M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01', alerta: 'M12 9v4.5M12 17h.01M12 4L2.8 19.5h18.4z' };
/* where each page lives */
const ABA = { progresso: 1, forca: 1, volume: 1, recordes: 1, revisao: 1, perfil: 1, estagio: 1, exercicio: 1, historico: 2, sessao: 2, series: 2, treino: 3, editor: 3, ajuste: 3, biblioteca: 3, auditoria: 3, atualizacao: 3, ajustes: 0, criar: 0, pergunta: 0, montando: 0, proposta: 0, montar: 0, importar: 0, colar: 0, assistente: 0, vincula: 0, buscaEx: 0, buscaUm: 0, privacidade: 0, recupera: 0, falha: 0, entrada: 0, recebido: 0, inicio: 0 };
