/* One scene, two distances: an exercise opens on the person, and the camera comes in to the load. Methods of the prototype's
   component; draw.js takes the camera in its option `lente`. */
class Camera {
  /* One scene, two distances. An exercise opens on the person doing it; while the bar goes up the camera comes in, and stops on
     the plates you have to load. Same bar, same plates, same angle: the two pictures meet at the same millimetre. */
  mira(e, r, J, W, u = 0) {
    const [k, ox, oy] = this.largo(e, W), soma = (a, b) => a.map((x, i) => x + b[i]), tem = (...L) => L.some((n) => r.pecas.includes(n));
    if (e.halter) { const q = [J.L.gr, J.R.gr].sort((a, b) => Cena.olha(...b)[0] - Cena.olha(...a)[0])[0], [x, y] = Cena.olha(...q); return { q: [x, y + 103], k, em: [ox, oy] }; }
    if (e.barra != null && J.barra && tem('barra', 'smith', 'trap', 'log')) return { q: Cena.olha(...soma(J.barra, [r.curta || r.ondulada ? 330 : 655, 0, 0])), k, em: [ox, oy], junta: !tem('log') };
    const d = e.barra != null && tem('landmine', 'garfo', 'manche') && Boneco.anilhasEm(r, u); if (d) return { q: Cena.olha(...d), k, em: [ox + 14 * k, oy + 2 * k] };
    if (tem('placa')) return { q: Cena.olha(...J.L.gr), k, em: [ox, oy] };
    const { em, r: rc, eixo } = this.carga(e); if (eixo) return { q: Cena.olha(...soma(Boneco.eixoEm(Boneco.pose(rc, u), rc), [Boneco.EIXO, 0, 0])), k, em: [ox, oy], junta: true, r: rc };
    const alto = e.pilha ? Cena.CHAO : 620, onde = em.map(({ o, perto }) => Object.assign(Cena.olha(o[0], o[1], alto), { perto })); return { q: onde[0], k, em: [ox, oy], junta: true, onde };
  }
  longe(tela, z, u, refaz, q = this._quadro) {
    const e = q.e, [, , , L, A] = this.largo(e, q.W), esc = this.props.escuro, r0 = Catalogo.receita(e.linha), J = Boneco.pose(r0, u), m = this.mira(e, r0, J, q.W, u), [x, y] = m.q, r = m.r || (m.onde ? this.carga(e).r : r0), some = (a, b) => { const t = Math.max(0, Math.min(1, (z - a) / (b - a))); return t * t * (3 - 2 * t); };
    let cena; if (q === this._quadro && this._cena?.ex === e.id) cena = this._cena; else { const G = this._paradas2 ||= new Map(), n = [e.id, q.kg, q.base, this.lb, q.W].join('|'); cena = G.get(n); if (!cena) { if (G.size > 3) G.delete(G.keys().next().value); G.set(n, cena = this.arma(e, q.kg, q.base ?? q.kg, q.W)); } }
    if (!Cena.pronta(cena, URLS, refaz)) return false; this.corte(tela, e, z);
    /* The person and the machine fade while the camera passes them; the load is already there behind, the same one of the near view. When the camera stops there is nothing left to change. */
    const atras = (c, k, tx, ty) => { const a = m.junta ? z > 0 || m.onde ? 1 : 0 : some(0.3, 0.8); if (a) this.porCarga(c, e, cena, m.onde || [m.q], k, tx, ty, m.onde ? 1 - z : null, a); };
    return Figura.mostra(tela, r, u, { como: m.r || r0, W: L, H: A, larg: Math.min(L, (q.W - 20) / this.palcoEscala()) - 8, margem: 0.01, pe: 14, chaoFixo: true, menor: 1500, junto: (m.onde || m.r) && this.carga(e).junto, vulto: 1 - some(0.42, 0.9), atras, cor: esc ? '#CDB79F' : '#CBB398', laranja: esc ? '#F2703B' : '#E04E14', tom: esc ? 'escuro' : 'claro', placas: e.barra != null ? this.somaFig(e, q.kg) : [], cinto: { placas: [], giro: 0 }, kg: this.quilos(q.kg), refaz,
      lente: this.marco(tela, (k, tx, ty, d) => { const F = m.k * d, kz = k * Math.pow(F / k, z), w = Math.abs(F - k) < 1e-6 ? z : (kz - k) / (F - k), ax = tx + k * x, ay = ty + k * y, px = ax + (m.em[0] * d - ax) * w, py = ay + (m.em[1] * d - ay) * w; return [kz, px - kz * x, py - kz * y]; }) });
  }
  /* paints the load of a machine behind the picture that is already on the canvas; what stands nearer than the person goes over it */
  porCarga(c, e, cena, onde, k, tx, ty, chao, a = 1) {
    const f = this._folhaC ||= document.createElement('canvas'), { width: w, height: h } = c.canvas; if (f.width !== w || f.height !== h) { f.width = w; f.height = h; } const g = f.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h);
    const um = (d, p) => { if (chao != null) this.chaoDe(d, e, k, tx + k * p[0], ty + k * p[1], chao); Cena.pinta(d, cena, MAPA, k, tx + k * p[0], ty + k * p[1]); }; onde.filter((p) => p.perto).forEach((p) => um(c, p)); onde.filter((p) => !p.perto).forEach((p) => um(g, p));
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'destination-over'; c.globalAlpha = a; c.drawImage(f, 0, 0); c.restore();
  }
  /* the machine with its load where it stands, as in the workout: for the pictures large enough to show it */
  comCarga(e, u, W, refaz) {
    const r = Catalogo.receita(e.linha), nada = { r }; if (!this.temLente(e) || e.halter || e.barra == null && !e.pilha) return nada; const m = this.mira(e, r, Boneco.pose(r, u), W, u); if (m.r) return { r: m.r, como: m.r, junto: this.carga(e).junto }; if (!m.onde) return nada;
    const G = this._comCarga ||= new Map(), n = [e.id, e.kg, this.lb].join('|'); let cena = G.get(n); if (!cena) { if (G.size > 6) G.delete(G.keys().next().value); G.set(n, cena = this.arma(e, e.kg, e.kg, W)); } if (!Cena.pronta(cena, URLS, refaz)) return null;
    return { r: this.carga(e).r, como: r, junto: this.carga(e).junto, atras: (c, k, tx, ty) => this.porCarga(c, e, cena, m.onde, k, tx, ty, 1) };
  }
  temLente(e) { return e && !e.corpo2d && !!(Catalogo.receita(e.linha)?.pecas); }
  lente(perto, refaz, parado) {
    const s = this._quadro, tela = document.querySelector('[data-longe="' + s.cid + '"]'); if (!tela) return true;
    const fixa = this.props.camera, poe = (a, b) => { tela.style.opacity = a; perto.style.opacity = b; };
    if (!this.temLente(s.e)) { this._lente = null; poe(0, 1); return true; } if (!s.corpo) this.cenaDe(s, parado);
    if (fixa !== '' && fixa != null) { const z = +fixa; poe(z < 1 ? 1 : 0, z < 1 ? 0 : 1); if (z < 1) this.longe(tela, z, Catalogo.pose(s.e.linha), refaz); return z >= 1; }
    const c = this._lente; if (!c || c.ex !== s.e.id) this._lente = { ex: s.e.id, kg: s.kg, fase: !parado && s.chega ? 'longe' : 'perto', h: 0, t0: 420, entra: null, sai: null };
    const k = this._lente; if (k.fase === 'perto') { poe(0, 1); return true; }
    if (k.fase === 'parada') { if (k.kg !== s.kg || !parado) { k.fase = 'perto'; poe(0, 1); return true; } poe(1, 0); this.longe(tela, 0, Catalogo.pose(s.e.linha), refaz); return false; }   /* without motion: one picture or the other */
    if ((k.kg !== s.kg || !s.chega && !k.pediu) && k.entra == null) k.entra = k.h; k.kg = s.kg;                 /* touched the load: that is what you want to see */
    if (k.de && !k.h) this.parada(tela, this.chaveUm(s.e, s.kg, s.W), () => this.longe(tela, 0, k.de, refaz)); poe(1, 0); this.roda(refaz); return false;
  }
  roda(refaz) {
    if (this._rodando) return; this._rodando = true;
    const suave = (x) => x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (x * (6 * x - 15) + 10); let antes = 0; const quadro = (tt) => {
      const k = this._lente, s = this._quadro, tela = s && document.querySelector('[data-longe="' + s.cid + '"]'), perto = s && document.querySelector('[data-cena="' + s.cid + '"]');
      if (!k || k.fase === 'perto' || !tela || !perto || !this.temLente(s.e) || k.ex !== s.e.id) { this._rodando = false; return; }
      k.h += Math.min(90, tt - (antes || tt)); antes = tt;                                                       /* its own clock: a slow phone takes longer, it never skips */
      const agora = k.h, r = Catalogo.receita(s.e.linha), R = r.ritmo || [1.9, 0.25, 1.15, 0.55], T = R[0] + R[1] + R[2] + R[3], h = (agora - k.t0) / 1000, reps = k.pediu ? 2 : 1;
      if (k.entra == null && h > T * (reps - 1) + R[0] + R[1]) k.entra = agora;
      const sai = k.sai == null ? 0 : 1 - suave((agora - k.sai) / 620), entra = k.entra == null ? 0 : suave((agora - k.entra) / 980), z = Math.max(sai, entra), u = h > 0 && h < T * reps ? Boneco.momento(r, h) : k.de ? k.de * (1 - suave(agora / 760)) : 0;
      if (!this.longe(tela, z, u, refaz)) k.h = 0;
      if (entra >= 1) {
        k.fase = 'perto'; k.pediu = false; this._rodando = false; this.pinta(); return;
      }
      requestAnimationFrame(quadro);
    };
    requestAnimationFrame(quadro);
  }
  /* a touch on the load steps back and shows two reps; another touch comes back at once */
  afasta() {
    const s = this._quadro, k = this._lente; if (!k || !this.temLente(s.e)) return;
    if (this.props.parado || globalThis.matchMedia?.('(prefers-reduced-motion:reduce)').matches) { k.fase = k.fase === 'parada' ? 'perto' : 'parada'; k.kg = s.kg; this.pinta(); return; }
    if (k.fase !== 'perto') { if (k.entra == null) k.entra = k.h; return; }
    const perto = document.querySelector('[data-cena="' + s.cid + '"]'), tela = document.querySelector('[data-longe="' + s.cid + '"]'); if (!perto || !tela) return;
    Object.assign(k, { fase: 'longe', pediu: true, h: 0, t0: 760, entra: null, sai: 120, kg: s.kg });
    this.longe(tela, 1, 0, () => {}); tela.style.opacity = 1; perto.style.opacity = 0; this.roda(() => {});
  }
}
