/* Draws every exercise of the catalog without a browser and measures it: node source/exercises/check.mjs
   A figure fails when a hand or foot misses its contact, a limb goes through the floor, a machine walks away during the rep,
   a picture is drawn before it was asked for, or the body is not in the posture that the name says. */
import fs from 'node:fs';
import vm from 'node:vm';
import { tabela } from './build.mjs';

const aqui = (n) => fs.readFileSync(new URL(n, import.meta.url), 'utf8'), pedidas = new Set();
class Path2D { constructor() { return new Proxy(this, { get: (t, k) => k in t ? t[k] : () => {} }); } }
const c = vm.createContext({ console, Math, Path2D, MAPA: {}, URLS: {}, devicePixelRatio: 1 });
vm.runInContext(['../scene.js', 'body.js', 'draw.js', 'gestures.js'].map(aqui).join('\n') + '\n;globalThis.X = { Cena, Boneco, Figura, Acervo };', c);
const { Cena, Boneco, Figura, Acervo } = c.X, papel = () => new Proxy({}, { get: (t, k) => k in t ? t[k] : () => ({ addColorStop() {} }), set: (t, k, v) => { t[k] = v; return true; } });
Cena.carrega = (_, n) => { pedidas.add(n); return false; };

const { figuras, linhas } = tabela(), nomes = figuras.map(() => []), falhas = {}, falha = (k, i, x) => { (falhas[k] ||= []).push(`${nomes[i].slice(0, 2).join(' · ')}: ${x}`); };
linhas.forEach(([, en, , k]) => nomes[k].push(en));
figuras.forEach(([familia, escolhas, musculos], i) => {
  try {
    const r = Acervo.monta(familia, escolhas, musculos, 'f' + i), passos = r.ciclo ? [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875] : [0, 0.25, 0.5, 0.75, 1], P = passos.map((u) => Boneco.pose(r, u));
    const pontos = P.flatMap((J) => [...[J.L, J.R].flatMap((q) => [[q.gr, 18], [q.co, 28], [q.to, 36], [q.jo, 40]]), [J.P, 88], [J.O, 70]]);
    if (pontos.some(([p]) => p.some((v) => !Number.isFinite(v)))) falha('not a number', i, familia);
    const longe = Math.max(...P.flatMap((J) => [J.longeL || 0, J.longeR || 0])), chao = Math.min(...pontos.map(([p, m]) => p[2] - m));
    if (longe > 21) falha('out of reach', i, Math.round(longe) + ' mm');
    if (chao < -14 && familia !== 'nada') falha('through the floor', i, Math.round(chao) + ' mm');
    if (!r.ciclo) { const b = Boneco.pisa(r, 1); Boneco.pisa(r, 0).forEach(([n, A], k) => { const B = b[k][1], d = A.length === B.length ? Math.max(0, ...A.map((p, j) => Math.hypot(p[0] - B[j][0], p[1] - B[j][1]))) : 0; if (d > 25) falha('furniture moves', i, `${n} ${Math.round(d)} mm`); }); }
    const placas = r.ondulada || r.curta ? [5] : [20, 10], usadas = new Set(); pedidas.clear();
    Figura.mostra({ width: 1, height: 1, getContext: papel }, r, 0.5, { W: 100, H: 100, placas });
    for (const u of [0, 0.5, 1]) Boneco.desenha(papel(), r, u, { cor: '#ccc', laranja: '#e50', folga: 7, placas, peca: (_, n) => usadas.add(n), halter: () => usadas.add('halteres'), sala() {} });
    const semPedir = [...usadas].filter((n) => !pedidas.has(n)); if (semPedir.length) falha('picture not loaded', i, semPedir);
    const alto = Math.max(...P.map((J) => J.P[2])), emPe = Math.abs(P[0].S[2]);
    for (const n of nomes[i]) {
      if (/[Ss]tanding/.test(n) && alto < 700) falha('posture', i, 'should stand');
      if (/[Ss]eated|[Ss]itting/.test(n) && alto > 700) falha('posture', i, 'should sit');
      if (/\b([Ll]ying|[Pp]rone|[Ss]upine)\b/.test(n) && emPe > 0.75) falha('posture', i, 'should lie down');
      if (/[Bb]ent-over/.test(n) && emPe > 0.85) falha('posture', i, 'should bend over');
    }
  } catch (e) { falha('error', i, e.message); }
});
const gravada = fs.existsSync(new URL('table.js', import.meta.url)) ? aqui('table.js') : '', velha = linhas.concat(figuras).some((x) => !gravada.includes(JSON.stringify(x))) || (gravada.match(/^\[/gm) || []).length !== linhas.length + figuras.length;
if (velha) falhas['table.js is old'] = ['run build.mjs'];
for (const [k, l] of Object.entries(falhas)) console.log(`${k}: ${l.length}\n  ${l.join('\n  ')}`);
console.log(`${linhas.length} exercises, ${figuras.length} figures, ${new Set(figuras.map((f) => f[0])).size} gestures: ${Object.keys(falhas).length ? 'FAILED' : 'ok'}`);
process.exit(Object.keys(falhas).length ? 1 : 0);
