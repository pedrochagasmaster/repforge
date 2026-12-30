/* The rest, as a knurled steel wheel set in the edge of the plate: one ridge is one second. Orange is the rest still to go.
   Time turns it; a thumb can turn it too. A small lens enlarges what passes under the needle. */
const Roda = (() => {
  const PX = 2.6, ALTO = 48;                                                                              /* px per second at the middle */
  const desenha = (tela, W, t, escuro, extra = 0) => {
    const d = Math.min(3, globalThis.devicePixelRatio || 1); if (tela.width !== Math.round(W * d)) { tela.width = Math.round(W * d); tela.height = Math.round(ALTO * d); }
    const c = tela.getContext('2d'), M = W / 2, AB = 1.2, R = M / Math.sin(AB), X = (m) => { const a = (t - m) * PX / R; return Math.abs(a) > AB ? null : [M + R * Math.sin(a), Math.cos(a)]; };
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, W, ALTO);
    const LW = 72, Z = 1.2;
    const roda = (lente) => {
      const g = c.createLinearGradient(0, 0, W, 0); (escuro ? ['#0c0b0a', '#3b3731', '#6b655c', '#7b746a', '#5d574f', '#312d28', '#0a0908'] : ['#5d574e', '#a39c91', '#d6d0c6', '#efebe4', '#cfc8bd', '#958d81', '#4c463e']).forEach((q, i) => g.addColorStop([0, 0.14, 0.36, 0.5, 0.66, 0.87, 1][i], q)); c.fillStyle = g; c.fillRect(0, 0, W, ALTO);
      const de = Math.floor(t - 110), ate = Math.ceil(t + 110);
      for (let m = de; m <= ate; m++) { const q = X(m); if (!q) continue; const w = 1.35 * q[1]; for (const y of [0, ALTO - 9]) { c.fillStyle = `rgba(20,16,12,${0.62 * q[1] + 0.12})`; c.fillRect(q[0] - w / 2, y, w, 9); c.fillStyle = `rgba(255,255,255,${(escuro ? 0.22 : 0.75) * q[1]})`; c.fillRect(q[0] + w / 2, y, w * 0.55, 9); } }
      c.fillStyle = 'rgba(20,16,12,.38)'; c.fillRect(0, 9, W, 1); c.fillStyle = `rgba(255,255,255,${escuro ? 0.14 : 0.6})`; c.fillRect(0, 10, W, 1); c.fillStyle = 'rgba(20,16,12,.3)'; c.fillRect(0, ALTO - 10, W, 1);
      const z = X(0), fim = z ? z[0] : W; if (t > 0) { const h = c.createLinearGradient(0, 33, 0, 38); h.addColorStop(0, '#b63a08'); h.addColorStop(0.35, '#ea5a1c'); h.addColorStop(1, '#f2743a'); c.fillStyle = h; c.fillRect(M, 33, Math.max(0, fim - M), 5); const s = c.createLinearGradient(M, 0, W, 0); s.addColorStop(0, 'rgba(30,12,2,0)'); s.addColorStop(0.7, 'rgba(30,12,2,.12)'); s.addColorStop(1, 'rgba(30,12,2,.6)'); c.fillStyle = s; c.fillRect(M, 33, Math.max(0, fim - M), 5); }
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '600 13px "Plex Sans", system-ui, sans-serif';
      /* a label is whole or gone, never cut by the lens rim; where it is gone, plain ticks take its place */
      const T = escuro ? '#F2EFE9' : '#1b1815', L = escuro ? 'rgba(0,0,0,.5)' : 'rgba(255,255,255,.75)', borda = (q) => Math.max(0, Math.min(1, q[1] * 1.5 - 0.35));
      const inteiro = (m) => { const q = X(m); if (!q || m < 0) return 0; const dx = Math.abs(q[0] - M), l = 14 * q[1]; return Math.max(0, Math.min(1, (lente ? LW / 2 - 3 - (dx + l) * Z : dx - l - LW / 2 - 1) / 5)); };
      for (let m = Math.max(0, Math.ceil(de / 5) * 5); m <= ate; m += 5) {
        const q = X(m); if (!q) continue; const meia = Math.round(m / 30) * 30, n = Math.abs(m - meia) <= 5 ? inteiro(meia) : 0, h = m % 15 ? 6 : 9;
        if (n < 1) { c.globalAlpha = borda(q) * (1 - n); c.fillStyle = T; c.fillRect(q[0] - 0.8 * q[1], 22 - h / 2, 1.6 * q[1], h); c.fillStyle = L; c.fillRect(q[0] + 0.8 * q[1], 22 - h / 2 + 0.6, 0.8 * q[1], h); }
        if (m === meia && n) { c.globalAlpha = borda(q) * n; c.save(); c.translate(q[0], 22); c.scale(q[1], 1); const s = Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'); c.fillStyle = L; c.fillText(s, 0, 1); c.fillStyle = T; c.fillText(s, 0, 0); c.restore(); }
      }
      c.globalAlpha = 1;
      const v = c.createLinearGradient(0, 0, 0, ALTO); v.addColorStop(0, 'rgba(10,7,4,.55)'); v.addColorStop(0.13, 'rgba(10,7,4,.12)'); v.addColorStop(0.3, 'rgba(255,255,255,.1)'); v.addColorStop(0.75, 'rgba(10,7,4,0)'); v.addColorStop(1, 'rgba(10,7,4,.32)'); c.fillStyle = v; c.fillRect(0, 0, W, ALTO);
    };
    roda();
    /* the lens */
    const lw = LW, lh = 42, lx = M - lw / 2, ly = (ALTO - lh) / 2, forma = () => { c.beginPath(); c.roundRect(lx, ly, lw, lh, 13); };
    c.save(); c.shadowColor = 'rgba(20,10,0,.5)'; c.shadowBlur = 9 * d; c.shadowOffsetY = 3 * d; forma(); c.fillStyle = '#888'; c.fill(); c.restore();
    c.save(); forma(); c.clip(); c.translate(M, ALTO / 2); c.scale(Z, Z); c.translate(-M, -ALTO / 2); roda(true); c.restore();
    c.save(); forma(); c.clip(); let g = c.createLinearGradient(0, ly, 0, ly + lh); g.addColorStop(0, 'rgba(255,255,255,.55)'); g.addColorStop(0.36, 'rgba(255,255,255,.16)'); g.addColorStop(0.38, 'rgba(255,255,255,.02)'); g.addColorStop(1, 'rgba(255,255,255,.14)'); c.fillStyle = g; c.fillRect(lx, ly, lw, lh);
    g = c.createLinearGradient(lx, 0, lx + lw, 0); g.addColorStop(0, 'rgba(20,12,4,.34)'); g.addColorStop(0.14, 'rgba(20,12,4,0)'); g.addColorStop(0.86, 'rgba(20,12,4,0)'); g.addColorStop(1, 'rgba(20,12,4,.34)'); c.fillStyle = g; c.fillRect(lx, ly, lw, lh);
    c.fillStyle = '#E04E14'; c.fillRect(M - 1, ly, 2, lh); c.restore();
    forma(); c.lineWidth = 1.2; g = c.createLinearGradient(0, ly, 0, ly + lh); g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(0.5, 'rgba(255,255,255,.28)'); g.addColorStop(1, 'rgba(255,255,255,.6)'); c.strokeStyle = g; c.stroke();
  };
  /* the wheel has weight: it is pulled to the time left by a damped spring, and a thumb can throw it */
  class Volante {
    constructor(t) { this.t = this.alvo = t; this.v = 0; this.mao = false; }
    quer(t) { this.alvo = t; }
    passo(dt) { if (this.mao) return; const w = 15; this.v += (w * w * (this.alvo - this.t) - 2 * w * this.v) * dt; this.t += this.v * dt; if (Math.abs(this.alvo - this.t) < 0.01 && Math.abs(this.v) < 0.05) { this.t = this.alvo; this.v = 0; } }
    parada() { return !this.mao && this.t === this.alvo && this.v === 0; }
    pega() { this.mao = true; this.v = 0; this._t0 = this.t; }
    leva(dx) { this.t = Math.max(0, Math.min(600, this._t0 + dx / PX)); }
    solta(vx) { this.mao = false; const fim = this.t + Math.max(-120, Math.min(120, vx / PX * 0.18)); this.alvo = Math.max(5, Math.min(600, Math.round(fim / 5) * 5)); this.v = vx / PX; return this.alvo; }
  }
  return { desenha, Volante, PX, ALTO };
})();
