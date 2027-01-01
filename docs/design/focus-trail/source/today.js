/* The two ends of a workout, in the language of Focus: Hoje, where you leave from, and the summary, where you arrive.
   Everything here reads the same plan, the same sets and the same predictions as the workout itself. */
const SEMANA = { dia: 1, n: 4, total: 6, leve: 5, treinos: 4, feitos: [2], hoje: 4, dias: ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'], nomes: ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'] };
/* the days of the program: what each one trains */
const DIAS = [
  { nome: 'Peito e abdômen', L: ['supino', 'inclinado', 'flexao', 'abdominal'] }, { nome: 'Pernas e braços', L: null },
  { nome: 'Costas e bíceps', L: ['terra', 'remada', 'puxada', 'martelo'] }, { nome: 'Corpo inteiro', L: ['afundoTras', 'cinto', 'extensora', 'prancha'] }];
/* the address of the site, as a code to scan. In the app it is the link of the person's own sessions. */
const QR = { lado: 25, d: 'M0 0h7v1H0zM9 0h2v1H9zM12 0h1v1H12zM16 0h1v1H16zM18 0h7v1H18zM0 1h1v1H0zM6 1h1v1H6zM9 1h2v1H9zM13 1h1v1H13zM15 1h1v1H15zM18 1h1v1H18zM24 1h1v1H24zM0 2h1v1H0zM2 2h3v1H2zM6 2h1v1H6zM8 2h2v1H8zM11 2h1v1H11zM14 2h1v1H14zM16 2h1v1H16zM18 2h1v1H18zM20 2h3v1H20zM24 2h1v1H24zM0 3h1v1H0zM2 3h3v1H2zM6 3h1v1H6zM8 3h1v1H8zM11 3h1v1H11zM13 3h2v1H13zM18 3h1v1H18zM20 3h3v1H20zM24 3h1v1H24zM0 4h1v1H0zM2 4h3v1H2zM6 4h1v1H6zM8 4h4v1H8zM13 4h1v1H13zM18 4h1v1H18zM20 4h3v1H20zM24 4h1v1H24zM0 5h1v1H0zM6 5h1v1H6zM8 5h1v1H8zM10 5h1v1H10zM12 5h4v1H12zM18 5h1v1H18zM24 5h1v1H24zM0 6h7v1H0zM8 6h1v1H8zM10 6h1v1H10zM12 6h1v1H12zM14 6h1v1H14zM16 6h1v1H16zM18 6h7v1H18zM8 7h2v1H8zM11 7h1v1H11zM14 7h1v1H14zM0 8h1v1H0zM2 8h5v1H2zM9 8h3v1H9zM13 8h4v1H13zM18 8h5v1H18zM0 9h1v1H0zM3 9h1v1H3zM5 9h1v1H5zM7 9h1v1H7zM11 9h1v1H11zM13 9h1v1H13zM16 9h1v1H16zM19 9h1v1H19zM23 9h1v1H23zM0 10h2v1H0zM4 10h1v1H4zM6 10h1v1H6zM10 10h1v1H10zM14 10h3v1H14zM18 10h1v1H18zM21 10h1v1H21zM23 10h2v1H23zM0 11h2v1H0zM7 11h1v1H7zM9 11h1v1H9zM11 11h2v1H11zM14 11h6v1H14zM24 11h1v1H24zM0 12h1v1H0zM2 12h1v1H2zM4 12h1v1H4zM6 12h2v1H6zM10 12h1v1H10zM15 12h1v1H15zM17 12h4v1H17zM22 12h3v1H22zM0 13h1v1H0zM2 13h2v1H2zM7 13h1v1H7zM12 13h2v1H12zM16 13h2v1H16zM19 13h1v1H19zM21 13h1v1H21zM23 13h1v1H23zM0 14h1v1H0zM2 14h6v1H2zM9 14h2v1H9zM13 14h3v1H13zM17 14h5v1H17zM23 14h2v1H23zM0 15h1v1H0zM2 15h4v1H2zM8 15h2v1H8zM12 15h2v1H12zM16 15h5v1H16zM24 15h1v1H24zM0 16h1v1H0zM4 16h1v1H4zM6 16h1v1H6zM9 16h2v1H9zM12 16h1v1H12zM14 16h7v1H14zM22 16h1v1H22zM8 17h2v1H8zM15 17h2v1H15zM20 17h2v1H20zM0 18h7v1H0zM10 18h3v1H10zM16 18h1v1H16zM18 18h1v1H18zM20 18h1v1H20zM22 18h3v1H22zM0 19h1v1H0zM6 19h1v1H6zM8 19h2v1H8zM11 19h1v1H11zM14 19h1v1H14zM16 19h1v1H16zM20 19h2v1H20zM24 19h1v1H24zM0 20h1v1H0zM2 20h3v1H2zM6 20h1v1H6zM8 20h1v1H8zM10 20h2v1H10zM15 20h6v1H15zM22 20h3v1H22zM0 21h1v1H0zM2 21h3v1H2zM6 21h1v1H6zM8 21h1v1H8zM12 21h3v1H12zM17 21h2v1H17zM20 21h5v1H20zM0 22h1v1H0zM2 22h3v1H2zM6 22h1v1H6zM8 22h1v1H8zM10 22h1v1H10zM13 22h5v1H13zM21 22h2v1H21zM24 22h1v1H24zM0 23h1v1H0zM6 23h1v1H6zM9 23h1v1H9zM12 23h2v1H12zM15 23h2v1H15zM18 23h4v1H18zM24 23h1v1H24zM0 24h7v1H0zM8 24h3v1H8zM12 24h1v1H12zM14 24h1v1H14zM19 24h6v1H19z' };
const Hoje = (() => {
  const junta = (L) => L.join(', ').replace(/, ([^,]*)$/, ' e $1'), maiu = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  /* today against last time: the change in load, or in reps when there is no load */
  const muda = (c, e) => {
    if (e.tipo === 'longo' || !e.hist.length) return e.hist.length ? { d: 0 } : { novo: true };
    const p = c.prever(e, [], 0), nua = c.semCarga(e), u = nua ? e.hist[e.hist.length - 1] : e.ultima?.kg ?? e.hist[e.hist.length - 1], d = Math.round(((nua ? p.reps : p.kg) - u) * 100) / 100 * (e.ajuda ? -1 : 1);
    return { d, nua, txt: !d ? '' : nua ? c.tx(e, Math.abs(d)) + (d > 0 ? ' a mais' : ' a menos') : e.ajuda ? c.num(Math.abs(d)) + ' kg de ajuda a ' + (d > 0 ? 'menos' : 'mais') : (d > 0 ? 'sobe ' : 'desce ') + c.num(Math.abs(d)) + ' kg' };
  };
  const carga = (c, e) => { const p = c.prever(e, [], 0); return e.tipo === 'longo' ? e.alvo + ' min' : c.semCarga(e) ? c.tx(e, p.reps) : c.num(p.kg) + ' kg'; };
  const alvo = (c, e) => {
    if (e.tipo === 'longo') return { num: String(e.alvo), un: ' min', reps: '' };
    const P = Array.from({ length: e.n }, (_, i) => c.prever(e, [], i)), nua = c.semCarga(e), m = (q) => c.tx(e, q).split(' '), [a, b = ''] = nua ? m(P[0].reps) : [c.num(P[0].kg), 'kg'], r = P.map((p) => p.reps == null ? (e.faixaR || []).join('–') : e.tipo ? c.med(e, p.reps) : String(p.reps)), un = e.tipo ? ' ' + (m(2)[1] || '') : '';
    return { num: a, un: b ? ' ' + b : '', reps: !r[0] ? series(e.n) : e.meta ? e.meta + ' no total' : e.pesada ? '× ' + P[0].reps + ' e ' + (e.n - 1) + ' leves' : nua ? series(e.n) : e.n < 5 && new Set(r).size > 1 ? '× ' + r.join(', ') + un : e.n + ' × ' + r[0] + un };
  };
  const series = (n) => n + (n === 1 ? ' série' : ' séries');
  const perto = (m) => m > 12 ? Math.round(m / 5) * 5 : m;
  /* a past set list in few characters: 102,5 kg × 8, 7, 6 */
  const feito = (c, e, f) => {
    if (e.tipo === 'longo') return c.num(f[0].km) + ' km em ' + f[0].reps + ' min'; const un = e.tipo ? '' : '', r = (x) => e.tipo === 'tempo' || e.tipo === 'distancia' ? c.med(e, x.reps) : String(Math.floor(x.reps)), G = [];
    f.forEach((x) => { const g = G[G.length - 1]; if (g && g.kg === x.kg) g.r.push(r(x)); else G.push({ kg: x.kg, r: [r(x)] }); });
    const fim = { tempo: ' s', distancia: ' m' }[e.tipo] || (c.semCarga(e) ? ' reps' : '');
    return G.map((g) => (c.semCarga(e) ? '' : c.num(g.kg) + ' kg × ') + g.r.join(', ')).join(' e ') + fim + un;
  };
  /* last time in one short line: the heavy set when the others were lighter, a range when there were many, the load alone when that is all there is */
  const antes = (c, e) => {
    const u = e.ultima; if (!u) { const h = e.hist[e.hist.length - 1]; return h == null ? '' : e.tipo === 'longo' ? c.num(h) + ' km' : c.semCarga(e) ? c.tx(e, h) : c.num(h) + ' kg' + (e.ajuda ? ' de ajuda' : ''); }
    const r = e.pesada ? u.reps.slice(0, 1) : u.reps, a = Math.min(...r), b = Math.max(...r);
    return r.length > 4 && !c.semCarga(e) ? c.num(u.kg) + ' kg × ' + (a === b ? a : a + '–' + b) : feito(c, e, r.map((x) => ({ kg: u.kg, reps: x, km: u.km })));
  };
  /* how the sets of today stand against the last time and against the best: one word for each exercise */
  const comparado = (c, e, f) => {
    if (!e.hist.length) return { k: 'novo', t: 'Primeira vez' }; if (e.tipo === 'longo') { const m = Math.max(...e.hist), d = Math.round((f[0].km - m) * 10) / 10; return d > 0 ? { k: 'recorde', t: 'Recorde', d, un: 'km' } : { k: 'igual', t: 'Manteve' }; }
    const nua = c.semCarga(e), s = e.ajuda ? -1 : 1, v = nua ? Math.max(...f.map((x) => Math.floor(x.reps))) : s * Math.max(...f.map((x) => s * x.kg)), m = s * Math.max(...e.hist.map((x) => s * x)), d = Math.round(s * (v - m) * 100) / 100;
    if (d > 0) return { k: 'recorde', t: 'Recorde', d, un: nua ? 'rep' : 'kg' };
    const u = e.ultima; if (!u) return { k: 'igual', t: 'Manteve' };
    const so = (x) => x.reduce((t, y) => t + y, 0), a = so(f.slice(0, u.reps.length).map((x) => Math.floor(x.reps))), b = so(u.reps.slice(0, f.length)), dk = s * (f[0].kg - u.kg);
    return dk > 0 || !dk && a > b ? { k: 'melhor', t: 'Melhorou', d: dk || a - b, un: dk ? 'kg' : 'rep' } : dk < 0 || a < b ? { k: 'pior', t: 'Abaixo' } : { k: 'igual', t: 'Manteve' };
  };
  return { junta, maiu, muda, carga, alvo, series, perto, feito, antes, comparado };
})();
