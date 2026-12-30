/* The rest, as a ruler of time: one mark is 5 seconds, orange is the rest still to go. Time moves it, and so can a thumb.
   It is flat ink. What makes it feel real is how it behaves: marks rise where you are, more so while you hold it. */
const Regua = (() => {
  const PX = 2, ALTO = 44, PE = 40;                                                   /* CSS px per second; height; where the marks stand */
  const desenha = (tela, W, v, escuro) => {
    const d = Math.min(3, globalThis.devicePixelRatio || 1); if (tela.width !== Math.round(W * d)) { tela.width = Math.round(W * d); tela.height = Math.round(ALTO * d); }
    const c = tela.getContext('2d'), M = W / 2, liso = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, W, ALTO); c.lineCap = 'round'; if (v.a <= 0.001) return;
    const traco = (x, h, l, cor, alfa) => { c.globalAlpha = alfa; c.strokeStyle = cor; c.lineWidth = l; c.beginPath(); c.moveTo(x, PE - l / 2); c.lineTo(x, PE - Math.max(l, h) + l / 2); c.stroke(); };
    for (let m = Math.max(0, Math.ceil((v.t - M / PX) / 5) * 5); m <= v.t + M / PX; m += 5) {
      const x = M + (v.t - m) * PX, q = Math.abs(x - M), abre = liso(v.a * 1.7 - q / M * 0.7), onda = Math.exp(-((q / (17 + 7 * v.m)) ** 2));
      if (q < 3.5) continue;
      traco(x, abre * ((m % 30 ? 8 : 15) + (11 + 6 * v.m) * onda), 2, m <= v.t ? (escuro ? '#F2703B' : '#E04E14') : (escuro ? '#F5F1EA' : '#1B1A17'), abre * liso((M - q - 6) / 90) * (m <= v.t ? 1 : 0.2));
    }
    traco(M, liso(v.a * 1.7) * (31 + 5 * v.m), 3, escuro ? '#F5F1EA' : '#1B1A17', liso(v.a * 2)); c.globalAlpha = 1;
  };
  const chega = (o, x, v, alvo, w, dt, fim) => { o[v] += (w * w * (alvo - o[x]) - 2 * w * o[v]) * dt; o[x] += o[v] * dt; if (Math.abs(alvo - o[x]) < fim && Math.abs(o[v]) < fim * 5) { o[x] = alvo; o[v] = 0; } };
  /* t: time under the point; a: how far the ruler is open; m: how firmly it is held. Each follows its target without overshoot. */
  class Volante {
    constructor(t) { this.t = this.alvo = t; this.v = this.a = this.va = this.m = this.vm = 0; this.aberta = 0; this.mao = false; }
    quer(t) { this.alvo = t; }
    passo(dt) { if (!this.mao) chega(this, 't', 'v', this.alvo, 15, dt, 0.01); chega(this, 'a', 'va', this.aberta, 11, dt, 0.002); chega(this, 'm', 'vm', this.mao ? 1 : 0, 18, dt, 0.002); }
    ja() { this.t = this.alvo; this.a = this.aberta; this.v = this.va = 0; }
    parada() { return this.a === this.aberta && this.m === (this.mao ? 1 : 0) && (this.mao || this.t === this.alvo) && !this.v; }
    pega() { this.mao = true; this.v = 0; this._t0 = this.t; }
    leva(dx) { this.t = Math.max(0, Math.min(600, this._t0 + dx / PX)); }
    solta(vx) { this.mao = false; const fim = this.t + Math.max(-120, Math.min(120, vx / PX * 0.18)); this.alvo = Math.max(5, Math.min(600, Math.round(fim / 5) * 5)); this.v = vx / PX; return this.alvo; }
  }
  return { desenha, Volante, PX, ALTO };
})();
