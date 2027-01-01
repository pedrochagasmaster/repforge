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
  const foto = (raiz, escolha) => { const f = mede(raiz); f.passo = raiz.dataset.passo; f.teclado = !!raiz.querySelector('.teclado'); f.trilho = !!raiz.querySelector('.trilho'); f.cor = f.botao && getComputedStyle(raiz.querySelector('.principal')).backgroundColor; f.escolha = escolha; if (escolha != null) { const el = raiz.querySelectorAll('.chip')[escolha]; f.mini = el ? [...el.querySelectorAll('.mini span')].map(f.um) : []; f.clones = [...raiz.querySelectorAll('.chip')].map((e) => e.cloneNode(true)); } const q = raiz.querySelector('.conta'); if (q) { f.num = q.getAttribute('aria-label'); f.conta = [q.cloneNode(true), f.um(q)]; } const c = [...raiz.querySelectorAll('.palco .cena')].find((x) => getComputedStyle(x).opacity > 0.5); if (c && c.width) { const k = document.createElement('canvas'); k.width = c.width; k.height = c.height; k.getContext('2d').drawImage(c, 0, 0); f.cena = [k, f.um(c)]; } return f; };
  const anima = (raiz, f, rumo = 1) => {
    const n = mede(raiz, true), E = suave(), T = 560, tinta = getComputedStyle(raiz).getPropertyValue('--tinta').trim(), sobra = raiz.querySelector('.fantasmas');
    if (f.papel && n.papel && Math.abs(f.papel.y - n.papel.y) > 0.5) raiz.querySelector('.papel').animate([{ top: f.papel.y - n.papel.y + 'px' }, { top: '0px' }], { duration: T, easing: E, pseudoElement: '::before' });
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
        f.clones.forEach((k, i) => { if (i === f.escolha) { k.lastElementChild.style.visibility = 'hidden'; k.style.cssText = 'background:none;color:var(--chao)'; some(k, f.chips[i], {}, 200); } else some(k, f.chips[i], { transform: 'scale(.86)' }, 150); });
      }
      botao.firstElementChild?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }], { duration: 400 });
    }
    /* the load leaves when the exercise ends, and the next one comes in from the side you are walking to. When both are there, the whole floor slides: they never cross */
    const palco = raiz.querySelector('.palco'), troca = palco && f.cena && !mesmo;
    if (f.cena && (!palco || !mesmo) && sobra) {
      const [k, q] = f.cena; k.style.cssText = `position:absolute;left:${q.x}px;top:${q.y}px;width:${q.w}px;height:${q.h}px`; sobra.style.zIndex = 1; sobra.appendChild(k);
      k.animate(troca ? [{ transform: 'none' }, { transform: `translateX(${-q.w * rumo}px)` }] : [{ opacity: 1 }, { opacity: 0, transform: `translateX(${-50 * rumo}px)` }], { duration: troca ? 700 : 260, fill: 'forwards', easing: troca ? E : 'ease-in' }).onfinish = () => { k.remove(); sobra.style.zIndex = ''; };
    }
    if (palco && f.cena && mesmo) { const c = palco.querySelector('.cena'), k = f.cena[1].w / c.offsetWidth || 1, y = (f.cena[1].y - lugar(c, raiz).y) / k; if (Math.abs(y) > 1) palco.firstElementChild.animate([{ transform: `translateY(${y}px)` }, { transform: 'none' }], { duration: T, easing: E }); }   /* the load is carried to its new height */
    if (troca) palco.firstElementChild.animate([{ transform: `translateX(${f.cena[1].w * rumo}px)` }, { transform: 'none' }], { duration: 700, easing: E, fill: 'backwards' });
    else if (palco && !f.cena) palco.firstElementChild.animate([{ opacity: 0, transform: `translateX(${90 * rumo}px)` }, { opacity: 1, transform: 'none' }], { duration: 620, delay: 60, easing: E, fill: 'backwards' });
  };
  return { foto, anima, mola: suave };
})();
