/* Rest outside the Focus screen, as methods of the prototype's component: the strip, the load that travels to it and back, the clock
   that catches up, and the sound at zero. */
class ForaDoFoco {
  /* with the phone in the pocket the seconds do not tick, so on the way back the clock catches up */
  volto() {
    if (document.hidden) { this._some = Date.now(); return; } const q = Math.round((Date.now() - (this._some || Date.now())) / 1000), s = this.est(); this._some = 0; if (q < 2 || s.resto == null || s.pausa) return;
    if (s.resto > q) this.setState({ resto: s.resto - q }); else if (s.modo === 'descanso') this.passa({ ...this.fechaDescanso(s, this.lista()[s.ex]), resto: null, modo: 'antes', kg: null, acabou: Date.now() - (q - s.resto) * 1000, passou: 0 }); else this.setState({ resto: null });
  }
  /* two soft notes when the rest ends. A browser only lets sound out after a touch, so the touch that starts the rest opens it. */
  som(toca) {
    if (this.props.parado || this.est().mudo) return;
    try {
      const A = globalThis.AudioContext || globalThis.webkitAudioContext; if (!A) return; const c = Foco._som ||= new A(); if (c.state === 'suspended') c.resume().catch(() => {}); if (!toca) return;
      [[587.33, 0, 0.5], [880, 0.16, 0.9]].forEach(([f, t, d]) => { const o = c.createOscillator(), g = c.createGain(), i = c.currentTime + t; o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, i); g.gain.exponentialRampToValueAtTime(0.13, i + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, i + d); o.connect(g); g.connect(c.destination); o.start(i); o.stop(i + d + 0.02); });
    } catch (e) { /* no sound here */ }
  }
  segundo() {
    const s = this.est(); if (s.hora || s.pausa || document.hidden) return; if (this._quando && Date.now() - this._quando > 36e5 && (s.modo === 'descanso' || s.modo === 'antes')) { this._quando = 0; this.passa({ hora: 60, resto: null, folha: null, digita: null }); return; } if (s.modo === 'antes' && s.acabou > 1) { const m = Math.floor((Date.now() - s.acabou + this.folga(this.lista()[s.ex]) * 1000) / 60000), q = Date.now() - s.acabou > 60000 ? m : 0; if (q !== s.passou) this.setState({ passou: q }); } if (s.resto == null || this._vol?.mao) return;
    const resto = s.resto - 1; if (resto === 0 && (s.modo === 'descanso' || s.modo === 'antes')) { this.som(true); this.toque([30, 120, 30]); }
    if (resto <= 0 && s.modo === 'descanso') this.passa({ ...this.fechaDescanso(s, this.lista()[s.ex]), resto: null, modo: 'antes', kg: null, acabou: Date.now(), passou: 0 }); else this.setState({ resto: resto <= 0 && s.modo === 'antes' ? null : Math.max(0, resto) });
  }
  /* Another screen of the app over the workout. The workout closes down into the strip and opens again from it; the load makes the trip. */
  /* another section of the app over the workout: it stays below the strip, and the rest goes on */
  secao(el) {
    const raiz = el.parentNode, S = this._sec?.el === el ? this._sec : this._sec = new Secao(this, el), s = this.est(); this._preso = true; [...raiz.children].forEach((c) => { c.inert = s.cartao ? !c.matches('.cartaz') : c !== el && !c.matches('.tira'); }); S.mostra(); if (this._indo) { this._indo = false; this.viaja(el, 1); }
  }
  /* from one section to another. Hoje is the page below them all */
  vaiAba(i, r, a, f) { const s = this.est(), corre = !!s.comecou && !s.salvo; this.toque(6); clearTimeout(this._a); if (!i && !r) { const el = document.querySelector('[data-secao="' + this._id + '"]'), fim = () => { this._sec = null; this.setState({ secao: null, fora: false, hoje: true }); }; if (el && !this.quieto()) { this._sec = null; el.animate({ opacity: [1, 0] }, { duration: 160, fill: 'forwards' }).onfinish = fim; } else fim(); return; } this.setState({ secao: { aba: i, r, a, f, v: this._vS = (this._vS || 0) + 1 }, folha: null, olha: null, aviso: null, fora: corre }); }
  viaja(el, rumo, fim = () => {}) {
    const raiz = el.parentNode, tira = raiz.querySelector(':scope > .tira'), W = raiz.offsetWidth, H = raiz.offsetHeight, x = tira.offsetLeft, y = tira.offsetTop, w = tira.offsetWidth, h = tira.offsetHeight, R = 30;
    const furo = (a, b, c, d, r) => `path(evenodd,"M0 0H${W}V${H}H0ZM${a + r} ${b}H${a + c - r}A${r} ${r} 0 0 1 ${a + c} ${b + r}V${b + d - r}A${r} ${r} 0 0 1 ${a + c - r} ${b + d}H${a + r}A${r} ${r} 0 0 1 ${a} ${b + d - r}V${b + r}A${r} ${r} 0 0 1 ${a + r} ${b}Z")`;
    const o = { duration: rumo > 0 ? 520 : 480, easing: 'cubic-bezier(.3,.9,.3,1)', fill: 'both' }, k = (L) => rumo > 0 ? L : L.slice().reverse().map((q) => 'offset' in q ? { ...q, offset: 1 - q.offset } : q);
    const a = el.animate(k([{ clipPath: furo(-1, -1, W + 2, H + 2, R) }, { clipPath: furo(x, y, w, h, R) }]), o); const surge = (z, de, ate) => z.animate(k([{ opacity: 0 }, { opacity: 0, offset: de }, { opacity: 1, offset: ate }, { opacity: 1 }]), { ...o, easing: 'linear', fill: rumo > 0 ? 'backwards' : 'both' }); surge(tira, 0.12, 0.38); [...tira.querySelectorAll('.diz,.soma,.riscos')].forEach((z) => surge(z, 0.38, 0.75));   /* first the strip, then what is written on it, so two texts never cross */
    if (this._lente && this._lente.fase !== 'perto') { this._lente.fase = 'perto'; this.pinta(); }              /* what leaves with you is the load */
    const c = raiz.querySelector('.palco [data-cena]'), m = tira.querySelector('.cena'), e = this._quadro.e;
    if (c && c.width && m && e && !e.corpo2d) {
      const lugar = (z) => { let l = 0, t = 0; for (let n = z; n && n !== raiz; n = n.offsetParent) { l += n.offsetLeft; t += n.offsetTop; } return [l, t]; }, [A, ox, oy] = this.largo(e, W), [B, px, py] = this.palcoDe(e, 92, true), [cx, cy] = lugar(c), [mx, my] = lugar(m), g = document.createElement('canvas'), z = B / A, s = c.getBoundingClientRect().width / c.offsetWidth / (raiz.getBoundingClientRect().width / W || 1), w2 = c.offsetWidth / 2, alta = e.pilha ? Math.max(0, Math.ceil(A * 690 - oy)) : 0, w0 = c.offsetWidth, h0 = c.offsetHeight + alta;   /* a tower travels whole, with the top that the stage leaves out */
      if (alta) Cena.mostra(g, this.arma(e, this._quadro.kg, this._quadro.kg, W, true), MAPA, URLS, A, ox, oy + alta, w0, h0, () => {}); else { g.width = c.width; g.height = c.height; g.getContext('2d').drawImage(c, 0, 0); }
      g.style.cssText = `position:absolute;left:${cx}px;top:${cy - alta}px;width:${w0}px;height:${h0}px;transform-origin:${ox}px ${oy + alta}px;pointer-events:none`; raiz.querySelector(':scope > .viagem').appendChild(g); const some = [m, c].map((q) => q.animate([{ opacity: 0 }, { opacity: 0 }], { duration: o.duration, fill: 'both' }));
      g.animate(k([{ transform: `translate(${(ox - w2) * s + w2 - ox}px,${oy * s - oy}px) scale(${s})`, clipPath: `inset(${alta}px 0 0 0 round 0)` }, { clipPath: 'inset(0 round 0)', offset: alta ? 0.45 : 0.8 }, { clipPath: 'inset(0 round 0)', offset: 0.8 }, { transform: `translate(${mx + px - cx - ox}px,${my + py - cy - oy}px) scale(${z})`, clipPath: `inset(${Math.max(0, oy + alta - py / z)}px ${Math.max(0, w0 - ox - (92 - px) / z)}px ${Math.max(0, h0 - oy - alta - (76 - py) / z)}px ${Math.max(0, ox - px / z)}px round ${22 / z}px)` }]), o).onfinish = () => { g.remove(); some.forEach((q) => q.cancel()); };
    }
    a.onfinish = () => { if (rumo > 0) a.cancel(); fim(); };
  }
  saiFoco() { this.toque(8); this._indo = !this.quieto(); this.sai(); this.setState({ fora: true, folha: null, secao: { aba: 1, v: this._vS = (this._vS || 0) + 1 } }); }
  voltaFoco() { const el = document.querySelector('[data-secao="' + this._id + '"]'), fim = () => this.setState({ fora: false, hoje: false, secao: null }), vai = () => this.viaja(el, -1, fim); this.toque(8); if (this.quieto()) fim(); else if (this.est().hoje) { this.setState({ hoje: false }); requestAnimationFrame(() => requestAnimationFrame(vai)); } else vai(); }   /* the strip opens into the workout, and not into Hoje */
  quieto() { return !!this.props.parado || !!globalThis.matchMedia?.('(prefers-reduced-motion:reduce)').matches; }
  /* what the strip says: the time if it is running, and the next thing to do */
  faixaFora(s, L, e, p, k, o) {
    const { numero, desc, antes, conf, fecho, fim, vale, tx, kg, nua, falta } = o, serie = 'Série ' + (k + 1), faz = (nua ? '' : kg(p.kg) + ' × ') + tx(p.reps).replace(nua ? /^$/ : / reps?$/, ''), j = fecho ? this.seguinte(L, s, e.id) : -1;
    const [a, b] = desc ? [numero, serie + ': ' + faz] : antes && !falta && s.resto != null ? [this.rel(s.resto), 'Aquecimento'] : vale ? [numero, this.curto(e)] : conf ? ['Quantas sobraram?', 'Série ' + (s.conf + 1) + ' de ' + e.n] : fecho ? [j < 0 ? 'Último exercício feito' : this.curto(L[j]), j < 0 ? 'Falta finalizar o treino' : 'Próximo exercício'] : fim ? ['Sessão concluída', 'Falta finalizar'] : antes && k && s.acabou ? ['Hora da série ' + (k + 1), faz] : antes && !falta ? [serie + ' de ' + e.n, faz] : ['Treino em andamento', this.curto(e)];
    return { ...(j >= 0 ? { e: L[j], kg: this.estado(L[j], s.feitos[L[j].id] || []).kg } : {}), grande: desc || vale || antes && s.resto != null && !falta, a, b, conta: s.resto != null && (desc || antes), anda: (Math.max(0, 1 - (s.resto || 0) / Math.max(1, s.total)) * 100).toFixed(2) + '%' };
  }
  quieto() { return !!this.props.parado || !!globalThis.matchMedia?.('(prefers-reduced-motion:reduce)').matches; }
  /* what the strip says: the time if it is running, and the next thing to do */
  faixaFora(s, L, e, p, k, o) {
    const { numero, desc, antes, conf, fecho, fim, vale, tx, kg, nua, falta } = o, serie = 'Série ' + (k + 1), faz = (nua ? '' : kg(p.kg) + ' × ') + tx(p.reps).replace(nua ? /^$/ : / reps?$/, ''), j = fecho ? this.seguinte(L, s, e.id) : -1;
    const [a, b] = desc ? [numero, serie + ': ' + faz] : antes && !falta && s.resto != null ? [this.rel(s.resto), 'Aquecimento'] : vale ? [numero, this.curto(e)] : conf ? ['Quantas sobraram?', 'Série ' + (s.conf + 1) + ' de ' + e.n] : fecho ? [j < 0 ? 'Último exercício feito' : this.curto(L[j]), j < 0 ? 'Falta finalizar o treino' : 'Próximo exercício'] : fim ? ['Sessão concluída', 'Falta finalizar'] : antes && k && s.acabou ? ['Hora da série ' + (k + 1), faz] : antes && !falta ? [serie + ' de ' + e.n, faz] : ['Treino em andamento', this.curto(e)];
    return { ...(j >= 0 ? { e: L[j], kg: this.estado(L[j], s.feitos[L[j].id] || []).kg } : {}), grande: desc || vale || antes && s.resto != null && !falta, a, b, conta: s.resto != null && (desc || antes), anda: (Math.max(0, 1 - (s.resto || 0) / Math.max(1, s.total)) * 100).toFixed(2) + '%' };
  }
}
