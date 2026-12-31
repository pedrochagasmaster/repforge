/* One exercise of the catalog, ready to use: its figure, the pose that tells it best, the ones most like it, and how the
   Focus screen loads and measures it. The table comes from build.mjs. */
const Catalogo = (() => {
  const { figuras, linhas } = DADOS, porNome = new Map(linhas.map((x, i) => [x[1], i])), feitas = {}, perto = {};
  /* arms out for presses and pulls from above, the far end for the rest */
  const INICIO = { supino: 1, desenvolve: 1, testa: 1, frances: 1, peitoMaquina: 1, peitoCabo: 1, thruster: 1, clean: 1, mergulho: 1, mergulhoBanco: 1, flexao: 1, pike: 1, pullover: 1, legpress: 1, puxada: 1, impulsao: 1, landminePress: 1, bracoReto: 1, fixa: 1, joga: 1, burpee: 1 };
  const figura = (i) => linhas[i][3], receita = (i) => feitas[figura(i)] ||= Acervo.monta(...figuras[figura(i)], 'f' + figura(i));
  /* the moment that shows the working muscle best, where neither end of the movement does; free weights halfway up, forearms upright */
  const MELHOR = { peitoCabo: 0.65, landminePress: 0.5, peitoMaquina: 0.6, abdMaquina: 0.35, abdCabo: 0.45, giraMaquina: 0.6, mergulhoBanco: 0.6, frances: 0.35, empurra: 0.3 };
  const pose = (i) => { const r = receita(i), f = figuras[figura(i)][0]; return r.ciclo ? r.volta > 5 ? 0.35 : r.mini ?? 0.25 : MELHOR[f] ?? (r.curva && r.pecas.includes('halteres') ? 0.45 : INICIO[f] ? 0 : 1); };
  /* same first muscle; the same gesture comes first, then the fewest differences. One of each figure. */
  const parecidos = (i) => perto[i] ||= (() => {
    const [f, v, m] = figuras[figura(i)], visto = new Set([figura(i)]), nota = figuras.map(([g, w, n]) => { if (n[0] !== m[0]) return -1e9; let d = 0; new Set([...Object.keys(v), ...Object.keys(w)]).forEach((k) => { if (JSON.stringify(v[k]) !== JSON.stringify(w[k])) d++; }); return (g === f ? 6 : 0) - d; });
    return linhas.map((x, j) => [nota[x[3]], j]).filter(([n, j]) => n > -1e9 && j !== i).sort((a, b) => b[0] - a[0] || a[1] - b[1]).filter(([, j]) => !visto.has(figura(j)) && visto.add(figura(j))).map((x) => x[1]);
  })();
  /* An exercise never done before. Load codes are explained in build.mjs. Reps count 5 seconds or 5 metres when it is timed or walked. */
  const ficha = (i) => {
    const [nome, , , , [c, m], kg] = linhas[i], tipo = { t: 'tempo', v: 'tempo', d: 'distancia', g: 'longo' }[m], corpo = c === 'n' || m === 'g';
    const e = { id: 'x' + i, linha: i, nome, hist: [], forca: null, cansaco: 0.025, mira: 8, n: 3, descanso: 90, reps: tipo === 'longo' ? 20 : tipo ? 4 : 10, kg, passo: 2.5, ...(tipo ? { tipo } : {}), ...(m === 'l' || m === 'v' ? { lado: true } : {}) };
    Object.assign(e, { a: { barra: 20 }, s: { barra: 20 }, w: { barra: 10, ondulada: true }, m: { barra: 0, passo: 5 }, p: { barra: 0, ponta: true }, h: { halter: true, passo: 2 }, u: { halter: true, so: true, passo: 2 }, c: { pilha: true }, j: { pilha: true, ajuda: true, corpo: 78, passo: 5 }, i: { ajuda: true, corpo: 78, passo: 5 }, k: { cinto: true, corpo: 78 }, o: { passo: 4 } }[c]);
    if (corpo) Object.assign(e, { corpo: 1, kg: 0, passo: 0 }, tipo ? {} : { tipo: 'corpo' });
    if (tipo === 'longo') Object.assign(e, { n: 1, descanso: 0, alvo: 20, km: 3 });
    if (corpo || 'fiko'.includes(c) || tipo === 'tempo') e.corpo2d = true;   /* nothing else to show: the figure takes the stage, with what it holds */
    return e;
  };
  return { linhas, figuras, linha: (en) => porNome.get(en), receita, pose, parecidos, ficha };
})();
