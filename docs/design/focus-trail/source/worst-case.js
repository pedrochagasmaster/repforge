/* The worst data a real person can bring: ?treino=pior. It has the shape of the sample data and comes in by the same door, so what breaks is the screen and
   not the test. Names go up to what the app takes (80 characters for a program or an exercise, 40 for a day), and so do sets, reps and loads. */
const Pior = {
  programa: 'Hipertrofia de corpo inteiro com ênfase em posterior de coxa, fase 2 de 3, 2026',
  dias: ['Membros inferiores e core, ênfase glúteo', 'A', 'Kurzhantelschrägbankdrücken + Klimmzüge', 'Пресс 🦾 <b>extra</b> & cia'],
  nomes: {
    agacha: 'Agachamento búlgaro no Smith, pausa de 3 segundos embaixo e pé de trás elevado', flexora: 'Leg', rosca: 'Kurzhantelschrägbankdrücken', desenv: 'Rosca 🦾 <b>21</b> & cia',
    supino: '卧推', inclinado: 'تمرين ضغط الصدر المائل', flexao: 'F', abdominal: 'Abdominal remador com rotação de tronco, isometria e respiração diafragmática',
    terra: 'Levantamento terra romeno unilateral com kettlebell, mão contrária, em déficit', remada: 'remada', puxada: 'Lat Pulldown Hammer Strength Iso-Lateral', martelo: 'Rosca martelo   alternada', afundoTras: 'Afundo Đặng Thị Ngọc Hân', cinto: 'Barra', extensora: 'Cadeira extensora unilateral com isometria no topo e drop set na última série', prancha: 'P'
  },
  nota: 'Encosto no furo 3, banco no 5, pés paralelos.\nVídeo: https://example.com/treinos/2026/posterior-de-coxa/fase-2?semana=4&exercicio=agachamento-bulgaro\nSe o joelho reclamar, troque por cadeira extensora com amplitude curta e avise na próxima sessão para a gente rever a carga.',
  exercicios(E) {
    [this.nota, this.programa, ...this.dias, ...Object.values(this.nomes)].forEach((x) => Idioma.meu.add(x)); Object.entries(this.nomes).forEach(([k, nome]) => { if (E[k]) E[k].proprio = nome; });
    Object.assign(E.agacha, { kg: 342.5, forca: 342.5 * (1 + 8 / 30), n: 8, hist: [332.5, 335, 337.5, 340], ultima: { kg: 340, reps: [8, 7, 6, 6, 5, 5, 4, 4] }, nota: this.nota }); Object.assign(E.flexora, { kg: 997.5, forca: 997.5 * (1 + 31 / 30), mira: 20, n: 8, hist: [990, 992.5, 992.5, 995], ultima: { kg: 995, reps: [30, 29, 28, 28, 27, 26, 25, 25] } });
  },
  diasDe(tudo) { DIAS.forEach((D, i) => { D.sempre ??= D.nome; D.nome = tudo ? this.dias[i] : D.sempre; }); }
};
