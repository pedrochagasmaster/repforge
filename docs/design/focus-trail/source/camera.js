/* One scene, two distances: an exercise opens on the person, and the camera comes in to the load. Methods of the prototype's
   component; draw.js takes the camera in its option `lente`. */
class Camera {
  /* One scene, two distances. An exercise opens on the person doing it; while the bar goes up the camera comes in, and stops on
     the plates you have to load. Same bar, same plates, same angle: the two pictures meet at the same millimetre. */
  mira(e, r, J, W, u = 0) {
    const [k, ox, oy] = this.largo(e, W), soma = (a, b) => a.map((x, i) => x + b[i]), tem = (...L) => L.some((n) => r.pecas.includes(n));
    if (e.halter) { const q = [J.L.gr, J.R.gr].sort((a, b) => Cena.olha(...b)[0] - Cena.olha(...a)[0])[0]; return { q: Cena.olha(...q), k: 0.6, em: [ox, oy - 62] }; }
    if (e.barra != null && J.barra && tem('barra', 'smith', 'trap', 'log')) return { q: Cena.olha(...soma(J.barra, [r.curta || r.ondulada ? 330 : 655, 0, 0])), k, em: [ox, oy], junta: !tem('log') };
    const d = e.barra != null && tem('landmine', 'garfo', 'manche') && Boneco.anilhasEm(r, u); if (d) return { q: Cena.olha(...d), k, em: [ox + 14 * k, oy + 2 * k] };
    if (tem('placa')) return { q: Cena.olha(...J.L.gr), k, em: [ox, oy] };
    const v = this.encosta(e, r); return { q: v.onde[0], k, em: [ox, oy], junta: true, carga: v };
  }
  longe(tela, z, u, refaz, q = this._quadro) {
    const e = q.e, r = Catalogo.receita(e.linha), [, , , L, A] = this.largo(e, q.W), esc = this.props.escuro, J = Boneco.pose(r, u), m = this.mira(e, r, J, q.W, u), [x, y] = m.q, lado = m.carga ? this.aoLado(e, q.kg, m, refaz, q) : 0; if (lado === null) return false; tela.style.setProperty('--corte', Math.round(Math.min(1, z * 5, (1 - z) * 12) * 30) + 'px');
    return Figura.mostra(tela, r, u, { W: L, H: A, larg: q.W * (this.props.altura <= 690 ? this.palcoVezes() * 0.9 : 1) - 30, margem: 0.01, pe: A > 300 ? 58 : 12, chaoFixo: true, menor: 1500, junto: m.carga?.junto, atras: lado ? (c, k, tx, ty) => lado(c, k, tx, ty, z) : null, cor: esc ? '#CDB79F' : '#CBB398', laranja: esc ? '#F2703B' : '#E04E14', tom: esc ? 'escuro' : 'claro', placas: e.barra != null ? this.somaFig(e, q.kg) : [], cinto: { placas: [], giro: 0 }, kg: this.quilos(q.kg), refaz,
      lente: this.marco(tela, (k, tx, ty, d) => { const F = m.k * d, kz = k * Math.pow(F / k, z), w = Math.abs(F - k) < 1e-6 ? z : (kz - k) / (F - k), ax = tx + k * x, ay = ty + k * y, px = ax + (m.em[0] * d - ax) * w, py = ay + (m.em[1] * d - ay) * w; return [kz, px - kz * x, py - kz * y]; }) });
  }
  temLente(e) { return e && !e.corpo2d && !!(Catalogo.receita(e.linha)?.pecas); }
  lente(perto, refaz, parado) {
    const s = this._quadro, tela = document.querySelector('[data-longe="' + s.cid + '"]'); if (!tela) return true;
    const fixa = this.props.camera, poe = (a, b) => { tela.style.opacity = a; perto.style.opacity = b; };
    if (!this.temLente(s.e)) { this._lente = null; poe(0, 1); return true; }
    if (fixa !== '' && fixa != null) { const z = +fixa; poe(z < 1 ? 1 : 0, z < 1 ? 0 : 1); if (z < 1) this.longe(tela, z, Catalogo.pose(s.e.linha), refaz); return z >= 1; }
    const c = this._lente; if (!c || c.ex !== s.e.id) this._lente = { ex: s.e.id, kg: s.kg, fase: !parado && s.chega ? 'longe' : 'perto', h: 0, t0: 420, entra: null, sai: null };
    const k = this._lente; if (k.fase === 'perto') { if (!k.troca) poe(0, 1); return true; }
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
        k.fase = 'perto'; k.pediu = false; k.troca = true; this.pinta(); perto.style.opacity = 1; const junta = this.mira(s.e, r, Boneco.pose(r, 0), s.W).junta, some = (ms) => { tela.style.opacity = 0; tela.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'ease-in' }); };
        if (!junta) some(260); perto.animate([{ opacity: 0 }, { opacity: 1 }], { duration: junta ? 170 : 260, easing: 'ease-out' }).onfinish = () => { if (junta && k.fase === 'perto') some(200); k.troca = false; }; this._rodando = false; return;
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
    Object.assign(k, { fase: 'longe', troca: false, pediu: true, h: 0, t0: 760, entra: null, sai: 120, kg: s.kg });
    this.longe(tela, 1, 0, () => {}); tela.style.opacity = 1; perto.style.opacity = 0; perto.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170 }); this.roda(() => {});
  }
}
