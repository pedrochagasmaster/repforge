/* The rest, as a ruler of time: one mark is 5 seconds, orange is the rest still to go. Time moves it, and so can a thumb.
   It is flat ink. What makes it feel real is how it behaves: a mark grows as it comes to the middle, which is now, and shrinks as it
   leaves. More so while you hold it, and not at all while the rest is stopped. */
const Regua = (() => {
  const PX = 2, ALTO = 44, PE = 40;                                                   /* CSS px per second; height; where the marks stand */
  /* cor: [ink, orange]; z: how much of the height this phone has for it */
  const desenha = (tela, W, v, cor, z = 1) => {
    const d = Math.min(3, globalThis.devicePixelRatio || 1); if (tela.width !== Math.round(W * d)) { tela.width = Math.round(W * d); tela.height = Math.round(ALTO * d); }
    const c = tela.getContext('2d'), M = W / 2, liso = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }, anda = 1 - v.p;
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, W, ALTO); c.lineCap = 'round'; if (v.a <= 0.001) return;
    const traco = (x, h, l, cor, alfa) => { c.globalAlpha = alfa; c.strokeStyle = cor; c.lineWidth = l; c.beginPath(); c.moveTo(x, PE - l / 2); c.lineTo(x, PE - Math.max(l, h * z) + l / 2); c.stroke(); };
    for (let m = Math.max(0, Math.ceil((v.t - M / PX) / 5) * 5); m <= v.t + M / PX; m += 5) {
      const x = M + (v.t - m) * PX, q = Math.abs(x - M), abre = liso(v.a * 1.7 - q / M * 0.7), onda = Math.exp(-((q / (17 + 7 * v.m)) ** 2)) * (0.35 + 0.65 * anda), falta = m <= v.t;
      traco(x, abre * ((m % 30 ? 8 : 15) + (11 + 6 * v.m) * onda), 2, cor[falta ? 1 : 0], abre * liso((M - q - 6) / 90) * liso((q - 1.5) / 3) * (falta ? 0.45 + 0.55 * anda : 0.24));
    }
    traco(M, liso(v.a * 1.7) * (31 + 5 * v.m), 3, cor[0], liso(v.a * 2) * (0.6 + 0.4 * anda)); c.globalAlpha = 1;
  };
  const chega = (o, x, v, alvo, w, dt, fim) => { o[v] += (w * w * (alvo - o[x]) - 2 * w * o[v]) * dt; o[x] += o[v] * dt; if (Math.abs(alvo - o[x]) < fim && Math.abs(o[v]) < fim * 5) { o[x] = alvo; o[v] = 0; } };
  /* t: time under the point; a: how far the ruler is open; m: how firmly it is held; p: how stopped the rest is. Each follows its target without overshoot. */
  class Volante {
    constructor(t) { this.t = this.alvo = t; this.v = this.a = this.va = this.m = this.vm = this.p = this.vp = 0; this.aberta = 0; this.mao = false; this.pausa = 0; }
    quer(t) { this.alvo = t; }
    passo(dt) { if (!this.mao) chega(this, 't', 'v', this.alvo, 15, dt, 0.01); chega(this, 'a', 'va', this.aberta, 11, dt, 0.002); chega(this, 'm', 'vm', this.mao ? 1 : 0, 18, dt, 0.002); chega(this, 'p', 'vp', this.pausa, 14, dt, 0.002); }
    ja() { this.t = this.alvo; this.a = this.aberta; this.p = this.pausa; this.m = this.mao ? 1 : 0; this.v = this.va = this.vp = this.vm = 0; }
    parada() { return this.a === this.aberta && this.p === this.pausa && this.m === (this.mao ? 1 : 0) && (this.mao || this.t === this.alvo) && !this.v; }
    pega() { this.mao = true; this.v = 0; this._t0 = this.t; }
    leva(dx) { this.t = Math.max(1, Math.min(600, this._t0 + dx / PX)); }
    solta(vx) { this.mao = false; const fim = this.t + Math.max(-120, Math.min(120, vx / PX * 0.18)); this.alvo = Math.max(5, Math.min(600, Math.round(fim / 5) * 5)); this.v = vx / PX; return this.alvo; }
    larga(t) { this.mao = false; this.alvo = t; }
  }
  return { desenha, Volante, PX, ALTO };
})();
