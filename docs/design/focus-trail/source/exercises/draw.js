/* paints a recipe on a canvas; fits the whole movement, so the frame never shifts during a rep */
const Figura = (() => {
  const caixa = {}, folhas = [], folha = (i, w, h) => { const f = folhas[i] ||= document.createElement('canvas'); if (f.width !== w || f.height !== h) { f.width = w; f.height = h; } return f; };
  const quadro = (r, so) => caixa[(r.chave || r.nome) + (so ?? '')] ||= (() => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; const P = (p, m) => { const [x, y] = Boneco.olha(...p); a = Math.min(a, x - m); b = Math.max(b, x + m); c = Math.min(c, y - m); d = Math.max(d, y + m); };
    (so == null ? r.ciclo ? [0, 0.2, 0.4, 0.6, 0.8] : [0, 0.5, 1] : [so]).forEach((u) => { const J = Boneco.pose(r, u); [J.L, J.R].forEach((q) => { P(q.gr, r.pecas.includes('halteres') ? 150 : q.aberta ? 125 : 60); P(q.to, 90); P(q.co, 50); P(q.jo, 70); P(Boneco.biqueira(q, J), 45); }); P([J.O[0] + J.SC[0] * 235, J.O[1] + J.SC[1] * 235, J.O[2] + J.SC[2] * 235], 105); P(J.P, 125); if (so == null && J.barra && r.pecas.includes('barra')) { const k = r.ondulada ? 540 : 880; P([J.barra[0] + k, J.barra[1], J.barra[2]], r.ondulada ? 130 : 225); P([J.barra[0] - k, J.barra[1], J.barra[2]], r.ondulada ? 130 : 225); } });
    if (so == null && (r.movel || r.novo)) { const q = Boneco.ocupa(r, { placas: [20] }); a = Math.min(a, q[0]); b = Math.max(b, q[1]); c = Math.min(c, q[2]); d = Math.max(d, q[3]); }
    return [a, b, c, d]; })();
  const nomes = (r, placas, o) => [...new Set(['barra', 'smith', 'trap'].some((n) => r.pecas.includes(n)) && !r.vazia ? placas.map((k) => 'p' + k + '-preta') : []), ...(r.pecas.includes('cinto') ? (o.cinto?.placas || r.cintoPlacas || []).map((k) => 'p' + k + '-preta') : [])];
  /* colours from the two the page gives: the skin and the working muscle */
  const hex = Pintor.hex, cor = (v) => '#' + v.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('');
  const tinta = (h, esc) => { const c = hex(h); return [cor([c[0] * 0.82, c[1] * 0.765, c[2] * 0.7]), cor(c), cor(c.map((v) => v + (255 - v) * (esc ? 0.2 : 0.36)))]; }, fogo = (h) => { const c = hex(h); return [cor([c[0] * 0.8, c[1] * 0.66, c[2] * 0.6]), cor(c), cor([c[0] + (255 - c[0]) * 0.55, c[1] + (255 - c[1]) * 0.26, c[2] + (255 - c[2]) * 0.24])]; };
  const paleta = (o) => { const P = Pintor, e = o.tom === 'escuro', k = (e ? 'e' : 'c') + hex(o.cor) + hex(o.laranja), m = P.material; const pele = m('pele' + k, () => P.fosco(...tinta(o.cor, e))), M = [null, pele, pele, pele];
    const D = { 4: () => m('aco' + e, () => P.metal(e ? 0.96 : 1)),
      5: () => m('ferro' + e, () => e ? P.preto('#26221E', '#8B8378', 0.42, 0.4) : P.preto('#1A1714', '#6E675E', 0.42, 0.4)),
      6: () => m('couro' + e, () => e ? P.preto('#2B2622', '#7F766B', 0.26, 0.6) : P.preto('#211D1A', '#5F5850', 0.26, 0.6)),
      7: () => m('bloco' + e, () => e ? P.fosco('#5C5347', '#7D7061', '#A39584') : P.fosco('#A89B89', '#C6BAA9', '#DDD3C5')),
      8: () => m('corda' + e, () => e ? P.fosco('#6F6454', '#9B8F7E', '#C0B5A5') : P.fosco('#5B5145', '#857A6B', '#AFA494')),
      9: () => m('faixa' + e, () => e ? P.fosco('#7C6C58', '#A08F78', '#C2B39E') : P.fosco('#51463A', '#6E6253', '#95897A')),
      10: () => m('fio' + e, () => e ? P.fosco('#6A6358', '#8D8579', '#B9B1A5') : P.fosco('#24201C', '#3A3631', '#6A645C')),
      11: () => m('borracha' + e, () => e ? P.preto('#1F1B18', '#7A7268', 0.3, 0.5) : P.preto('#161310', '#5A534B', 0.3, 0.5)),
      12: () => m('bola' + e, () => e ? P.fosco('#5E5446', '#8B7D6B', '#B7A996') : P.fosco('#9F907B', '#C4B6A1', '#E4DACB')),
      13: () => m('madeira' + e, () => P.fosco('#8A6B48', '#B8946A', '#DABF9B')),
      15: () => m('pano' + e, () => e ? P.fosco('#2C2723', '#453E37', '#7A7065') : P.fosco('#1F1B18', '#37312C', '#6A6158')),
      14: () => m('recuo' + e, () => P.fosco('#3B3733', '#6F6962', '#A9A299')) };   /* made only when something in the picture is made of them */
    for (const n in D) if (P.usou(n)) M[n] = D[n](); return M; };
  /* the steel of a sleeve, for the ends of the bar that stay out of the picture's depth */
  const manga = (c, a, b, ponta, r = 25) => { const [x0, y0] = Boneco.olha(...a), [x1, y1] = Boneco.olha(...b), L = Math.hypot(x1 - x0, y1 - y0) || 1, g = c.createLinearGradient(0, -r, 0, r); [[0, '#8F887E'], [0.12, '#F4F1EC'], [0.34, '#EFECE6'], [0.5, '#A8A299'], [0.62, '#4A453F'], [0.76, '#6A645C'], [0.92, '#A79F94'], [1, '#6B645B']].forEach(([t, q]) => g.addColorStop(t, q)); c.save(); c.translate(x0, y0); c.rotate(Math.atan2(y1 - y0, x1 - x0)); c.fillStyle = g; c.fillRect(0, -r, L, 2 * r); c.restore(); if (ponta) { c.beginPath(); c.ellipse(x1, y1, r * 0.71, r, 0, 0, 7); c.fillStyle = '#BDB6AB'; c.fill(); c.beginPath(); c.ellipse(x1 + 0.6, y1, r * 0.6, r * 0.86, 0, 0, 7); c.fillStyle = '#DAD5CC'; c.fill(); } };
  /* a plate already at the size it has on screen, so that a moving picture does not shrink the photograph again in every frame */
  const prontas = new Map(), menor = (n, i, w, h) => { w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h)); const q = n + w; let f = prontas.get(q); if (!f) { f = document.createElement('canvas'); f.width = w; f.height = h; const c = f.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(i, 0, 0, w, h); if (prontas.size > 24) prontas.clear(); prontas.set(q, f); } return f; };
  /* while it moves, the drawing keeps up with the phone: a slow one gets fewer points, never a lower pace; the still picture is always full */
  let folego = 1, media = 0; const mede = (ms) => { media = media ? media * 0.8 + ms * 0.2 : ms; if (media > 17 && folego > 0.5) { folego = Math.max(0.5, folego * 0.85); media *= 0.8; } else if (media < 8 && folego < 1) { folego = Math.min(1, folego * 1.08); media *= 1.1; } };
  const mostra = (tela, r, u, o) => {
    if (o.movel) r = { ...r, movel: o.movel }; const N = nomes(r, o.placas, o); if (N.map((n) => Cena.carrega(URLS[n], n, o.refaz)).some((x) => !x)) return false;
    const d = Math.min(3, globalThis.devicePixelRatio || 1), W = Math.round(o.W * d), H = Math.round(o.H * d); if (!(W > 0 && H > 0)) return true;   /* no room for it on this screen */
    if (tela.width !== W || tela.height !== H) { tela.width = W; tela.height = H; }
    const [a, b, t, e] = quadro(o.como || r, o.perto ? u : null), m = o.margem ?? 0.05, k = Math.min((o.larg ? o.larg * d : W * (1 - 2 * m)) / (b - a), (H - (o.pe || 0) * d) * (1 - 2 * m) / (e - t), H / (o.menor || (o.perto ? 1250 : 1900))), c = tela.getContext('2d'), img = Cena.imagens, tx = W / 2 - k * (a + b) / 2, ty = (H - (o.pe || 0) * d) / 2 - k * (t + e) / 2;
    /* the picture in depth, a little larger than the screen, then brought down to it */
    const vez = tela._vez = (tela._vez || 0) + 1, agora = performance.now(), corre = tela._antes && agora - tela._antes < 90; clearTimeout(tela._fim); if (corre) tela._fim = setTimeout(() => { if (tela.isConnected) { tela._antes = 0; mostra(tela, r, u, o); } }, 140);
    const S = o.nitidez || (corre ? (d >= 3 ? 1 : d >= 2 ? 1.34 : 2) * folego : d >= 3 ? 1.6 : d >= 2 ? 2 : 2.5), w = Math.round(W * S), h = Math.round(H * S), P = Pintor; P.comeca(w, h, k * S, tx * S, ty * S);
    const pinta = { placas: o.placas, cinto: o.cinto, mudo: o.mudo, kg: o.kg, fino: !corre && k > 0.2, manga, peca: (c, n, x, y) => { const [w, h, ax, ay, q] = MAPA[n]; c.drawImage(corre ? menor(n, img[n], w / q * k, h / q * k) : img[n], x - ax / q, y - ay / q, w / q, h / q); } }, J = Boneco.desenha(r, u, pinta);
    P.fundo = J.longe2.length > 0; const px = P.fecha({ raio: o.raio ?? (k < 0.2 ? 0.8 : 0.64), corpo: 3, veste: J.veste?.T, folga: Math.max(1, Math.min((o.fresta || 1.5) * d, 17 * k)) * S,   /* the white line around each limb never grows thicker than a finger */
      mats: paleta(o), tw: Musculos.TW, tex: (r.musculos || []).length ? Musculos.mapa(r.musculos) : null, laranja: P.material('fogo' + hex(o.laranja), () => P.fosco(...fogo(o.laranja))), sulcos: o.relevo === 0 || k < 0.2 ? null : corre ? Musculos.relevoJa(() => {}) : Musculos.relevoJa(() => { if (tela.isConnected && tela._vez === vez) mostra(tela, r, u, o); }), fundo: (o.relevo ?? 1) * 0.0055 });
    const [x0, y0, x1, y1] = P.caixaTela, F = folha(0, w, h), f = F.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = corre ? 'low' : 'high';
    const camada = (L) => { c.setTransform(k, 0, 0, k, tx, ty); L.forEach((g) => g(c)); c.setTransform(1, 0, 0, 1, 0, 0); };
    if (x1 >= x0) { if (J.longe2.length) { camada(J.longe2); f.putImageData(new ImageData(P.recorte(), w, h), 0, 0); c.globalCompositeOperation = 'destination-out'; c.drawImage(F, 0, 0, W, H); c.globalCompositeOperation = 'source-over'; } f.clearRect(0, 0, w, h); f.putImageData(new ImageData(px, w, h), 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1); c.drawImage(F, 0, 0, W, H); }
    J.perto2.forEach((g) => {
      if (!g.plano) return camada([g]); const q = folha(2, W, H), a = q.getContext('2d'); a.setTransform(1, 0, 0, 1, 0, 0); a.clearRect(0, 0, W, H); a.setTransform(k, 0, 0, k, tx, ty); g(a); a.setTransform(1, 0, 0, 1, 0, 0);
      f.clearRect(0, 0, w, h); f.putImageData(new ImageData(P.frente(...g.plano, Math.max(1, Math.min((o.fresta || 1.5) * d, 17 * k)) * S), w, h), 0, 0); a.globalCompositeOperation = 'destination-out'; a.drawImage(F, 0, 0, W, H); a.globalCompositeOperation = 'source-over'; c.drawImage(q, 0, 0);
    }); if (o.chao !== 0) P.sombra(c, k, tx, ty, o.tom === 'escuro' ? [8, 6, 4] : [74, 54, 36], (o.chao ?? 1) * (o.tom === 'escuro' ? 0.55 : 0.36)); tela._antes = performance.now(); if (corre) mede(tela._antes - agora); return true;
  };
  return { mostra };
})();
