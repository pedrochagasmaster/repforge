/* What the other screens read: the sessions behind the program of Hoje. The current block began on 16 February, and the one before it on
   5 January. Everything is worked out from the same exercises, loads and last sessions that Hoje and Focus use, so a number never disagrees. */
const Livro = (() => {
  const DIA = 864e5, em = (m, d) => Date.UTC(2026, m, d), HOJE = em(2, 12), BLOCO = em(1, 16), ANTES = em(0, 5), CAI = [1, 3, 4, 5];
  const SEM = [['supino', 'inclinado', 'flexao', 'abdominal'], ['agacha', 'flexora', 'rosca', 'desenv'], ['terra', 'remada', 'puxada', 'martelo'], ['afundoTras', 'cinto', 'extensora', 'prancha']];
  const arr = (x) => Math.round(x * 100) / 100, um = (kg, r) => kg * (1 + r / 30);
  const topo = (S) => S.filter((q) => !q.aq).reduce((a, q) => !a || q.kg > a.kg || q.kg === a.kg && q.reps > a.reps ? q : a, null);
  /* the shoulder press stood still for three sessions, as the card of last week says */
  const hist = (e) => e.id === 'desenv' ? [e.hist[2], e.hist[3], e.hist[3], e.hist[3]] : e.hist;
  const monta = (c) => {
    const E = c.fichas(), L = [], n = (id) => id === 'supino' ? 4 : E[id].n;
    const sessao = (t, i, k, m, w) => {
      const ex = SEM[i].map((id, p) => {
        const e = E[id], H = hist(e), nua = !e.passo, N = n(id); if (!H.length) return null;
        const at = w == null ? H[Math.max(0, H.length - m + k)] : nua ? Math.max(3, H[0] - Math.round((6 - w) * 0.5)) : Math.max(e.barra || e.passo, arr(H[0] - e.passo * Math.round((6 - w) * 0.55))), fim = w == null && k === m - 1 && e.ultima, ant = w == null ? H[Math.max(0, H.length - m + k - 1)] : w ? Math.max(e.barra || e.passo, arr(H[0] - e.passo * Math.round((7 - w) * 0.55))) : null, r0 = nua ? at : (e.mira || 8) + 1 + (ant === at ? 1 : 0), x = w ?? k;
        const S = Array.from({ length: N }, (_, j) => ({ kg: nua ? 0 : e.pesada && j ? arr(Math.round(at * 0.8 / e.passo) * e.passo) : at, reps: fim ? e.ultima.reps[j] ?? e.ultima.reps[e.ultima.reps.length - 1] : e.pesada ? j ? 9 : 4 : Math.max(2, r0 - j), sobra: (x + p + j) % 9 === 8 ? null : Math.max(0, 2 - Math.ceil(j * 0.6)) }));
        const aq = e.barra && !p && !nua ? [0.5, 0.75].map((f, j) => ({ kg: Math.max(e.barra, Math.round(at * f / e.passo) * e.passo), reps: 8 - 4 * j, aq: true })) : [];
        return { e, sets: aq.concat(S), nota: e.nota || '' };
      }).filter(Boolean);
      L.push({ t, dia: i, w, ex, min: 31 + (t / DIA * 7 + i * 5) % 17, nota: t === em(2, 5) ? 'Dormi pouco, mas rendeu.' : '', peso: i === 0 ? c.lb ? 172 : 78 : null });
    };
    for (let w = 0; w < 6; w++) CAI.forEach((d, i) => { if (!(w === 2 && i === 3 || w === 4 && i === 1)) sessao(ANTES + (w * 7 + d) * DIA, i, w, 6, w); });
    const M = [4, 3, 3, 2], feitas = [0, 0, 0, 0];
    for (let w = 0; w < 4; w++) CAI.forEach((d, i) => { const t = BLOCO + (w * 7 + d) * DIA; if (t < HOJE && !(w === 2 && i === 3)) sessao(t, i, feitas[i]++, M[i], null); });
    L.sort((a, b) => a.t - b.t); if (c.props.treino === 'um') L.splice(0, L.findIndex((q) => q.t >= BLOCO)), L.splice(1);   /* ?treino=um: one session and one of everything */
    /* a workout that was just finished is the newest page of the book */
    const s = c.est(); if (s.salvo && s.feitos) { const D = c.lista().filter((x) => (s.feitos[x.id] || []).length); if (D.length) L.push({ t: HOJE, dia: s.dia ?? SEMANA.dia, w: null, ex: D.map((e) => ({ e, sets: s.feitos[e.id].map((q) => ({ kg: q.kg, reps: Math.floor(q.reps), sobra: typeof q.sobra === 'number' ? q.sobra : null, km: q.km })), nota: e.nota || '' })), min: 52, nota: '', peso: null, nova: true }); }
    L.forEach((q) => { q.k = q.t; });
    /* what was changed or taken out in Histórico */
    const X = c._mexe; if (X) { for (let i = L.length - 1; i >= 0; i--) { const q = L[i], m = X.muda[q.k]; if (X.fora[q.k]) L.splice(i, 1); else if (m) { q.t = m.t; q.ex = q.ex.map((x, j) => ({ ...x, sets: m.ex[j] || [] })).filter((x) => x.sets.length); } } L.sort((a, b) => a.t - b.t); }
    L.forEach((q, i) => { q.i = i; q.bloco = q.t >= BLOCO; q.sem = Math.floor((q.t - (q.bloco ? BLOCO : ANTES)) / DIA / 7) + 1; });
    return L;
  };
  /* records: heavier than ever, more reps with the heaviest load, or a better estimate */
  const recordes = (L) => {
    const M = new Map(), R = [];
    L.forEach((s) => s.ex.forEach((x) => {
      if (!x.e.passo) return; const q = topo(x.sets), m = M.get(x.e.id), e1 = Math.max(...x.sets.filter((y) => !y.aq).map((y) => um(y.kg, y.reps)));
      if (!m) { M.set(x.e.id, { kg: q.kg, reps: q.reps, e1 }); R.push({ s, x, q, k: [['load', 0], ['e1rm', 0]], primeira: true }); return; }
      const k = []; if (q.kg > m.kg) k.push(['load', arr(q.kg - m.kg)]); else if (q.kg === m.kg && q.reps > m.reps) k.push(['reps', q.reps - m.reps]); if (e1 > m.e1 + 0.05) k.push(['e1rm', arr(e1 - m.e1)]);
      if (q.kg > m.kg) { m.kg = q.kg; m.reps = q.reps; } else if (q.kg === m.kg) m.reps = Math.max(m.reps, q.reps); m.e1 = Math.max(m.e1, e1); if (k.length) R.push({ s, x, q, k });
    }));
    R.forEach((r) => { (r.s.rec ||= new Set()).add(r.x.e.id); }); return R;
  };
  const le = (c) => {
    const s = c.est(), chave = [c.props.inicio, c.props.treino, c.props.idioma, c.props.unidade, !!s.salvo, s.salvo ? s.parou : 0, c._mexe?.v].join('|'); if (c._livro?.chave === chave) return c._livro;
    const L = monta(c), R = recordes(L), E = c.fichas(), de = (id, so) => L.filter((q) => !so || q.bloco).flatMap((q) => q.ex.filter((x) => x.e.id === id).map((x) => ({ s: q, x, q: topo(x.sets), e1: arr(Math.max(0, ...x.sets.filter((y) => !y.aq).map((y) => um(y.kg, y.reps)))) })));
    /* hard sets of each muscle: the main one counts whole, the others count half */
    const conta = (X) => { const V = {}; X.forEach(([e, n]) => Catalogo.receita(e.linha).musculos.forEach((m, i) => { V[m] = (V[m] || 0) + n * (i ? 0.5 : 1); })); return V; };
    const plano = conta(SEM.flatMap((D) => D.filter((id) => E[id].passo).map((id) => [E[id], id === 'supino' ? 4 : E[id].n]))), feito = (f) => conta(L.filter(f).flatMap((q) => q.ex.filter((x) => x.e.passo).map((x) => [x.e, x.sets.filter((y) => !y.aq).length])));
    return c._livro = { chave, L, R, E, de, plano, feito, prog: SEM.flat(), bloco: L.filter((q) => q.bloco) };
  };
  /* one word for a session against the one before it */
  const palavra = (a, b) => {
    if (!a) return 'novo'; const so = (S) => S.sets.filter((y) => !y.aq).reduce((t, y) => t + y.reps, 0), p = topo(a.sets), q = topo(b.sets), e = (S) => Math.max(...S.sets.filter((y) => !y.aq).map((y) => um(y.kg, y.reps)));
    if (!b.e.passo || p.kg === q.kg) { const d = so(b) - so(a); return d > 0 ? 'melhor' : d < 0 ? 'pior' : 'igual'; }
    if (q.kg > p.kg) { const r = e(b) / e(a) - 1; return r > 0.01 ? 'melhor' : r < -0.01 ? 'pior' : 'igual'; } return 'outra';
  };
  const mexe = (c) => { const X = c._mexe ||= { fora: {}, muda: {}, v: 0 }; X.v++; return X; }, apaga = (c, k) => { mexe(c).fora[k] = 1; }, muda = (c, k, t, ex) => { mexe(c).muda[k] = { t, ex }; };
  return { le, apaga, muda, topo, um, arr, palavra, hist, DIA, HOJE, BLOCO, ANTES, SEM, CAI };
})();
