/* The words of the screen in English, and its loads in pounds. The screen writes Portuguese; here each finished sentence is looked up
   in FRASES, the same list a person reads to approve the copy. A sentence that is not there is kept in Idioma.falta, and the tests fail. */
const Idioma = (() => {
  const exato = new Map(), moldes = [], visto = new Map(), falta = new Set(), esc = (t) => t.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
  FRASES.forEach(([pt, en]) => { if (!/\{\w\}/.test(pt)) { exato.set(pt, en); return; } const nomes = [], re = esc(pt).replace(/\{(\w)\}/g, (_, n) => { nomes.push(n); return '((?:(?![.?!] [A-ZÀ-Ú0-9]).)+?)'; }); moldes.push([new RegExp('^' + re + '$'), nomes, en, pt.replace(/\{\w\}/g, '').length]); });
  moldes.sort((a, b) => b[3] - a[3]);   /* the most specific sentence wins */
  const numeros = (t) => t.replace(/(\d)\.(\d{3})(?!\d)/g, '$1\u0001$2').replace(/(\d),(\d)/g, '$1.$2').replace(/\u0001/g, ',').replace(/máx/g, 'max');
  const neutro = (t) => !/[A-Za-zÀ-ÖØ-öø-ú]/.test(t.replace(/\b(kg|lb|km|min|reps?|máx|s|m)\b/g, ''));   /* numbers and units read the same */
  const lista = (t) => t.replace(/ e ([^,]*)$/, ' and $1');
  const um = (t) => {
    if (exato.has(t)) return exato.get(t); if (neutro(t)) return numeros(t);
    for (const [re, nomes, en, peso] of moldes) { const m = peso < 5 && t.includes(', ') ? null : re.exec(t); if (!m) continue;   /* “{a} de {b}” is for two numbers, not for a list */
      const p = {}; nomes.forEach((n, i) => { p[n] = n === 'L' ? lista(m[i + 1].split(/, | e /).map((x) => um(x) ?? solto(x)).reduce((s, x, k, A) => s + (k ? k === A.length - 1 ? ' e ' : ', ' : '') + x, '')) : parte(m[i + 1]); }); return en.replace(/\{(\w)\}/g, (_, n) => p[n]); }
    return null;
  };
  const solto = (t) => { falta.add(t); return numeros(t); }, parte = (t) => um(t) ?? (t.includes(', ') ? t.split(', ').map((x) => um(x) ?? solto(x)).join(', ') : solto(t));
  const meu = new Set();
  const en = (t) => {
    if (t === ',') return '.'; if (meu.has(t.trim())) return t;   /* what the person wrote stays as they wrote it */ const c = t.replace(/\u00a0/g, ' '), s = c.trim(); if (!s) return t; if (visto.has(t)) return visto.get(t);
    let r = um(s); if (r == null && / Por quê\?$/.test(s)) r = (um(s.slice(0, -9)) ?? solto(s.slice(0, -9))) + ' ' + (um('Por quê?') ?? 'Why?'); if (r == null) { const P = s.split(/(?<=[.?!])\s+(?=[A-ZÀ-Ú0-9])/); if (P.length > 1) r = P.map(parte).join(' '); } if (r == null) r = parte(s);
    r = c.match(/^\s*/)[0] + r.replace(/(\d) (?=(?:lb|kg|km|reps?|m|s|min)\b)/g, '$1\u00a0') + c.match(/\s*$/)[0];   /* a number stays with its unit */ if (visto.size > 4000) visto.clear(); visto.set(t, r); return r;
  };
  const lb = (t) => t.replace(/\bkg\b/g, 'lb').replace(/\b100 quilos\b/, '225 libras');
  /* everything the template shows, and nothing it only uses: classes, sizes, colors, drawings */
  const mudo = /^(?:.*[cC]lasse|.*[cC]id|.*[iI]d|cor|\w+Cor|corpo|tempo|agora|pose|palco|ic|qr\w*|\w+Foto|aqui|vez|fundo|linha|futuro|foto|largura|altura|sinal|atraso|guia\w|vao|tam|tx|peso|pega|corta|sim|resto|pipsGap|pipsSeq|troca|kk|w|h|x|y|d|f)$/, medida = /^-?[\d.]+(?:px|ms|em|%|s)$|^(?:var\(|#)/;
  const tudo = (v, diz, k = '') => typeof v === 'string' ? mudo.test(k) || medida.test(v) ? v : diz(v) : Array.isArray(v) ? v.map((x) => tudo(x, diz, k)) : v && typeof v === 'object' && v.constructor === Object && !('cansaco' in v) ? Object.fromEntries(Object.entries(v).map(([n, x]) => [n, tudo(x, diz, n)])) : v;
  /* an English name without the words that only say where or with what */
  const curto = (t) => { let a = t.replace(/ with .*| \(.*| on .*/, ''), b; do { b = a; a = a.replace(/^(?:\d+° |Barbell |Dumbbell |EZ bar |Cable |Machine |Machine-assisted |Smith machine |Kettlebell |Standing |Seated |Lying |Kneeling |Bodyweight |Overhand grip |Underhand grip |Neutral grip |Weighted |Incline |Conventional |Bulgarian )(?=\S+)/i, (m) => a.slice(m.length).includes(' ') || /-|curl|press|squat|row|lunge|deadlift|plank/i.test(a.slice(m.length)) ? '' : m); } while (a !== b); return a.charAt(0).toUpperCase() + a.slice(1); };
  /* the same gym in pounds: 45 lb bars, plates from 45 down to 2.5, stacks by 10 with a 5 on top, dumbbells by 5 */
  const LB = 2.20462, libras = (e) => {
    const r = { ...e }, c = (x, p = 5, de = 0) => x == null ? x : de + Math.round((x * LB - de) / p) * p; if (!e.passo) return r;
    if (e.barra) r.barra = e.barra >= 20 ? 45 : 25; const de = r.barra || 0, v = (x) => Math.max(de || 5, c(x, 5, de)), peso = (q) => q.ajuda ? q.corpo - q.kg : (q.corpo || 0) + q.kg;
    r.passo = e.ajuda ? 10 : 5; if (e.corpo > 1) r.corpo = c(e.corpo, 1); r.kg = e.ajuda ? c(e.kg, 10) : v(e.kg); r.hist = (e.hist || []).map(e.ajuda ? (x) => c(x, 10) : v); if (e.ultima) r.ultima = { ...e.ultima, kg: v(e.ultima.kg) }; if (e.aquec) r.aquec = e.aquec.map((x) => ({ ...x, kg: v(x.kg) })); if (e.minimo) r.minimo = v(e.minimo);
    if (e.forca != null) r.forca = e.forca * peso(r) / peso(e); return r;
  };
  return { meu, en, lb, tudo, curto, libras, falta, LB };
})();
