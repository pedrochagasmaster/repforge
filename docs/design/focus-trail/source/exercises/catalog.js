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
  /* what could stand in for an exercise: the same work first, done by the same gesture or a near one */
  const GESTO = Object.fromEntries(['agacha agachaMaquina legpress afundo passada degrau umaPerna parede lateralPasso', 'extensora extensoraPe sissy espanhol parede', 'stiff bomDia balanco sentadoTerra reversa romana terra', 'terra clean jefferson', 'ponte coiceGluteo pranchaInversa reversa', 'flexora deslizaFlexora ghr nordica', 'supino peitoMaquina peitoCabo flexao mergulho mergulhoMaquina', 'crucifixo crucifixoCabo peckDeck', 'desenvolve landminePress pike thruster impulsao', 'lateral frontal remadaAlta', 'puxada fixa bracoReto pullover', 'remada remadaCabo remadaPeito serrote invertida', 'posterior face', 'pushdown frances testa coice mergulhoBanco', 'abdominal abdCabo abdMaquina vsit', 'pernas penduraPernas tesoura bicicletaAbd coaster flexaoQuadril', 'prancha canoa rolamento besouro vacuo escalador bandeira', 'pranchaLado russo corta giraMaquina pallof dobraLado limpador romanaLado', 'abduz deLadoPerna passoLado quadrilSobe copenhague romanaLado', 'lombarMaquina superman romana perdigueiro', 'punho antebraco segura aperta', 'corre pedala eliptico rema esqui nada corda sobeEscada escala anda', 'arrasta empurra', 'tibial eversao'].flatMap((l, k) => l.split(' ').map((f) => [f, k])).reduce((m, [f, k]) => m.set(f, [...(m.get(f) || []), k]), new Map()));
  const UMA_JUNTA = new Set('extensora extensoraPe flexora deslizaFlexora crucifixo crucifixoCabo peckDeck lateral frontal posterior pushdown frances testa coice rosca panturrilha punho encolhe abduz deLadoPerna coiceGluteo bracoReto pullover rotacao flexaoQuadril tibial eversao pescoco'.split(' ')), CALADAS = new Set(['livre', 'giro', 'costasSim', 'livreMaq', 'pega', 'sup', 'larg']);
  const gesto = ([f, v]) => f === 'nordica' && v.reversa ? GESTO.extensora : f === 'romana' && v.sit ? GESTO.abdominal : GESTO[f] || [f], carga = ([f, v]) => v.maquina || v.eq === 'maquina' || /Maquina$|^(extensora|flexora|legpress|peckDeck)$/.test(f) ? 'maquina' : /^(cabo|corda|alcas|caboDuplo)$/.test(v.eq) || v.cabo ? 'cabo' : v.eq || 'corpo', escolhas = (v) => Object.keys(v).filter((k) => !CALADAS.has(k) && v[k]);
  const parecidos = (i) => perto[i] ||= (() => {
    const A = figuras[figura(i)], [f, v, m] = A, G = gesto(A), C = carga(A), E = escolhas(v), M = new Set(m);
    const nota = figuras.map((B, k) => {
      if (k === figura(i)) return -1e9; const [g, w, n] = B, junto = n.filter((x) => M.has(x)).length, perto = gesto(B).some((x) => G.includes(x)); if (m.length || n.length ? !junto || !M.has(n[0]) && !n.includes(m[0]) : !perto && g !== f) return -1e9;
      const F = escolhas(w), dif = new Set([...E, ...F].filter((x) => x !== 'eq' && JSON.stringify(v[x]) !== JSON.stringify(w[x]))).size;
      return (g === f ? 5 : perto ? 3.4 : 0) + (m.length ? 3.2 * junto / new Set([...m, ...n]).size + 1.2 * junto / m.length : 0) + (carga(B) === C ? 1 : 0) + (UMA_JUNTA.has(f) === UMA_JUNTA.has(g) ? 1.5 : 0) + (!v.lado === !w.lado ? 0.6 : 0) - 0.5 * Math.min(5, dif) - 0.15 * F.length;
    });
    const dono = new Map(); linhas.forEach((x, j) => { if (j !== i && nota[x[3]] > -1e9 && !dono.has(x[3])) dono.set(x[3], j); });
    dono.forEach((j, k) => { nota[k] += 2.4 * (1 - Math.log(j + 1) / Math.log(linhas.length)); });   /* the catalog goes from the best known to the rare */
    const resto = [...dono.keys()].sort((a, b) => nota[b] - nota[a] || a - b), L = [], tem = {};
    /* the first dozen are varied: another bar for the same bench press helps less than dumbbells, a machine or a push-up */
    while (L.length < 12 && resto.length) { let q = 0, alto = -1e9; resto.slice(0, 160).forEach((k, n) => { const g = figuras[k][0], c = carga(figuras[k]), x = nota[k] - 0.55 * (tem[g] || 0) - 0.9 * (tem[g + c] || 0); if (x > alto) { alto = x; q = n; } }); const [k] = resto.splice(q, 1), g = figuras[k][0], c = carga(figuras[k]); tem[g] = (tem[g] || 0) + 1; tem[g + c] = (tem[g + c] || 0) + 1; L.push(k); }
    return [...L, ...resto].map((k) => dono.get(k));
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
