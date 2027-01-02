/* What every drag shares. While the finger is down the thing is the finger; when it lifts, a spring takes over at the speed the finger had.
   The speed is that of the last move, and none at all if the finger rested before it left. Where it lands comes from the place and the speed
   together, so a short flick closes a sheet and a flick back keeps it open. */
const Gesto = (() => {
  const mede = (x = 0, t = 0) => { let v = 0; return { poe(a, q) { if (a === x) return; v = (a - x) / Math.max(q - t, 8); x = a; t = q; }, v: (q) => q - t > 50 ? 0 : v }; };
  const pousa = (d, v) => d + v * 499;                                                       /* the way a scroll slows down */
  /* where it is on the screen right now, which is not always where it is going */
  const onde = (el, y = true) => { const m = getComputedStyle(el).transform, q = m && m !== 'none' ? new DOMMatrixReadOnly(m) : null; return q ? y ? q.m42 : q.m41 : 0; };
  /* from a to b with no bounce, starting at v px/ms. It is written out as keyframes, so the browser moves it by itself */
  const solta = (el, diz, a, b, v = 0, { resposta = 0.36, fica = false } = {}) => {
    const w = 2 * Math.PI / resposta / 1000, x = a - b, c = v + w * x, Q = []; let t = 0; do { Q.push(diz(b + (x + c * t) * Math.exp(-w * t))); t += 1000 / 60; } while (t < 1200 && Math.abs((x + c * t) * Math.exp(-w * t)) > 0.4); Q.push(diz(b));
    return el.animate(Q, { duration: Q.length * 1000 / 60, easing: 'linear', fill: fica ? 'forwards' : 'none' });
  };
  /* a sheet by its handle. It can be caught while it still rises or while it goes back, and the dark behind it is always as faint as the sheet is low */
  const folha = (f, alca, { veu, fecha, quieto }) => {
    let id = null, y0 = 0, d = 0, m = null; const z = () => f.getBoundingClientRect().width / f.offsetWidth || 1, poe = (y) => { f.style.transform = y ? `translateY(${y}px)` : ''; const v = veu(); if (v) v.style.opacity = y > 0 ? 1 - y / (f.offsetHeight + 8) : ''; };
    alca.addEventListener('pointerdown', (ev) => { if (id != null) return; id = ev.pointerId; const y = Math.max(0, onde(f)); f.getAnimations().forEach((a) => a.cancel()); veu()?.getAnimations().forEach((a) => a.cancel()); f.style.animation = 'none'; const v = veu(); if (v) v.style.animation = 'none'; d = y; y0 = ev.clientY / z() - y; m = mede(y, ev.timeStamp); poe(y); try { alca.setPointerCapture(id); } catch (e) { /* synthetic pointer */ } });
    alca.addEventListener('pointermove', (ev) => { if (ev.pointerId !== id) return; const y = ev.clientY / z() - y0; d = y > 0 ? y : y / 6; m.poe(d, ev.timeStamp); poe(d); });
    const larga = (ev) => {
      if (ev.pointerId !== id) return; id = null; const v = ev.type === 'pointerup' ? m.v(ev.timeStamp) : 0;
      const volta = (v) => { const de = d; d = 0; poe(0); if (quieto() || Math.abs(de) < 0.5) return;
        solta(f, (y) => ({ transform: `translateY(${y}px)` }), de, 0, v); const q = veu(); if (q && de > 0) q.animate([{ opacity: 1 - de / (f.offsetHeight + 8) }, { opacity: 1 }], { duration: 200, easing: 'ease-out' }); };
      if (ev.type !== 'pointerup' || d <= 4 || pousa(d, v) <= f.offsetHeight * 0.4) return volta(v);
      fecha(v); setTimeout(() => { if (f.isConnected && !f.inert && id == null) volta(0); }, 40);   /* some sheets go back to the one before, and stay */
    };
    alca.addEventListener('pointerup', larga); alca.addEventListener('pointercancel', larga);
  };
  return { mede, pousa, onde, solta, folha };
})();
