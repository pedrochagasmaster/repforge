/* Steel keeps its length. A lever, a crank or a bar that grows or shrinks during a repetition is a drawing, not a machine.
   Every metal rod is measured at nine moments; ropes, straps and cables may stretch between the hand and the pulley, steel may not.
   Returns the largest change in millimetres, with the shortest and the longest length. */
const SOLTO = ['escalada', 'escada'];   /* the rungs and the steps of a climber come round again */

export const rigido = ({ Boneco, Pintor, Corpo3D }) => (r) => {
  if ((r.movel || []).some(([n]) => SOLTO.includes(n))) return [0];
  const mede = (u) => {
    const S = [], guarda = {}, monta = Corpo3D.monta, leve = Object.fromEntries(['malha', 'punhos', 'raio', 'rola', 'esfera', 'torno', 'caixa', 'tubo'].map((k) => [k, () => {}]));
    leve.cilindro = (a, b, raio, m) => S.push([Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), m]); for (const k in leve) { guarda[k] = Pintor[k]; Pintor[k] = leve[k]; }
    try { Boneco.desenha({ ...r, musculos: [], raio: 0 }, u, { kg: 22, placas: [20] }); } finally { Object.assign(Pintor, guarda); Corpo3D.monta = monta; } return S;
  };
  const T = Array.from({ length: 9 }, (_, k) => mede(k / 8 * (r.ciclo ? 0.9999 : 1))); if (T.some((t) => t.length !== T[0].length)) return [0];   /* leap.mjs names a piece that comes or goes */
  let pior = [0]; T[0].forEach(([, m], j) => { if (m !== 4 && m !== 5) return; const L = T.map((t) => t[j][0]), a = Math.min(...L), b = Math.max(...L); if (b - a > pior[0]) pior = [b - a, a, b]; }); return pior;
};
