/* Keeps what the hands hold out of the body.
   `fundo` measures, on the skin itself, how deep a dumbbell, a kettlebell, a ball or a bar goes in at one moment of the rep.
   `afasta` finds how far the hands must move away, along the rep, so that it only touches. build.mjs writes the answer into the table. */
const men = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], tam = (a) => Math.hypot(a[0], a[1], a[2]);
const reta = (q, a, b) => { const v = men(b, a), w = men(q, a), t = Math.max(0, Math.min(1, dot(w, v) / (dot(v, v) || 1))); return Math.hypot(w[0] - v[0] * t, w[1] - v[1] * t, w[2] - v[2] * t); };
/* the radius of a turned solid at t along its axis */
const raio = (L, t) => { let R = 0; for (let k = 1; k < L.length; k++) { const [a, x] = L[k - 1], [b, y] = L[k], lo = Math.min(a, b), hi = Math.max(a, b); if (t >= lo && t <= hi) R = Math.max(R, hi - lo < 1e-6 ? Math.max(x, y) : x + (y - x) * (t - a) / (b - a)); } return R; };
const BARRAS = ['barra', 'smith', 'haste', 'barrinha', 'rolinho'], NA_MAO = ['halteres', 'um', 'kettles', 'kettle', 'medicinal', ...BARRAS], JUNTAS = ['um', 'kettle', 'medicinal', ...BARRAS];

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
  /* the same for what the body leans on, sits on or wears, one piece at a time; cushions and balls give a little */
  const apoio = (r, u) => {
    let pior = 0, S, C, pele; const cil = (a, b, R) => { const v = men(b, a), t = tam(v); if (t > 1) S.push([a, v.map((x) => x / t), [[0, R], [t, R]]]); };
    const troca = { malha() {}, punhos() {}, raio() {}, rola() {}, cilindro: cil, tubo(L, R) { for (let k = 1; k < L.length; k++) cil(L[k - 1], L[k], R); }, esfera(p, R) { S.push([p, [0, 0, 1], Array.from({ length: 15 }, (_, i) => [-Math.cos(i / 14 * Math.PI) * R, Math.sin(i / 14 * Math.PI) * R])]); }, torno(p, v, L) { const t = tam(v); S.push([p, v.map((x) => x / t), L]); }, caixa(p, ...e) { C.push([p, e]); } }, antes = {}, monta = Corpo3D.monta;
    for (const k in troca) { antes[k] = Pintor[k]; Pintor[k] = troca[k]; } Corpo3D.monta = (...a) => pele ||= monta(...a);
    try {
      for (const [pecas, movel] of [...(r.movel || []).map((m) => [[], [m]]), ...(r.pecas || []).filter((p) => !NA_MAO.includes(p) && p !== 'trap' && !p.startsWith('elastico')).map((p) => [[p], []])]) {
        S = []; C = []; const J = Boneco.desenha({ ...r, pecas, movel, musculos: [], raio: 0 }, u, { kg: 22, placas: [] }), P = pele.P, q = [0, 0, 0], livre = () => [J.L, J.R].some((e) => reta(q, e.gr, e.co) < 62 || tam(men(q, e.gr)) < 110);
        const olha = (c, al, h) => { for (let k = 0; k < P.length; k += 3) { if (Math.abs(P[k] - c[0]) > al || Math.abs(P[k + 1] - c[1]) > al || Math.abs(P[k + 2] - c[2]) > al) continue; q[0] = P[k]; q[1] = P[k + 1]; q[2] = P[k + 2]; const d = h(q); if (d > pior && !livre()) pior = d; } };
        for (const [a, w, L] of S) { const T = L.map((x) => x[0]), t0 = Math.min(...T), t1 = Math.max(...T), R = Math.max(...L.map((x) => x[1])); if (R > 20) olha(a.map((x, k) => x + w[k] * (t0 + t1) / 2), Math.hypot(R, (t1 - t0) / 2), (q) => { const d = men(q, a), t = dot(d, w); return t <= t0 || t >= t1 ? 0 : Math.min(raio(L, t) - Math.sqrt(Math.max(0, dot(d, d) - t * t)), t - t0, t1 - t); }); }
        for (const [c, e] of C) { const l = e.map(tam); olha(c, Math.hypot(...l), (q) => { const d = men(q, c); return Math.min(...e.map((v, k) => l[k] - Math.abs(dot(d, v)) / l[k])); }); }
      }
    } finally { Object.assign(Pintor, antes); Corpo3D.monta = monta; }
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
  return { segura, fundo, maximo, afasta, apoio };
};
