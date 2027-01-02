/* Draws every exercise of the catalog without a browser and measures it: node source/exercises/check.mjs
   A figure fails when a hand or foot misses its contact, a limb goes through the floor, a machine walks away during the rep,
   a joint, a hand, a patch of skin or a piece of equipment leaps from one place to another, a hand or what it holds goes into the body, the body goes into a bench or a machine,
   a lever or a bar grows or shrinks, a cable ends in the air, a piece of equipment floats or a machine would fall without the person, a closed hand holds nothing, a hand sinks into what it holds or leans on,
   a picture is drawn before it was asked for, the working muscle is never in sight, or the body is not in the posture that the name says. */
import fs from 'node:fs';
import vm from 'node:vm';
import { tabela, gravada, FONTES } from './build.mjs';
import { folga } from './clear.mjs'; import { preso } from './hold.mjs'; import { atravessa } from './pass.mjs'; import { salta } from './leap.mjs'; import { rigido } from './stiff.mjs';

const aqui = (n) => fs.readFileSync(new URL(n, import.meta.url), 'utf8'), pedidas = new Set();
class Path2D { constructor() { return new Proxy(this, { get: (t, k) => k in t ? t[k] : () => {} }); } }
let tela2 = null;   /* the last picture painted, to look for the orange in it */
class ImageData { constructor(d) { this.data = d; } }
const papel = () => new Proxy({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) }, { get: (t, k) => k in t ? t[k] : () => ({ addColorStop() {} }), set: (t, k, v) => { t[k] = v; return true; } }), quadro = () => ({ width: 1, height: 1, getContext: papel });
const c = vm.createContext({ console, Math, Path2D, ImageData, document: { createElement: quadro }, MAPA: new Proxy({}, { get: () => [1, 1, 0, 0, 1] }), URLS: {}, devicePixelRatio: 2, atob, performance, clearTimeout() {}, setTimeout() {} });
vm.runInContext(FONTES.map(aqui).join('\n') + '\n;globalThis.X = { Cena, Boneco, Figura, Acervo, Corpo3D, Pintor };', c);
const { Cena, Boneco, Figura, Acervo, Corpo3D, Pintor } = c.X, fecha = Pintor.fecha; Pintor.fecha = (o) => tela2 = fecha(o);
/* the lowest point of the skin and of the two hands, in every picture of a figure */
let baixo = 0; const monta = Corpo3D.monta; Corpo3D.monta = (J, o) => { const q = monta(J, o); for (let i = 2; i < q.P.length; i += 3) baixo = Math.min(baixo, q.P[i]); q.maos.forEach((m) => { const v = Corpo3D.mao[m.aberta ? 'A' : 'F'].P; for (let i = 0; i < v.length; i += 3) baixo = Math.min(baixo, m.o[2] + m.x[2] * v[i] + m.y[2] * v[i + 1] + m.z[2] * v[i + 2]); }); return q; };
let usadas = new Set(); Cena.carrega = (_, n) => { pedidas.add(n); return true; }; Object.keys(Cena.imagens).forEach((k) => delete Cena.imagens[k]); Object.setPrototypeOf(Cena.imagens, new Proxy({}, { get: (_, n) => { usadas.add(n); return {}; } }));

/* a joint that still moves as far when the step is made ten times shorter does not travel, it jumps */
const juntas = (r, u) => { const J = Boneco.pose(r, u); return [J.P, J.O, ...[J.L, J.R].flatMap((q) => [q.co, q.gr, q.jo, q.to])]; }, anda = (A, B) => Math.max(...A.map((p, i) => Math.hypot(p[0] - B[i][0], p[1] - B[i][1], p[2] - B[i][2])));
const pulo = (r) => { let A = juntas(r, 0); for (let n = 1; n <= 48; n++) { const B = juntas(r, n / 48); if (anda(A, B) > 40) for (let k = 0, X = A; k < 10; k++) { const Y = juntas(r, (n - 1 + (k + 1) / 10) / 48), d = anda(X, Y); if (d > 20 * Math.max(2, r.volta || 0)) return `${Math.round(d)} mm at ${((n - 1 + k / 10) / 48).toFixed(2)}`; X = Y; } A = B; } return ''; };
/* how deep a hand or a wrist is inside the head or the trunk, both taken as simple solids a little larger than the body */
const dentro = (J) => {
  const ate = (p, v, d) => p.map((x, k) => x + v[k] * d), menos = (a, b) => a.map((x, k) => x - b[k]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cabeca = ate(ate(J.O, J.SC, 175), J.NC, 20); let pior = 0;
  for (const M of [J.L, J.R]) {
    const T = [[M.gr, 40], [ate(M.gr, M.an, -70), 32]];
    for (const [q, R] of T) { pior = Math.max(pior, 78 + R - Math.hypot(...menos(q, cabeca))); const w = menos(q, J.P), z = dot(w, J.S); if (z > 40 && z < 440) pior = Math.max(pior, (1 - Math.hypot(dot(w, J.X2) / ((z > 280 ? 165 : 140) + R), dot(w, J.N) / (100 + R))) * (100 + R)); }
  } return pior;
};

/* the table as written, with the distances that build.mjs measured, and the one the catalog gives today: they must agree */
const { figuras, linhas } = gravada(), nova = tabela(), sem = (L) => JSON.stringify(L.map(([f, v, m]) => [f, { ...v, livre: undefined }, m])), Folga = folga({ Boneco, Pintor, Corpo3D }), segurado = preso({ Boneco, Pintor }), passa = atravessa({ Boneco, Pintor, Corpo3D }), pula = salta({ Boneco, Pintor, Corpo3D }), estica = rigido({ Boneco, Pintor, Corpo3D }), nomes = figuras.map(() => []), falhas = {}, falha = (k, i, x) => { (falhas[k] ||= []).push(`${nomes[i].slice(0, 2).join(' · ')}: ${x}`); };
linhas.forEach(([, en, , k]) => nomes[k].push(en));
const [parte, partes] = (process.argv[2] || '0/1').split('/').map(Number);   /* `check.mjs 0/4` to `3/4`, side by side, take a quarter of the time */
figuras.forEach(([familia, escolhas, musculos], i) => {
  if (i % partes !== parte) return;
  try {
    const r = Acervo.monta(familia, escolhas, musculos, 'f' + i), passos = r.ciclo ? [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875] : [0, 0.25, 0.5, 0.75, 1], P = passos.map((u) => Boneco.pose(r, u));
    const pontos = P.flatMap((J) => [...[J.L, J.R].flatMap((q) => [[q.gr, 18], [q.co, 28], [q.to, 36], [q.jo, 40]]), [J.P, 88], [J.O, 70]]);
    if (pontos.some(([p]) => p.some((v) => !Number.isFinite(v)))) falha('not a number', i, familia);
    const longe = Math.max(...P.flatMap((J) => [J.longeL || 0, J.longeR || 0]));
    if (longe > 21) falha('out of reach', i, Math.round(longe) + ' mm');
    if (!r.ciclo) { const b = Boneco.pisa(r, 1); Boneco.pisa(r, 0).forEach(([n, A], k) => { const B = b[k][1], d = A.length === B.length ? Math.max(0, ...A.map((p, j) => Math.hypot(p[0] - B[j][0], p[1] - B[j][1]))) : 0; if (d > 25) falha('furniture moves', i, `${n} ${Math.round(d)} mm`); }); }
    const salto = pulo(r); if (salto) falha('a joint jumps', i, salto);
    for (let n = 0; n <= 24; n++) { const d = dentro(Boneco.pose(r, n / 24)); if (d > 66) { falha('through the body', i, Math.round(d) + ' mm at ' + n + '/24'); break; } }
    if (Folga.segura(r)) { const d = Folga.maximo(r, 12); if (d > 20) falha('a weight goes into the body', i, Math.round(d) + ' mm'); }
    if (r.pecas) { const d = Math.max(...[0, 0.25, 0.5, 0.75, 1].map((u) => Folga.fundo(r, u * (r.ciclo ? 0.999 : 1), true)[0])); if (d > 20) falha('a cable goes into the body', i, Math.round(d) + ' mm'); }
    for (const u of r.ciclo ? [0, 0.3, 0.6] : [0, 0.5, 1]) {
      const { cabo, solta, ancora, mao, piso } = segurado(r, u);
      if (cabo > 40) falha('a cable ends in the air', i, Math.round(cabo) + ' mm');
      if (solta >= 0) falha('a piece floats', i, 'piece ' + solta + ' at ' + u);
      if (ancora >= 0) falha('a machine hangs in the air', i, 'piece ' + ancora + ' at ' + u);
      if (piso > 8) falha('a piece goes into the floor', i, Math.round(piso) + ' mm');
      if (mao > 50) falha('a hand holds nothing', i, Math.round(mao) + ' mm');
    }
    { const [d, a, b] = estica(r); if (d > 35) falha('steel changes its length', i, `from ${Math.round(a)} to ${Math.round(b)} mm`); }
    { const [d, q, u] = pula(r); if (d > 42) falha('something leaps', i, `${q}, ${Math.round(d)} mm at ${u.toFixed(2)}`); }
    if (!r.pecas?.includes('pinca')) { const d = Math.max(...(r.ciclo ? [0, 0.3, 0.6] : [0, 0.5, 1]).map((u) => Folga.mao(r, u))); if (d > 18) falha('a hand goes into what it holds', i, Math.round(d) + ' mm'); }   /* a plate pinched between the fingers does go in */
    { const D = (r.ciclo ? [0, 0.3, 0.6] : [0, 0.4, 1]).map((u) => Folga.apoio(r, u)), d = Math.max(...D.map((x) => x[0])), e = Math.max(...D.map((x) => x[1])); if (d > 45) falha('the body goes into a cushion', i, Math.round(d) + ' mm'); if (e > 16) falha('the body goes into something hard', i, Math.round(e) + ' mm'); }
    if (familia !== 'nada') { const d = Math.max(...(r.ciclo ? [0, 0.25, 0.5, 0.75] : [0, 0.25, 0.5, 0.75, 1]).map((u) => Folga.atravessa(r, u))); if (d > 30) falha('a cable, a band or a bar runs through the body', i, Math.round(d) + ' mm'); }   /* the lines of a swimmer are the water */
    { const [d, onde] = (r.ciclo ? [0, 0.3, 0.6] : [0, 0.25, 0.5, 0.75, 1]).map((u) => passa(r, u)).sort((a, b) => b[0] - a[0])[0]; if (d > 8) falha('a weight goes through the furniture', i, `${onde} ${Math.round(d)} mm`); }
    const placas = r.ondulada || r.curta ? [5] : [20, 10], W = 84, H = 84; const tela = Object.assign(quadro(), { isConnected: true }); let laranja = 0; baixo = 0; pedidas.clear(); usadas.clear();
    for (const u of r.ciclo ? [0, 0.25, 0.5, 0.75] : [0, 0.5, 1]) {
      tela2 = null; tela._antes = performance.now(); Figura.mostra(tela, r, u, { W, H, placas, cinto: { placas: r.cintoPlacas || [] }, kg: 22, nitidez: 1, relevo: 0, chao: 0, cor: '#CBB398', laranja: '#E04E14', tom: 'claro' });
      let n = 0; for (let k = 0; k < (tela2?.length || 0); k += 4) if (tela2[k + 3] > 200) { n++; if (tela2[k] - tela2[k + 2] > tela2[k] * 0.42) laranja++; } if (n < 60) falha('nothing drawn', i, familia);
    }
    if (baixo < -20 && familia !== 'nada') falha('through the floor', i, Math.round(baixo) + ' mm');
    if (musculos.length && laranja < 3) falha('working muscle never shows', i, musculos.join(', '));
    const semPedir = [...usadas].filter((n) => !pedidas.has(n)); if (semPedir.length) falha('picture not loaded', i, semPedir);
    const alto = Math.max(...P.map((J) => J.P[2])), emPe = Math.abs(P[0].S[2]);
    for (const n of nomes[i]) {
      if (/[Ss]tanding/.test(n) && alto < 700) falha('posture', i, 'should stand');
      if (/[Ss]eated|[Ss]itting/.test(n) && alto > 700) falha('posture', i, 'should sit');
      if (/\b([Ll]ying|[Pp]rone|[Ss]upine)\b/.test(n) && emPe > 0.75) falha('posture', i, 'should lie down');
      if (/[Bb]ent-over/.test(n) && emPe > 0.85) falha('posture', i, 'should bend over');
    }
  } catch (e) { if (process.env.PILHA) console.log(e.stack); falha('error', i, e.message); }
});
const velha = JSON.stringify(linhas) !== JSON.stringify(nova.linhas) || sem(figuras) !== sem(nova.figuras);
if (velha) falhas['table.js is old'] = ['run build.mjs'];
for (const [k, l] of Object.entries(falhas)) console.log(`${k}: ${l.length}\n  ${l.join('\n  ')}`);
console.log(`${linhas.length} exercises, ${figuras.length} figures, ${new Set(figuras.map((f) => f[0])).size} gestures: ${Object.keys(falhas).length ? 'FAILED' : 'ok'}`);
process.exit(Object.keys(falhas).length ? 1 : 0);
