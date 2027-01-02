/* What is drawn has to be held by something. For one moment of a gesture:
   cabo   how far the end of a cable, strap or chain is from anything it could be tied to
   solta  the first piece that reaches neither the floor nor the body through what it touches
   ancora the first piece of a machine that would fall if nobody were there: free weights, straps and bands are left out
   mao    how far a closed hand is from what it should be holding
   piso   how far under the floor the lowest piece is
   Lengths in millimetres. */
const men = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], tam = (a) => Math.hypot(a[0], a[1], a[2]), mais = (a, v, t) => [a[0] + v[0] * t, a[1] + v[1] * t, a[2] + v[2] * t];
const reta = (q, a, b) => { const v = men(b, a), w = men(q, a), t = Math.max(0, Math.min(1, dot(w, v) / (dot(v, v) || 1))); return tam(mais(w, v, -t)); };
const MAQUINA = ['coluna', 'maquina', 'garfo', 'voo', 'giroAlto', 'hastes', 'ombreiras', 'almofadas', 'almofadaPeito', 'roletes', 'padPerna', 'padCabeca', 'manche', 'roscaAlta', 'pedais', 'landmine'];
const FIO = [8, 9, 10], TETO = 2150, FOLGA = 30;

export const preso = ({ Boneco, Pintor }) => {
  /* the painter's solids, kept as distances instead of drawn */
  const pecas = (r, u) => {
    let piso = 0; const S = [], fios = [], guarda = {}, desce = (z) => { piso = Math.max(piso, -z); }, poe = (d, p, r, m) => S.push({ d, p, r, m, baixo: Math.min(...p.map((q) => q[2])) - r });
    const capsula = (a, b, R, m) => poe((q) => reta(q, a, b) - R, Array.from({ length: 13 }, (_, i) => mais(a, men(b, a), i / 12)), R, m);
    const troca = {
      malha() {}, punhos() {}, raio() {}, rola() {},
      cilindro(a, b, R, m) { const fio = FIO.includes(m) && tam(men(b, a)) > 200; if (fio) fios.push([a, b, S.length]); desce(Math.min(a[2], b[2]) - R * Math.sqrt(Math.max(0, 1 - ((b[2] - a[2]) / (tam(men(b, a)) || 1)) ** 2))); capsula(a, b, R, m); },
      tubo(L, R, m) { poe((q) => Math.min(...L.slice(1).map((b, i) => reta(q, L[i], b))) - R, L, R, m); },
      esfera(p, R, m) { desce(p[2] - R); poe((q) => tam(men(q, p)) - R, [p], R, m); },
      torno(p, v, L, m) {
        const t = tam(v), e = v.map((x) => x / t), deita = Math.sqrt(Math.max(0, 1 - e[2] * e[2])); L.forEach(([x, R]) => desce(p[2] + e[2] * x - R * deita)); const X = L.map((q) => q[0]), a = mais(p, e, Math.min(...X)), h = Math.max(...X) - Math.min(...X), R = Math.max(...L.map((q) => q[1]));
        poe((q) => { const w = men(q, a), k = dot(w, e); return Math.hypot(Math.max(0, -k, k - h), Math.max(0, tam(mais(w, e, -k)) - R)); }, Array.from({ length: 5 }, (_, i) => mais(a, e, h * i / 4)), R, m);
      },
      caixa(c, a, b, d, m) {
        desce(c[2] - Math.abs(a[2]) - Math.abs(b[2]) - Math.abs(d[2]));
        const E = [a, b, d], p = []; for (const i of [-1, -0.5, 0, 0.5, 1]) for (const j of [-1, -0.5, 0, 0.5, 1]) for (const k of [-1, 0, 1]) p.push(mais(mais(mais(c, a, i), b, j), d, k));
        poe((q) => { const w = men(q, c); return tam(E.map((v) => Math.max(0, Math.abs(dot(w, v)) / tam(v) - tam(v)))); }, p, 0, m);
      },
    };
    for (const n in troca) { guarda[n] = Pintor[n]; Pintor[n] = troca[n]; }
    let J; try { J = Boneco.desenha({ ...r, musculos: [], raio: 0 }, u, { kg: 22, placas: [15] }); } finally { Object.assign(Pintor, guarda); }
    return { J, S, fios, piso };
  };
  const corpo = (J) => { const s = men(J.O, J.P).map((x) => x / tam(men(J.O, J.P))); return [[J.P, J.O, 130], [J.O, mais(J.O, s, 300), 110], ...[J.L, J.R].flatMap((q) => [[q.om, q.co, 55], [q.co, q.gr, 60], [q.ps, q.jo, 85], [q.jo, q.to, 60]])]; };
  return (r, u) => {
    const { J, S, fios, piso } = pecas(r, u), C = corpo(J), noCorpo = (q) => Math.min(...C.map(([a, b, R]) => reta(q, a, b) - R));
    const cabo = Math.max(0, ...fios.flatMap(([a, b, eu]) => [a, b].filter((q) => q[2] < TETO).map((q) => Math.min(q[2], noCorpo(q), ...S.filter((s, i) => i !== eu).map((s) => s.d(q))))));
    const primeira = (S, corpo) => { const ok = S.map((s) => s.baixo < 40 || s.p.some((q) => q[2] > TETO || corpo && noCorpo(q) < s.r + FOLGA)); let mudou = true;
    while (mudou) { mudou = false; S.forEach((s, i) => { if (ok[i] || !S.some((q, k) => ok[k] && (s.p.some((x) => q.d(x) < s.r + FOLGA) || q.p.some((x) => s.d(x) < q.r + FOLGA)))) return; ok[i] = mudou = true; }); } return ok.indexOf(false); };
    const mao = r.semMao ? 0 : Math.max(0, ...[J.L, J.R].filter((q) => !q.aberta).map((q) => Math.min(...S.map((s) => s.d(q.gr)))).filter(Number.isFinite));
    return { cabo, solta: primeira(S, true), ancora: primeira(pecas({ ...r, pecas: (r.pecas || []).filter((n) => MAQUINA.includes(n)), movel: (r.movel || []).filter(([n]) => n !== 'agua' && n !== 'pinos') }, u).S, false), mao, piso };
  };
};
