/* paints a recipe on a canvas; fits the whole movement, so the frame never shifts during a rep */
const Figura = (() => {
  const caixa = {}, HALTER = 208;
  const quadro = (r, so) => caixa[(r.chave || r.nome) + (so ?? '')] ||= (() => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; const P = (p, m) => { const [x, y] = Boneco.olha(...p); a = Math.min(a, x - m); b = Math.max(b, x + m); c = Math.min(c, y - m); d = Math.max(d, y + m); };
    (so == null ? r.ciclo ? [0, 0.2, 0.4, 0.6, 0.8] : [0, 0.5, 1] : [so]).forEach((u) => { const J = Boneco.pose(r, u); [J.L, J.R].forEach((q) => { P(q.gr, r.pecas.includes('halteres') ? 170 : 50); P(q.to, 90); P(q.co, 50); P(q.jo, 60); }); P([J.O[0] + J.SC[0] * 215, J.O[1] + J.SC[1] * 215, J.O[2] + J.SC[2] * 215], 105); P(J.P, 110); if (so == null && J.barra && r.pecas.includes('barra')) { const k = r.ondulada ? 540 : 880; P([J.barra[0] + k, J.barra[1], J.barra[2]], r.ondulada ? 130 : 225); P([J.barra[0] - k, J.barra[1], J.barra[2]], r.ondulada ? 130 : 225); } });
    if (so == null && (r.movel || r.novo)) { const q = Boneco.ocupa(r, { placas: [20] }); a = Math.min(a, q[0]); b = Math.max(b, q[1]); c = Math.min(c, q[2]); d = Math.max(d, q[3]); }
    if (so == null) (r.sala || []).forEach(([n, , dy]) => { const [w, h, ax, ay, q] = SALAS[n], [x, y] = Boneco.olha(0, dy || 0, 0); a = Math.min(a, x - ax / q); b = Math.max(b, x + (w - ax) / q); c = Math.min(c, y - ay / q); d = Math.max(d, y + (h - ay) / q); }); return [a, b, c, d]; })();
  const nomes = (r, placas, o) => [...new Set(['barra', 'smith', 'trap'].some((n) => r.pecas.includes(n)) && !r.vazia ? placas.map((k) => 'p' + k + '-preta') : []), ...(['halteres', 'um', 'entrePes'].some((n) => r.pecas.includes(n)) ? ['halteres'] : []), ...(r.sala || []).map(([n]) => 'sala-' + n), ...(r.pecas.includes('cinto') ? (o.cinto?.placas || r.cintoPlacas || []).map((k) => 'p' + k + '-preta') : [])];
  const mostra = (tela, r, u, o) => {
    if (o.moveis) r = { ...r, sala: o.moveis }; const N = nomes(r, o.placas, o); if (N.map((n) => Cena.carrega(URLS[n], n, o.refaz)).some((x) => !x)) return false;
    const d = Math.min(3, globalThis.devicePixelRatio || 1), W = Math.round(o.W * d), H = Math.round(o.H * d); if (tela.width !== W || tela.height !== H) { tela.width = W; tela.height = H; }
    const [a, b, t, e] = quadro(o.como || r, o.perto ? u : null), m = o.margem ?? 0.05, k = Math.min(W * (1 - 2 * m) / (b - a), (H - (o.pe || 0) * d) * (1 - 2 * m) / (e - t), H / (o.menor || (o.perto ? 1250 : 1900))), c = tela.getContext('2d'), img = Cena.imagens;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H); c.imageSmoothingQuality = 'high'; c.setTransform(k, 0, 0, k, W / 2 - k * (a + b) / 2, (H - (o.pe || 0) * d) / 2 - k * (t + e) / 2);
    Boneco.desenha(c, r, u, { cor: o.cor, laranja: o.laranja, folga: Math.max(7, (o.fresta || 1.5) * d / k), placas: r.placasSo || o.placas, cinto: o.cinto, mudo: o.mudo, tom: o.tom,
      peca: (c, n, x, y) => { const [w, h, ax, ay, q] = MAPA[n]; c.drawImage(img[n], x - ax / q, y - ay / q, w / q, h / q); },
      halter: (c, p, v) => { const [x, y] = Boneco.olha(...p), s = HALTER / 0.55 * Math.cbrt((o.kg || 22) / 22); let az = Math.atan2(v[1], v[0]) * 180 / Math.PI, el = Math.asin(Math.max(-1, Math.min(1, v[2]))) * 180 / Math.PI; if (el < 0) { el = -el; az += 180; } az = (az % 360 + 360) % 360; let j = Math.round(el / 15), i = Math.round(az / 15) % 24; if (i > 11) i -= 12; if (j === 6) i = 0; c.drawImage(img.halteres, i * HALTER, j * HALTER, HALTER, HALTER, x - s / 2, y - s / 2, s, s); },
      sala: (c, n) => { const [w, h, ax, ay, q] = SALAS[n]; c.globalAlpha = o.salaAlfa ?? 1; c.drawImage(img['sala-' + n], -ax / q, -ay / q, w / q, h / q); } });
    return true;
  };
  return { mostra };
})();
