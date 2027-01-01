/* Writes table.js: one line per exercise of the catalog and one entry per distinct figure.
   Run after the catalog or resolve.js changes: node source/exercises/build.mjs */
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { folga } from './clear.mjs';

const require = createRequire(import.meta.url), raiz = new URL('../../../../../', import.meta.url);
const { EXERCISE_LIBRARY } = require('../../../../../exercises.js'), Classifica = require('./resolve.js'), { openingLoad } = require('../../../../../starting-loads.js');
const cat = JSON.parse(fs.readFileSync(new URL('assets/exercise-catalog.json', raiz))), porNome = new Map(cat.exercises.map((x) => [x.name, x]));
export const FONTES = ['../scene.js', 'mannequin.js', 'skin.js', 'muscles.js', 'gpu.js', 'painter.js', 'body.js', 'draw.js', 'gestures.js'];
/* the groups of the browser, by muscle; 8 is everything the catalog gives no main muscle */
const GRUPO = { peito: 1, dorsal: 2, trapezio: 2, lombar: 2, deltoide: 3, manguito: 3, biceps: 4, triceps: 4, antebraco: 4, quadriceps: 5, posterior: 5, panturrilha: 5, tibial: 5, adutor: 5, abdutor: 5, flexor: 5, gluteo: 6, abdomen: 7, obliquo: 7, pescoco: 8 };

/* How the load is held on the stage: a (bar), w (curl bar), s (Smith), m (plates on a machine), p (plates on one end),
   h (two dumbbells), u (one dumbbell), c (weight stack), k (belt), j (help from a machine), i (help from anything else),
   o (kettlebell), f (anything else in the figure's hands), n (no load) */
const nome = (i) => cat.uuidIndex[i]?.name || '', ANILHA = /45° leg press|hack squat|t-bar row|leverage|squat machine|v-squat|pendulum|power squat|belt squat|shrug|jammer|viking|lunge machine|step-up machine|hip thrust machine|standing chest press|lying decline press|D\.Y\.|vertical leg press|wide chest press|gripper|seated hack|3D hip|combo twist|power runner|coaster|calf press|reverse hyper/i;
const carga = (x) => {
  const L = (x.resistanceEquipmentGroupIds || []).map(nome), a = L[0] || '', M = (x.exerciseMetrics || []).map(nome);
  if (M.includes('Assistance weight')) return /^pin-loaded/i.test(a) ? 'j' : 'i';
  if (!M.some((m) => m.startsWith('Weight'))) return M.length ? 'n' : /^landmine/i.test(x.name) ? 'p' : 'f';
  if (/^(pull-up|dip) belt/i.test(a)) return 'k';
  if (/landmine|t-bar/i.test(x.name)) return 'p';
  if (/goblet/i.test(x.name)) return M.includes('Weight') && /roman/i.test(x.name) ? 'f' : 'u';   /* drawn with a dumbbell */
  if (/^(single leg )?weighted/i.test(x.name) && /^(dumbbell|kettlebell|barbell)/i.test(a)) return 'f';                    /* drawn with a plate */
  if (/^smith/i.test(a)) return 's';
  if (/^ez bar/i.test(a)) return 'w';
  if (/^(barbell|axle|buffalo|cambered|safety|swiss|marrs|strongman log|(open )?trap bar)/i.test(a)) return 'a';
  if (/^dumbbells?\b/i.test(a)) return /^dumbbells/i.test(a) || M.includes('Weight per side') ? 'h' : 'u';
  if (/^kettlebells?$/i.test(a)) return 'o';
  if (/hand gripper|band|roller|harness/i.test(a)) return 'f';
  if (!a) return /cable/i.test(x.name) ? 'c' : /machine|hyperextension/i.test(x.name) ? 'm' : 'f';
  if (/^pin-loaded/i.test(a)) return 'c';
  if (/plate-loaded/i.test(a) || ANILHA.test(a)) return 'm';
  if (/pin-loaded|cable|machine|multi|pec|flight|rotation|rotator|extension|curl|dorsiflexion|raise|chest fly/i.test(a)) return 'c';
  return 'f';
};
/* r (reps), l (reps, one side at a time), t (time), v (time, each side), d (short distance), g (distance and time) */
const medida = (x) => { const M = (x.exerciseMetrics || []).map(nome), lado = M.some((m) => /^(Reps|Duration) per side$/.test(m)) && !M.includes('Weight per side'); return M.some((m) => m.startsWith('Distance long')) ? 'g' : M.some((m) => m.startsWith('Distance short')) ? 'd' : M.some((m) => m.startsWith('Duration')) ? lado ? 'v' : 't' : lado || !M.length ? 'l' : 'r'; };
/* the first load the app itself would suggest to a beginner of 78 kg, on the loads the prototype can show */
const HALTER = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32], serie = (de, ate, p) => Array.from({ length: Math.floor((ate - de) / p) + 1 }, (_, i) => de + i * p);
const GRADE = { a: serie(20, 200, 2.5), w: serie(10, 80, 2.5), s: serie(20, 200, 2.5), m: serie(10, 200, 5), p: serie(10, 100, 2.5), h: HALTER, u: HALTER, c: serie(5, 60, 2.5), o: serie(4, 48, 4), f: [5], k: [5], j: [30], i: [20], n: [0] };
const PISO = { h: 6, u: 8, o: 8, c: 10, m: 20 };   /* where the app has no estimate it starts from the lightest load; the prototype from a light one */
const comeco = (x, c) => { const q = 'awsmphuc'.includes(c) ? openingLoad({ exercise: x, lookup: (i) => cat.uuidIndex[i], bodyweightKg: 78, convention: 'external', grid: GRADE[c] }) : {}; return q.basis === 'prior' ? q.loadKg : PISO[c] ?? GRADE[c][0]; };

export function tabela() {
  const mapa = new Map(), figuras = [];
  const linhas = EXERCISE_LIBRARY.map((x) => {
    const [familia, escolhas] = Classifica.le(x.name), nomes = (porNome.get(x.name).primaryMuscle || []).map((i) => cat.uuidIndex[i].name);
    const c = porNome.get(x.name), grupos = (L) => (L || []).map((i) => cat.uuidIndex[i].name), certos = Classifica.musculos(nomes, familia, escolhas), musculos = certos.length ? certos : Classifica.reserva(x.name, grupos(c.primaryFeatureMuscle), grupos(c.secondaryFeatureMuscle)), o = Object.fromEntries(Object.entries(JSON.parse(JSON.stringify(escolhas))).filter(([, v]) => v !== 0));
    const chave = familia + JSON.stringify(o) + musculos;
    if (!mapa.has(chave)) { mapa.set(chave, figuras.length); figuras.push([familia, o, musculos]); }
    return [x.namePt, x.name, musculos.reduce((a, m) => a | 1 << (GRUPO[m] || 8), 0) || 256, mapa.get(chave), carga(porNome.get(x.name)) + medida(porNome.get(x.name)), comeco(porNome.get(x.name), carga(porNome.get(x.name))), x.searchBoostValue || 0];
  });
  linhas.sort((a, b) => b[6] - a[6] || a[0].localeCompare(b[0], 'pt'));
  return { figuras, linhas: linhas.map((x) => x.slice(0, 6)) };
}

/* the table as it was last written */
export const gravada = () => { const u = new URL('table.js', import.meta.url); return fs.existsSync(u) ? vm.runInNewContext(fs.readFileSync(u, 'utf8') + ';DADOS') : { figuras: [], linhas: [] }; };

/* the drawing code, run without a browser */
export function motor() {
  class Path2D { constructor() { return new Proxy(this, { get: (t, k) => k in t ? t[k] : () => {} }); } }
  const c = vm.createContext({ console, Math, Path2D, atob, performance, MAPA: {}, URLS: {}, document: { createElement: () => ({ getContext: () => ({}) }) } });
  vm.runInContext(FONTES.map((n) => fs.readFileSync(new URL(n, import.meta.url), 'utf8')).join('\n') + '\n;globalThis.X = { Cena, Boneco, Figura, Acervo, Corpo3D, Pintor };', c); return c.X;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const t = tabela(), X = motor(), F = folga(X), json = (v) => v.map((x) => JSON.stringify(x)).join(',\n');
  /* `livre`: how far the hands move away, along the rep, so that a weight does not go into the body. What the last table found is kept while it still works */
  const sem = ([f, v, m]) => JSON.stringify([f, { ...v, livre: undefined }, m]), antes = new Map(gravada().figuras.filter((x) => x[1].livre).map((x) => [sem(x), x[1].livre]));
  t.figuras.forEach((x, i) => { const r = X.Acervo.monta(...x, 'f' + i); if (!F.segura(r) || F.maximo(r) <= 10) return; r.livre = antes.get(sem(x)); if (!r.livre || F.maximo(r) > 10) F.afasta(r); x[1].livre = r.livre; });
  fs.writeFileSync(new URL('table.js', import.meta.url), `/* Generated by build.mjs. figuras: [family, choices, muscles]; linhas: [Portuguese, English, groups, figure, load and measure, first load] */\nconst DADOS = { figuras: [\n${json(t.figuras)}\n], linhas: [\n${json(t.linhas)}\n] };\n`);
  console.log(`${t.linhas.length} exercises, ${t.figuras.length} figures`);
}
