/* What Taurifer asks when it cannot predict yet, the rest it learns, and erasing with a way back, as methods of the prototype's
   component. It expects this.est(), this.passa() and the other methods of the prototype. */
class QuandoFalta {
  /* When Taurifer lacks something, it asks for that one thing here, with the keys and the number the lifter already uses.
     falta: what is missing (jeito, somado, peso, passo). manual: the lifter picks the load. velhas: old sets that cannot be used. */
  completa(e, sei = {}, corpo) {
    const r = sei[e.id] || {}, x = { ...e }; if (e.corpo > 1 && corpo && e.falta) x.corpo = corpo;
    if (e.falta && r[e.falta] !== undefined) {
      const v = r[e.falta]; x.falta = null; x.sabido = true;
      if (v === null) { x.velhas = 'pulou'; x.forca = null; }
      else if (e.falta === 'jeito') x.lado = v === 'um';
      else if (e.falta === 'somado') { if (v === 'soma') Object.assign(x, { kg: e.kg / 2, forca: e.forca / 2, hist: e.hist.map((k) => k / 2) }); }
      else if (e.falta === 'passo') x.passo = v;
    }
    if (e.manual && r.auto) { x.manual = false; x.faixaR = null; }
    if ((x.manual || x.velhas)) x.reps = x.faixaR ? x.faixaR[0] : x.reps || 10;
    return x;
  }
  sabe(id, campo, v, volta, i) {
    const s = this.est(), { volta: _, ...antes } = s; this.toque(12);
    this.passa({ sei: { ...s.sei, [id]: { ...(s.sei || {})[id], [campo]: v } }, kg: null, digita: null, volta: { txt: volta, antes: { ...antes, sei: { ...s.sei } } } }, i);
  }
  /* the question that stands where the prediction would be */
  pergunta(e) {
    const s = this.est(), n = this.num.bind(this), op = (L, f) => L.map(([rot, v], i) => ({ pontos: [], classe: 'chip toca so palavra', rot, aria: rot, escolher: () => f(v, i) })), diz = (v, i) => this.sabe(e.id, e.falta, v, 'Mudar resposta', i);
    const q = {
      jeito: { voz: 'Os dois lados juntos ou um de cada vez?', opcoes: op([['Juntos', 'dois'], ['Um de cada vez', 'um']], diz) },
      somado: { voz: 'Os ' + n(e.kg) + ' kg da última vez eram em cada mão?', opcoes: op([['Em cada mão', 'cada'], ['Os dois somados', 'soma']], diz) },
      passo: { voz: 'De quanto em quanto esta pilha sobe?', opcoes: op(this.lb ? [['2,5 kg', 2.5], ['5 kg', 5], ['10 kg', 10], ['15 kg', 15]] : [['1 kg', 1], ['2,5 kg', 2.5], ['5 kg', 5], ['10 kg', 10]], diz) },
      peso: { voz: 'Quanto você pesa hoje?', botao: ['É isso', () => { this._base.pesoCorpo = s.pesoCorpo; diz(s.pesoCorpo); }] }
    }[e.falta];
    return { ...q, base: e.falta === 'peso' ? 'Aqui o seu corpo faz parte da carga.' : 'Com isso eu consigo prever as suas séries.', pula: () => diz(null) };
  }
  /* The rest a lifter keeps choosing becomes the rest of the exercise. */
  folga(e) { return (this.est().padrao || {})[e.id] ?? e.descanso; }
  quer(s, e) { return this.folga(e) + (s.adj || 0); }
  mexe(resto) { const s = this.est(); this.setState({ resto, total: Math.max(s.total, resto), ...(s.modo === 'descanso' ? { adj: (s.adj || 0) + resto - s.resto } : {}) }); }
  aprendeuDescanso(s, e) { const q = Math.round(this.quer(s, e) / 5) * 5; return s.modo === 'descanso' && s.adj && Math.abs(((s.ritmo || {})[e.id] ?? -99) - q) < 3 ? q : null; }
  fechaDescanso(s, e) { if (s.modo !== 'descanso') return {}; const q = Math.round(this.quer(s, e) / 5) * 5, novo = this.aprendeuDescanso(s, e); return { adj: 0, ritmo: { ...s.ritmo, [e.id]: s.adj ? q : null }, ...(novo && s.soHoje !== e.id ? { padrao: { ...s.padrao, [e.id]: novo } } : {}) }; }
  /* Leaving without saving. Nothing is really gone until the lifter leaves the screen, so there is nothing to confirm. */
  apaga() { const s = this.est(), dor = Object.keys(s.dor || {}).length; this.toque(20); this.passa({ modo: 'apagado', folha: null, conf: null, resto: null, kg: null, volta: null, motivo: dor ? 'Dor' : s.motivo || null, antesDe: { ...s, folha: null, min: null, motivo: null } }); }
}
