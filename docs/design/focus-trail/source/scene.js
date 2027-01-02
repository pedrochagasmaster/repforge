/* The load as a small physical scene, drawn from rendered parts.
   One orthographic camera took every picture, so a point given in millimetres always lands on the right pixel, at rest or moving.
   Nothing fades, swaps or overshoots: a part is pushed, has mass, touches the next part and stops there. */
const Cena = (() => {
  const PSI = 46 * Math.PI / 180, PIT = 9 * Math.PI / 180, sp = Math.sin(PSI), cp = Math.cos(PSI), st = Math.sin(PIT), ct = Math.cos(PIT);
  const olha = (x, y, z) => [x * cp + y * sp, x * sp * st - y * cp * st - z * ct];                       /* mm in the room to mm on the screen */
  const ESP = { 25: 46, 20: 38, 15: 34, 10: 29, 5: 23, 2.5: 18, 1.25: 14 }, RAIO = { 25: 225, 20: 225, 15: 200, 10: 167.5, 5: 120, 2.5: 95, 1.25: 79 };
  /* the same things in pounds */
  const LB = { ESP: { 45: 40, 35: 36, 25: 31, 10: 25, 5: 19, 2.5: 15 }, RAIO: { 45: 225, 35: 187.5, 25: 150, 10: 114, 5: 95, 2.5: 80 }, PESOS: Array.from({ length: 15 }, (_, i) => 5 * (i + 1)) };
  const MANGA = 415, FURO = 25;                                                                         /* sleeve: length and radius */
  const ROT = -22 * Math.PI / 180, eixo = [Math.cos(ROT), Math.sin(ROT)], lado = [-Math.sin(ROT), Math.cos(ROT)], PLACA = 27, PLACAS = 12, FACE = 46, LIVRE = 84, FORA = 104, GAVETA = 82;
  const PESOS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32], PASSO = 620;
  /* A hand moves a mass toward a goal: limited push, limited speed, and it arrives still moving a little, so contact is felt. */
  const empurra = (o, alvo, acel, vmax, toque, dt) => {
    const d = alvo - o.x, s = Math.sign(d), livre = Math.sqrt(toque * toque + 2 * acel * 1.15 * Math.abs(d)), quer = s * Math.min(vmax, livre);
    o.v += Math.max(-acel * dt * (o.v * s > Math.abs(quer) ? 3 : 1), Math.min(acel * dt * (o.v * s < 0 ? 3 : 1), quer - o.v));
    const x = o.x + o.v * dt;
    if (d === 0 || (alvo - x) * s <= 0 && o.v * s >= 0) { const bateu = d !== 0; o.x = alvo; o.v = 0; return bateu; }
    o.x = x; return false;
  };
  const maos = (kg) => { const m = Math.sqrt(kg); return { acel: 9000 / (1 + m * 0.42), vmax: 2300 / (1 + m * 0.2), toque: 420 / (1 + m * 0.3) }; };   /* mm/s², mm/s, mm/s */

  /* ---- bar: plates are beads on a sleeve; x is the inner face of each one, measured from the collar */
  class Barra {
    constructor(o) { this.tipo = 'barra'; this.lb = !!o.lb; this.E = o.lb ? LB.ESP : ESP; this.R = o.lb ? LB.RAIO : RAIO; this.w = !!o.ondulada; this.torre = !!o.torre; this.base = o.base; this.entrada = o.entrada || 900; this.alvo = []; this.tem = []; this.claro = false; this.cl = 0; this.falta = null; this.longe = 0; }
    /* the rest, told by the plate that is new: it comes down the sleeve while the time runs, and reaches its place when there is none left */
    curso(p) { return Math.max(0, MANGA - 42 - this.E[p.kg] - this.tem.slice(0, -1).reduce((t, q) => t + this.E[q.kg], 0)); }
    haste() { return this.torre ? 'torre' : this.w ? 'w' : 'reta'; }                                     /* a machine has an arm for the plates, not a bar */
    nome(p, clara) { return 'p' + p.kg + (this.lb ? 'lb' : '') + (p.nova ? clara ? '-clara' : '-laranja' : '-preta'); }
    maos(kg) { return maos(this.lb ? kg * 0.4536 : kg); }
    pinta(kg, quantas) { return quantas > this.base.filter((p) => p === kg).length; }
    fixa(L) { this.alvo = L.slice(); let x = 0; const n = {}; this.tem = L.map((kg) => { n[kg] = (n[kg] || 0) + 1; const p = { kg, nova: this.pinta(kg, n[kg]), x, v: 0 }; x += this.E[kg]; return p; }); const u = this.tem[this.tem.length - 1]; if (u?.nova && this.falta != null) { this.longe = this.falta * this.curso(u); u.x += this.longe; } }
    quer(L) { this.alvo = L.slice(); }
    passo(dt) {
      this.cl = this.claro ? Math.min(1, this.cl + dt / 0.4) : Math.max(0, this.cl - dt / 0.4);
      const T = this.tem, A = this.alvo; let ok = 0; while (ok < T.length && ok < A.length && T[ok].kg === A[ok]) ok++;
      const obra = T.length - ok + A.length - ok, h = dt * (1 + 0.22 * Math.max(0, Math.min(5, obra - 2))); let ev = 0, assento = 0;
      if (T.length === ok && ok < A.length) {
        const kg = A[ok], u = T[ok - 1], x0 = this.entrada + this.R[kg];
        if (!u || u.x + this.E[u.kg] + 60 < x0) { T.push({ kg, nova: this.pinta(kg, A.slice(0, ok + 1).filter((p) => p === kg).length), x: x0, v: 0 }); ok++; }
      }
      const seat = []; T.forEach((p) => { seat.push(assento); assento += this.E[p.kg]; }); { const u = T[T.length - 1], q = T.length === A.length && ok === T.length && u?.nova && this.falta != null ? this.falta * this.curso(u) : 0, perto = Math.abs(u ? u.x - seat[T.length - 1] - this.longe : 0) < 2; this.longe += Math.max(-dt * 420, Math.min(dt * 420, (q - this.longe) * Math.min(1, dt * 8))); if (Math.abs(q - this.longe) < 0.3) this.longe = q; if (T.length) { seat[T.length - 1] += this.longe; if (perto && u.v === 0 && this.longe) u.x = seat[T.length - 1]; } }
      for (let i = T.length - 1; i >= 0; i--) {                                                       /* the outermost first: it opens the way */
        const p = T[i], m = this.maos(p.kg), prox = T[i + 1];
        if (i < ok) continue;
        if (!prox || prox.x - p.x > this.E[p.kg] + 40 || p.v !== 0) empurra(p, this.entrada + this.R[p.kg] + 400, m.acel, m.vmax, m.vmax, h);
        if (prox && p.x + this.E[p.kg] > prox.x) { p.x = prox.x - this.E[p.kg]; p.v = Math.min(p.v, prox.v); }
      }
      for (let i = 0; i < ok; i++) {                                                                  /* then the ones going in, each stopped by the one before */
        const p = T[i], m = this.maos(p.kg), a = T[i - 1], chao = a ? a.x + this.E[a.kg] : 0;
        if (p.x === seat[i] && p.v === 0) continue;
        if (empurra(p, seat[i], m.acel, m.vmax, m.toque, h)) ev = Math.max(ev, p.kg);
        if (p.x < chao) { p.x = chao; p.v = Math.max(0, a ? a.v : 0); }
      }
      while (T.length > ok && T[T.length - 1].x >= this.entrada + this.R[T[T.length - 1].kg]) T.pop();
      return ev;
    }
    /* where everything is: two pictures with the same places are the same picture */
    onde() { return [this.cl * 40, this.tem.length, ...this.tem.map((p) => p.x)]; }
    parada() { let x = 0; return this.cl === (this.claro ? 1 : 0) && this.tem.length === this.alvo.length && this.tem.every((p, i, T) => { const u = i === T.length - 1, b = p.kg === this.alvo[i] && (u && this.longe ? this.longe === this.falta * this.curso(p) && Math.abs(p.x - x - this.longe) < 2 : p.x === x) && p.v === 0; x += this.E[p.kg]; return b; }); }
    desenha(c) {
      const T = this.tem, tira = (de) => {                                                          /* the sleeve from `de` outward, cut along the plate's round hole */
        c.save(); c.beginPath(); const [ex, ey] = olha(de, 0, 0), [fx, fy] = olha(1000, 0, 0); let ini;
        for (let t = 0; t <= 24; t++) { const a = Math.PI * (t / 24) + this.giro, q = olha(de, FURO * 1.02 * Math.cos(a), FURO * 1.02 * Math.sin(a)); t ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); if (!t) ini = q; if (t === 24) { c.lineTo(q[0] + fx - ex, q[1] + fy - ey); c.lineTo(ini[0] + fx - ex, ini[1] + fy - ey); } }
        c.closePath(); c.clip(); c.peca('manga', 0, 0);
        const [gx, gy] = olha(de + 34, 0, 0), g = c.createLinearGradient(ex, ey, gx, gy); g.addColorStop(0, 'rgba(8,6,4,.62)'); g.addColorStop(0.35, 'rgba(8,6,4,.26)'); g.addColorStop(1, 'rgba(8,6,4,0)');
        if (de < MANGA - 40) { c.globalCompositeOperation = 'source-atop'; c.fillStyle = g; c.fillRect(ex - 60, ey - 60, 160, 160); }
        c.restore();
      };
      c.peca(this.haste(), 0, 0); tira(0);
      T.forEach((p, i) => {
        const [x, y] = olha(p.x, 0, 0), f = p.x + this.E[p.kg]; if (!p.nova || this.cl < 1) c.peca(this.nome(p), x, y); if (p.nova && this.cl) { c.globalAlpha = this.cl; c.peca(this.nome(p, 1), x, y); c.globalAlpha = 1; }
        const q = T[i + 1]; if (q) this.sombra(c, f, this.R[p.kg], q.x - f, this.R[q.kg]);
        if (f < MANGA) tira(f);
      });
    }
    /* What the next plate shades on this face: tight and dark at contact, wide and faint as the gap grows. */
    sombra(c, x, R, vao, r) {
      if (vao > 420) return; c.save(); const [ox, oy] = olha(x, 0, 0), [ax, ay] = olha(0, 1, 0), [bx, by] = olha(0, 0, 1);
      c.transform(ax, ay, bx, by, ox, oy); c.beginPath(); c.arc(0, 0, R - 1.5, 0, 7); c.arc(0, 0, FURO + 1, 0, 7, true); c.clip();
      const cy = -0.34 * vao, cz = -0.62 * vao, borda = 7 + vao * 0.5, forca = 0.62 / (1 + vao / 70), g = c.createRadialGradient(cy, cz - 3, Math.max(0, r - borda), cy, cz - 3, r + borda + 5);
      g.addColorStop(0, 'rgba(6,4,3,' + forca.toFixed(3) + ')'); g.addColorStop(0.5, 'rgba(6,4,3,' + (forca * 0.62).toFixed(3) + ')'); g.addColorStop(1, 'rgba(6,4,3,0)'); c.fillStyle = g; c.fillRect(-300, -300, 600, 600); c.restore();
    }
  }
  Barra.prototype.giro = Math.PI / 2;

  /* ---- weight stack: the pin has to leave one hole before it can reach another */
  class Pilha {
    constructor(lb) { this.tipo = 'pilha'; this.lb = !!lb; this.de = lb ? 10 : 5; this.nomes = lb ? ['pilha-lb', 'extra-lb'] : ['pilha', 'extra']; this.fora = { x: 0, v: 0 }; this.y = { x: 0, v: 0 }; this.extra = { x: GAVETA, v: 0 }; this.n = 1; this.mais = false; }
    furo(n) { return (PLACAS - n + 0.5) * PLACA; }
    fixa(kg) { this.quer(kg); this.y.x = this.furo(this.n); this.fora.x = 0; this.extra.x = this.mais ? 0 : GAVETA; this.y.v = this.fora.v = this.extra.v = 0; }
    quer(kg) { this.n = Math.max(1, Math.min(PLACAS, Math.floor(kg / this.de + 0.001))); this.mais = kg - this.n * this.de > 0.01; }
    passo(dt) {
      const no = this.furo(this.n), la = this.y.x === no && this.y.v === 0; let ev = 0;
      if (la) { if (empurra(this.fora, 0, 6200, 900, 260, dt)) ev = 3; } else { empurra(this.fora, FORA, 5200, 800, 0, dt); if (this.fora.x >= LIVRE) empurra(this.y, no, 5200, 900, 0, dt); }
      if (this.fora.x < 0 || this.fora.x > FORA) { this.fora.x = Math.max(0, Math.min(FORA, this.fora.x)); this.fora.v = 0; }
      if (empurra(this.extra, this.mais ? 0 : GAVETA, this.mais ? 3600 : 3000, 420, this.mais ? 150 : 40, dt)) ev = Math.max(ev, 2.5);
      if (this.extra.x < 0 || this.extra.x > GAVETA) { this.extra.x = Math.max(0, Math.min(GAVETA, this.extra.x)); this.extra.v = 0; }      /* metal on metal: nothing goes past */
      return ev;
    }
    onde() { return [this.fora.x, this.y.x, this.extra.x]; }
    parada() { return this.fora.x === 0 && this.y.x === this.furo(this.n) && this.y.v === 0 && this.extra.x === (this.mais ? 0 : GAVETA); }
    desenha(c) {
      const p3 = (a, b, z) => olha(eixo[0] * a + lado[0] * b, eixo[1] * a + lado[1] * b, z), topo = PLACAS * PLACA;
      c.peca(this.nomes[0], 0, 0);
      { const vao = this.extra.x, [x, y] = p3(0, 0, topo), g = c.createRadialGradient(0, 0, 10, 0, 0, 62), f = 0.55 / (1 + vao / 14); c.save(); c.transform(1, 0, 0, 0.17, x, y); g.addColorStop(0, `rgba(0,0,0,${f})`); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.beginPath(); c.rect(-80, -70, 160, 140); c.clip(); c.fillRect(-80, -80, 160, 160); c.restore(); }
      const z = topo + 7 + this.extra.x, [ex, ey] = p3(0, 0, z); c.peca(this.nomes[1], ex, ey);
      { const [sx, sy] = p3(0, 0, z + 20.2); c.save(); c.beginPath(); c.rect(sx - 12.2, sy - 400, 24.4, 400); c.ellipse(sx, sy, 12.2, 12.2 * st, 0, 0, Math.PI); c.clip(); c.beginPath(); const [, ty] = p3(0, 0, topo + 124); c.rect(sx - 13, ty, 26, sy - ty + 4); c.clip(); c.peca(this.nomes[0], 0, 0); c.restore(); }
      const o = this.fora.x, y = this.y.x, plano = (a) => { const [ox, oy] = p3(a, 0, y), [ax, ay] = p3(0, 1, 0), [bx, by] = p3(0, 0, 1); c.transform(ax, ay, bx, by, ox, oy); };
      c.save(); { const [ox, oy] = p3(FACE, 0, 0), [ax, ay] = p3(0, 1, 0), [bx, by] = p3(0, 0, 1); c.transform(ax, ay, bx, by, ox, oy); } c.beginPath(); c.rect(-114, 1, 228, topo - 2); c.clip();
      { const d = o + 14, cx = -0.25 * d, cz = y - 0.55 * d, r = 19, b = 5 + d * 0.32, f = 0.75 / (1 + d / 60), g = c.createRadialGradient(cx, cz, Math.max(0, r - b), cx, cz, r + b); g.addColorStop(0, `rgba(0,0,0,${f})`); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(-120, 0, 240, topo); } c.restore();
      /* only what is outside the plate shows: the shaft slides into its hole */
      c.save(); { const [ox, oy] = p3(FACE, 0, y), [ax, ay] = p3(0, 1, 0), [bx, by] = p3(0, 0, 1), P = []; for (let t = 0; t <= 16; t++) { const a = Math.PI * t / 16 + Math.PI / 2, u = 5.6 * Math.cos(a), w = 5.6 * Math.sin(a); P.push([ox + ax * u + bx * w, oy + ay * u + by * w]); }
        const [fx, fy] = p3(400, 0, 0); c.beginPath(); P.forEach((q, i) => i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])); if (o < LIVRE) { c.lineTo(P[16][0], P[16][1] + 90); c.lineTo(P[16][0] + fx, P[16][1] + 90 + fy); c.lineTo(P[0][0] + fx, P[0][1] - 90 + fy); c.lineTo(P[0][0], P[0][1] - 90); c.closePath(); c.clip(); } }
      const [px, py] = p3(FACE + o, 0, y); c.peca('pino', px, py); c.restore();
    }
  }

  /* ---- dumbbells: they stay on the rack; you walk along it to the next pair */
  class Rack {
    /* menor: the lightest pair of this gym, when it is not the lightest of all; the rack ends there */
    constructor(menor, lb) { this.lb = !!lb; this.P = lb ? LB.PESOS : PESOS; this.de = Math.max(0, this.P.indexOf(menor)); this.tipo = 'rack'; this.c = { x: 0, v: 0 }; this.q = 0; this.v = 0; }
    fixa(kg) { this.quer(kg); this.c.x = this.q; this.c.v = this.v = 0; }
    quer(kg) { this.q = Math.max(0, this.P.indexOf(kg)) * PASSO; }
    passo(dt) { empurra(this.c, this.q, 5200, 1900, 0, dt); return 0; }
    onde() { return [this.c.x]; }
    parada() { return this.c.x === this.q && this.c.v === 0; }
    nome(k) { return (this.lb ? 'lb-' : 'halter-') + this.P[k] + (k && k === this.de ? '-ponta' : ''); }
    desenha(c) { const [x, y] = olha(0, -this.c.x, 0), i = Math.round(this.c.x / PASSO); for (let k = Math.min(this.P.length - 1, i + 2); k >= Math.max(this.de, i - 2); k--) { const [a, b] = olha(0, k * PASSO, 0); c.fatia(this.nome(k), x + a, y + b); } }
  }

  /* the same plate under another light: the paint goes from orange to bone and its numbers from white to ink, keeping every shade */
  const clareia = (n) => {
    const c = img[n + '-clara'], i = img[n + '-laranja']; if (c || !i?.ok) return !!c; const t = document.createElement('canvas'); t.width = i.naturalWidth; t.height = i.naturalHeight; const x = t.getContext('2d'); x.drawImage(i, 0, 0);
    try { const D = x.getImageData(0, 0, t.width, t.height), a = D.data; for (let k = 0; k < a.length; k += 4) { if (!a[k + 3]) continue; const [r, g, b] = [a[k], a[k + 1], a[k + 2]], M = Math.max(r, g, b), tinta = Math.min(1, Math.max(0, (M - Math.min(r, g, b)) / (M || 1) * 1.9 - 0.35)), luz = Math.pow(M / 255, 0.62) * 1.12; [[255, 46], [243, 32], [226, 22]].forEach(([p, q], j) => { a[k + j] = Math.min(255, (p * tinta + q * (1 - tinta)) * luz); }); } x.putImageData(D, 0, 0); } catch (e) { /* a picture we may not read stays orange */ }
    img[n + '-clara'] = Object.assign(t, { ok: true }); return true;
  };
  const pontos = { barra: (w) => w ? ['w', 'manga'] : ['reta', 'manga'] }, img = {};
  const carrega = (url, n, feito) => { let i = img[n]; if (!i) { i = img[n] = new Image(); i.fila = new Set(); i.onload = () => { i.ok = true; const l = [...i.fila]; i.fila.clear(); l.forEach((f) => f()); }; i.src = url; } if (!i.ok && feito) i.fila.add(feito); return i.ok; };
  /* draws a scene on a canvas: k is CSS px per mm, (ox, oy) the CSS px where the scene's origin sits */
  const mostra = (tela, cena, MAPA, URLS, k, ox, oy, L, A, refaz) => {
    const usa = cena.tipo === 'barra' ? [cena.haste(), 'manga', ...new Set(cena.tem.map((p) => cena.nome(p)))] : cena.tipo === 'pilha' ? ['pino', ...cena.nomes] : cena.P.map((_, i) => i).filter((i) => i >= cena.de && [cena.c.x, cena.q].some((x) => Math.abs(i - x / PASSO) < 2.6)).map((i) => cena.nome(i));
    if (cena.tipo === 'rack') cena.P.forEach((_, i) => { if (i >= cena.de) carrega(URLS[cena.nome(i)], cena.nome(i)); });   // the pairs near you first, the rest while you train
    if (cena.tipo === 'barra') Object.keys(cena.E).forEach((kg) => [false, true].forEach((nova) => { const n = cena.nome({ kg, nova }); carrega(URLS[n], n); }));   // ready before a change needs them
    if (usa.map((n) => carrega(URLS[n], n, refaz)).some((x) => !x)) return false;
    if (cena.cl || cena.claro) usa.forEach((n) => { if (/-laranja$/.test(n)) clareia(n.slice(0, -8)); });
    const d = Math.min(3, globalThis.devicePixelRatio || 1), W = Math.round(L * d), H = Math.round(A * d); if (tela.width !== W || tela.height !== H) { tela.width = W; tela.height = H; }
    const c = tela.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H); c.imageSmoothingQuality = 'high'; c.setTransform(k * d, 0, 0, k * d, ox * d, oy * d);
    c.peca = c.fatia = (n, x, y) => { if (!img[n]?.ok) return; const [w, h, ax, ay, r] = MAPA[n.replace('-clara', '-laranja')]; c.drawImage(img[n], x - ax / r, y - ay / r, w / r, h / r); };
    cena.desenha(c); return true;
  };
  return { Barra, Pilha, Rack, imagens: img, mostra, carrega, olha, ESP, RAIO, MANGA, PESOS, LB, PASSO, LIVRE, FORA, GAVETA, PLACAS };
})();
