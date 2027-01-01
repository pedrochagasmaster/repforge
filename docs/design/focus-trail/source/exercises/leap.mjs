/* Nothing may leap during a repetition: not a dumbbell that turns round in the hand, not a cable, not a hand, not a patch of skin.
   Every piece is followed from one moment to the next; where one moves far, that stretch is cut in eight and looked at again,
   and then once more: what is only quick moves less in a shorter time, and what leaps does not.
   Returns the longest move within one of those small steps, in millimetres, what moved, and when. */
const N = 14, LONGE = 70, PERTO = 20, ROLA = ['escalada', 'escada'];   /* the rungs and the steps of a climber come round again */
const entre = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/* halfway along, by length: how many points a line has may change */
const metade = (L) => { let t = 0; for (let k = 1; k < L.length; k++) t += entre(L[k - 1], L[k]); t /= 2; for (let k = 1; k < L.length; k++) { const d = entre(L[k - 1], L[k]); if (t <= d) return L[k].map((x, i) => L[k - 1][i] + (x - L[k - 1][i]) * (d ? t / d : 0)); t -= d; } return L[L.length - 1]; };
const par = (a, b) => { let d = 0, v = 0; for (let k = 1; k < a.length; k++) { d = Math.max(d, entre(a[k], b[k])); v = Math.max(v, entre(a[k], b[a.length - k])); } return 'dmp'.includes(a[0]) ? d : Math.min(d, v); };

export const salta = ({ Boneco, Pintor, Corpo3D }) => {
  const cena = (r, u) => {
    const S = [], guarda = {}, monta = Corpo3D.monta, leve = { malha() {}, punhos() {}, raio() {}, rola() {}, cilindro(a, b) { S.push(['c', a, b]); }, tubo(L) { S.push(['t', L[0], metade(L), L[L.length - 1]]); }, esfera(p) { S.push(['e', p]); }, torno(p, v) { const t = Math.hypot(...v); S.push(['d', p, p.map((x, k) => x + v[k] / t * 100)]); }, caixa(c) { S.push(['b', c]); } };
    for (const k in leve) { guarda[k] = Pintor[k]; Pintor[k] = leve[k]; }
    Corpo3D.monta = (...a) => { const q = monta(...a); q.maos.forEach((m) => S.push(['m', m.o, ...[m.x, m.y, m.z].map((v) => m.o.map((x, k) => x + v[k] * 90))])); for (let i = 0; i < q.P.length; i += 111) S.push(['p', [q.P[i], q.P[i + 1], q.P[i + 2]]]); return q; };
    try { Boneco.desenha({ ...r, musculos: [], raio: 0 }, u, { kg: 22, placas: [20] }); } finally { Object.assign(Pintor, guarda); Corpo3D.monta = monta; }
    return S;
  };
  /* two of a kind may change places: a piece is compared with the nearest one like it */
  const passo = (A, B) => { if (A.length !== B.length) return [999, 'a piece comes or goes']; let d = 0, q = ''; A.forEach((a, i) => { let m = a[0] === B[i][0] ? par(a, B[i]) : 1e3; if (m > 15 && !'mp'.includes(a[0])) for (const b of B) if (b[0] === a[0]) m = Math.min(m, par(a, b)); if (m > d) { d = m; q = { m: 'a hand', p: 'the skin' }[a[0]] || 'piece ' + i; } }); return [d, q]; };
  const corta = (r, A, t0, t1, ve) => { for (let k = 1, X = A, a = t0; k <= 8; k++) { const t = t0 + (t1 - t0) * k / 8, Y = cena(r, t), [d, q] = passo(X, Y); ve(X, Y, a, t, d, q); X = Y; a = t; } };
  return (r) => {
    if ((r.movel || []).some(([n]) => ROLA.includes(n))) return [0];
    const fim = r.ciclo ? 0.9999 : 1, n = r.ciclo ? 2 * N : N; let A = cena(r, 0), pior = [0];
    for (let i = 1; i <= n; i++) { const B = cena(r, i / n * fim); if (passo(A, B)[0] > LONGE) corta(r, A, (i - 1) / n * fim, i / n * fim, (X, Y, t0, t1, d) => { if (d > PERTO) corta(r, X, t0, t1, (a, b, c, t, e, q) => { if (e > pior[0]) pior = [e, q, t]; }); }); A = B; }
    return pior;
  };
};
