/* What moves with the hands may not go through the furniture. For one moment of a gesture: how deep the bar,
   the plates or the dumbbells are inside a bench, a box or a machine, in millimetres, and which piece it is.
   Cables are left out, since one ends inside its pulley. */
const men = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], tam = (a) => Math.hypot(a[0], a[1], a[2]), mais = (a, v, t) => [a[0] + v[0] * t, a[1] + v[1] * t, a[2] + v[2] * t];
const MAOS = ['halteres', 'um', 'kettles', 'kettle', 'medicinal', 'barra', 'smith', 'haste', 'hasteDupla', 'landmine', 'corda', 'alcas', 'manche', 'barrinha', 'rolinho', 'trap', 'placa', 'log', 'w', 'pesoTronco'], FIO = [8, 9, 10];
/* two directions across an axis */
const cruzado = (e) => { const a = Math.abs(e[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], v = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], x = v(e, a), t = tam(x), X = x.map((k) => k / t); return [X, v(e, X)]; };

export const atravessa = ({ Boneco, Pintor, Corpo3D }) => {
  const solidos = (r, u, pecas, movel) => {
    const S = [], guarda = {}, monta = Corpo3D.monta, tubo = (a, b, R, m) => { if (!FIO.includes(m)) S.push({ a, b, R }); };
    const troca = {
      malha() {}, punhos() {}, raio() {}, rola() {}, cilindro: tubo,
      tubo(L, R, m) { L.slice(1).forEach((b, i) => tubo(L[i], b, R, m)); },
      esfera(p, R, m) { tubo(p, mais(p, [0, 0, 1], 1), R, m); },
      torno(p, v, L) { const t = tam(v), e = v.map((x) => x / t); L.slice(1).forEach(([x, R], i) => { const [x0, R0] = L[i]; if (Math.max(R, R0) > 5) S.push({ a: mais(p, e, x0), b: mais(p, e, x), R0, R, disco: 1 }); }); },
      caixa(c, a, b, d) { S.push({ c, E: [a, b, d] }); },
    };
    for (const n in troca) { guarda[n] = Pintor[n]; Pintor[n] = troca[n]; } Corpo3D.monta = (...a) => monta(...a);
    try { Boneco.desenha({ ...r, pecas, movel, musculos: [], raio: 0 }, u, { kg: 22, placas: [15] }); } catch { S.length = 0; } finally { Object.assign(Pintor, guarda); Corpo3D.monta = monta; }
    return S;
  };
  const casca = ({ a, b, R, R0 = R, disco, E }) => {
    if (E) return []; const d = men(b, a), t = tam(d); if (!t) return []; const [x, y] = cruzado(d.map((k) => k / t)), passos = disco ? 2 : 20, voltas = disco ? 24 : 8, p = [];
    for (let j = 0; j <= passos; j++) for (let w = 0; w < voltas; w++) { const k = j / passos, g = w * 2 * Math.PI / voltas, q = R0 + (R - R0) * k; p.push(mais(mais(mais(a, d, k), x, q * Math.cos(g)), y, q * Math.sin(g))); } return p;
  };
  const fundo = ({ a, b, R, c, E, disco }, q) => {
    if (E) { const d = men(q, c); return Math.min(...E.map((e) => tam(e) - Math.abs(dot(d, e)) / tam(e))); } if (disco) return 0;
    const v = men(b, a), d = men(q, a), t = dot(d, v) / (dot(v, v) || 1); return t <= 0 || t >= 1 ? 0 : R - tam(mais(d, v, -t));
  };
  return (r, u) => {
    const mao = (r.pecas || []).filter((p) => MAOS.includes(p)); let pior = [0]; if (!mao.length || !r.movel?.length) return pior;
    const P = solidos(r, u, mao, []).flatMap(casca); for (const m of r.movel) for (const s of solidos(r, u, [], [m])) for (const q of P) { const h = fundo(s, q); if (h > pior[0]) pior = [h, m[0]]; } return pior;
  };
};
