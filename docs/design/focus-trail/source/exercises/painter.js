/* A small painter with real depth. Everything in the picture, body and equipment, is drawn as surfaces into one depth buffer,
   so a hand goes around the bar and a thigh goes behind the bench without anybody deciding the order.
   The look is a flat one on purpose: soft tones from a lit sphere per material, and a clean gap where one thing passes in front of another. */
const Pintor = (() => {
  const A = 0.8029, B = 0.1571, cp = Math.cos(A), sp = Math.sin(A), ct = Math.cos(B), st = Math.sin(B);   /* the camera of the stage */
  let W = 0, H = 0, Z, NN, MA, UV, OUT, ER, AL, FUNDO = false, K = 1, TX = 0, TY = 0, x0, x1, y0, y1;
  const LONGE = -1e9;
  /* every row remembers the stretch it used, so an empty picture costs nothing */
  let RA = new Int32Array(0), RB = new Int32Array(0);
  let USO = 0;
  const comeca = (w, h, k, tx, ty) => {
    USO = 0;
    const n = w * h; if (n > (Z?.length || 0)) { const q = Math.ceil(n * 1.1); Z = new Float32Array(q).fill(LONGE); NN = new Uint16Array(q); MA = new Uint8Array(q); UV = new Uint32Array(q); ER = new Uint8Array(q); AL = new Uint8Array(q); OUT = new Uint8ClampedArray(q * 4); }
    else for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++) { const a = Math.max(0, RA[y] - 12), b = Math.min(W, RB[y] + 13); if (a < b) { const i = y * W; Z.fill(LONGE, i + a, i + b); MA.fill(0, i + a, i + b); OUT.fill(0, (i + a) * 4, (i + b) * 4); } }
    for (let y = Math.max(0, y0 - 12); y <= Math.min(H - 1, y1 + 12); y++) ER.fill(0, y * W, (y + 1) * W);
    if (h > RA.length) { RA = new Int32Array(h + 64); RB = new Int32Array(h + 64); } RA.fill(1e9); RB.fill(-1); TEMRX = false; if (f1 >= f0) for (let j = g0; j <= g1; j++) CHAO.fill(TETO, j * NC2 + f0, j * NC2 + f1 + 1); f0 = g0 = NC2; f1 = g1 = -1; W = w; H = h; K = k; TX = tx; TY = ty; x0 = 1e9; x1 = -1e9; y0 = 1e9; y1 = -1e9;
  };
  /* the floor: how high above it the nearest thing is, cell by cell. Where something comes close, the floor darkens */
  const CELA = 25, NC2 = 224, TETO = 170, CHAO = new Float32Array(NC2 * NC2).fill(TETO), SO = new Float32Array(NC2 * NC2), SO2 = new Float32Array(NC2 * NC2); let f0 = NC2, f1 = -1, g0 = NC2, g1 = -1, TELA = null;
  const pisa = (x, y, z) => { const i = Math.round(x / CELA) + NC2 / 2, j = Math.round(y / CELA) + NC2 / 2; if (i < 4 || j < 4 || i > NC2 - 5 || j > NC2 - 5) return; const k = j * NC2 + i; if (z < CHAO[k]) { CHAO[k] = z; if (i < f0) f0 = i; if (i > f1) f1 = i; if (j < g0) g0 = j; if (j > g1) g1 = j; } };
  const assenta = (P, T, nt) => { const n = P.length; let ha = 0; for (let q = 0; q < n; q += 3) if (P[q + 2] < TETO) { pisa(P[q], P[q + 1], P[q + 2]); ha = 1; } if (!ha) return;
    for (let t = 0; t < nt; t += 3) { const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3; if (P[a + 2] > TETO || P[b + 2] > TETO || P[c + 2] > TETO) continue; const m = Math.max(Math.abs(P[a] - P[b]), Math.abs(P[a] - P[c]), Math.abs(P[b] - P[c]), Math.abs(P[a + 1] - P[b + 1]), Math.abs(P[a + 1] - P[c + 1]), Math.abs(P[b + 1] - P[c + 1])); if (m < CELA * 1.4) continue; const k = Math.min(90, Math.ceil(m / CELA)); for (let i = 0; i <= k; i++) for (let j = 0; i + j <= k; j++) { const u = i / k, v = j / k, w = 1 - u - v; pisa(P[a] * u + P[b] * v + P[c] * w, P[a + 1] * u + P[b + 1] * v + P[c + 1] * w, P[a + 2] * u + P[b + 2] * v + P[c + 2] * w); } } };
  /* the same for a plate that is only a picture: centre, axis, half width, radius */
  const rola = (p, v, e, r) => { if (p[2] - r > TETO) return; for (let s = -e; s <= e + 1; s += CELA / 2) for (let t = -r; t <= r; t += CELA / 2) pisa(p[0] + v[0] * s - v[1] * t, p[1] + v[1] * s + v[0] * t, p[2] - Math.sqrt(Math.max(0, r * r - t * t))); };
  /* paints the shade under what is already on the canvas. k, tx, ty: the fit of the stage on that canvas */
  const sombra = (c, k, tx, ty, cor, forca) => {
    if (f1 < f0) return; const a = Math.max(3, f0 - 7), b = Math.min(NC2 - 4, f1 + 7), d = Math.max(3, g0 - 7), e = Math.min(NC2 - 4, g1 + 7), w = b - a + 1, h = e - d + 1; for (let j = d - 3; j <= e + 3; j++) for (let i = a - 3; i <= b + 3; i++) { const q = j * NC2 + i, z = CHAO[q]; SO[q] = z >= TETO ? 0 : Math.pow(1 - Math.max(0, z) / TETO, 2.2); SO2[q] = 0; }
    for (let r = 0; r < 4; r++) { for (let j = d - 2; j <= e + 2; j++) for (let i = a - 2; i <= b + 2; i++) { const q = j * NC2 + i; SO2[q] = (SO[q - 1] + SO[q] * 2 + SO[q + 1]) / 4; } for (let j = d - 2; j <= e + 2; j++) for (let i = a - 2; i <= b + 2; i++) { const q = j * NC2 + i; SO[q] = (SO2[q - NC2] + SO2[q] * 2 + SO2[q + NC2]) / 4; } }
    TELA ||= document.createElement('canvas'); if (TELA.width < w || TELA.height < h) { TELA.width = Math.max(TELA.width, w); TELA.height = Math.max(TELA.height, h); } const t = TELA.getContext('2d'); t.clearRect(0, 0, TELA.width, TELA.height); const I = t.createImageData(w, h), D = I.data; for (let j = 0, o = 0; j < h; j++) for (let i = 0; i < w; i++, o += 4) { const s = SO[(j + d) * NC2 + i + a]; D[o] = cor[0]; D[o + 1] = cor[1]; D[o + 2] = cor[2]; D[o + 3] = 255 * forca * Math.min(1, s * 1.15); } t.putImageData(I, 0, 0);
    const x = (a - NC2 / 2) * CELA, y = (d - NC2 / 2) * CELA, m = CELA * k; c.save(); c.globalCompositeOperation = 'destination-over'; c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.setTransform(cp * m, sp * st * m, sp * m, -cp * st * m, (x * cp + y * sp) * k + tx, (x * sp * st - y * cp * st) * k + ty); c.drawImage(TELA, 0, 0, w, h, -0.5, -0.5, w, h); c.restore();
  };
  let SX = new Float32Array(8192), SY = new Float32Array(8192), SZ = new Float32Array(8192), QX = new Float32Array(8192), QY = new Float32Array(8192);
  /* P, N: points and normals in the room (mm); T: triangles; m: material; tu: texture corners, 6 numbers a triangle */
  const malha = (P, N, T, m, tu, nt = T.length) => {
    assenta(P, T, nt); USO |= 1 << m; const n = P.length / 3; if (n > SX.length) { SX = new Float32Array(n * 2); SY = new Float32Array(n * 2); SZ = new Float32Array(n * 2); QX = new Float32Array(n * 2); QY = new Float32Array(n * 2); }
    for (let i = 0, q = 0; i < n; i++, q += 3) { const x = P[q], y = P[q + 1], z = P[q + 2]; SX[i] = (x * cp + y * sp) * K + TX; SY[i] = (x * sp * st - y * cp * st - z * ct) * K + TY; SZ[i] = x * sp * ct - y * cp * ct + z * st; const a = N[q], b = N[q + 1], c = N[q + 2]; QX[i] = (a * cp + b * sp) * 127 + 128; QY[i] = -(a * sp * st - b * cp * st - c * ct) * 127 + 128; }
    for (let t = 0; t < nt; t += 3) {
      const a = T[t], b = T[t + 1], c = T[t + 2], ax = SX[a], ay = SY[a], bx = SX[b], by = SY[b], cx = SX[c], cy = SY[c], ar = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (ar >= -1e-6) continue;   /* seen from outside, y grows down */
      let l = Math.ceil(Math.min(ax, bx, cx) - 0.5), r = Math.floor(Math.max(ax, bx, cx) - 0.5), o = Math.ceil(Math.min(ay, by, cy) - 0.5), e = Math.floor(Math.max(ay, by, cy) - 0.5); if (l < 0) l = 0; if (o < 0) o = 0; if (r >= W) r = W - 1; if (e >= H) e = H - 1; if (l > r || o > e) continue;
      if (l < x0) x0 = l; if (r > x1) x1 = r; if (o < y0) y0 = o; if (e > y1) y1 = e;
      const iv = 1 / ar, ua = (by - cy) * iv, ub = (cx - bx) * iv, va = (cy - ay) * iv, vb = (ax - cx) * iv, px = l + 0.5, py = o + 0.5; let u0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) * iv, v0 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) * iv;
      const zc = SZ[c], dzu = SZ[a] - zc, dzv = SZ[b] - zc, xc = QX[c], dxu = QX[a] - xc, dxv = QX[b] - xc, yc = QY[c], dyu = QY[a] - yc, dyv = QY[b] - yc; let k0 = 0, k1 = 0, k2 = 0, k3 = 0, k4 = 0, k5 = 0; if (tu) { k0 = tu[t * 2]; k1 = tu[t * 2 + 1]; k2 = tu[t * 2 + 2]; k3 = tu[t * 2 + 3]; k4 = tu[t * 2 + 4]; k5 = tu[t * 2 + 5]; }
      for (let y = o; y <= e; y++, u0 += ub, v0 += vb) { if (l < RA[y]) RA[y] = l; if (r > RB[y]) RB[y] = r; let u = u0, v = v0, i = y * W + l; for (let x = l; x <= r; x++, i++, u += ua, v += va) { if (u < -1e-5 || v < -1e-5 || u + v > 1.00001) continue; const z = zc + u * dzu + v * dzv; if (z <= Z[i]) continue; Z[i] = z; NN[i] = (yc + u * dyu + v * dyv) << 8 | (xc + u * dxu + v * dxv); MA[i] = m; if (tu) { const w = 1 - u - v; UV[i] = (k1 * u + k3 * v + k5 * w) << 16 | (k0 * u + k2 * v + k4 * w); } } }
    }
  };

  /* ---- simple solids */
  const mais = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], uni = (a) => { const t = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / t, a[1] / t, a[2] / t]; }, cruz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const lados = (r) => Math.max(10, Math.min(56, Math.round(4 * Math.sqrt(r * K) + 6)));
  const base = (v) => { const h = Math.abs(v[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], a = uni(cruz(h, v)); return [a, cruz(v, a)]; };
  /* a turned solid: `perfil` is [[along, radius], …] from one end to the other; corners sharper than ~35 degrees stay sharp */
  const torno = (p, v, perfil, m, seg) => {
    v = uni(v); const [a, b] = base(v), R = Math.max(...perfil.map((q) => q[1])), n = seg || lados(R), P = [], N = [], T = [], L = [];
    for (let i = 0; i + 1 < perfil.length; i++) { const [h0, r0] = perfil[i], [h1, r1] = perfil[i + 1], d = Math.hypot(h1 - h0, r1 - r0); if (d > 1e-6) L.push([h0, r0, h1, r1, (r0 - r1) / d, (h1 - h0) / d]); }
    const nor = (i, fim) => { const s = L[i], o = L[fim ? i + 1 : i - 1]; if (!o || s[4] * o[4] + s[5] * o[5] < 0.8) return [s[4], s[5]]; const x = s[4] + o[4], y = s[5] + o[5], t = Math.hypot(x, y); return [x / t, y / t]; };
    L.forEach((s, i) => { const k = P.length / 3; [[s[0], s[1], nor(i, 0)], [s[2], s[3], nor(i, 1)]].forEach(([h, r, q]) => { for (let j = 0; j < n; j++) { const t = j / n * 2 * Math.PI, c = Math.cos(t), e = Math.sin(t), dx = a[0] * c + b[0] * e, dy = a[1] * c + b[1] * e, dz = a[2] * c + b[2] * e; P.push(p[0] + v[0] * h + dx * r, p[1] + v[1] * h + dy * r, p[2] + v[2] * h + dz * r); N.push(v[0] * q[0] + dx * q[1], v[1] * q[0] + dy * q[1], v[2] * q[0] + dz * q[1]); } }); for (let j = 0; j < n; j++) { const j1 = (j + 1) % n; T.push(k + j, k + j1, k + n + j1, k + j, k + n + j1, k + n + j); } });
    malha(P, N, T, m);
  };
  const cilindro = (a, b, r, m, q = Math.min(4, r * 0.3)) => { const v = mais(b, a, -1), t = Math.hypot(...v); if (t < 1e-3) return; q = Math.min(q, t / 2); torno(a, v, [[0, 0], [0, r - q], [q * 0.3, r - q * 0.3], [q, r], [t - q, r], [t - q * 0.3, r - q * 0.3], [t, r - q], [t, 0]], m); };
  const esfera = (p, r, m) => { const L = []; for (let i = 0; i <= 14; i++) { const t = i / 14 * Math.PI; L.push([-Math.cos(t) * r, Math.sin(t) * r]); } torno(p, [0, 0, 1], L, m); };
  /* a round tube along a path */
  const tubo = (L, r, m, fechado = 0) => {
    const n = lados(r), P = [], N = [], T = [], q = L.length; let h = null; for (let i = 0; i < q; i++) { const p = L[i], a = L[fechado ? (i + q - 1) % q : Math.max(0, i - 1)], b = L[fechado ? (i + 1) % q : Math.min(q - 1, i + 1)], v = uni(mais(b, a, -1)); if (!h) h = base(v)[0]; h = uni(mais(h, v, -dot(h, v))); const w = cruz(v, h); for (let j = 0; j < n; j++) { const t = j / n * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t), d = [h[0] * c + w[0] * s, h[1] * c + w[1] * s, h[2] * c + w[2] * s]; P.push(p[0] + d[0] * r, p[1] + d[1] * r, p[2] + d[2] * r); N.push(...d); } }
    for (let i = 0; i < (fechado ? q : q - 1); i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + (j + 1) % n, c = (i + 1) % q * n + (j + 1) % n, d = (i + 1) % q * n + j; T.push(a, b, c, a, c, d); } malha(P, N, T, m); if (!fechado) { esfera(L[0], r, m); esfera(L[q - 1], r, m); }
  };
  /* a block from its centre and three half edges, with rounded corners */
  const caixa = (p, a, b, c, m, r) => {
    const E = [a, b, c].map((v) => Math.hypot(...v)), D = [a, b, c].map(uni); if (dot(cruz(D[0], D[1]), D[2]) < 0) D[2] = D[2].map((x) => -x); r = Math.min(r, ...E.map((e) => e * 0.98)); const nx = r * K > 7 ? 4 : r * K > 2.5 ? 3 : 2, P = [], N = [], T = [];
    const lat = [], lon = []; for (let i = 0; i <= nx; i++) lat.push([-Math.PI / 2 + i / nx * Math.PI / 2, -1]); for (let i = 0; i <= nx; i++) lat.push([i / nx * Math.PI / 2, 1]); [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach((s, k) => { for (let i = 0; i <= nx; i++) lon.push([(k + i / nx) * Math.PI / 2, s]); });
    const nl = lon.length; lat.forEach(([f, sz]) => lon.forEach(([t, [sx, sy]]) => { const n = [Math.cos(f) * Math.cos(t), Math.cos(f) * Math.sin(t), Math.sin(f)], q = [n[0] * r + sx * (E[0] - r), n[1] * r + sy * (E[1] - r), n[2] * r + sz * (E[2] - r)]; for (let i = 0; i < 3; i++) P.push(p[i] + D[0][i] * q[0] + D[1][i] * q[1] + D[2][i] * q[2]); for (let i = 0; i < 3; i++) N.push(D[0][i] * n[0] + D[1][i] * n[1] + D[2][i] * n[2]); }));
    for (let i = 0; i + 1 < lat.length; i++) for (let j = 0; j < nl; j++) { const q = i * nl + j, w = i * nl + (j + 1) % nl; T.push(q, w, w + nl, q, w + nl, q + nl); }
    const topo = (lat.length - 1) * nl; for (let j = 1; j + 1 < nl; j++) { T.push(topo, topo + j, topo + j + 1); T.push(0, j + 1, j); } malha(P, N, T, m);
  };

  /* ---- a lit sphere per material: the colour of every direction a surface can face */
  const esferas = new Map(), S = 256, misto = (a, b, t) => a + (b - a) * t, passo = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, hex = (h) => h[0] === '#' ? [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) : h.match(/\d+/g).slice(0, 3).map((x) => Math.min(255, Math.round(x / 6) * 6));   /* #rrggbb or rgb(...); a colour on its way to another goes through some forty steps, not a new one in every frame */
  const LUZ = uni([-0.42, 0.78, 0.5]), CONTRA = uni([0.85, 0.25, -0.1]);
  const faz = (f) => { const M = new Uint8Array(S * S * 3); for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { let x = (i - 128) / 127, y = (j - 128) / 127; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } const z = Math.sqrt(Math.max(0, 1 - x * x - y * y)), c = f([x, y, z]); for (let k = 0; k < 3; k++) M[(j * S + i) * 3 + k] = Math.max(0, Math.min(255, c[k])); } return M; };
  const rampa = (L, t) => { let i = 0; while (i < L.length - 2 && t > L[i + 1][0]) i++; const [a, c] = L[i], [b, d] = L[i + 1], k = Math.max(0, Math.min(1, (t - a) / (b - a))); return c.map((v, q) => misto(v, d[q], k)); };
  /* two calm tones and a light one, melted into each other */
  const fosco = (escuro, meio, claro, d = 0.5) => { const E = hex(escuro), M = hex(meio), C = hex(claro); return faz((n) => { const l = dot(n, LUZ) * 0.5 + 0.5, a = passo(0.3 - 0.1 * d, 0.3 + 0.36 * d, l), b = passo(0.78, 1.0, l); return E.map((v, i) => misto(misto(v, M[i], a), C[i], b)); }); };
  /* polished steel: bright sky, dark horizon, warm floor */
  const metal = (k = 1, esc = 0) => faz((n) => { const r = [2 * n[2] * n[0], 2 * n[2] * n[1], 2 * n[2] * n[2] - 1], h = r[1] * 0.92 + n[0] * -0.12, c = rampa([[-1, [96, 90, 82]], [-0.55, [150, 142, 132]], [-0.18, [74, 69, 63]], [0.02, [58, 54, 49]], [0.12, [168, 163, 155]], [0.42, [236, 233, 228]], [0.72, [250, 248, 245]], [1, [186, 181, 173]]], h); return c.map((v) => v * k + esc); });
  /* black powder coat, rubber or vinyl: dark, with one soft window of light */
  const preto = (c0, c1, brilho = 0.5, largo = 0.35) => { const D = hex(c0), C = hex(c1); return faz((n) => { const l = dot(n, LUZ) * 0.5 + 0.5, r = 2 * dot(n, LUZ) * n[2] - LUZ[2], e = passo(1 - largo, 1, r) * brilho, t = passo(0.25, 1, l) * 0.62 + e + passo(0.72, 1, dot(n, CONTRA)) * 0.14; return D.map((v, i) => misto(v, C[i], Math.min(1, t))); }); };
  const material = (nome, f) => { if (!esferas.has(nome)) esferas.set(nome, f()); return esferas.get(nome); };

  /* ---- the picture. mats: matcap per material number; folga: gap in pixels; corpo: which numbers are body */
  /* a hand grows out of its own forearm: no line between the two around the wrist */
  let PU = []; const punhos = (L) => { PU = L.map(([x, y, z]) => [(x * cp + y * sp) * K + TX, (x * sp * st - y * cp * st - z * ct) * K + TY]); }, noPunho = (x, y) => { const r = 62 * K; for (const p of PU) if (Math.abs(p[0] - x) < r && Math.abs(p[1] - y) < r) return true; return false; };
  const NC = new Int32Array(1 << 18), PIL = []; let MK = new Uint8Array(0);
  const fecha = (o) => {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W - 1, x1); y1 = Math.min(H - 1, y1); if (x1 < x0) return OUT;
    const R = o.folga, Ri = Math.min(11, Math.ceil(R + 0.5)), D0 = 16, D1 = 55, corpo = o.corpo;
    /* where something nearer ends, what is behind steps back by a hair. The hair is thinner where they almost touch */
    if (R > 0) {
      let nq = 0; for (let y = Math.max(1, y0); y <= Math.min(H - 2, y1); y++) for (let i = y * W + Math.max(1, RA[y]), f = y * W + Math.min(W - 2, RB[y]); i <= f; i++) { const m = MA[i]; if (!m) continue; const z = Z[i] - D0, a = i - 1, b = i + 1, d = i - W, e = i + W; if (Z[a] >= z && Z[b] >= z && Z[d] >= z && Z[e] >= z) continue; if (m <= corpo || Z[a] < z && MA[a] && MA[a] <= corpo || Z[b] < z && MA[b] && MA[b] <= corpo || Z[d] < z && MA[d] && MA[d] <= corpo || Z[e] < z && MA[e] && MA[e] <= corpo) if (nq < NC.length) NC[nq++] = i; }
      /* a crease shorter than a thumb is noise, not a line: it goes away, so nothing flickers while the figure moves */
      if (K * 46 > 5) { if (MK.length < W * H) MK = new Uint8Array(Math.ceil(W * H * 1.1)); const pele = (m) => m === 1 || m === 3, V8 = [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1], fundo = (i, j) => MA[j] && Z[j] < Z[i] - D0; for (let q = 0; q < nq; q++) { const i = NC[q]; if (!pele(MA[i])) continue; let s = 0; for (let k = 0; k < 4; k++) { const j = i + V8[k]; if (fundo(i, j)) s = pele(MA[j]) && s !== 2 ? 1 : 2; } if (s) MK[i] = s; }
        const min = K * 60; for (let q = 0; q < nq; q++) { const i0 = NC[q]; if (MK[i0] !== 1) continue; PIL.length = 0; PIL.push(i0); MK[i0] = 3; let junto = 0; for (let p = 0; p < PIL.length; p++) for (let k = 0; k < 8; k++) { const j = PIL[p] + V8[k]; if (MK[j] === 1) { MK[j] = 3; PIL.push(j); } else if (MK[j] === 2) junto = 1; } if (PIL.length < min && !junto) for (const j of PIL) MK[j] = 4; }
        let n2 = 0; for (let q = 0; q < nq; q++) { const i = NC[q], f = MK[i] === 4; if (!f) NC[n2++] = i; } MK.fill(0, Math.max(0, y0) * W, (Math.min(H - 1, y1) + 1) * W); nq = n2; }
      const DX = [], DY = [], DD = []; for (let dy = -Ri; dy <= Ri; dy++) for (let dx = -Ri; dx <= Ri; dx++) { const d = Math.hypot(dx, dy); if (d < R + 0.5) { DX.push(dx); DY.push(dy); DD.push(d); } } const nd = DX.length;
      for (let q = 0; q < nq; q++) { const i = NC[q], z = Z[i], m = MA[i], c = m <= corpo, m2 = m === 2, x = i % W, y = (i - x) / W, dentro = x >= Ri && x < W - Ri && y >= Ri && y < H - Ri; if (dentro && !(x + y & 1) && R > 2.5) continue;
        for (let s = 0; s < nd; s++) { const xx = x + DX[s], yy = y + DY[s]; if (!dentro && (xx < 0 || xx >= W || yy < 0 || yy >= H)) continue; const j = yy * W + xx, df = z - Z[j]; if (df < D0) continue; const mj = MA[j]; if (!mj) { if (c && FUNDO) { const v = R + 0.5 - DD[s], k = v >= 1 ? 255 : v * 255; if (k > ER[j]) ER[j] = k; } continue; } if (!(c || mj <= corpo) || m2 && (mj === 2 || df < 60) || mj === 2 && df < 40 || (m2 || mj === 2) && df < 150 && noPunho(x, y)) continue; const v = (df > D1 ? R : R * (0.35 + 0.65 * (df - D0) / (D1 - D0))) + 0.5 - DD[s]; if (v <= 0) continue; const k = v >= 1 ? 255 : v * 255; if (k > ER[j]) ER[j] = k; } }
    }
    const M = o.mats, veste = o.veste, PANO = M[15], tex = o.tex, sul = o.sulcos, TW = o.tw, L = o.laranja, nit = K / 8, forca = o.fundo * K * 127, alt = sul && forca > 0.02;
    /* the height of the skin under every pixel */
    if (alt) for (let y = y0; y <= y1; y++) for (let i = y * W + RA[y], f = y * W + RB[y]; i <= f; i++) { const m = MA[i]; if (m !== 1 && m !== 3) continue; const u = UV[i], tx = u & 65535, ty = u >>> 16, fx = tx & 63, fy = ty & 63, a = (ty >> 6) * TW + (tx >> 6); AL[i] = ((sul[a] * (64 - fx) + sul[a + 1] * fx) * (64 - fy) + (sul[a + TW] * (64 - fx) + sul[a + TW + 1] * fx) * fy) >> 12; }
    for (let y = y0; y <= y1; y++) for (let i = y * W + RA[y], f = y * W + RB[y]; i <= f; i++) {
      const m = MA[i]; if (!m) continue; const er = ER[i]; if (er === 255) continue; let c = NN[i]; const q = i * 4;
      let pano = 0, barra = 0; if (veste && (m === 1 || m === 3)) { const u = UV[i], tx = u & 65535, ty = u >>> 16, fx = tx & 63, fy = ty & 63, a = (ty >> 6) * TW + (tx >> 6), e = ((veste[a] * (64 - fx) + veste[a + 1] * fx) * (64 - fy) + (veste[a + TW] * (64 - fx) + veste[a + TW + 1] * fx) * fy) / 4096 - 128, k = e * nit + 0.5; if (k > 0) { pano = k > 1 ? 1 : k; barra = e < 14 ? 1 : e > 26 ? 0 : (26 - e) / 12; } }
      if (alt && pano < 1 && (m === 1 || m === 3)) { const h = AL[i], z = Z[i]; let gx = 0, gy = 0, d = Z[i - 1] - z; if (d < 14 && d > -14) gx += h - AL[i - 1]; d = Z[i + 1] - z; if (d < 14 && d > -14) gx += AL[i + 1] - h; d = Z[i - W] - z; if (d < 14 && d > -14) gy += h - AL[i - W]; d = Z[i + W] - z; if (d < 14 && d > -14) gy += AL[i + W] - h;
        if (gx || gy) { gx *= forca; gy *= forca; const s2 = gx * gx + gy * gy; if (s2 > 1600) { const s = 40 / Math.sqrt(s2); gx *= s; gy *= s; } let X = (c & 255) - 128 - gx, Y = (c >> 8) - 128 + gy; const l = X * X + Y * Y; if (l > 15876) { const s = 126 / Math.sqrt(l); X *= s; Y *= s; } c = (Y + 128) << 8 | (X + 128); } }
      c *= 3; const C = M[m]; let r = C[c], g = C[c + 1], b = C[c + 2];
      const rx = TEMRX && (m === 1 || m === 3) ? RX[i] / 255 * o.raio : 0; if (rx) { r += (L[c] - r) * rx; g += (L[c + 1] - g) * rx; b += (L[c + 2] - b) * rx; }
      if (m === 1 && tex) { const u = UV[i], tx = u & 65535, ty = u >>> 16, fx = tx & 63, fy = ty & 63, a = (ty >> 6) * TW + (tx >> 6), e = (((tex[a] * (64 - fx) + tex[a + 1] * fx) * (64 - fy) + (tex[a + TW] * (64 - fx) + tex[a + TW + 1] * fx) * fy) / 4096 - 128) * nit + 0.5; if (e > 0) { const k = e > 1 ? 1 : e; r += (L[c] - r) * k; g += (L[c + 1] - g) * k; b += (L[c + 2] - b) * k; } }
      if (pano) { const s = 1 + barra * 0.75; r += (PANO[c] * s - r) * pano; g += (PANO[c + 1] * s - g) * pano; b += (PANO[c + 2] * s - b) * pano; }
      OUT[q] = r; OUT[q + 1] = g; OUT[q + 2] = b; OUT[q + 3] = 255 - er;
    }
    return OUT.subarray(0, W * H * 4);
  };
  /* a muscle on the far side still shows, softly, through the part of the body it belongs to. Its volume is a few layers of its own
     patch of skin, each deeper than the last; nothing passes from one limb to another, because a ray stops where it leaves the body. */
  let ZB = new Float32Array(0), RX = new Uint8Array(0), TEMRX = false; const PQ = [];
  const varre = (T, nt, tu, faz) => { for (let t = 0; t < nt; t += 3) { const a = T[t], b = T[t + 1], c = T[t + 2], ax = SX[a], ay = SY[a], bx = SX[b], by = SY[b], cx = SX[c], cy = SY[c], ar = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (!tu && ar <= 1e-6 || ar === 0) continue; const l = Math.max(x0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), r = Math.min(x1, W - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)), o = Math.max(y0, Math.ceil(Math.min(ay, by, cy) - 0.5)), e = Math.min(y1, H - 1, Math.floor(Math.max(ay, by, cy) - 0.5)); if (l > r || o > e || l < 0 || o < 0) continue; const iv = 1 / ar, ua = (by - cy) * iv, ub = (cx - bx) * iv, va = (cy - ay) * iv, vb = (ax - cx) * iv, px = l + 0.5, py = o + 0.5, zc = SZ[c], dzu = SZ[a] - zc, dzv = SZ[b] - zc; let u0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) * iv, v0 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) * iv; for (let y = o; y <= e; y++, u0 += ub, v0 += vb) { let u = u0, v = v0, i = y * W + l; for (let x = l; x <= r; x++, i++, u += ua, v += va) { if (u < -1e-5 || v < -1e-5 || u + v > 1.00001) continue; const m = MA[i]; if (m === 1 || m === 3) faz(i, zc + u * dzu + v * dzv, t * 2, u, v); } } } };
  const projeta = (P, N, f) => { for (let i = 0, q = 0, n = P.length / 3; i < n; i++, q += 3) { const x = P[q] - N[q] * f, y = P[q + 1] - N[q + 1] * f, z = P[q + 2] - N[q + 2] * f; SX[i] = (x * cp + y * sp) * K + TX; SY[i] = (x * sp * st - y * cp * st - z * ct) * K + TY; SZ[i] = x * sp * ct - y * cp * ct + z * st; } };
  const raio = (P, N, T, TA, ua2, tex, tw, fundo, parte, vale) => { const n = W * H; if (ZB.length < n) { ZB = new Float32Array(Math.ceil(n * 1.1)); RX = new Uint8Array(Math.ceil(n * 1.1)); } x0 = Math.max(0, x0); y0 = Math.max(0, y0); for (let y = y0; y <= Math.min(y1, H - 1); y++) { ZB.fill(LONGE, y * W, (y + 1) * W); RX.fill(0, y * W, (y + 1) * W); } TEMRX = true;
    projeta(P, N, 0); varre(T, T.length, null, (i, z) => { if (z < Z[i] - 1 && z > ZB[i]) ZB[i] = z; });
    const passo = 4.5; for (let d = 0; d <= fundo; d += passo) { projeta(P, N, d); varre(TA, TA.length, ua2, (i, z, q, u, v) => { if (z < ZB[i] - 3 || z > Z[i] + 4) return; const uv = UV[i]; if (!vale[parte[(uv >>> 25) * (tw >> 3) + ((uv & 65535) >> 9)]]) return; const w = 1 - u - v, tx = ua2[q] * u + ua2[q + 2] * v + ua2[q + 4] * w, ty = ua2[q + 1] * u + ua2[q + 3] * v + ua2[q + 5] * w, fx = tx & 63, fy = ty & 63, a = (ty >> 6) * tw + (tx >> 6), s = ((tex[a] * (64 - fx) + tex[a + 1] * fx) * (64 - fy) + (tex[a + tw] * (64 - fx) + tex[a + tw + 1] * fx) * fy) / 4096 - 128, k = s * 3; if (k > RX[i]) RX[i] = k > 255 ? 255 : k; }); } };
  /* the furniture painted nearer than a flat thing that stands at p along the directions a and b, with a margin of g pixels around it */
  const frente = (p, a, b, g) => {
    const v = (q) => [q[0] * cp + q[1] * sp, q[0] * sp * st - q[1] * cp * st - q[2] * ct, q[0] * sp * ct - q[1] * cp * ct + q[2] * st], P = v(p), A = v(a), B = v(b), D = A[0] * B[1] - A[1] * B[0], gx = (A[2] * B[1] - A[1] * B[2]) / D, gy = (A[0] * B[2] - A[2] * B[0]) / D, M = new Uint8ClampedArray(W * H * 4), r = Math.max(1, Math.round(g)), L = new Int32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0, i = y * W, n = 0; x < W; x++, i++) { if (MA[i] > 3 && Z[i] > P[2] + ((x - TX) / K - P[0]) * gx + ((y - TY) / K - P[1]) * gy + 12) { for (let k = n === r ? 0 : r; k >= 0; k--) if (x >= k) L[i - k] = 1; n = r; } else if (n) { L[i] = 1; n--; } }
    for (let x = 0; x < W; x++) for (let y = 0, i = x, n = 0; y < H; y++, i += W) { if (L[i]) { for (let k = n === r ? 0 : r; k >= 0; k--) if (y >= k) M[(i - k * W) * 4 + 3] = 255; n = r; } else if (n) { M[i * 4 + 3] = 255; n--; } }
    return M;
  };
  return { hex, frente, comeca, usou: (n) => USO >> n & 1 || n == 15, punhos, malha, sombra, rola, raio, fino: (px) => px / K, torno, cilindro, esfera, tubo, caixa, fecha, material, fosco, metal, preto, set fundo(v) { FUNDO = v; }, recorte: () => { const M = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < W * H; i++) M[i * 4 + 3] = ER[i]; return M; }, get caixaTela() { return [Math.max(0, x0 - 12), Math.max(0, y0 - 12), Math.min(W - 1, x1 + 12), Math.min(H - 1, y1 + 12)]; }, get apaga() { return ER; } };
})();
