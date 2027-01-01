/* The body on the stage, as methods of the prototype's component. It uses the figures and expects this._quadro, this.props and this.est(). */
class CorpoNoPalco {
  /* No load: the body takes the place of the load on the stage, and its colour. With a belt, the plates are the load again. */
  noCinto(kg) { kg = Math.round(this.quilos(kg) / 1.25) * 1.25; let r = kg; const p = []; [20, 15, 10, 5, 2.5, 1.25].forEach((x) => { while (r >= x - 0.001) { p.push(x); r -= x; } }); return p; }
  tom(a, b, t) { const h = (x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16)), A = h(a), B = h(b); return 'rgb(' + A.map((x, i) => Math.round(x + (B[i] - x) * t)).join(',') + ')'; }
  boneco(tela, e, o) {
    const r = o.r || Catalogo.receita(e.linha), leva = e.passo && !e.ajuda, esc = this.props.escuro, claro = esc ? '#CDB79F' : '#CBB398', escura = esc ? '#EFE9DF' : '#2B2621', tinta = o.sombra ? this.tom(claro, escura, o.sombra) : leva ? (esc ? '#CDB79F' : '#CBB398') : esc ? '#EFE9DF' : '#2B2621', fogo = esc ? '#F2703B' : '#E04E14';
    return Figura.mostra(tela, r, o.u, { margem: 0.02, fresta: 2.2, cor: tinta, laranja: o.calor == null ? fogo : this.tom(tinta, fogo, o.calor), placas: e.barra != null ? this.somaFig(e, o.kg ?? e.kg) : [], tom: esc ? 'escuro' : 'claro', cinto: { placas: e.cinto ? this.noCinto(o.kg ?? e.kg) : [], giro: o.giro || 0 }, lente: this.marco(tela), ...o, kg: this.quilos(o.kg ?? e.kg), r: undefined });
  }
  /* faz: gets into position, and shows one rep when the exercise begins. segura: holds, and the muscle heats up. corre: runs. descansa: sits down. */
  corpo(t, refaz, parado) {
    const s = this._quadro, e = s.e, W = s.W * this.palcoVezes(), agora = performance.now(), alvo = e.id + '.' + (s.corpo === 'descansa' ? 'descansa' : 'faz');
    let c = this._corpo; const novo = !c || c.ex !== e.id;
    if (novo) c = this._corpo = { ex: e.id, pose: alvo, t0: s.corpo === 'faz' && !s.feitas && e.tipo !== 'tempo' && e.tipo !== 'longo' ? agora + 700 : null, giro: 0, vg: 0, kg: s.kg, sombra: s.pesa ? 1 : 0, de: this._vindo && s.corpo === 'faz' ? Catalogo.pose(e.linha) : 0, cor: this._vindo && !parado && !(e.passo && !e.ajuda) ? 0 : null };   /* from the list, the body darkens as it grows: here it is the load */ this._vindo = false;
    if (parado) c.sombra = s.pesa ? 1 : 0;
    if (c.kg !== s.kg) { c.kg = s.kg; c.vg += 1.5; }                                                        /* the hand that hangs a plate sets it swinging */
    const pinta = () => {
      const q = this._quadro, tela = document.querySelector('[data-cena="' + q.cid + '"]'), k = this._corpo; if (!tela || !q.e || !k) return false;
      const r = Catalogo.receita(q.e.linha), alto = (r.movel || []).filter(([n]) => n === 'fixa' || n === 'argolas'), dorme = k.pose.endsWith('descansa'), T = (r.ritmo || [1.9, 0.25, 1.15, 0.55]).reduce((a, b) => a + b, 0), d = k.t0 == null ? -1 : (performance.now() - k.t0) / 1000, h = this.tempoDe(), conta = q.corpo === 'segura' && h > 0;
      if (d >= T) k.t0 = null;
      const corre = q.e.tipo === 'longo', u = corre ? (!parado && conta ? Boneco.momento(r, h) : Catalogo.pose(q.e.linha)) : d >= 0 && d < T ? Boneco.momento(r, d) : d < 0 && k.t0 != null && k.de ? k.de * (0.5 + 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, 1 + d / 0.7)))) : 0;
      return this.boneco(tela, q.e, { W, H: 300, larg: s.W * (this.palcoVezes() > 1.5 ? this.palcoVezes() * 0.9 : 1) - 16, u: dorme ? 0 : u, r: dorme ? alto.length || corre || q.e.lado ? Repouso.emPe : Repouso.sentado : null, como: dorme && !alto.length ? null : r, movel: dorme ? alto : null, menor: 1230, pe: 34, kg: k.kg, giro: k.giro, sombra: k.cor == null ? k.sombra : Math.max(0.001, k.cor), calor: q.corpo === 'segura' && !corre ? Math.max(0, Math.min(1, h / (q.alvo || 1))) : null, refaz });
    };
    const roda = () => {
      if (parado || this._roda) return; this._roda = true; let antes = 0;
      const quadro = (tt) => { const k = this._corpo; if (!k) { this._roda = false; return; } const dt = Math.min(0.05, (tt - (antes || tt)) / 1000), tom = this._quadro.pesa ? 1 : 0; antes = tt; if (k.cor != null && (k.cor += dt / 0.55) >= 1) k.cor = null; k.sombra += Math.sign(tom - k.sombra) * Math.min(Math.abs(tom - k.sombra), dt / 0.4); for (let i = 0; i < 8; i++) { k.vg += (-21 * Math.sin(k.giro) - 1.7 * k.vg) * dt / 8; k.giro += k.vg * dt / 8; } if (Math.abs(k.giro) < 0.002 && Math.abs(k.vg) < 0.01) k.giro = k.vg = 0; if (!pinta()) { this._roda = false; return; } if (k.t0 != null || k.cor != null || k.vg || k.sombra !== tom || (this._quadro.corpo === 'segura' && this._quadro.e?.tipo === 'longo')) requestAnimationFrame(quadro); else if (this._quadro.corpo === 'segura') setTimeout(() => requestAnimationFrame(quadro), 200); else this._roda = false; };   /* a hold only changes colour, so five frames a second are enough */
      requestAnimationFrame(quadro);
    };
    if (c.pose !== alvo && !parado) {                                                                      /* a clean cut between two poses: the body never slides through the floor */
      if (this._corta) return; this._corta = true;
      t.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 130, easing: 'ease-in' }).onfinish = () => { this._corta = false; const q = this._quadro; if (!this._corpo || !q.corpo || !q.e || q.e.id !== this._corpo.ex) return; this._corpo.pose = q.e.id + '.' + (q.corpo === 'descansa' ? 'descansa' : 'faz'); this._corpo.t0 = null; pinta(); const z = document.querySelector('[data-cena="' + q.cid + '"]'); z?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' }); roda(); };
      return;
    }
    c.pose = alvo; if (novo && c.de) { const a = t.style.opacity; this.parada(t, this.chaveUm(e, s.kg, s.W), pinta); t.style.opacity = a; } else pinta(); roda();
  }
  /* seconds since the set began; below zero while you get into position */
  tempoDe() { const s = this.est(); return s.modo !== 'valendo' ? 0 : s.fixo != null ? s.fixo : (Date.now() - s.t0) / 1000; }
}
