/* From one step to the next nothing is swapped, things become other things: the sheet changes height, the button opens into the
   answers, the answer opens into the next button, and the reps you did move to where they are asked about. */
const Passagem = (() => {
  /* a damped spring written as an easing, so the browser can run it off the main thread */
  const mola = (z) => { const w = 7.5 / z, wd = w * Math.sqrt(1 - z * z), p = []; for (let i = 0; i <= 36; i++) { const t = i / 36; p.push((1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + z * w / wd * Math.sin(wd * t))).toFixed(4)); } p[36] = 1; return 'linear(' + p.join(',') + ')'; };
  let M; const suave = () => M ||= globalThis.CSS?.supports?.('transition-timing-function', 'linear(0,1)') ? mola(0.88) : 'cubic-bezier(.22,1,.36,1)';
  const caixa = (el, r, z) => { const b = el.getBoundingClientRect(); return { x: (b.left - r.left) / z, y: (b.top - r.top) / z, w: b.width / z, h: b.height / z }; };
  /* where a thing is laid out, whatever it is doing right now */
  const lugar = (el, raiz) => { let x = 0, y = 0; for (let e = el; e && e !== raiz; e = e.offsetParent) { x += e.offsetLeft; y += e.offsetTop; } return { x, y, w: el.offsetWidth, h: el.offsetHeight }; };
  const mede = (raiz, fixo) => { const r = raiz.getBoundingClientRect(), z = r.width / raiz.offsetWidth || 1, um = (s) => { const e = raiz.querySelector(s); return e && (fixo ? lugar(e, raiz) : caixa(e, r, z)); }, L = (s) => [...raiz.querySelectorAll(s)].map((e) => fixo ? lugar(e, raiz) : caixa(e, r, z)); return { papel: um('.papel'), botao: um('.principal'), chips: L('.chip'), pips: L(raiz.querySelector('.pip.vez') ? '.pip.vez' : '.papel .pip,.pips .pip'), grade: !!raiz.querySelector('.pip.vez'), um: (e) => caixa(e, r, z) }; };
  const foto = (raiz, escolha) => { const f = mede(raiz); f.passo = raiz.dataset.passo; f.teclado = !!raiz.querySelector('.teclado'); f.trilho = !!raiz.querySelector('.trilho'); f.cor = f.botao && getComputedStyle(raiz.querySelector('.principal')).backgroundColor; f.escolha = escolha; if (escolha != null) { const el = raiz.querySelectorAll('.chip')[escolha]; f.mini = el ? [...el.querySelectorAll('.mini span')].map(f.um) : []; f.clones = [...raiz.querySelectorAll('.chip')].map((e) => e.cloneNode(true)); } const q = raiz.querySelector('.conta'); if (q) { f.num = q.getAttribute('aria-label'); f.conta = [q.cloneNode(true), f.um(q)]; } const c = [...raiz.querySelectorAll('.palco .cena')].find((x) => getComputedStyle(x).opacity > 0.5); if (c && c.width) { const k = document.createElement('canvas'); k.width = c.width; k.height = c.height; k.getContext('2d').drawImage(c, 0, 0); f.cena = [k, f.um(c)]; }
    const h = raiz.querySelector('.linhaH.vai .retrato canvas') || raiz.querySelector('.vulto canvas'), d = raiz.querySelector('.diaCorpo'); if (h) { f.heroi = f.um(h); f.onde = h._onde; f.larguraH = h.offsetWidth; f.linha = !!h.closest('.linhaH'); } f.pagina = !!raiz.querySelector('.pagina');
    if (d) { const k = d.cloneNode(true), de = d.querySelectorAll('canvas'); [...k.querySelectorAll('canvas')].forEach((x, i) => { delete x.dataset.heroi; delete x.dataset.foto; x.width = de[i].width; x.height = de[i].height; if (x.width) x.getContext('2d').drawImage(de[i], 0, 0); }); k.style.animation = 'none';
      /* it leaves behind the same window it was seen through, so the end of the list never shows under the sheet */
      const ff = d.querySelector('.fichaH'); if (ff) f.ficha = f.um(ff); const M = d.closest('.miolo'), q = f.um(d), m = f.um(M), j = M.cloneNode(false); [...j.attributes].forEach((x) => x.name.startsWith('data-') && j.removeAttribute(x.name)); j.style.cssText = 'margin:0;padding:0;overflow:hidden;display:block'; k.style.cssText += `;position:absolute;left:${q.x - m.x}px;top:${q.y - m.y}px;width:${q.w}px;height:${q.h}px;box-sizing:border-box`; j.appendChild(k); f.dia = [j, m]; }
    return f; };
  const anima = (raiz, f, rumo = 1) => {
    const n = mede(raiz, true), E = suave(), T = 560, tinta = getComputedStyle(raiz).getPropertyValue('--tinta').trim(), sobra = raiz.querySelector('.fantasmas');
    if (f.papel && n.papel && Math.abs(f.papel.y - n.papel.y) > 0.5) raiz.querySelector('.papel').animate([{ top: f.papel.y - n.papel.y + 'px', bottom: n.papel.y + n.papel.h - f.papel.y - f.papel.h + 'px' }, { top: '0px', bottom: '0px' }], { duration: T, easing: E, pseudoElement: '::before' });
    /* while the paper grows, what is written on it does not show above its edge */
    if (f.papel && n.papel && f.papel.y - n.papel.y > 8 && !f.pips.some((p) => p.y < f.papel.y)) raiz.querySelector('.papel').animate([{ clipPath: `inset(${f.papel.y - n.papel.y + 8}px -60px -60px)` }, { clipPath: 'inset(-12px -60px -60px)' }], { duration: T, easing: E });
    if (!f.pips.length && f.papel && n.papel && f.papel.y - n.papel.y > 8) raiz.querySelector('.linhaPips')?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.45 }, { opacity: 1 }], { duration: 440 });   /* new dots wait for the sheet to reach them */
    /* reps keep their identity; the ones still in you come from the answer you touched */
    const feitas = raiz.querySelectorAll(n.grade ? '.pip.vez' : '.papel .pip,.pips .pip'), mesmo = f.passo.split('.')[0] === raiz.dataset.passo.split('.')[0];
    if (mesmo && !(f.grade && n.grade)) feitas.forEach((el, i) => { const b = n.pips[i], a = i < f.pips.length ? f.pips[i] : f.mini?.[i - f.pips.length]; if (!a) return; el.animate([{ transform: `translate(${a.x + a.w / 2 - b.x - b.w / 2}px,${a.y + a.h / 2 - b.y - b.h / 2}px) scale(${a.w / b.w})` }, { transform: 'none' }], { duration: i < f.pips.length ? T : 460, delay: i < f.pips.length ? i * 9 : 0, easing: E, fill: 'backwards' }); });
    const some = (k, q, fim, ms) => { if (!sobra) return; k.style.cssText += `;position:absolute;box-sizing:border-box;left:${q.x}px;top:${q.y}px;width:${q.w}px;height:${q.h}px;flex:none;margin:0`; sobra.appendChild(k); k.animate([{ opacity: 1 }, { opacity: 0, ...fim }], { duration: ms, fill: 'forwards', easing: 'ease-out' }).onfinish = () => k.remove(); };
    const conta = raiz.querySelector('.conta');
    if (conta && f.conta && conta.getAttribute('aria-label') !== f.num) { some(...f.conta, { transform: 'translateY(-22px)' }, 120); conta.animate([{ opacity: 0, transform: 'translateY(26px)' }, { opacity: 1, transform: 'none' }], { duration: 460, delay: 100, easing: E, fill: 'backwards' }); }
    raiz.querySelectorAll('.teclado .tecla').forEach((el, i) => { if (!f.teclado) el.animate([{ opacity: 0 }, { opacity: 0, offset: 0.12 + Math.floor(i / 3) * 0.12 }, { opacity: 1 }], { duration: 420 }); });
    const trilho = raiz.querySelector('.trilho'); if (trilho && !mesmo) trilho.animate([{ opacity: 0, transform: `translateX(${60 * rumo}px)` }, { opacity: 1, transform: 'none' }], { duration: T, easing: E, fill: 'backwards' });
    if (trilho && mesmo && !f.trilho) trilho.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: 170, fill: 'backwards' });   /* the row waits for what stood in its place */
    const chips = raiz.querySelectorAll('.chip'), botao = raiz.querySelector('.principal');
    if (chips.length && f.botao) chips.forEach((el, i) => {
      const b = n.chips[i], w = f.botao.w / chips.length, x = f.botao.x + w * i, r = '30px';
      el.animate([{ transform: `translateX(${x + w / 2 - b.x - b.w / 2}px) scaleX(${(w + 0.6) / b.w})`, borderRadius: i === 0 ? `${r} 0 0 ${r}` : i === chips.length - 1 ? `0 ${r} ${r} 0` : '0' }, { transform: 'none', borderRadius: '26px' }], { duration: T, easing: E });
      el.animate([{ backgroundColor: f.cor }, { backgroundColor: f.cor, offset: 0.12 }, {}], { duration: 380, easing: 'ease-out' });
      [...el.children].forEach((k) => k.animate([{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1 }], { duration: 380 }));
    });
    if (botao && f.chips.length) {
      const a = f.chips[f.escolha], b = n.botao;
      if (a) {
        botao.animate([{ clipPath: `inset(0 ${Math.max(0, b.x + b.w - a.x - a.w)}px 0 ${Math.max(0, a.x - b.x)}px round 26px)` }, { clipPath: 'inset(0 0 0 0 round 30px)' }], { duration: T, easing: E });
        botao.animate([{ backgroundColor: tinta }, { backgroundColor: tinta, offset: 0.25 }, {}], { duration: 460, easing: 'ease-out' });
        f.clones.forEach((k, i) => { if (i === f.escolha) { k.lastElementChild.style.visibility = 'hidden'; k.style.cssText = 'background:none;color:var(--chao)'; some(k, f.chips[i], {}, 200); } else some(k, f.chips[i], { transform: 'scale(.86)' }, 120); });
        raiz.querySelectorAll('.papel .fala,.papel .vozP').forEach((x) => x.animate([{ opacity: 0 }, { opacity: 0, offset: 0.25 }, { opacity: 1 }], { duration: 400 }));   /* the answers leave, and then the next load is said in their place */
      }
      botao.firstElementChild?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }], { duration: 400 });
    }
    /* the load leaves when the exercise ends, and the next one comes in from the side you are walking to. When both are there, the whole floor slides: they never cross */
    const palco = raiz.querySelector('.palco'), troca = palco && f.cena && !mesmo, vulto = raiz.querySelector('.linhaH.vai .retrato canvas') || raiz.querySelector('.vulto canvas'), naLinha = !!vulto?.closest('.linhaH'), dia = !!raiz.querySelector('.diaCorpo'), pagina = raiz.querySelector('.pagina');
    /* Hoje and the workout are one place at two distances: the figure keeps its identity and only changes size, and the button goes with the sheet */
    const de = (el, a) => { const b = n.um(el), s = b.w / el.offsetWidth, k = a.w / b.w; return [{ transformOrigin: '0 0', transform: `translate(${(a.x - b.x) / s}px,${(a.y - b.y) / s}px) scale(${k})` }, { transformOrigin: '0 0', transform: 'none' }]; };
    if (f.dia || dia) {
      const b = botao && f.botao && !f.chips.length ? f.botao.y - n.botao.y : 0; if (Math.abs(b) > 1) botao.animate([{ translate: `0 ${b}px` }, { translate: '0 0' }], { duration: T, easing: E });
      if (f.dia && sobra) { const [k, q] = f.dia; if (f.heroi && palco) k.querySelector(f.linha ? '.linhaH.vai .retrato canvas' : '.vulto')?.style.setProperty('visibility', 'hidden'); sobra.style.zIndex = f.linha && palco ? -1 : 1; k.style.cssText += `;position:absolute;left:${q.x}px;top:${q.y}px;width:${q.w}px;height:${q.h}px;box-sizing:border-box`; sobra.appendChild(k); const ff = !dia && f.ficha && n.papel && k.querySelector('.fichaH'), some1 = (el, ms) => el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'ease-out', fill: 'forwards' }), fim = () => { k.remove(); sobra.style.zIndex = ''; };
        if (ff) { k.querySelectorAll('.capa,.ato').forEach((x) => some1(x, 180)); [...ff.children].forEach((x) => some1(x, 150)); ff.animate([{ transform: 'none' }, { transform: `translateY(${n.papel.y - f.ficha.y}px)` }], { duration: T, easing: E, fill: 'forwards' }).onfinish = fim; } else some1(k, dia ? 130 : 200).onfinish = fim; }
      if (f.dia && !dia) [...raiz.querySelectorAll('.linhaNum,.barro > p,.faixa')].forEach((el) => el.animate([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }], { duration: 700 }));
      const topo = raiz.querySelector('header'); if (topo && f.dia && f.linha) topo.animate([{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1 }], { duration: 480 }); else raiz.querySelectorAll('.topo > button').forEach((el) => el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 }));
      if (dia && !f.dia && f.papel) raiz.querySelectorAll('.aba').forEach((x) => x.animate([{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], { duration: 460, fill: 'backwards' }));
      if (pagina) { const P = [...pagina.children]; P.slice(f.pagina ? P.findIndex((x) => x.matches('.programa')) + 1 : 0).forEach((el) => { if (el.matches('.fichaH') && f.papel && !f.dia) { el.animate([{ transform: `translateY(${Math.max(0, f.papel.y - n.um(el).y)}px)` }, { transform: 'none' }], { duration: T, easing: E, fill: 'backwards' }); [...el.children].forEach((x) => x.animate([{ opacity: 0 }, { opacity: 0, offset: 0.2 }, { opacity: 1 }], { duration: 420, fill: 'backwards' })); return; } el.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 360, delay: f.dia ? 110 : 0, easing: E, fill: 'backwards' }); }); }   /* one page leaves before the next one is there: two texts never cross */
      if (f.cena && vulto && !naLinha) { vulto.animate([{ opacity: 0 }, { opacity: 1, offset: 0.4 }, { opacity: 1 }], { duration: T }); vulto.parentNode.animate(de(vulto.parentNode, { ...f.cena[1], h: 0 }), { duration: T, easing: E }); }
      if (f.heroi && f.linha && palco) {
        /* the small person of the list and the one on the stage are the same: same floor, same rep, one size growing into the other, through a window that opens */
        const alvo = [...palco.querySelectorAll('canvas')].find((x) => getComputedStyle(x).opacity > 0.5) || palco.querySelector('canvas'), el = palco.firstElementChild, A = f.heroi, P = n.um(el), s = P.w / el.offsetWidth, ms = 760, curva = 'cubic-bezier(.3,.05,.15,1)';
        if (alvo?._onde && f.onde) {
          const C = n.um(alvo), sC = C.w / alvo.offsetWidth, sA = A.w / f.larguraH, [k1, x1, y1] = f.onde, [k2, x2, y2] = alvo._onde, r = k1 * sA / (k2 * sC), a = [A.x + sA * x1, A.y + sA * y1], b = [C.x + sC * x2, C.y + sC * y2], dx = (a[0] - P.x + (P.x - b[0]) * r) / s, dy = (a[1] - P.y + (P.y - b[1]) * r) / s, L = (v, i) => ((v - a[i]) / r + b[i] - [P.x, P.y][i]) / s, w = el.offsetWidth, h = el.offsetHeight;
          el.animate([{ transformOrigin: '0 0', transform: `translate(${dx}px,${dy}px) scale(${r})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: ms, easing: curva });
          el.animate([{ clipPath: `inset(${L(A.y, 1)}px ${w - L(A.x + A.w, 0)}px ${h - L(A.y + A.h, 1)}px ${L(A.x, 0)}px round ${22 * sA / r / s}px)` }, { clipPath: 'inset(-60px -60px -60px -60px round 60px)' }], { duration: ms * 0.7, easing: 'cubic-bezier(.4,0,.2,1)' });
        } else el.animate([{ opacity: 0, transformOrigin: '0 0', transform: `translate(${(A.x + A.w / 2 - P.x) / s - el.offsetWidth * 0.15}px,${(A.y + A.h / 2 - P.y) / s - el.offsetHeight * 0.15}px) scale(.3)` }, { opacity: 1, offset: 0.35 }, { opacity: 1, transformOrigin: '0 0', transform: 'none' }], { duration: ms, easing: curva });
        return;
      }
      if (f.heroi && palco) { palco.firstElementChild.animate(de(palco.firstElementChild, f.heroi), { duration: 820, easing: 'cubic-bezier(.3,.1,.2,1)' }); return; }
    }
    const recua = (q) => { const a = lugar(vulto.parentNode, raiz); return `translate(${a.x + a.w / 2 - q.x - q.w / 2}px,${a.y + a.h * (naLinha ? 0.5 : 0.3) - q.y - q.h / 2}px) scale(${naLinha ? 0.16 : 0.3})`; };   /* the camera steps back: the load gets small where the person holds it */
    if (f.cena && (!palco || !mesmo) && sobra) {
      const [k, q] = f.cena; k.style.cssText = `position:absolute;left:${q.x}px;top:${q.y}px;width:${q.w}px;height:${q.h}px`; sobra.style.zIndex = 1; sobra.appendChild(k);
      k.animate(troca ? [{ transform: 'none' }, { transform: `translateX(${-q.w * rumo}px)` }] : vulto ? [{ opacity: 1, transform: 'none' }, { opacity: 1, offset: naLinha ? 0.6 : 0.35 }, { opacity: 0, transform: recua(q) }] : [{ opacity: 1 }, { opacity: 0, transform: `translateX(${-50 * rumo}px)` }], { duration: troca ? 700 : vulto ? 420 : 260, fill: 'forwards', easing: troca || vulto ? E : 'ease-out' }).onfinish = () => { k.remove(); sobra.style.zIndex = ''; };
    }
    if (palco && f.cena && mesmo) { const c = palco.querySelector('.cena'), k = f.cena[1].w / c.offsetWidth || 1, y = (f.cena[1].y - lugar(c, raiz).y) / k; if (Math.abs(y) > 1) palco.firstElementChild.animate([{ transform: `translateY(${y}px)` }, { transform: 'none' }], { duration: T, easing: E }); }   /* the load is carried to its new height */
    if (troca) palco.firstElementChild.animate([{ transform: `translateX(${f.cena[1].w * rumo}px)` }, { transform: 'none' }], { duration: 700, easing: E, fill: 'backwards' });
    else if (palco && !f.cena) palco.firstElementChild.animate([{ opacity: 0, transform: `translateX(${90 * rumo}px)` }, { opacity: 1, transform: 'none' }], { duration: 620, delay: 60, easing: E, fill: 'backwards' });
  };
  return { foto, anima, mola: suave };
})();
