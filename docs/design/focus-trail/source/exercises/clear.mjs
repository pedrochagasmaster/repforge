/* Keeps what the hands hold out of the body.
   `fundo` measures, on the skin itself, how deep a dumbbell, a kettlebell, a ball or a bar goes in at one moment of the rep.
   `afasta` finds how far the hands must move away, along the rep, so that it only touches. build.mjs writes the answer into the table. */
const men = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], tam = (a) => Math.hypot(a[0], a[1], a[2]);
const reta = (q, a, b) => { const v = men(b, a), w = men(q, a), t = Math.max(0, Math.min(1, dot(w, v) / (dot(v, v) || 1))); return Math.hypot(w[0] - v[0] * t, w[1] - v[1] * t, w[2] - v[2] * t); };
/* the radius of a turned solid at t along its axis */
const raio = (L, t) => { let R = 0; for (let k = 1; k < L.length; k++) { const [a, x] = L[k - 1], [b, y] = L[k], lo = Math.min(a, b), hi = Math.max(a, b); if (t >= lo && t <= hi) R = Math.max(R, hi - lo < 1e-6 ? Math.max(x, y) : x + (y - x) * (t - a) / (b - a)); } return R; };
const BARRAS = ['barra', 'smith', 'haste', 'hasteDupla', 'barrinha', 'rolinho'], JUNTAS = ['um', 'kettle', 'medicinal', 'landmine', 'corda', 'trap', 'log', 'placa', ...BARRAS], NA_MAO = ['halteres', 'kettles', 'maquina', 'manche', 'alcas', 'pesoTronco', ...JUNTAS];

export const folga = ({ Boneco, Pintor, Corpo3D }) => {
  const segura = (r) => (r.pecas || []).some((p) => NA_MAO.includes(p));
  /* the worst depth at moment u, and the way out: [mm, out, ahead, up]. With `cabo`, that of the cables */
  const FIO = 10, fundo = (r, u, cabo) => {
    const solidos = [], barras = [], antes = {}, troca = { malha() {}, punhos() {}, raio() {}, caixa() {}, tubo() {}, cilindro(a, b, R, m) { const v = men(b, a), t = tam(v); if (t > 300 && R < 30 && (m === FIO) === !!cabo) barras.push([a, v.map((x) => x / t), t, cabo ? 4 : R]); }, esfera(p, R) { if (!cabo) solidos.push([p, [0, 0, 1], Array.from({ length: 15 }, (_, i) => [-Math.cos(i / 14 * Math.PI) * R, Math.sin(i / 14 * Math.PI) * R])]); }, torno(p, v, L) { const t = tam(v); if (!cabo) solidos.push([p, v.map((x) => x / t), L]); } };
    for (const k in troca) { antes[k] = Pintor[k]; Pintor[k] = troca[k]; } let pele, J; const monta = Corpo3D.monta; Corpo3D.monta = (...a) => pele = monta(...a);
    try { J = Boneco.desenha({ ...r, movel: [], musculos: [], raio: 0, pecas: cabo ? r.pecas : r.pecas.filter((p) => NA_MAO.includes(p)) }, u, { kg: 22, placas: [] }); } finally { Object.assign(Pintor, antes); Corpo3D.monta = monta; }
    const { P, N } = pele, junta = !r.lado && r.pecas.some((p) => JUNTAS.includes(p)); let pior = [0, 0, 0, 0];
    for (const [a, w, L] of solidos) {
      const T = L.map((x) => x[0]), t0 = Math.min(...T), t1 = Math.max(...T), R = Math.max(...L.map((x) => x[1])), c = a.map((x, k) => x + w[k] * (t0 + t1) / 2), al = Math.hypot(R, (t1 - t0) / 2); let h1 = 0, s = [0, 0, 0];
      for (let k = 0; k < P.length; k += 3) {
        if (Math.abs(P[k] - c[0]) > al || Math.abs(P[k + 1] - c[1]) > al || Math.abs(P[k + 2] - c[2]) > al) continue;
        const q = [P[k], P[k + 1], P[k + 2]], d = men(q, a), t = dot(d, w); if (t <= t0 || t >= t1) continue; const h = Math.min(raio(L, t) - Math.sqrt(Math.max(0, dot(d, d) - t * t)), t - t0, t1 - t); if (h < 2) continue;
        if ([J.L, J.R].some((e) => reta(q, e.gr, e.co) < 62 || tam(men(q, e.gr)) < 110)) continue;   /* the hand and its forearm do touch it */
        h1 = Math.max(h1, h); for (let i = 0; i < 3; i++) s[i] += N[k + i] * h;
      }
      if (h1 > pior[0]) { const n = tam(s) || 1, l = junta ? 0 : tam(men(c, J.L.gr)) < tam(men(c, J.R.gr)) ? 1 : -1; pior = [h1, l * dot(s, J.XR) / n, dot(s, J.F) / n, s[2] / n]; }
    }
    /* a bar can be all the way in: look at the skin nearest to each stretch of it, and at which side of that skin it is */
    for (const [a, w, t1, R] of barras) {
      const n = Math.ceil(t1 / 25), perto = new Float64Array(n).fill(cabo ? 45 : 130), qual = new Int32Array(n).fill(-1);
      for (let k = 0; k < P.length; k += 3) {
        const x = P[k] - a[0], y = P[k + 1] - a[1], z = P[k + 2] - a[2], t = x * w[0] + y * w[1] + z * w[2]; if (t <= (cabo ? 70 : 0) || t >= t1) continue; const d = Math.sqrt(Math.max(0, x * x + y * y + z * z - t * t)), i = Math.floor(t / 25); if (d >= perto[i]) continue;
        const q = [P[k], P[k + 1], P[k + 2]]; if ([J.L, J.R].some((e) => reta(q, e.gr, e.co) < 62 || tam(men(q, e.gr)) < 100)) continue; perto[i] = d; qual[i] = k;
      }
      let h1 = 0; const s = [0, 0, 0]; qual.forEach((k) => { if (k < 0) return; const v = [a[0] - P[k], a[1] - P[k + 1], a[2] - P[k + 2]], t = dot(v, w), h = R - [0, 1, 2].reduce((m, i) => m + (v[i] - w[i] * t) * N[k + i], 0); if (h < 2) return; h1 = Math.max(h1, h); for (let i = 0; i < 3; i++) s[i] += N[k + i] * h; });
      if (h1 > pior[0]) { const m = tam(s) || 1; pior = [h1, 0, dot(s, J.F) / m, s[2] / m]; }
    }
    return pior;
  };
  /* the same for what the body leans on, sits on or wears, one piece at a time: [how deep in what gives, a cushion or a ball, how deep in steel, iron or wood] */
  const apoio = (r, u) => {
    const pior = [0, 0], DURO = [4, 5, 7, 13]; let S, C, pele; const cil = (a, b, R, m) => { const v = men(b, a), t = tam(v); if (t > 1) S.push([a, v.map((x) => x / t), [[0, R], [t, R]], m]); };
    const troca = { malha() {}, punhos() {}, raio() {}, rola() {}, cilindro: cil, tubo(L, R, m) { for (let k = 1; k < L.length; k++) cil(L[k - 1], L[k], R, m); }, esfera(p, R) { S.push([p, [0, 0, 1], Array.from({ length: 15 }, (_, i) => [-Math.cos(i / 14 * Math.PI) * R, Math.sin(i / 14 * Math.PI) * R])]); }, torno(p, v, L, m) { const t = tam(v); S.push([p, v.map((x) => x / t), L, m]); }, caixa(p, a, b, c, m) { C.push([p, [a, b, c], m]); } }, antes = {}, monta = Corpo3D.monta;
    for (const k in troca) { antes[k] = Pintor[k]; Pintor[k] = troca[k]; } Corpo3D.monta = (...a) => pele ||= monta(...a);
    try {
      for (const [pecas, movel] of [...(r.movel || []).map((m) => [[], [m]]), ...(r.pecas || []).filter((p) => !NA_MAO.includes(p) && p !== 'trap' && !p.startsWith('elastico')).map((p) => [[p], []])]) {
        S = []; C = []; const J = Boneco.desenha({ ...r, pecas, movel, musculos: [], raio: 0 }, u, { kg: 22, placas: [] }), P = pele.P, q = [0, 0, 0], livre = () => [J.L, J.R].some((e) => reta(q, e.gr, e.co) < 62 || tam(men(q, e.gr)) < 110);
        const olha = (c, al, m, h) => { const o = DURO.includes(m) ? 1 : 0; for (let k = 0; k < P.length; k += 3) { if (Math.abs(P[k] - c[0]) > al || Math.abs(P[k + 1] - c[1]) > al || Math.abs(P[k + 2] - c[2]) > al) continue; q[0] = P[k]; q[1] = P[k + 1]; q[2] = P[k + 2]; const d = h(q); if (d > pior[o] && !livre()) pior[o] = d; } };
        for (const [a, w, L, m] of S) { const T = L.map((x) => x[0]), t0 = Math.min(...T), t1 = Math.max(...T), R = Math.max(...L.map((x) => x[1])); if (R > 20) olha(a.map((x, k) => x + w[k] * (t0 + t1) / 2), Math.hypot(R, (t1 - t0) / 2), m, (q) => { const d = men(q, a), t = dot(d, w); return t <= t0 || t >= t1 ? 0 : Math.min(raio(L, t) - Math.sqrt(Math.max(0, dot(d, d) - t * t)), t - t0, t1 - t); }); }
        for (const [c, e, m] of C) {
          const l = e.map(tam), [o, a, b] = [0, 1, 2].sort((i, j) => l[i] - l[j]), n = (d, k) => dot(d, e[k]) / l[k];
          if (DURO.includes(m) || l[o] > 60) { olha(c, Math.hypot(...l), m, (q) => { const d = men(q, c); return Math.min(...e.map((v, k) => l[k] - Math.abs(n(d, k)))); }); continue; }
          /* a pad is thin: what counts is how far past the face that the body leans on, or in from an edge */
          const beira = (d) => Math.min(l[a] - Math.abs(n(d, a)), l[b] - Math.abs(n(d, b))); let lado = 0, todos = 0;
          for (let k = 0; k < P.length; k += 3) { const d = men([P[k], P[k + 1], P[k + 2]], c); if (beira(d) > 0 && Math.abs(n(d, o)) < 260) { lado += Math.sign(n(d, o)); todos++; } }
          olha(c, Math.hypot(...l), m, (q) => { const d = men(q, c), h = n(d, o); return Math.abs(h) < l[o] ? Math.min(Math.abs(lado) < todos * 0.5 ? l[o] - Math.abs(h) : l[o] - h * (lado < 0 ? -1 : 1), beira(d)) : 0; });   /* between the arms and the chest: the nearer face */
        }
      }
    } finally { Object.assign(Pintor, antes); Corpo3D.monta = monta; }
    return pior;
  };
  /* how deep a hand goes into what it holds or leans on. An open hand may only touch; a closed one goes round a handle, so only thick things count */
  const mao = (r, u) => {
    const S = [], antes = {}, monta = Corpo3D.monta, cil = (a, b, R) => { const v = men(b, a), t = tam(v); if (t > 1 && R > 12) S.push([a, v.map((x) => x / t), [[0, R], [t, R]], R]); }; let maos;
    const troca = { malha() {}, punhos() {}, raio() {}, rola() {}, cilindro: cil, tubo(L, R) { for (let k = 1; k < L.length; k++) cil(L[k - 1], L[k], R); }, esfera(p, R) { S.push([p, [0, 0, 1], Array.from({ length: 15 }, (_, i) => [-Math.cos(i / 14 * Math.PI) * R, Math.sin(i / 14 * Math.PI) * R]), R]); }, torno(p, v, L) { const t = tam(v); S.push([p, v.map((x) => x / t), L, Math.max(...L.map((x) => x[1]))]); }, caixa(p, a, b, c) { const e = [a, b, c], l = e.map(tam); S.push([p, e.map((v, k) => v.map((x) => x / l[k])), l, Math.min(...l)]); } };
    for (const k in troca) { antes[k] = Pintor[k]; Pintor[k] = troca[k]; } Corpo3D.monta = (...a) => { const q = monta(...a); maos = q.maos; return q; };
    try { Boneco.desenha({ ...r, musculos: [], raio: 0 }, u, { kg: 22, placas: [] }); } finally { Object.assign(Pintor, antes); Corpo3D.monta = monta; }
    let pior = 0;
    for (const m of maos) { const v = Corpo3D.mao[m.aberta ? 'A' : 'F'].P; for (let i = 0; i < v.length; i += 3) { const q = [0, 1, 2].map((k) => m.o[k] + m.x[k] * v[i] + m.y[k] * v[i + 1] + m.z[k] * v[i + 2]);
      for (const [a, w, L, R] of S) { if (!m.aberta && R < 60) continue; const d = men(q, a); let h; if (Array.isArray(w[0])) h = Math.min(...w.map((e, k) => L[k] - Math.abs(dot(d, e)))); else { const t = dot(d, w), t0 = Math.min(L[0][0], L[L.length - 1][0]), t1 = Math.max(L[0][0], L[L.length - 1][0]); h = t <= t0 || t >= t1 ? 0 : Math.min(raio(L, t) - Math.sqrt(Math.max(0, dot(d, d) - t * t)), t - t0, t1 - t); } if (h > pior) pior = h; } } }
    return pior;
  };
  /* how deep the middle of a cable, a strap, a band or a thin bar runs inside the body, away from the hands that hold it: every 15 mm of it against the nearest skin */
  const atravessa = (r, u) => {
    const S = [], antes = {}, monta = Corpo3D.monta, T = 110; let pele, J; const nada = () => {}, fino = (a, b, R) => { if (R < 21) S.push([a, b, R]); }, linha = (L, R) => { for (let k = 1; k < L.length; k++) fino(L[k - 1], L[k], R); };
    const troca = { malha: nada, punhos: nada, raio: nada, rola: nada, esfera: nada, torno: nada, caixa: nada, cilindro: fino, tubo: linha, cinta: (L, h, al, e) => linha(L, e) };
    for (const k in troca) { antes[k] = Pintor[k]; Pintor[k] = troca[k]; } Corpo3D.monta = (...a) => pele ||= monta(...a);
    try { J = Boneco.desenha({ ...r, musculos: [], raio: 0 }, u, { kg: 22, placas: [] }); } finally { Object.assign(Pintor, antes); Corpo3D.monta = monta; }
    const { P, N } = pele, casa = new Map(), chave = (x, y, z) => (x + 500) * 1e6 + (y + 500) * 1e3 + z + 500; let pior = 0;
    for (let k = 0; k < P.length; k += 3) { const q = chave(Math.floor(P[k] / T), Math.floor(P[k + 1] / T), Math.floor(P[k + 2] / T)); (casa.get(q) || casa.set(q, []).get(q)).push(k); }
    for (const [a, b, R] of S) {
      const v = men(b, a), n = Math.max(1, Math.round(tam(v) / 15));
      for (let j = 0; j <= n; j++) {
        const x = a.map((w, k) => w + v[k] * j / n); if ([J.L, J.R].some((e) => tam(men(x, e.gr)) < 120)) continue; const c = x.map((w) => Math.floor(w / T)); let perto = T * T, qual = -1;
        for (let dx = -1; dx < 2; dx++) for (let dy = -1; dy < 2; dy++) for (let dz = -1; dz < 2; dz++) for (const k of casa.get(chave(c[0] + dx, c[1] + dy, c[2] + dz)) || []) { const d = (P[k] - x[0]) ** 2 + (P[k + 1] - x[1]) ** 2 + (P[k + 2] - x[2]) ** 2; if (d < perto) { perto = d; qual = k; } }
        if (qual >= 0) pior = Math.max(pior, -((x[0] - P[qual]) * N[qual] + (x[1] - P[qual + 1]) * N[qual + 1] + (x[2] - P[qual + 2]) * N[qual + 2]));
      }
    }
    return pior;
  };
  /* the way out is the one the skin gives, or straight out, ahead or up; the shortest that works wins. Never inward, never down */
  const SAIDAS = [(x, f, z) => { const d = Math.hypot(x, f); return z > 0.8 || d < 0.3 ? [0, 0, 1] : [Math.max(0, x) * Math.min(1.5, 1 / d), f * Math.min(1.5, 1 / d), 0]; }, () => [1, 0.15, 0], () => [0, 1, 0], () => [0, 0.3, 1], () => [0, -1, 0]];
  const passos = (r, n) => Array.from({ length: n + 1 }, (_, i) => i / n * (r.ciclo ? 0.9999 : 1)), maximo = (r, n = 16) => Math.max(...passos(r, n).map((u) => fundo(r, u)[0]));
  const afasta = (r) => {
    const n = r.ciclo ? 0 : 8, junta = !r.lado && r.pecas.some((p) => JUNTAS.includes(p)), tenta = [];
    SAIDAS.forEach((saida, qual) => {
      if (junta && qual === 1) return; const V = Array.from({ length: n + 1 }, () => [0, 0, 0]); let menor = [1e9, null];
      for (let vez = 0; vez < 12; vez++) {
        r.livre = V.flat().map((x) => Math.round(x)); let pior = 0; const mais = V.map(() => [0, 0, 0]);
        passos(r, 8).forEach((u, i) => { const [h, x, f, z] = fundo(r, u); pior = Math.max(pior, h); if (h < 5) return; const d = saida(x, f, z).map((v) => v * h * 0.8); for (const k of n ? [Math.max(0, i - 1), i, Math.min(n, i + 1)] : [0]) { const e = k === i || !n ? d : d.map((v) => v * 0.6); if (tam(e) > tam(mais[k])) mais[k] = e; } });
        if (pior < menor[0]) menor = [pior, r.livre]; if (pior < 6) break; V.forEach((v, k) => { for (let i = 0; i < 3; i++) v[i] += mais[k][i]; });
        if (Math.max(...V.map(tam)) > 215) break;
      }
      if (menor[1]) { r.livre = menor[1]; const v = V.map((_, k) => tam(menor[1].slice(k * 3, k * 3 + 3))); tenta.push([maximo(r), Math.max(...v), menor[1], qual]); }
    });
    tenta.sort((a, b) => Math.max(0, a[0] - 9) * 6 + a[1] - Math.max(0, b[0] - 9) * 6 - b[1]); r.livre = tenta[0][2]; return tenta[0];
  };
  return { segura, fundo, maximo, afasta, apoio, mao, atravessa };
};
