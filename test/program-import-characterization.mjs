import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { STRICT, LOOSE } from "./fixtures/import-matching.mjs";
import { seedProgram, seedProgramMeta } from "./fixtures/seed-program.mjs";

const require = createRequire(import.meta.url);
const fixture = file => JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
const { EXERCISE_LIBRARY, LEGACY_LIBRARY_IDS } = require("../exercises.js");
const MuscleDomain = require("../program-entry.js");
const grammar = require("../unsupported-workout-grammar.js");
const notImportedKeys = [...grammar.CATEGORIES, "other_notes"];
const foldSearch = value => String(value ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const cloneSnapshot = value => value == null ? value : JSON.parse(JSON.stringify(value));

const bench = { day: "Push", order: 1, name: "Barbell bench press", sets: 4, min: 6, max: 8 };
const carried = {
  id: "custom:shared", name: "My gym row", equipment: ["machine"], primary: "Mid/upper back", secondary: "Biceps",
  created: "2026-01-01T00:00:00.000Z",
  metricIds: ["2555c6f170d8805cafa6d16d3fdddbaa", "2555c6f170d88072bbf6d9ad3f16ea86"],
  metricDefinitions: [
    { id: "2555c6f170d8805cafa6d16d3fdddbaa", sourceName: "Weight", semantic: "loadKg", unit: "kg" },
    { id: "2555c6f170d88072bbf6d9ad3f16ea86", sourceName: "Reps", semantic: "reps", unit: "reps" },
  ],
};
const reviewSource = {
  version: 3, meta: { name: "Imported split" },
  exercises: [
    { id: "slot-heavy", day: "Day 1", order: 1, name: "Barbell back squat", sets: 3, min: 5, max: 8 },
    { id: "slot-volume", day: "Day 1", order: 2, name: "Puxada frontal na máquina pegada neutra", sets: 3, min: 8, max: 12 },
    { day: "Day 1", order: 3, name: "Lat pulldown machine thing", sets: 3, min: 8, max: 12 },
    { day: "Day 2", order: 1, name: "Zerbulator 9000", sets: 3, min: 8, max: 12 },
    { day: "Day 2", order: 2, name: "My gym row", sets: 3, min: 8, max: 12, libraryId: carried.id },
  ],
  customExercises: [carried],
};
const englishText = "UPPER / LOWER, 2 days per week\n\nDAY 1: Chest · Back\n1. Barbell bench press: 4× 4 to 8\n2. Bent-over barbell row: 3× 6 to 10\n\nDAY 2: Legs\n1. 45° leg press: 3× 8 to 12\n";
const portugueseText = [
  "TREINO CECELA, 2 dias/semana", "",
  "DIA 1: Quadríceps · Glúteos · Posteriores",
  "1. Agachamento hack: 3× 4 a 8", "2. Leg press 45: 3× 6 a 10", "3. Cadeira flexora: 2× 6 a 10",
  "", "DIA 2", "1. RDL: 3× 4 a 8", "2. Cadeira adutora: 2× 12",
].join("\n");
const { programDefinition } = seedProgramMeta();
const canonical = { kind: "taurifer-program", version: 4, name: "Seed split", definition: programDefinition };
const document = (exercises, extra = {}) => JSON.stringify({ version: 3, exercises, ...extra });
const complete = document([bench, { ...bench, order: 2, name: "Barbell row" }], {
  meta: { name: "Sentinel program" }, missing: [], notImported: ["rest_times", "tempo", "tempo", "other_notes", "unknown"],
});
const gaps = {
  version: 3,
  meta: { name: "Push Pull" },
  exercises: [
    bench,
    { day: "Push", order: 2, name: "Cable flyes", sets: 3 },
    { day: "Pull", order: 1, name: "Lat pulldown", min: 10, max: 12 },
  ],
  missing: [{ day: "Push", order: 2, field: "reps" }, { day: "Pull", order: 1, field: "sets" }],
  notImported: ["rir_rpe", "supersets"],
};
const collision = {
  exercises: [{ day: "Push", order: 1, name: "Bench press", min: 6, max: 8 },
    { day: "Push", name: "Cable flyes", min: 10, max: 12 }],
};
const gapAnswers = { "1::reps": "12-15", "2::sets": "4" };

export function importCases(api) {
  const cases = [];
  const add = (name, run) => cases.push([name, run]);
  const names = [
    ...STRICT.map(row => row.input), ...LOOSE.map(row => row.input),
    // The coach sample, ranking variants and token traps from import-matcher-pt.
    "Supino reto c/ barra", "Supino inclinado com halteres", "Desenvolvimento militar", "Elevação lateral",
    "Tríceps corda", "Mergulho no banco", "Barra fixa", "Remada curvada", "Puxada alta pegada aberta",
    "Remada unilateral com halter", "Rosca direta barra W", "Rosca martelo", "Agachamento livre",
    "Leg press 45°", "Stiff com barra", "Panturrilha em pé", "Levantamento terra", "Afundo búlgaro",
    "Supino fechado", "Face pull", "Abdominal prancha", "Farmer walk", "Elevação lateral halteres",
    "Rosca martelo alternada", "Remada unilateral serrote", "Puxada alta aberta", "Puxada alta na polia",
    "Rosca direta barra reta", "Tríceps testa barra W", "Lat pulldown machine thing", "Zerbulator 9000",
    "Barbell bench press", "   ", "com barra",
  ];
  for (const name of names) add(`match ${JSON.stringify(name)}`, () => api.classifyImportRow({ name }, api.pickableExercises()));
  add("known ID wins over name", () => api.classifyImportRow({ ...bench, name: "Zerbulator 9000", libraryId: STRICT[0].id }, []));
  add("unknown ID falls back to name", () => api.classifyImportRow({ ...bench, libraryId: "unknown" }, api.pickableExercises()));

  const sources = {
    "v3 review": JSON.stringify(reviewSource),
    "v2": JSON.stringify({ version: 2, meta: { name: "Old export" }, exercises: [bench] }),
    "bare array": JSON.stringify([bench]),
    "legacy backup program": JSON.stringify({ programMeta: { name: "Old backup" }, program: seedProgram() }),
    "canonical v4": JSON.stringify(canonical),
    "unknown canonical version": JSON.stringify({ ...canonical, version: 5 }),
    "bad canonical definition": JSON.stringify({ ...canonical, definition: {} }),
    "legacy reps and order": document([{ day: "A", name: "Bench press", sets: 3, repLow: 6, repHigh: 10 }]),
    "invalid canonical bounds": document([{ ...bench, min: "bad", repLow: 6 }]),
    "invalid raw row": document([{ ...bench, name: "" }]),
    "retired progression": document([{ ...bench, progression: { schemaVersion: 1,
      strategy: { id: "future_strategy", version: 99, params: { authored: true } }, modifiers: [] } }]),
    "invalid custom attribution": document([bench], { customExercises: [{ ...carried, primary: "not a muscle" }] }),
    "english text export": englishText,
    "older text export": "LEGACY (1 day per week)\n\nDAY 1 — Chest\n1. Barbell bench press — 4× 4-8\n",
    "legacy range marker": "LEGACY\nDAY 1\n1. Bench press [range@1] — 4× 4-8",
    "old text appendix": `LEGACY\nDAY 1\n1. Bench press — 4× 4-8\nTAURIFER-DATA\n${JSON.stringify({
      version: 1, exercises: [{ day: "Day 1", order: 1, id: "slot-1", movementId: "movement-1" }],
      relations: [], modifiers: [], incompatibilities: [],
    })}`,
    "prose": "Do some squats and then maybe a few curls, whatever feels good",
    "empty": "",
    "malformed JSON": '{"version":3,"exercises":[',
    "over byte limit": "é".repeat(524289),
    "over depth limit": document([bench], { extra: Array.from({ length: 40 }).reduce(value => [value], 0) }),
  };
  for (const [name, source] of Object.entries(sources)) add(`file ${name}`, () => api.parseProgramSource(source, name));
  add("file Portuguese text export", () => api.parseProgramSource(portugueseText, "program.txt", "pt-BR"));
  for (const name of ["v3 review", "canonical v4", "english text export"]) {
    add(`draft ${name}`, () => api.buildImportDraft(api.parseProgramSource(sources[name]), name));
  }

  const replies = {
    complete,
    "fenced with prose": `Sure! Here is your program:\n\n\`\`\`json\n${complete}\n\`\`\`\nWould you like changes?`,
    "bare with prose": `Here is your program:\n${complete}\nEnd.`,
    "unclosed fence": "\`\`\`json\n" + complete,
    "later valid candidate": '{"exercises":[oops\n\`\`\`json\n' + complete + "\n\`\`\`",
    "plain text export": englishText,
    "gap sidecar": JSON.stringify(gaps),
    "order collision": JSON.stringify(collision),
    "missing sidecar only": document([bench], { missing: [{ day: bench.day, order: bench.order, field: "sets" }] }),
    "unknown sidecar": document([bench], { notImported: ["unknown"] }),
    "malformed sidecar": document([bench], { notImported: [null, 4, { category: "tempo" }] }),
    "all categories": document([bench], { notImported: notImportedKeys }),
    "invalid row": document([{ ...bench, name: "" }]),
    "Markdown-escaped bracket": complete.replace('"exercises":[', '"exercises": \\['),
    "escaped bare array": "\\" + JSON.stringify([bench]),
    "truncated object": complete.slice(0, -9),
    "truncated array": "[" + JSON.stringify(bench) + ',{"day":"Push","order":2',
    "truncated fence": "\`\`\`json\n" + complete.slice(0, -9) + "\n\`\`\`",
    "mismatched closer": complete.slice(0, -1) + "]",
    "escaped exercise name": document([{ ...bench, name: 'Curl \\ [EZ] "wide" é' }]),
    "no JSON": "I could not find a program in that message.",
    "empty": " ",
    "oversized": sources["over byte limit"],
    "deep": sources["over depth limit"],
  };
  for (const [name, reply] of Object.entries(replies)) add(`reply ${name}`, () => api.parseFreeformProgramReply(reply));
  for (const [name, envelope] of Object.entries({ gaps, collision, invalid: { exercises: [{ ...bench, sets: "3" }] } })) {
    add(`gap envelope ${name}`, () => api.readFreeformGapEnvelope(envelope));
  }
  add("assemble gaps", () => api.assembleFreeformProgramDocument(api.readFreeformGapEnvelope(gaps), gapAnswers));
  add("assemble invalid answers", () => api.assembleFreeformProgramDocument(api.readFreeformGapEnvelope(gaps), { ...gapAnswers, "1::reps": "15-12" }));
  add("assemble order collision and fallback name", () => api.assembleFreeformProgramDocument(api.readFreeformGapEnvelope(collision), { "0::sets": "5", "1::sets": "2" }));
  return cases;
}

// Hash the JSON bytes, including the full match entries, score and tie-break
// fields. A case label identifies the first changed result without duplicating
// the catalog in the golden file.
export function importResultDigest(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function registerProgramImportCharacterization() {
  test("program import preserves the pre-extraction outputs", async t => {
    const importer = require("../program-import.js");
    const golden = fixture("./fixtures/program-import-characterization.json");
    const { normalizedCarried, canonicalRows } = golden.collaborators;
    const catalogById = new Map(EXERCISE_LIBRARY.map(entry => [entry.id, entry]));
    const pickableExercises = () => EXERCISE_LIBRARY.slice();
    const libraryEntry = id => catalogById.get(LEGACY_LIBRARY_IDS[id] || id) || null;
    const matchDeps = { foldSearch, libraryEntry };
    const normalizeCustomExercises = customs => {
      assert.deepEqual(customs, customs.length ? [carried] : []);
      return customs.length ? cloneSnapshot(normalizedCarried) : [];
    };
    const parseDeps = {
      MuscleDomain, normalizeCustomExercises, grammar, notImportedKeys,
      canonicalProgramDefinition(definition, customs) {
        assert.deepEqual(customs, []);
        if (Object.keys(definition).length === 0) return null;
        assert.deepEqual(definition, programDefinition);
        return cloneSnapshot(programDefinition);
      },
      flatProgramFromDefinition(definition, customs, cycle) {
        assert.deepEqual([definition, customs, cycle], [programDefinition, [], 1]);
        return cloneSnapshot(canonicalRows);
      },
    };
    const cases = importCases({
      pickableExercises,
      classifyImportRow: (row, candidates) => importer.classifyImportRow(row, candidates, matchDeps),
      parseProgramSource: (source, name, locale = "en-US") => importer.parseProgramSource(source, name, { ...parseDeps, locale }),
      buildImportDraft: (source, name) => importer.buildImportDraft(source, name, { ...matchDeps, pickableExercises, normalizeCustomExercises, cloneSnapshot }),
      parseFreeformProgramReply: reply => importer.parseFreeformProgramReply(reply, { ...parseDeps, locale: "en-US" }),
      readFreeformGapEnvelope: envelope => importer.readFreeformGapEnvelope(envelope, parseDeps),
      assembleFreeformProgramDocument: (envelope, answers) => importer.assembleFreeformProgramDocument(envelope, answers, "entry.freeform.source_name"),
    });
    assert.deepEqual(cases.map(([name]) => name), Object.keys(golden.outputs));
    for (const [name, run] of cases) {
      await t.test(name, () => assert.equal(importResultDigest(run()), golden.outputs[name]));
    }
  });

  test("program import treats declared missing fields as gaps despite placeholders and guards malformed text-export appendices", () => {
    const importer = require("../program-import.js");
    const deps = { MuscleDomain, grammar, notImportedKeys, locale: "en-US" };

    for (const malformedExercises of [{}, "bad", 123, true, [null, "bad", { day: "Day 1", order: 1, id: "slot-1" }]]) {
      const text = `LEGACY\nDAY 1\n1. Bench press — 4× 4-8\nTAURIFER-DATA\n${JSON.stringify({ version: 1, exercises: malformedExercises })}`;
      const parsed = importer.parseProgramSource(text, "program.txt", deps);
      assert.equal(parsed?.format, "text");
      assert.equal(parsed?.exercises?.length, 1);
      assert.deepEqual(
        { day: parsed.exercises[0].day, order: parsed.exercises[0].order, name: parsed.exercises[0].name, sets: parsed.exercises[0].sets, min: parsed.exercises[0].min, max: parsed.exercises[0].max },
        { day: "Day 1", order: 1, name: "Bench press", sets: 4, min: 4, max: 8 },
      );
      if (Array.isArray(malformedExercises)) assert.equal(parsed.exercises[0].id, "slot-1");
    }
    for (const badAppendix of ["123", "[]", "{bad json"]) {
      const text = `LEGACY\nDAY 1\n1. Bench press — 4× 4-8\nTAURIFER-DATA\n${badAppendix}`;
      const parsed = importer.parseProgramSource(text, "program.txt", deps);
      assert.equal(parsed?.exercises?.length, 1);
    }

    const setsPlaceholderReply = JSON.stringify({
      version: 3,
      meta: { name: "Split" },
      exercises: [{ day: "Push", order: 1, name: "Barbell bench press", sets: 3, min: 8, max: 12 }],
      missing: [{ day: "Push", order: 1, field: "sets" }],
    });
    assert.equal(importer.parseProgramSource(setsPlaceholderReply, "reply.json", deps), null,
      "parseProgramSource must not accept placeholder numbers for fields declared in missing");
    const gapSets = importer.parseFreeformProgramReply(setsPlaceholderReply, deps);
    assert.equal(gapSets?.status, "gaps");
    assert.deepEqual(gapSets.gaps.map(g => g.key), ["0::sets"]);
    assert.equal(gapSets.exercises[0].sets, undefined);
    assert.equal(importer.assembleFreeformProgramDocument(gapSets, {}, "Fallback"), null);
    const assembledSets = JSON.parse(importer.assembleFreeformProgramDocument(gapSets, { "0::sets": "5" }, "Fallback"));
    assert.equal(assembledSets.exercises[0].sets, 5);
    assert.equal(assembledSets.exercises[0].min, 8);
    assert.equal(assembledSets.exercises[0].max, 12);

    const repsPlaceholderReply = JSON.stringify({
      version: 3,
      meta: { name: "Split" },
      exercises: [
        { day: "Push", order: 1, name: "Barbell bench press", sets: 4, min: 8, max: 12 },
        { day: "Pull", order: 1, name: "Lat pulldown", min: 10, max: 12 },
      ],
      missing: [
        { day: "Push", order: 1, field: "reps" },
        { day: "Pull", order: 1, field: "sets" },
      ],
    });
    const gapReps = importer.parseFreeformProgramReply(repsPlaceholderReply, deps);
    assert.equal(gapReps?.status, "gaps");
    assert.deepEqual(gapReps.gaps.map(g => g.key), ["0::reps", "1::sets"]);
    assert.equal(gapReps.exercises[0].min, undefined);
    assert.equal(gapReps.exercises[0].max, undefined);
    const assembledReps = JSON.parse(importer.assembleFreeformProgramDocument(gapReps, { "0::reps": "15-20", "1::sets": "4" }, "Fallback"));
    assert.deepEqual(assembledReps.exercises.map(({ sets, min, max }) => ({ sets, min, max })), [
      { sets: 4, min: 15, max: 20 },
      { sets: 4, min: 10, max: 12 },
    ]);

    // Even a pre-built gapResult carrying placeholder numbers in exercises must still apply gapAnswers when gaps lists the field.
    const syntheticGap = {
      envelope: { meta: { name: "Synthetic" } },
      exercises: [{ day: "Push", order: 1, name: "Bench", sets: 3, min: 8, max: 12 }],
      gaps: [{ key: "0::sets", rowIndex: 0, day: "Push", order: 1, name: "Bench", field: "sets" }],
    };
    assert.equal(importer.assembleFreeformProgramDocument(syntheticGap, {}, "Fallback"), null);
    assert.equal(JSON.parse(importer.assembleFreeformProgramDocument(syntheticGap, { "0::sets": "6" }, "Fallback")).exercises[0].sets, 6);
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  registerProgramImportCharacterization();
}
