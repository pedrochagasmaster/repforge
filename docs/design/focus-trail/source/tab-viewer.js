/* The tabs grow less than the text, as they do on the phone. Holding one shows it large; the finger slides over the others and
   lifting opens the one under it. Lifting away from the tabs opens nothing. Only with larger text */
const Lupa = (() => {
  const liga = (raiz) => {
    if (raiz._lupa) return; raiz._lupa = true; let espera = 0, de = null, x0 = 0, y0 = 0, caixa = null, vez = null;
    const aba = (e) => document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.aba') || null;
    const some = () => { clearTimeout(espera); de = null; if (!caixa) return; const c = caixa; caixa = vez = null; c.style.opacity = 0; setTimeout(() => c.remove(), 160); };
    const mostra = (a) => {
      if (a === vez) return; vez = a; if (!caixa) { caixa = document.createElement('div'); caixa.className = 'lupa'; (raiz.querySelector('.viagem') || raiz).append(caixa); }
      caixa.style.opacity = a ? 1 : 0; if (a) { const i = a.querySelector('.ic'), n = a.lastElementChild; caixa.innerHTML = '<span></span><b></b>'; caixa.firstChild.className = i ? i.className : ''; caixa.lastChild.textContent = n.textContent; navigator.vibrate?.(6); }
    };
    raiz.addEventListener('pointerdown', (e) => { const a = e.target.closest?.('.aba'); if (!a || !raiz.classList.contains('letra')) return; some(); de = a; x0 = e.clientX; y0 = e.clientY; espera = setTimeout(() => mostra(a), 420); });
    raiz.addEventListener('pointermove', (e) => { if (!de) return; if (caixa) mostra(aba(e)); else if (Math.hypot(e.clientX - x0, e.clientY - y0) > 12) some(); });
    raiz.addEventListener('pointerup', (e) => { if (!de) return; const a = caixa && vez, era = de; some(); if (a && a !== era) a.click(); });
    raiz.addEventListener('pointercancel', some); raiz.addEventListener('contextmenu', (e) => { if (e.target.closest?.('.aba')) e.preventDefault(); });
  };
  return { liga };
})();
