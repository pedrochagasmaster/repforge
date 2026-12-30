/* A flat figure that lifts the real load.
   A recipe says where the hips, feet and hands are at the start and at the end of a rep. Everything else is worked out:
   joints by two-bone reach, the body as one cut-paper shape, the load from the same rendered parts as the stage.
   Hands and feet are contacts, so they never slide; a hand is a plain mitt, with no fingers to draw. */
const Boneco = (() => {
  const { olha } = Cena, V = (x, y, z) => [x, y, z], mais = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], menos = (a, b) => mais(a, b, -1);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], tam = (a) => Math.hypot(...a), uni = (a) => { const t = tam(a) || 1; return [a[0] / t, a[1] / t, a[2] / t]; }, lerp = (a, b, t) => mais(a, menos(b, a), t);
  const CAM = [Math.sin(0.8029) * Math.cos(0.1571), -Math.cos(0.8029) * Math.cos(0.1571), Math.sin(0.1571)], perto = (p) => dot(p, CAM);
  const G = Math.PI / 180, OSSO = { tronco: 505, ombro: 186, quadril: 90, braco: 292, ante: 330, coxa: 432, canela: 408 };   /* mm; the forearm runs to the grip */

  /* two bones that must reach a point, bending toward `polo` */
  const alcanca = (a, b, l1, l2, polo) => {
    let d = menos(b, a), t = tam(d); const max = (l1 + l2) * 0.998, u = uni(d); if (t > max) { b = mais(a, u, max); t = max; }
    const c = (l1 * l1 + t * t - l2 * l2) / (2 * t), h = Math.sqrt(Math.max(0, l1 * l1 - c * c)), p = uni(mais(polo, u, -dot(polo, u)));
    return [mais(mais(a, u, c), p, h), b];
  };
  /* convex outline around round slices: a chain of them is a limb */
  const casco = (C, P) => {
    const q = []; C.forEach(([p, r]) => { const [x, y] = olha(...p); for (let i = 0; i < 28; i++) { const a = i / 28 * 2 * Math.PI; q.push([x + r * Math.cos(a), y + r * Math.sin(a)]); } });
    q.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const meia = (L) => { const h = []; for (const p of L) { while (h.length > 1 && (h[h.length - 1][0] - h[h.length - 2][0]) * (p[1] - h[h.length - 2][1]) - (h[h.length - 1][1] - h[h.length - 2][1]) * (p[0] - h[h.length - 2][0]) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
    const H = meia(q).concat(meia(q.reverse())); H.forEach((p, i) => i ? P.lineTo(p[0], p[1]) : P.moveTo(p[0], p[1])); P.closePath();
  };
  const cadeia = (L, folga = 0) => { const P = new Path2D(); for (let i = 0; i < L.length - 1; i++) casco([...L[i], ...L[i + 1]].map(([p, r]) => [p, r + folga]), P); return P; };
  const membro = (a, b, R) => R.map(([t, r]) => [[lerp(a, b, t), r]]);

  const FORMA = {
    braco: [[0, 68], [0.2, 67], [0.45, 60], [0.75, 51], [1, 43]], ante: [[0, 43], [0.22, 49], [0.45, 43], [0.7, 33], [0.86, 29]],
    coxa: [[0, 97], [0.2, 100], [0.5, 87], [0.8, 65], [1, 57]], canela: [[0, 56], [0.25, 63], [0.45, 56], [0.75, 38], [1, 33]]
  };
  /* turns the numbers of a recipe, at moment u of the rep, into joints in the room */
  const pose = (r, u) => {
    const m = (a, b) => a == null ? a : Array.isArray(a) ? a.map((x, i) => m(x, (b ?? a)[i])) : typeof a === 'number' ? a + ((b ?? a) - a) * u : a, k = r.ciclo ? r.ciclo(u) : { ...r.a }; if (!r.ciclo) Object.keys(r.a).forEach((n) => { k[n] = m(r.a[n], r.b[n]); });
    const f = r.costas ? 1 : -1, W = (x, fr, z) => V(x, f * fr, z), th = k.tronco * G, th2 = (k.tronco + (k.arco || 0)) * G, S = W(0, Math.sin(th), Math.cos(th)), S2 = W(0, Math.sin(th2), Math.cos(th2)), N = W(0, Math.cos(th), -Math.sin(th)), N2 = W(0, Math.cos(th2), -Math.sin(th2));
    const P = W(0, ...k.quadril), meio = mais(P, S, OSSO.tronco * 0.45), O = mais(meio, S2, OSSO.tronco * 0.55), cab = (k.tronco + (k.arco || 0) + (k.cabeca || 0)) * G, SC = W(0, Math.sin(cab), Math.cos(cab)), NC = W(0, Math.cos(cab), -Math.sin(cab)), J = { P, meio, O, S, S2, N, N2, SC, NC, f, k };
    J.barra = k.barra && W(0, ...k.barra); if (k.nasCostas) J.barra = mais(mais(O, N2, -92), S2, 40); if (k.noQuadril) J.barra = mais(P, N, 128);
    [1, -1].forEach((l) => {
      const e = l > 0 ? 'L' : 'R', q = k.quadrilX ?? OSSO.quadril, pe = k['pe' + e] || k.pe, mao = k['mao' + e] || k.mao, ps = mais(P, V(l * q, 0, 0));
      const alvoP = W(l * pe[0], pe[1], pe[2]), [jo, to] = alcanca(ps, alvoP, OSSO.coxa, OSSO.canela, W(l * (k.joelho?.[0] ?? 0.35), k.joelho?.[1] ?? 1, k.joelho?.[2] ?? 0.25)); const pit = (k['ponta' + e] ?? k.ponta ?? 0) * G;
      const g = J.barra ? mais(J.barra, V(l * mao[0], 0, 0)) : W(l * mao[0], mao[1], mao[2]), alto = Math.max(0, Math.min(1, (dot(menos(g, O), S2)) / 500)), om = mais(mais(O, V(l * (OSSO.ombro - 12 * alto), 0, 0)), S2, 48 * alto - 22), [co, gr] = alcanca(om, g, OSSO.braco, OSSO.ante, W(l * (k.cotovelo?.[0] ?? 0.4), k.cotovelo?.[1] ?? -0.4, k.cotovelo?.[2] ?? -1));
      J[e] = { l, om, co, gr, ps, jo, to, pit, eixo: k.eixo ? uni(V(l * k.eixo[0], f * k.eixo[1], k.eixo[2])) : V(1, 0, 0) };
    });
    return J;
  };

  const tronco = (J, folga) => {
    const s = (t) => t < 0.45 ? mais(J.P, J.S, OSSO.tronco * t) : mais(J.meio, J.S2, OSSO.tronco * (t - 0.45)), nivel = ([t, w, r, d]) => [1, -1].map((l) => [mais(mais(s(t), V(l * w, 0, 0)), t < 0.45 ? J.N : J.N2, d), r]);
    const P = cadeia([[-0.05, 68, 96, -8], [0.08, 74, 99, -10], [0.3, 58, 91, 0], [0.42, 62, 93, 3], [0.62, 90, 107, 7], [0.8, 112, 107, 9], [0.93, 122, 80, 0]].map(nivel), folga);
    const o = J.O, n = mais(o, J.SC, 92); casco([[J.L.om, 50 + folga], [J.R.om, 50 + folga], [mais(o, J.S2, 4), 74 + folga]], P); casco([[mais(J.L.om, V(-60, 0, 0)), 46 + folga], [mais(J.R.om, V(60, 0, 0)), 46 + folga], [n, 54 + folga]], P); return P;
  };
  const cabeca = (J, folga) => { const c = mais(J.O, J.SC, 212), P = new Path2D(); casco([[mais(J.O, J.SC, 40), 56 + folga], [mais(J.O, J.SC, 130), 50 + folga]], P); casco([[mais(c, J.NC, -12), 83 + folga], [mais(mais(c, J.SC, 26), J.NC, -4), 80 + folga], [mais(mais(c, J.SC, -56), J.NC, 34), 50 + folga]], P); return P; };
  const pe = (q, f, folga) => { const c = Math.cos(q.pit), s = Math.sin(q.pit), D = (fr, z, r) => [mais(q.to, V(q.l * fr * 0.18, f * (fr * c + z * s), z * c - fr * s)), r + folga]; return cadeia([[D(0, 0, 32)], [D(-22, -34, 34), D(30, -22, 36)], [D(110, -44, 26), D(-22, -36, 32)], [D(172, -50, 20), D(100, -46, 24)]], 0); };

  /* the working muscle: a spindle laid on one side of its limb, or a pad on the trunk, always cut by the body's own outline */
  const fuso = (a, b, de, ate, lado, r, fora = 26) => [0, 0.2, 0.5, 0.8, 1].map((t, i) => [[mais(lerp(a, b, de + (ate - de) * t), lado, [0.6, 0.95, 1, 0.9, 0.5][i] * fora), r * [0.45, 0.86, 1, 0.8, 0.36][i]]]);
  const MUSCULO = {
    quadriceps: (J, q) => ['coxa', fuso(q.ps, q.jo, 0.16, 0.95, uni(menos(q.jo, lerp(q.ps, q.to, 0.5))), 70, 40)],
    posterior: (J, q) => ['coxa', fuso(q.ps, q.jo, 0.12, 0.92, uni(menos(lerp(q.ps, q.to, 0.5), q.jo)), 64, 58)],
    panturrilha: (J, q) => ['canela', fuso(q.jo, q.to, 0.06, 0.62, uni(menos(lerp(q.ps, q.to, 0.5), q.jo)), 50)],
    biceps: (J, q) => ['braco', fuso(q.om, q.co, 0.24, 0.98, uni(menos(lerp(q.om, q.gr, 0.5), q.co)), 45)],
    triceps: (J, q) => ['braco', fuso(q.om, q.co, 0.16, 0.92, uni(menos(q.co, lerp(q.om, q.gr, 0.5))), 46)],
    deltoide: (J, q) => ['braco', [[[mais(q.om, V(q.l * 4, 0, 8)), 66]], [[lerp(q.om, q.co, 0.26), 54]], [[lerp(q.om, q.co, 0.5), 20]]]],
    peito: (J, q) => ['tronco', [[[ponto(J, 0.74, q.l * 52, 84), 42]], [[ponto(J, 0.79, q.l * 88, 78), 50]], [[ponto(J, 0.9, q.l * 158, 40), 26]]], 1],
    dorsal: (J, q) => ['tronco', [[[ponto(J, 0.86, q.l * 150, -40), 30]], [[ponto(J, 0.7, q.l * 108, -76), 54]], [[ponto(J, 0.48, q.l * 62, -84), 38]], [[ponto(J, 0.24, q.l * 34, -84), 14]]], -1],
    trapezio: (J, q) => ['tronco', [[[ponto(J, 1.06, q.l * 40, -30), 26]], [[ponto(J, 0.94, q.l * 74, -70), 40]], [[ponto(J, 0.72, q.l * 28, -86), 22]]], -1],
    abdomen: (J, q) => ['tronco', [[[ponto(J, 0.58, q.l * 26, 92), 24]], [[ponto(J, 0.36, q.l * 28, 88), 27]], [[ponto(J, 0.1, q.l * 18, 88), 18]]], 1],
    obliquo: (J, q) => ['tronco', [[[ponto(J, 0.5, q.l * 80, 40), 30]], [[ponto(J, 0.34, q.l * 78, 40), 46]], [[ponto(J, 0.12, q.l * 78, 36), 40]], [[ponto(J, -0.06, q.l * 70, 30), 18]]]],
    gluteo: (J, q) => ['gluteo', [[[mais(mais(J.P, V(q.l * 74, 0, 0)), J.N, -46), 74]], [[mais(lerp(q.ps, q.jo, 0.16), J.N, -34), 62]]], -1]
  };
  function ponto(J, t, x, d) { const c = t < 0.45 ? mais(J.P, J.S, OSSO.tronco * t) : mais(J.meio, J.S2, OSSO.tronco * (t - 0.45)); return mais(mais(c, V(x, 0, 0)), t < 0.45 ? J.N : J.N2, d); }

  /* ---- metal drawn in place: any straight round bar */
  const tubo = (c, a, b, r, claro = 1) => {
    const [x0, y0] = olha(...a), [x1, y1] = olha(...b), L = Math.hypot(x1 - x0, y1 - y0) || 1, g = c.createLinearGradient(0, -r, 0, r), T = claro ? ['#6f6a63', '#e9e4dc', '#a8a299', '#4b4741'] : ['#2c2925', '#4a4640', '#25221f', '#131110'];
    T.forEach((q, i) => g.addColorStop([0, 0.3, 0.62, 1][i], q)); c.save(); c.translate(x0, y0); c.rotate(Math.atan2(y1 - y0, x1 - x0)); c.fillStyle = g; c.beginPath(); c.roundRect(0, -r, L, 2 * r, Math.min(r, 6)); c.fill(); c.restore();
  };
  const cabo = (c, a, b) => { const [x0, y0] = olha(...a), [x1, y1] = olha(...b); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.lineWidth = 9; c.strokeStyle = '#2a2723'; c.stroke(); };
  const META = 655, ESP = Cena.ESP;
  const EQ = {
    /* a barbell loaded with the lifter's own plates; far side first, then the shaft, then the near side */
    barra(J, r, o) {
      const B = J.barra, m = (x) => mais(B, V(x, 0, 0)), L = o.placas, W = r.ondulada, x0 = W ? 330 : META, ms = W ? 330 : 415; let longe = 0; L.forEach((k) => { longe += ESP[k]; });
      return [[-9e3, (c) => { tubo(c, m(-x0), m(-x0 - ms), 25); let x = longe; for (let i = L.length - 1; i >= 0; i--) { x -= ESP[L[i]]; o.peca(c, 'p' + L[i] + '-preta', ...olha(...m(-x0 - x - ESP[L[i]]))); } }],
        [perto(B), (c) => { if (!W) { tubo(c, m(-x0), m(x0), 15); return; } const P = [[-330, 0], [-215, 0], [-150, 44], [-72, 0], [72, 0], [150, 44], [215, 0], [330, 0]]; c.lineJoin = 'round'; [['#4b4741', 30, 0], ['#a8a299', 23, -2], ['#e9e4dc', 9, -6]].forEach(([cor, w, d]) => { c.beginPath(); P.forEach(([x, z], i) => { const q = olha(...mais(m(x), V(0, 0, -z + 14))); i ? c.lineTo(q[0], q[1] + d) : c.moveTo(q[0], q[1] + d); }); c.strokeStyle = cor; c.lineWidth = w; c.stroke(); }); }],
        [9e3, (c) => { let x = 0; tubo(c, m(x0 - 14), m(x0 + 10), 36); L.forEach((k) => { o.peca(c, 'p' + k + '-preta', ...olha(...m(x0 + x))); x += ESP[k]; }); tubo(c, m(x0 + x), m(x0 + ms), 25); const [ex, ey] = olha(...m(x0 + ms)); c.beginPath(); c.ellipse(ex, ey, 25 * Math.sin(0.8029), 25, 0, 0, 7); c.fillStyle = '#cfc9bf'; c.fill(); }]];
    },
    halteres(J, r, o) { return ['L', 'R'].map((e) => [perto(J[e].gr) - 6, (c) => o.halter(c, J[e].gr, J[e].eixo)]); },
    /* a machine lever: turns about the knee and always rests on the shins */
    alavanca(J, r) {
      const K = lerp(J.L.jo, J.R.jo, 0.5), T = lerp(J.L.to, J.R.to, 0.5), v = uni(menos(T, K)), n = uni([0, v[2] * J.f, -v[1] * J.f]), k = r.alavanca, A = mais(mais(T, v, -62), n, k * 92), X = (p, x) => mais(p, V(x, 0, 0)), e = mais(K, v, 0);
      const rolo = (c) => { tubo(c, X(A, -205), X(A, 205), 50, 0); const [x, y] = olha(...X(A, 205)); c.beginPath(); c.ellipse(x, y, 50 * Math.sin(0.8029), 50, 0, 0, 7); c.fillStyle = '#35312c'; c.fill(); };
      return [[k > 0 ? 9e3 : -1.9e3, rolo], [k > 0 ? 8.9e3 : -1.95e3, (c) => tubo(c, X(A, 195), X(A, 300), 13)], [9.1e3, (c) => { tubo(c, X(e, 296), X(A, 296), 19, 0); const [x, y] = olha(...X(e, 312)); c.beginPath(); c.ellipse(x, y, 44 * Math.sin(0.8029), 44, 0, 0, 7); c.fillStyle = '#c9c3b9'; c.fill(); c.beginPath(); c.ellipse(x, y, 15 * Math.sin(0.8029), 15, 0, 0, 7); c.fillStyle = '#5b564f'; c.fill(); }]];
    },
    /* plates hanging from a belt, between the legs: o.cinto = {placas, giro}; they swing like the pendulum they are */
    cinto(J, r, o) {
      const L = o.cinto?.placas || [], g = o.cinto?.giro || 0, C = mais(mais(J.P, J.N, 118), J.S, 6), R = L.length ? Math.max(...L.map((k) => Cena.RAIO[k])) : 0, s = 250 + R, [x0, y0] = olha(...C), D = (t) => mais(C, V(0, J.f * 26, -t));
      if (!L.length) return []; const gira = (c, f) => { c.save(); c.translate(x0, y0); c.rotate(g); c.translate(-x0, -y0); f(c); c.restore(); };
      return [[perto(C) + 400, (c) => gira(c, (c) => { let e = 0; const q = D(s); L.slice().reverse().forEach((k) => { const [x, y] = olha(q[0], q[1] + J.f * e, q[2]); c.save(); c.translate(x, y); c.scale(-1, 1); o.peca(c, 'p' + k + '-preta', 0, 0); c.restore(); e += ESP[k]; }); const f = J.f * (e + 6), a = olha(...C), b = olha(q[0], q[1] + f, q[2] + 26); c.lineCap = 'round'; [[15, '#2a2723'], [6, '#b9b2a7']].forEach(([w, cor], i) => { c.setLineDash(i ? [10, 15] : []); c.lineWidth = w; c.strokeStyle = cor; c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.stroke(); }); c.setLineDash([]); })]];
    },
    haste(J, r) { const a = r.haste || 480; return [[perto(J.barra), (c) => { tubo(c, mais(J.barra, V(-a, 0, 0)), mais(J.barra, V(a, 0, 0)), 14); }], [perto(J.barra) - 2, (c) => { if (r.polia) cabo(c, V(0, 0, 2130), J.barra); }]]; }
  };

  const suave = (t) => t * t * t * (10 - 15 * t + 6 * t * t);
  /* the rep: lower with control, a short stop, lift, a short stop */
  const momento = (r, seg) => { if (r.ciclo) return seg / r.volta % 1; const [d, p, s, q] = r.ritmo || [1.9, 0.25, 1.15, 0.55], T = d + p + s + q; let t = seg % T; if (t < d) return suave(t / d); t -= d; if (t < p) return 1; t -= p; if (t < s) return 1 - suave(t / s); return 0; };

  /* o: {cor, laranja, folga (mm), placas, peca, halter, sala} */
  const desenha = (c, r, u, o) => {
    const J = pose(r, u), f = J.f, itens = [], corpo = (z, forma, folga, liga) => itens.push([z, (x) => { if (folga) { x.save(); x.globalCompositeOperation = 'destination-out'; x.fill(folga); x.restore(); } x.fillStyle = o.cor; x.fill(forma); (liga || []).forEach((p) => x.fill(p)); }]);
    const g = o.folga, zt = perto(J.meio), alvo = r.musculos || [], pinta = (nome, dono, clip, q, z) => { const [onde, L, face] = MUSCULO[nome](J, q); if (onde !== dono) return; if (face && dot(face > 0 ? J.N2 : mais(J.N2, [0, 0, 0], 1), CAM) * face < -0.12) return; const P = cadeia(L); itens.push([z, (x) => { x.save(); x.clip(clip); x.fillStyle = o.laranja; x.fill(P); x.restore(); }]); };
    const T = tronco(J, 0), H = cabeca(J, 0), zh = perto(mais(J.O, J.SC, 200)), frenteCab = zh > zt; corpo(zt, T, tronco(J, g)); alvo.forEach((m) => [J.L, J.R].forEach((q) => { pinta(m, 'tronco', T, q, zt + 1); pinta(m, 'gluteo', T, q, zt + 1); }));
    corpo(frenteCab ? zh : zt + 0.5, H, null);
    [J.R, J.L].forEach((q) => {
      const A = membro(q.om, q.co, FORMA.braco), B = membro(q.co, q.gr, FORMA.ante), bra = cadeia(A), ant = cadeia(B), zb = perto(lerp(q.om, q.co, 0.7)), za = perto(lerp(q.co, q.gr, 0.6)), frente = zb > zt - 40;
      if (!frente) { corpo(zt - 60, bra, null); itens.push([zt + 0.2, (x) => { x.fillStyle = o.cor; x.fill(cadeia(A.slice(0, 2))); }]); } else corpo(Math.max(zt + 2, zb), bra, cadeia(A.slice(2), g));
      const zB = frente ? Math.max(zt + 2, zb) : zt - 60; alvo.forEach((m) => pinta(m, 'braco', bra, q, frente ? zB + 0.1 : zt + 0.3));
      const zA = Math.max(frente ? zB + 0.2 : -1e9, za > zt - 40 ? Math.max(za, zt + 3) : za); corpo(zA, ant, cadeia(B.slice(1), g), [cadeia([[[q.co, 43]], [[q.co, 42.9]]])]);
      const e = q.eixo, m = [[[mais(q.gr, e, -36), 34]], [[mais(q.gr, e, 36), 34]]], z = Math.max(zA, perto(q.gr)) + 45; itens.push([z, (x) => { x.save(); x.globalCompositeOperation = 'destination-out'; x.fill(cadeia(m, g * 0.8)); x.restore(); x.fillStyle = o.cor; x.fill(cadeia(m)); x.fill(cadeia([[[lerp(q.co, q.gr, 0.8), 27]], [[lerp(q.co, q.gr, 0.95), 28]]])); }]);
      const C = membro(q.ps, q.jo, FORMA.coxa), D = membro(q.jo, q.to, FORMA.canela), cx = cadeia(C), cn = cadeia(D), zc = perto(q.jo), fr = zc > perto(q.ps) + 30, zC = fr ? Math.max(zt + 4, zc - 90) : zt + 0.05; corpo(zC, cx, fr || q.l > 0 ? cadeia(C.slice(2), g) : null, fr ? null : [cadeia(D.slice(0, 2))]); alvo.forEach((k) => { pinta(k, 'coxa', cx, q, Math.max(zC, zt) + 0.4); pinta(k, 'gluteo', cx, q, Math.max(zC, zt) + 0.5); });
      const zD = perto(lerp(q.jo, q.to, 0.5)), acima = zD > zc - 200 && fr ? Math.max(zC + 0.6, zD) : Math.min(zC - 0.02, Math.max(zD, zt + 0.02)); corpo(acima, cn, cadeia(D.slice(1), g), [cadeia([[[q.jo, 57]], [[q.jo, 56.9]]])]); alvo.forEach((k) => pinta(k, 'canela', cn, q, acima + 0.1)); corpo(acima + 0.2, pe(q, f, 0), null);
    });
    (r.pecas || []).forEach((n) => itens.push(...EQ[n](J, r, o))); (r.sala || []).forEach(([n, z, dy]) => itens.push([z, (x) => { x.save(); const [a, b] = olha(0, dy || 0, 0); x.translate(a, b); o.sala(x, n); x.restore(); }]));
    itens.map((i, k) => [i[0], k, i[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).forEach((i) => i[2](c)); return J;
  };
  return { desenha, pose, momento, olha, OSSO };
})();
