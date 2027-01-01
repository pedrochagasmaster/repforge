/* The rep total and the heavy set with lighter ones, as methods of the prototype's component. It expects this.estado(), this.limite(),
   this.faixa() and the other methods of the prototype. */
class Progressoes {
  /* A total of reps: what is left is shared among the sets to come, more to the first ones, and never past what you can do. */
  reparte(e, f, i, forca, kg) {
    const N = Math.min(e.n, e.nPlano ?? e.n), [piso, teto] = e.faixaM; let falta = e.meta - f.slice(0, N).reduce((t, x) => t + x.reps, 0), antes = falta, reps = 0, lim = null;
    for (let j = f.length; j <= i; j++) { lim = forca == null ? null : this.limite(forca, e, j, kg); const cabe = lim == null ? teto : Math.max(1, Math.min(teto, lim - (e.folga || 1))); antes = falta; reps = j >= N ? cabe : Math.min(cabe, Math.max(piso, Math.min(teto, Math.ceil(falta / (N - j))))); falta -= reps; }
    return { kg, reps, lim, falta: Math.max(0, antes), extra: i >= N };
  }
  /* The lighter sets: a share of the heavy one, on the closest load there is. */
  parte(e, kg) { const [de, ate] = this.faixa(e); return Math.max(de, Math.min(ate, de + Math.round((kg * e.pesada.parte - de) / e.passo) * e.passo)); }
  prever(e, f, i, kg) {
    const st = this.estado(e, f), igual = e.igual && kg == null && e.ultima, c = kg ?? (igual ? e.ultima.kg : st.kg);
    if (igual) { const r = e.ultima.reps[Math.min(i, e.ultima.reps.length - 1)]; return { kg: c, reps: r, lim: st.forca == null ? null : Math.max(r + 1, this.limite(st.forca, e, i, c)) }; }
    if (e.tipo === 'longo') return { kg: 0, reps: e.alvo, lim: e.alvo };
    if (e.meta) return this.reparte(e, f, i, st.forca, c);
    if (e.pesada) { const q = !i ? c : !f.length ? this.parte(e, c) : kg ?? (f.length > 1 ? f[f.length - 1].kg : this.parte(e, f[0].kg)), [a, b] = i ? e.pesada.leves : e.pesada.reps, l = st.forca == null ? null : this.limite(st.forca, e, i, q); return { kg: q, reps: l == null ? a : Math.max(1, Math.min(b, l - (e.folga || 1))), lim: l, leve: i > 0 }; }
    if (st.forca == null) return { kg: c, reps: e.reps, lim: null };
    if (e.manual) return { kg: c, reps: f.length ? f[f.length - 1].reps : e.reps, lim: null };
    const lim = this.limite(st.forca, e, i, c); return { kg: c, reps: Math.max(1, lim - (e.folga || 1)), lim };
  }
  /* Next time. dif is always progress: more load, more reps, more time, or less help. */
  proxima(e, f) {
    const st = this.estado(e, f), hoje = f[0].kg;
    if (e.tipo === 'longo') { const km = Math.round((f[0].km * 1.05) * 10) / 10; return { kg: 0, km, reps: e.alvo, dif: Math.round((km - f[0].km) * 10) / 10 }; }
    if (this.semCarga(e)) { const h = Math.floor(f[0].reps), q = Math.max(h - 1, Math.min(h + 2, this.limite(st.forca, e, 0, 0) - 1)), r = f.every((x) => x.sobra >= 1) ? Math.max(q, h + 1) : q; return { kg: 0, reps: r, dif: r - h }; }
    if (e.manual) return { kg: f[f.length - 1].kg, reps: f[f.length - 1].reps, dif: 0 };
    if (e.meta || e.pesada) {
      const N = e.nPlano ?? e.n, v = f.slice(0, N), fez = v.reduce((t, x) => t + x.reps, 0), S = v.map((x) => x.sobra).filter((x) => typeof x === 'number').sort((a, b) => a - b), meio = S.length ? S[S.length >> 1] : 0;
      const fechou = e.meta ? v.length >= N && fez >= e.meta : f[0].reps >= e.pesada.reps[1], piso = e.meta ? e.faixaM[0] : e.pesada.reps[0], folgou = e.meta ? meio >= 1 : f[0].sobra >= 1;
      const kg = this.sobe(e, hoje, fechou && folgou ? 1 : st.forca != null && this.limite(st.forca, e, 0, hoje) < piso ? -1 : 0), l = this.limite(st.forca ?? 0, e, 0, kg);
      return { kg, reps: e.meta ? kg === hoje ? e.meta : Math.min(e.meta, N * Math.max(piso, Math.min(e.faixaM[1], l - 1))) : Math.max(piso, Math.min(e.pesada.reps[1], l - 1)), dif: kg - hoje, fez, fechou, folgou, leve: e.pesada ? this.parte(e, kg) : 0 };
    }
    const s = e.ajuda ? -1 : 1; let kg = this.sobe(e, hoje, -s);
    for (let i = -1; i <= (e.ajuda ? 1 : 2); i++) { const c = this.sobe(e, hoje, s * i); if (this.limite(st.forca ?? 0, e, 0, c) - 1 >= e.mira) kg = c; }
    return { kg, reps: this.limite(st.forca ?? 0, e, 0, kg) - 1, dif: s * (kg - hoje) };
  }
  /* what the hands do between two loads: take one off, or trade one for another */
  trocaAnilhas(e, de, para) {
    if (e.barra == null) return ''; const A = this.soma(e, de), B = this.soma(e, para), fica = B.slice(), sai = A.filter((x) => { const i = fica.indexOf(x); if (i < 0) return true; fica.splice(i, 1); return false; }), n = (L) => L.map((x) => this.num(x)).join(' e a de '), onde = e.ponta ? '.' : ' de cada lado.';
    return sai.length > 2 || fica.length > 1 ? ' Monte ' + this.placas(e, para) + '.' : sai.length && fica.length ? ' Troque a de ' + n(sai) + ' pela de ' + n(fica) + onde : sai.length ? ' Tire a de ' + n(sai) + onde : fica.length ? ' Ponha mais uma de ' + n(fica) + onde : '';
  }
}
