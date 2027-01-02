#!/usr/bin/env node
/**
 * EN/PT dictionary, DOM, and JavaScript key parity (Plan 041 Step 9).
 * Run: node test/i18n.mjs [--static]
 */
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { createRequire } from "module";
import { loadRootScripts } from "./lib/load-root.mjs";
import { MODULE_LAYERS, createModel, readRepository, scanSource } from "../tools/check-architecture.mjs";
import { STATE_KEY as KEY, DRAFT_KEY as DRAFT } from "./lib/storage-names.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";
const require = createRequire(import.meta.url);

const results = { passed: 0, failed: 0 };

function assert(cond, name, detail) {
  if (cond) {
    results.passed++;
    console.log(`  ✓ ${name}`);
  } else {
    results.failed++;
    console.log(`  ✗ ${name}`);
    if (detail != null) console.log(`    ${detail}`);
  }
}

function range(from, to) {
  const out = [];
  for (let i = from; i <= to; i++) out.push(i);
  return out;
}

function placeholders(s) {
  return [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

function findDuplicateKeys(src, filename) {
  const dups = [];
  function parseValue(i, stack) {
    while (i < src.length && /\s/.test(src[i])) i++;
    const c = src[i];
    if (c === "{") return parseObject(i, stack);
    if (c === "[") return parseArray(i, stack);
    if (c === '"') return skipString(i);
    if (c === "t" && src.slice(i, i + 4) === "true") return i + 4;
    if (c === "f" && src.slice(i, i + 5) === "false") return i + 5;
    if (c === "n" && src.slice(i, i + 4) === "null") return i + 4;
    if (c === "-" || (c >= "0" && c <= "9")) {
      i++;
      while (i < src.length && /[0-9.eE+-]/.test(src[i])) i++;
      return i;
    }
    throw new Error(`${filename}: unexpected token at ${i}: ${src.slice(i, i + 20)}`);
  }
  function skipString(i) {
    i++;
    while (i < src.length) {
      if (src[i] === "\\") {
        i += 2;
        continue;
      }
      if (src[i] === '"') return i + 1;
      i++;
    }
    throw new Error(`${filename}: unterminated string`);
  }
  function parseObject(i, stack) {
    const seen = new Set();
    i++;
    while (i < src.length) {
      while (i < src.length && /\s/.test(src[i])) i++;
      if (src[i] === "}") return i + 1;
      if (src[i] !== '"') throw new Error(`${filename}: expected key at ${i}`);
      const start = i + 1;
      i = skipString(i);
      const key = JSON.parse(src.slice(start - 1, i));
      const path = [...stack, key].join(".");
      if (seen.has(key)) dups.push(`${filename}: duplicate key ${path}`);
      seen.add(key);
      while (i < src.length && /\s/.test(src[i])) i++;
      if (src[i] !== ":") throw new Error(`${filename}: expected ':' after ${path}`);
      i = parseValue(i + 1, [...stack, key]);
      while (i < src.length && /\s/.test(src[i])) i++;
      if (src[i] === ",") {
        i++;
        continue;
      }
      if (src[i] === "}") return i + 1;
    }
    throw new Error(`${filename}: unterminated object`);
  }
  function parseArray(i, stack) {
    i++;
    let idx = 0;
    while (i < src.length) {
      while (i < src.length && /\s/.test(src[i])) i++;
      if (src[i] === "]") return i + 1;
      i = parseValue(i, [...stack, String(idx++)]);
      while (i < src.length && /\s/.test(src[i])) i++;
      if (src[i] === ",") {
        i++;
        continue;
      }
      if (src[i] === "]") return i + 1;
    }
    throw new Error(`${filename}: unterminated array`);
  }
  parseValue(0, []);
  return dups;
}

function loadRuntimeDicts() {
  const sandbox = loadRootScripts(["i18n.js"], { globals: {
    document: {
      documentElement: {},
      querySelectorAll() {
        return [];
      },
      querySelector() {
        return null;
      },
    },
    module: { exports: {} },
    exports: {},
    console,
  } });
  const api = sandbox.RepForgeI18n || sandbox.module.exports;
  if (!api?.STRINGS) throw new Error("could not extract runtime dictionaries from i18n.js");
  return { en: { ...api.STRINGS.en }, pt: { ...api.STRINGS.pt }, api };
}

function htmlI18nKeys(html) {
  // The -html and -text flags change where data-i18n writes its value.
  const attrs = /(?:^|\s)data-i18n(?:-aria|-placeholder|-title|-alt)?\s*=\s*(["'])([^"'$`]+)\1/g;
  return new Set([...html.matchAll(attrs)].map(match => match[2]));
}

function extractJsKeys(source, scan = scanSource(source)) {
  const literals = new Set();
  const direct = /\b(?:t|tOr|rt|evidenceSay)\(\s*(?:adapter\s*,\s*)?$/;
  for (const { kind, index, value } of scan.strings) {
    if (kind === "string" && direct.test(scan.code.slice(Math.max(0, index - 50), index)) &&
        /^\s*[,)]/.test(source.slice(index + value.length + 2, index + value.length + 20))) {
      literals.add(value);
    }
  }
  const conditional = /\bt\(\s*[^)"'`]{0,80}?(["'])([a-zA-Z][\w.]+)\1\s*:\s*(["'])([a-zA-Z][\w.]+)\3/g;
  for (const match of source.matchAll(conditional)) {
    if (!scan.code.startsWith("t(", match.index)) continue;
    literals.add(match[2]);
    literals.add(match[4]);
  }
  const plurals = new Set();
  for (const match of source.matchAll(/\btp\(\s*[^,]+,\s*(["'])([^"']+)\1/g)) {
    if (scan.code.startsWith("tp(", match.index)) plurals.add(match[2]);
  }
  return { literals, plurals };
}

const Entry = require("../program-entry.js");
const Compiler = require("../program-compiler.js");
const ProgramReview = require("../program-review.js");
const { GUIDE_DEFINITIONS } = require("../guide-registry.js");
const { DIFFERENCES: GIF_DIFFERENCES } = await import("../tools/vendor-exercise-gifs.mjs");

const keys = (prefix, suffixes) => (typeof suffixes === "string" ? suffixes.split(" ") : suffixes)
  .map(suffix => prefix + suffix);
const variants = (prefix, values, endings) => values.flatMap(value => keys(prefix + value, endings));
const GLOSSARY_TERMS = ["RIR", "rep range", "double progression", "deload", "e1RM", "hard set",
  "Easy effort", "Hard effort", "Max effort", "Effort"];
const SPLIT_DAY_KEYS = [...new Set(Object.values(Compiler.SPLITS)
  .flatMap(split => Object.values(split.variants))
  .flatMap(variant => variant.days)
  .map(({ name }) => `program.split_day.${(name === "Full" ? "Full Body" : name).toLowerCase().replace(/\s+/g, "_")}`))];

// Each row names the files, their key-building expressions and the resulting keys.
// Keep the expressions tied to their readers so a retired builder frees its strings.
const DYNAMIC_FAMILIES = [
  ["profile-ui.js", ["profile.stage_name.${stage}"],
    keys("profile.stage_name.", "first learning solid checked calibrated bias_understood long_record established")],
  ["profile-ui.js", ["finding.need.${next.id}${suffix}"],
    keys("finding.need.", "weights_found weights_found_one first_target first_check effort_read effort_read_one effort_read_agreement first_solid first_solid_one first_solid_sessions first_solid_agreement first_trend month_one month_one_one")],
  ["app.js", ["review.proposal.applied.${record.kind}"],
    keys("review.proposal.applied.", "swap_exercise drop_exercise reduce_sets")],
  ["app.js", ["review.proposal.evaluation.${record.evaluation.outcome}"],
    keys("review.proposal.evaluation.", "pattern_stopped pattern_continued insufficient")],
  ["app.js", ["review.proposal.${proposal.kind}"],
    keys("review.proposal.", "swap_exercise drop_exercise reduce_sets")],
  ["app.js", ["review.why.${cause}"],
    keys("review.why.", "time equipment pain preference other recovery schedule")],
  ["app.js", ["review.pattern.${pattern.pattern}"],
    keys("review.pattern.", "recurring_skip recurring_pain recurring_fatigue stall_hard")],
  ["app.js", ["review.proposal.${action}"],
    keys("review.proposal.", "accept change later decline")],
  ["app.js", ["review.limitation.${reason}"],
    keys("review.limitation.", "no-sessions missing-effort incomparable-data sparse-data")],
  ["app.js", ["review.next_block.change.volume.${change.reason}"],
    keys("review.next_block.change.volume.", "improved_under_target_muscle improved_with_headroom declined_with_fatigue")],
  ["app.js", ["review.next_block.change.effort.${change.reason}"],
    keys("review.next_block.change.effort.", "stalled_near_failure declined_near_failure")],
  ["app.js", ["review.next_block.assess.loads.${a.startingLoads.status}"],
    keys("review.next_block.assess.loads.", "history_carried partial_history preserved")],
  ["app.js", ["review.next_block.assess.effort.${a.effortTargets.status}"],
    keys("review.next_block.assess.effort.", "adjusted kept unsupported")],
  ["app.js", ["review.next_block.assess.volume.${a.volume.status}"],
    keys("review.next_block.assess.volume.", "increased trimmed adjusted limited_by_adherence limited_by_time kept unsupported")],
  ["app.js", ["review.next_block.assess.muscles.${a.muscleDistribution.status}"],
    keys("review.next_block.assess.muscles.", "rebalanced adherence_gap under_target balanced unsupported")],
  ["app.js", ["review.next_block.flagged.${kind}"],
    keys("review.next_block.flagged.", "stalled declined both")],
  ["app.js", ["focus.evidence.${cue.ramp.record.basis}"],
    keys("focus.evidence.", "prior floor ratio")],
  ["landing-ui.js", ["landing.check.${kind}"],
    keys("landing.check.", "more fewer equal")],
  [["profile-ui.js", "why-sheet.js"], ["why.standing.${reason}", "why.standing.${standing.reasons[0]||\"evidence\"}"],
    keys("why.standing.", "no_history live_only few_sets few_sessions disagreement inconsistent_checks break evidence")],
  ["app.js", ["review.week.sessions_only.${facts.completedSessions===1?\"one\":\"other\"}"],
    keys("review.week.sessions_only.", "one other")],
  ["progress-ui.js", ["review.week.${event.kind}${event.swapped?\"_swapped\":\"\"}"],
    keys("review.week.", "pain pain_swapped discomfort discomfort_swapped")],
  ["progress-ui.js", ["focus.skip_reason.${event.reason}"],
    keys("focus.skip_reason.", "time recovery pain equipment schedule trim other")],
  ["app.js", ["focus.skip_reason.${reason}"],
    keys("focus.skip_reason.", "time recovery pain equipment schedule trim other")],
  ["app.js", ["review.week.card_facts.${key}"],
    keys("review.week.card_facts.", "improved stalled pain")],
  ["landing-ui.js", ["\"landing.features.chat.\"+"],
    keys("landing.features.chat.", "reply forward copy")],
  ["landing-ui.js", ["\"landing.features.home.\"+", "landing.features.home.${k}"],
    keys("landing.features.home.", "calendar clock notes maps reminders files stocks home fitness settings")],
  ["app.js", ["\"media.shown.\"+"],
    GIF_DIFFERENCES.map(code => `media.shown.${code}`)],
  ["landing-ui.js", ["\"program.day.\"+", "program.day.${d}"],
    keys("program.day.", "strength_4_d1 strength_4_d2 strength_4_d3 strength_4_d4")],
  ["progress-ui.js", ["exercise.chart.per_side.${key}"],
    keys("exercise.chart.per_side.", "both load reps")],
  [["device-guides-ui.js", "settings-ui.js"], ["guide.${guide.id}.body", "guide.${guide.id}.title", "guide.${id}.body", "guide.${id}.title"],
    GUIDE_DEFINITIONS.flatMap(({ id }) => [`guide.${id}.title`, `guide.${id}.body`])],
  ["entry-ui.js", ["entry.environment.${kind}"],
    ["entry.environment.other"]],
  ["app.js", ["entry.abilities.choice.${choice}"],
    keys("entry.abilities.choice.", "yes no unsure")],
  ["app.js", ["entry.abilities.question.${key}"],
    keys("entry.abilities.question.", "pullups10 pullups5 pushups15 inclineBarbell10 overheadPress10 bodyweightDips10 benchPress10")],
  ["app.js", ["entry.result.why_environment.${environmentKind}"],
    keys("entry.result.why_environment.", "everything warehouse_gym commercial_gym basic_gym limited_home full_home other")],
  ["program-review.js", ["entry.review.job.${key}"],
    ProgramReview.JOB_KEYS.map(key => `entry.review.job.${key}`)],
  ["app.js", ["entry.equip.${token}"],
    keys("entry.equip.", "barbell dumbbell machine cable smith bodyweight band")],
  [["app.js", "settings-ui.js"], ["entry.sex.${clean.sex}", "entry.sex.${value}"],
    keys("entry.sex.", "female male undisclosed")],
  [["app.js", "settings-ui.js"], ["entry.cardio.${clean.cardioExperience}", "entry.cardio.${value}", "entry.cardio.${value}.sub"],
    keys("entry.cardio.", "none under_1y under_1y.sub 1_to_4y 1_to_4y.sub over_4y over_4y.sub")],
  ["app.js", ["entry.hub.b.${route}.cap", "entry.hub.b.${route}.title"],
    variants("entry.hub.b.", ["recommend", "build", "import"], [".title", ".cap"])],
  ["app.js", ["entry.lifting.${a.structuredExperience}", "entry.lifting.${value}", "entry.lifting.${value}.sub", "entry.lifting.${v}", "entry.lifting.${v}.sub"],
    keys("entry.lifting.", "first first.sub under_6m under_6m.sub 6_to_24m 6_to_24m.sub over_24m over_24m.sub")],
  ["app.js", ["entry.gym_caption.${value}"],
    keys("entry.gym_caption.", Entry.ENTRY_ENVIRONMENTS)],
  [["app.js", "entry-ui.js"], ["entry.gym.${kind}", "entry.gym.${value}", "entry.gym.${v}", "entry.gym.${v}.sub"],
    variants("entry.gym.", Entry.ENTRY_ENVIRONMENTS, ["", ".sub"])],
  ["app.js", ["entry.goal.${a.desiredResult}", "entry.goal.${explanation.desiredResult}", "entry.goal.${goal}", "entry.goal.${value}", "entry.goal.${value}.sub", "entry.goal.${v}", "entry.goal.${v}.sub"],
    variants("entry.goal.", ["muscle_growth", "strength", "balanced"], ["", ".sub"])],
  ["app.js", ["entry.equipment.group.${group}"],
    keys("entry.equipment.group.", Entry.EQUIPMENT_GROUPS)],
  ["app.js", ["entry.muscle_priorities.${value}"],
    keys("entry.muscle_priorities.", "reduce normal prioritize skip")],
  ["app.js", ["entry.deload.${value}", "entry.deload.${value}.sub"],
    keys("entry.deload.", "start start.sub end end.sub")],
  ["app.js", ["entry.priorities.reason.${item.reason}", "entry.priorities.reason.${reason}"],
    keys("entry.priorities.reason.", Entry.CONSTRAINT_REASONS)],
  [["app.js", "entry-ui.js"], ["entry.muscle.${key}", "entry.muscle.${muscle}", "entry.muscle.${m}"],
    keys("entry.muscle.", "chest back quads hamstrings glutes side_delts rear_delts front_delts biceps triceps calves lats forearms lower_back abductors adductors neck upper_traps abs serratus tibs obliques core")],
  [["app.js", "entry-ui.js"], ["entry.movement.${movement}", "entry.movement.${m}"],
    keys("entry.movement.", Entry.ENTRY_MOVEMENTS)],
  ["app.js", ["entry.chip.what.${chip}"],
    keys("entry.chip.what.", "goal exp days minutes env prio avoid emph prefs shape")],
  ["app.js", ["entry.chip.goal.${a.desiredResult}"],
    keys("entry.chip.goal.", "muscle_growth balanced strength")],
  ["app.js", ["entry.chip.fact.${which}"],
    keys("entry.chip.fact.", "goal background schedule environment priorities emphasis exercises shape")],
  // Split reuses custom_shape.title. The shared gate opens onboarding directly at preview.
  ["app.js", ["entry.${step}.title"],
    keys("entry.", [...new Set([...Object.values(Entry.ROUTE_STEPS).flat(), "activation_conflict"])]
      .filter(step => !["split", "shared_review"].includes(step)).map(step => `${step}.title`))],
  ["app.js", ["glossary.term.${key}", "glossary.term.${termKey}"],
    GLOSSARY_TERMS.map(term => `glossary.term.${term}`)],
  ["app.js", ["glossary.${termKey}"],
    GLOSSARY_TERMS.map(term => `glossary.${term}`)],
  ["app.js", ["block_rec.${k}.line", "block_rec.${k}.why"],
    variants("block_rec.", ["repeat_with_simpler_schedule", "reduce_volume_or_deload", "repeat_or_progress",
      "keep_program_improve_completion", "repeat_with_small_swaps"], [".line", ".why"])],
  ["app.js", ["review.summary.adherence.${adKey}"],
    keys("review.summary.adherence.", "solid mixed low")],
  ["app.js", ["review.recovery.answer.${answer}"],
    ["review.recovery.answer.Yes", "review.recovery.answer.No", "review.recovery.answer.Not sure"]],
  ["progress-ui.js", ["stats.evidence.reason.${series.reason}"],
    keys("stats.evidence.reason.", "untested single-observation missing-effort incompatible-exposure changed-load")],
  ["app.js", ["stats.recommendation.${key}"],
    keys("stats.recommendation.", "progress repeat review")],
  ["why-sheet.js", ["why.setup.mode.${mode}"],
    keys("why.setup.mode.", "bilateral unilateral")],
  [["app.js", "why-sheet.js"], ["focus.cue.${cue.move}", "focus.cue.${move}"],
    keys("focus.cue.", "up down hold")],
  ["focus-shelf-ui.js", ["focus.prev_line.${family}.${ending}"],
    variants("focus.prev_line.", ["per_side_load", "total_load_reps_per_side", "both_per_side", "bodyweight_reps_per_side"], [".rir", ".norir", ".effort", ".left"])],
  ["app.js", ["draft.recovery.${kind}.title", "draft.recovery.${kind}.body"],
    variants("draft.recovery.", ["persist", "unavailable", "stale", "program", "invalid"], [".title", ".body"])],
  [["app.js", "settings-ui.js"], ["\"settings.lang.\"+"],
    keys("settings.lang.", "en pt")],
  ["settings-ui.js", ["\"settings.appearance.\"+"],
    keys("settings.appearance.", "system light dark")],
  [["app.js", "history-ui.js"], ["\"month_short.\"+"],
    keys("month_short.", range(0, 11))],
  [["history-ui.js", "landing-ui.js", "progress-ui.js"], ["\"month.\"+"],
    keys("month.", range(0, 11))],
  [["history-ui.js", "landing-ui.js"], ["\"weekday.\"+", "weekday.${d}"],
    keys("weekday.", range(0, 6))],
  ["app.js", ["\"effort.hint.\"+"],
    keys("effort.hint.", "easy hard max")],
  ["app.js", ["\"effort.\"+"],
    keys("effort.", "easy hard max unsure")],
  [["app.js", "landing-ui.js"], ["\"muscle.\"+", "muscle.${m}"],
    ["muscle.Chest", "muscle.Back", "muscle.Quads", "muscle.Hamstrings", "muscle.Glutes", "muscle.Side delts", "muscle.Arms", "muscle.Calves", "muscle.Adductors", "muscle.Biceps", "muscle.Front delts", "muscle.Lats", "muscle.Mid/upper back", "muscle.Rear delts", "muscle.Spinal erectors", "muscle.Traps", "muscle.Forearms", "muscle.Abductors", "muscle.Abs", "muscle.Obliques", "muscle.Hip flexors", "muscle.Neck", "muscle.Serratus", "muscle.Tibs", "muscle.Triceps"]],
  ["app.js", ["program.share_setup_blocked.${form}"],
    keys("program.share_setup_blocked.", "one other")],
  ["app.js", ["program.share_setup_reason.${blocker?.reasonCode}"],
    keys("program.share_setup_reason.", "missing-library-id unknown-library-id missing-custom-definition unknown")],
  [["app.js", "docs/design/trainer-loop-app/states.mjs"], ["relay.open.${kind}.hint", "relay.open.${kind}.sub", "relay.open.${kind}.title", "relay.open.${relayError}.hint", "relay.open.${relayError}.sub", "relay.open.${relayError}.title", "relay.open.${update.kind}.hint", "relay.open.${update.kind}.sub", "relay.open.${update.kind}.title"],
    variants("relay.open.", ["unavailable", "expired", "newer", "incomplete"], [".title", ".sub", ".hint"])],
  ["app.js", ["relay.send.${sent?\"card_body\":\"card_body_first\"}.${n===1?\"one\":\"other\"}"],
    ["relay.send.card_body.one", "relay.send.card_body.other", "relay.send.card_body_first.one", "relay.send.card_body_first.other"]],
  ["app.js", ["relay.send.too_many_rest.${send.count-send.batch===1?\"one\":\"other\"}"],
    keys("relay.send.too_many_rest.", "one other")],
  ["app.js", ["relay.send.go_sessions.${send.count===1?\"one\":\"other\"}"],
    keys("relay.send.go_sessions.", "one other")],
  [["exercise-library-ui.js", "landing-ui.js"], ["\"picker.equipment.\"+"],
    keys("picker.equipment.", "machine cable dumbbell barbell smith bodyweight band")],
  [["exercise-library-ui.js", "landing-ui.js"], ["\"picker.group.\"+"],
    keys("picker.group.", "chest back shoulders arms legs core")],
  ["exercise-library-ui.js", ["\"picker.tab_head.\"+"],
    keys("picker.tab_head.", "suggested recent yours search browse")],
  [["exercise-library-ui.js", "landing-ui.js"], ["\"picker.tab.\"+"],
    keys("picker.tab.", "suggested recent yours search browse")],
  [["app.js", "history-ui.js"], ["count.${kind}", "count.${kind}_one"],
    variants("count.", ["sessions", "sets", "exercises"], ["", "_one"])],
  ["profile-ui.js", ["finding.${finding.id}", "finding.effort_read_${finding.state}"],
    keys("finding.", "weights_found first_target first_check effort_read_under effort_read_over effort_read_calibrated first_solid first_trend month_one")],
  ["app.js", ["focus.evidence.none_${key}"],
    keys("focus.evidence.none_", "history new mismatch unused range manual unsupported setup setup_execution setup_per_side setup_bodyweight")],
  ["app.js", ["focus.evidence.target${facts.fatigued?\"_fatigue\":\"\"}${effort?\"_effort\":facts.rir===0?\"_zero\":\"\"}"],
    keys("focus.evidence.target", ["", "_zero", "_fatigue", "_fatigue_zero", "_effort", "_fatigue_effort"])],
  ["landing-ui.js", ["landing.features.${k}.text", "landing.features.${k}.title"],
    variants("landing.features.", ["progress", "program", "library", "share", "gym"], [".title", ".text"])],
  ["app.js", ["split.${choice?.id}"],
    keys("split.", Object.keys(Compiler.SPLITS))],
  ["program-compiler.js", ["program.split_day.${name.toLowerCase().replace(/\\s+/g, \"_\")}"],
    SPLIT_DAY_KEYS],
  [["program-editor.js", "program-review.js"], ["entry.review.sheet.${bound}_down", "entry.review.sheet.${bound}_up", "entry.review.sheet.range_${end}_n"],
    keys("entry.review.sheet.", "min_down min_up max_down max_up range_min_n range_max_n")],
  ["program-review.js", ["entry.review.role.${key}"],
    keys("entry.review.role.", "PrimaryCompound SecondaryCompound Accessory")],
  ["program-review.js", ["entry.review.block.card.${pattern}.hint", "entry.review.block.card.${pattern}.title", "entry.review.block.pattern.${pattern}"],
    [...keys("entry.review.block.pattern.", Compiler.PERIODIZATIONS), ...variants("entry.review.block.card.", Compiler.PERIODIZATIONS, [".title", ".hint"])]],
  ["tools/check-direction-d.mjs", ["delta.${name}.label", "stats.outcome.${name}"],
    [...variants("delta.", ["improved", "flat", "regressed", "changed_load", "new", "not_comparable"], [".label"]), ...keys("stats.outcome.", "improved maintained declined")]],
  // Their keys come from the literal tp(), tOne() and whyCount() call sites.
  ["tools/i18n-runtime.js", ["\"plural.\"+"], []],
  ["app.js", ["${key}_one"], []],
  ["why-sheet.js", ["${key}.${Number(n)===1?\"one\":\"other\"}"], []],
];

// Keep this list shrinking. Enumerate exceptions so a new catalog entry cannot
// become exempt by sharing an old prefix.
const UNUSED_KEY_ALLOWLIST = [
  {
    keys: ["growth", "balanced", "strength", "home"].flatMap(goal =>
      range(2, 6).flatMap(days => range(1, days).map(day => `program.day.${goal}_${days}_d${day}`)))
      .filter(key => !/^program\.day\.strength_4_d[1-4]$/.test(key)),
    reason: "localizedDayName reads saved displayNameKey values from older generated programs.",
    file: "app.js",
    reader: "t(key);if(translated!==key)",
  },
  {
    keys: keys("program.split_day.", "full full_body_a full_body_b full_body_c"),
    reason: "Saved program structure can carry a literal displayNameKey. These split names predate the current generator.",
    file: "app.js",
    reader: 'typeof entry?.displayNameKey==="string"?entry.displayNameKey',
  },
  {
    keys: ["entry.movement.pull"],
    reason: "Legacy setup answers can carry movement tokens outside the current question's choices.",
    file: "entry-ui.js",
    reader: 'tOr(`entry.movement.${movement}`,movement)',
  },
];

function readerFiles(repo) {
  return repo.tracked.filter(file =>
    /\.(?:[cm]?js|html|jsonc?)$/.test(file) &&
    // This suite validates the catalog itself. Its assertions are not readers.
    !/^(?:vendor\/|plans\/|i18n(?:-en|-pt)?\.|exercises\.js$|telemetry\.js$|test\/i18n\.mjs$)/.test(file));
}

function keyBuilders(source, { code, strings }) {
  const builders = new Set();
  for (const { kind, index, value } of strings) {
    const end = index + value.length;
    if (kind === "string" && /^[\w.-]+\.$/.test(value) && /^["']\s*\+/.test(source.slice(end + 1, end + 16))) {
      builders.add(JSON.stringify(value) + "+");
    }
  }
  const template = /`((?:[\w.-]|\$\{[^}]*\})+)`/y;
  for (const match of code.matchAll(/`(?=[ \t$])/g)) {
    template.lastIndex = match.index;
    const expression = template.exec(source)?.[1];
    if (expression?.includes("${")) builders.add(expression);
  }
  return builders;
}

// The root modules that read the app dictionary, derived from the layer map so a key keeps its reader when code moves
// between modules: every UI module and the coordinator (layers 3 and 4), and any lower module that calls the translator.
// The generated catalogs hold the keys, not readers of them.
export function dictionaryModule(file, source, scan) {
  if (!MODULE_LAYERS.has(file) || /^(?:i18n|exercises)\.js$/.test(file)) return false;
  if (MODULE_LAYERS.get(file) >= 3) return true;
  const { literals, plurals } = extractJsKeys(source, scan);
  return literals.size > 0 || plurals.size > 0 || /(?<![\w$.])(?:tOne|whyCount)\(/.test(scan.code);
}

export function checkReaderCoverage(en, pt, { repo = readRepository(ROOT), check = assert } = {}) {
  const readers = new Set();
  const required = new Set();
  const buildersByFile = new Map();
  const unmatched = [];
  const namespaces = new Set(Object.keys(en).map(key => key.split(".")[0]));
  for (const file of readerFiles(repo)) {
    const src = repo.text(file);
    if (src == null) continue;
    const html = file.endsWith(".html") ? src.replace(/<!--[\s\S]*?-->/g, "") : "";
    for (const key of htmlI18nKeys(html)) readers.add(key);
    const source = html ? [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(match => match[1]).join("\n") : src;
    const scan = scanSource(source);
    for (const { value } of scan.strings) {
      if (Object.hasOwn(en, value)) readers.add(value);
      if (value.includes("data-i18n")) {
        for (const key of htmlI18nKeys(value)) readers.add(key);
      }
    }
    if (/\.jsonc?$/.test(file)) continue;
    const builders = keyBuilders(source, scan);
    buildersByFile.set(file, builders);

    // The shipped root modules use the app dictionary. Program Lab has its own translator.
    if (!dictionaryModule(file, source, scan)) continue;
    const { literals, plurals } = extractJsKeys(source, scan);
    for (const key of literals) required.add(key);
    for (const word of plurals) {
      required.add(`plural.${word}.one`);
      required.add(`plural.${word}.other`);
    }
    for (const match of source.matchAll(/\b(tOne|whyCount)\(\s*(["'])([\w.]+)\2/g)) {
      if (!scan.code.startsWith(match[1], match.index)) continue;
      const key = match[3];
      for (const form of match[1] === "tOne" ? [key, key + "_one"] : [key + ".one", key + ".other"]) {
        required.add(form);
      }
    }
    for (const builder of builders) {
      const namespace = /^"?([\w-]+)\./.exec(builder)?.[1];
      if (!namespaces.has(namespace)) continue;
      const declared = DYNAMIC_FAMILIES.some(([files, expressions]) =>
        [files].flat().includes(file) && expressions.includes(builder));
      if (!declared) unmatched.push(`${file}: ${builder}`);
    }
  }

  const stale = [];
  for (const [owner, expressions, familyKeys] of DYNAMIC_FAMILIES) {
    const files = [owner].flat();
    const found = new Set();
    for (const file of files) {
      const built = expressions.filter(expr => buildersByFile.get(file)?.has(expr));
      if (!built.length) stale.push(`${file}: ${expressions.join(", ")}`);
      for (const expr of built) found.add(expr);
    }
    for (const expr of expressions) if (!found.has(expr)) stale.push(`${files.join(", ")}: ${expr}`);
    for (const key of familyKeys) required.add(key);
  }
  check(!unmatched.length, "App key builders have declared families", unmatched.join("\n    "));
  check(!stale.length, "Every declared family has a live builder", stale.join("\n    "));
  const missing = [...required].filter(key => !Object.hasOwn(en, key) || !Object.hasOwn(pt, key));
  check(!missing.length, "App translation families exist in both languages", missing.join(", "));
  for (const key of required) readers.add(key);

  const allowed = new Set();
  const staleExceptions = [];
  for (const { keys: exceptions, reason, file, reader } of UNUSED_KEY_ALLOWLIST) {
    for (const key of exceptions) {
      if (!Object.hasOwn(en, key) || readers.has(key) || !repo.text(file)?.includes(reader)) {
        staleExceptions.push(`${key}: ${reason}`);
      }
      allowed.add(key);
    }
  }
  check(!staleExceptions.length, "Unused-key exceptions still need protection", staleExceptions.join("\n    "));
  const unused = Object.keys(en).filter(key => !readers.has(key) && !allowed.has(key));
  check(!unused.length, "Every catalog key has a reader or a documented exception",
    `${unused.length} unused keys\n    ${unused.join("\n    ")}`);
}

/** Negative control: the unused-key check still reports a key nobody reads, and it finds readers in a layer 3 module
 *  (a counted noun the Share screen reads through tp() after it left app.js), not only in app.js. */
function readerCoverageControl() {
  const catalog = { "plural.workout.one": "workout", "plural.workout.other": "workouts", "control.orphan": "Nobody reads me" };
  const unusedIn = (files) => {
    const seen = new Map();
    checkReaderCoverage(catalog, catalog, { repo: createModel(files), check: (ok, name, detail) => seen.set(name, ok ? "" : String(detail)) });
    return seen.get("Every catalog key has a reader or a documented exception").split("\n").slice(1).map(line => line.trim());
  };
  const layer3 = [...MODULE_LAYERS].find(([, layer]) => layer === 3)[0];
  const moved = unusedIn({ "app.js": "", [layer3]: 'const label=n=>tp(n,"workout");' });
  assert(moved.join() === "control.orphan",
    `the unused-key check reads tp() in ${layer3} and still reports a key nobody reads`, moved.join(", "));
  const outside = unusedIn({ "app.js": "", "scratch/notes.js": 'const label=n=>tp(n,"workout");' });
  assert(outside.join() === "plural.workout.one,plural.workout.other,control.orphan",
    "a tp() outside the layer map does not keep a plural alive", outside.join(", "));
}

async function runBrowserParity(en, pt) {
  const { launchChromium, waitForAppBoot } = await import("./browser.mjs");
  const browser = await launchChromium();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.on("dialog", (d) => d.accept());
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate(
    async ({ k, d }) => {
      localStorage.removeItem(k);
      localStorage.removeItem(d);
      await new Promise((res) => {
        const req = indexedDB.deleteDatabase("repforge");
        req.onsuccess = () => res();
        req.onerror = () => res();
        req.onblocked = () => res();
      });
    },
    { k: KEY, d: DRAFT }
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForAppBoot(page, { timeout: 10000, base: BASE });
  await page.waitForFunction(() => typeof window.RepForgeI18n === "object", { timeout: 10000 });
  await page.evaluate(() => {
    const el = document.querySelector("#onboarding");
    window.closeFirstRun?.();
    if (el?.classList.contains("active") && typeof window.closeOnboarding === "function") window.closeOnboarding();
    const tour = document.querySelector("#tour");
    if (tour && !tour.classList.contains("hidden") && typeof window.closeTour === "function") window.closeTour();
  });

  const missing = await page.evaluate(async () => {
    const seen = [];
    const orig = window.RepForgeI18n.t.bind(window.RepForgeI18n);
    window.RepForgeI18n.t = (key, vars) => {
      const dict = window.RepForgeI18n.STRINGS[window.RepForgeI18n.getLang()] || {};
      if (dict[key] == null) seen.push({ lang: window.RepForgeI18n.getLang(), key });
      return orig(key, vars);
    };
    const visit = () => {
      for (const view of ["log", "stats", "history", "program"]) {
        document.body.classList.remove("is-settings", "is-exercise", "is-onboarding");
        document.querySelector(`nav button[data-view="${view}"]`)?.click();
      }
      window.__repforgeShowSettings?.();
      for (const id of ["entry", "install", "privacy"]) window.__repforgeUi?.showGuide?.(id);
    };
    window.RepForgeI18n.setLang("en");
    window.RepForgeI18n.applyDom();
    visit();
    window.RepForgeI18n.setLang("pt");
    window.RepForgeI18n.applyDom();
    visit();
    return seen;
  });
  await browser.close();
  return missing;
}

async function main() {
  console.log("\ni18n parity");
  const template = 't(`review.week.sessions_only.${facts.completedSessions===1?"one":"other"}`,{done:1})';
  const templateScan = scanSource(template);
  assert(keyBuilders(template, templateScan).size === 1 && !extractJsKeys(template, templateScan).literals.size,
    "A conditional inside a template key is one builder and no literal key");
  const conditional=extractJsKeys('t(last?"review.week.last":"review.week.current")');
  assert(conditional.literals.has("review.week.last")&&conditional.literals.has("review.week.current"),
    "A literal conditional still enumerates both translation keys");

  const enSrc = readFileSync(join(ROOT, "i18n-en.json"), "utf8");
  const ptSrc = readFileSync(join(ROOT, "i18n-pt.json"), "utf8");
  const enDups = findDuplicateKeys(enSrc, "i18n-en.json");
  const ptDups = findDuplicateKeys(ptSrc, "i18n-pt.json");
  assert(!enDups.length, "EN JSON has no duplicate keys", enDups.join("; "));
  assert(!ptDups.length, "PT JSON has no duplicate keys", ptDups.join("; "));

  const en = JSON.parse(enSrc);
  const pt = JSON.parse(ptSrc);
  const runtime = loadRuntimeDicts();

  const enKeys = Object.keys(en).sort();
  const ptKeys = Object.keys(pt).sort();
  const missingPt = enKeys.filter((k) => !(k in pt));
  const missingEn = ptKeys.filter((k) => !(k in en));
  assert(!missingPt.length && !missingEn.length, "EN/PT JSON key sets match", `pt missing ${missingPt.slice(0, 8)} en missing ${missingEn.slice(0, 8)}`);

  const enRtMiss = enKeys.filter((k) => runtime.en[k] !== en[k]);
  const ptRtMiss = ptKeys.filter((k) => runtime.pt[k] !== pt[k]);
  assert(!enRtMiss.length, "EN JSON matches EN runtime dictionary", enRtMiss.slice(0, 8).join(", "));
  assert(!ptRtMiss.length, "PT JSON matches PT runtime dictionary", ptRtMiss.slice(0, 8).join(", "));
  assert(Object.keys(runtime.en).length === enKeys.length, "EN runtime has the same key count as EN JSON", `${Object.keys(runtime.en).length} vs ${enKeys.length}`);
  assert(Object.keys(runtime.pt).length === ptKeys.length, "PT runtime has the same key count as PT JSON", `${Object.keys(runtime.pt).length} vs ${ptKeys.length}`);
  // Plan 078 D-15: these working surfaces use reps left; RIR belongs in the glossary.
  const workingEffortKeys = enKeys.filter(key => key.startsWith("focus.prev_line") ||
    key.startsWith("focus.exmeta.") || ["focus.evidence.target", "focus.evidence.target_zero", "focus.evidence.target_fatigue", "focus.evidence.target_fatigue_zero", "focus.evidence.what_rir",
      "focus.shelf.pad_rir", "stats.table.rir", "stats.outcome_short.missing_effort",
      "validation.rir", "exercise.understand", "settings.rir_logging"].includes(key));
  for (const lang of ["en", "pt"]) {
    const technicalLabels = workingEffortKeys.filter(key => /\bRIR\b/i.test(runtime[lang][key].replace(/\{\w+\}/g, "")));
    assert(!technicalLabels.length, `${lang.toUpperCase()} working effort copy uses reps left`, technicalLabels.join(", "));
    assert((runtime[lang]["glossary.RIR"].match(/\bRIR\b/g) || []).length === 1 &&
      runtime[lang]["glossary.RIR"].includes(lang === "pt" ? "reps sobrando" : "reps left"),
      `${lang.toUpperCase()} glossary names RIR once as reps left`);
  }
  // #418: the result's "How it was built" line names the chosen place, so every
  // place the entry flow offers needs that sentence in both languages.
  const entrySource = readFileSync(join(ROOT, "program-entry.js"), "utf8");
  const places = JSON.parse(entrySource.match(/ENTRY_ENVIRONMENTS = Object\.freeze\((\[[^\]]*\])\)/)[1]);
  const missingWhy = places.flatMap((place) => [["en", runtime.en], ["pt", runtime.pt]]
    .filter(([, dict]) => typeof dict[`entry.result.why_environment.${place}`] !== "string")
    .map(([lang]) => `${lang}:${place}`));
  assert(places.length >= 6 && !missingWhy.length, "every entry place has a 'How it was built' sentence in EN and PT (#418)", missingWhy.join(", "));

  const privacyCopy = {
    en: {
      "meta.description": "Taurifer keeps workout logs, drafts, and history on this device. Setup links share a program and selected settings.",
      "guide.privacy.body": "Open Privacy for exact details on local storage, setup links, install transfers, and analytics.",
      "privacy.setup.body": "A setup link carries a program proposal in its #setup= fragment. It is an unencrypted bearer link, so anyone you forward it to can read and use it. For the iOS Home Screen handoff, the temporary repforge_setup_v1 cookie carries that proposal to the static host for up to seven days. It never includes workout logs or program history.",
    },
    pt: {
      "meta.description": "O Taurifer mantém suas sessões, rascunhos e histórico neste dispositivo. Links de configuração compartilham um treino e ajustes selecionados.",
      "guide.privacy.body": "Abra Privacidade para ver os detalhes exatos sobre armazenamento local, links de configuração, transferências de instalação e análise de uso.",
      "privacy.setup.body": "Um link de configuração leva uma proposta de treino no fragmento #setup=. Ele é um link portador sem criptografia: qualquer pessoa para quem você o encaminhar pode ler e usar a proposta. Para a passagem à Tela de Início no iOS, o cookie temporário repforge_setup_v1 leva essa proposta ao host estático por até sete dias. Ele nunca inclui registros de sessão nem histórico de treinos anteriores.",
    },
  };
  for (const lang of ["en", "pt"]) {
    const mismatches = Object.entries(privacyCopy[lang])
      .filter(([key, value]) => runtime[lang][key] !== value)
      .map(([key]) => key);
    assert(!mismatches.length, `${lang.toUpperCase()} generated catalog has the setup-link privacy disclosure`, mismatches.join(", "));
  }

  const phBad = enKeys.filter((k) => placeholders(en[k]).join(",") !== placeholders(pt[k]).join(","));
  assert(!phBad.length, "EN/PT placeholder names match for every key", phBad.slice(0, 8).join(", "));

  const punctuationPattern = /[—“”‘’]/u;
  for (const [lang, dict] of Object.entries({ en, pt })) {
    const punctuationMisses = Object.entries(dict)
      .filter(([, value]) => punctuationPattern.test(value))
      .map(([key]) => key);
    assert(
      !punctuationMisses.length,
      `${lang.toUpperCase()} app copy avoids em dashes and curly quotes`,
      punctuationMisses.slice(0, 8).join(", ")
    );
    const unfinishedToasts = Object.entries(dict)
      .filter(([key, value]) => key.startsWith("toast.") && !/[.!?…]$/u.test(value))
      .map(([key]) => key);
    assert(
      !unfinishedToasts.length,
      `${lang.toUpperCase()} toasts end with punctuation`,
      unfinishedToasts.slice(0, 8).join(", ")
    );
  }

  const aiVocabulary =
    /\b(?:additionally|crucial|delve|enduring|enhance|fostering|garner|interplay|intricate|landscape|pivotal|showcase|tapestry|testament|underscore|vibrant|utilize|leverage|facilitate|serves as|stands as|boasts)\b/iu;
  const aiVocabularyMisses = Object.entries(en)
    .filter(([, value]) => aiVocabulary.test(value))
    .map(([key]) => key);
  assert(
    !aiVocabularyMisses.length,
    "EN app copy avoids flagged filler vocabulary",
    aiVocabularyMisses.slice(0, 8).join(", ")
  );

  const todayTabKeys = ["history.empty.body"];
  for (const [lang, dict] of Object.entries({ en, pt })) {
    const staleTabNames = todayTabKeys.filter((key) => !dict[key].includes(dict["nav.log"]));
    assert(
      !staleTabNames.length,
      `${lang.toUpperCase()} guidance names the current Today tab`,
      staleTabNames.join(", ")
    );
  }

  const colonCrutchKeys = [
    "session_banner.today.title",
    "settings.notifications.permission",
    "settings.storage.last_backup",
    "settings.storage.last_backup_never",
    "toast.command_applied",
  ];
  for (const [lang, dict] of Object.entries({ en, pt })) {
    const colonCrutches = colonCrutchKeys.filter((key) => dict[key].includes(":"));
    assert(
      !colonCrutches.length,
      `${lang.toUpperCase()} audited labels do not use colon crutches`,
      colonCrutches.join(", ")
    );
  }
  assert(
    !/\bhot\b/iu.test(en["top.gauge.hot"]) && !/\bquente\b/iu.test(pt["top.gauge.hot"]),
    "Readiness gauge uses a concrete label in both languages"
  );

  const exerciseTemplatePromptKeys = [
    "confirm.remove_exercise",
    "confirm.remove_exercise_discard_draft",
    "confirm.delete_day",
    "confirm.delete_day_discard_draft",
  ];
  const enTerminologyMisses = exerciseTemplatePromptKeys.filter((k) => !/\bexercise templates?\b/i.test(en[k]));
  const ptTerminologyMisses = exerciseTemplatePromptKeys.filter((k) => !/\bmodelos? de exercício\b/i.test(pt[k]));
  assert(!enTerminologyMisses.length, "Destructive EN program prompts use exercise-template terminology", enTerminologyMisses.join(", "));
  assert(!ptTerminologyMisses.length, "Destructive PT program prompts use exercise-template terminology", ptTerminologyMisses.join(", "));
  const ptCopy = Object.values(pt).join("\n").toLowerCase();
  const awkwardPtPhrases = ["esforço conhecido", "data de calendário real", "depósito deste navegador"];
  const retainedPtCalques = awkwardPtPhrases.filter((phrase) => ptCopy.includes(phrase));
  assert(!retainedPtCalques.length, "PT copy avoids audited literal calques", retainedPtCalques.join(", "));

  // Placeholder tokens carry English names on purpose ({delta}); the prose around them does not.
  const englishInPt = /\b(?:stats|logs?|performance|deltas?|split|offline|aparelhos?)\b/iu;
  const englishPtKeys = Object.entries(pt)
    .filter(([, value]) => englishInPt.test(value.replace(/\{\w+\}/g, " ")))
    .map(([key]) => key);
  assert(
    !englishPtKeys.length,
    "PT copy uses Portuguese words for progress, history, equipment and variation",
    englishPtKeys.slice(0, 8).join(", ")
  );

  const ptProgressTabKeys = ["stats.aria", "stats.title"];
  const ptStaleProgressNames = ptProgressTabKeys.filter((key) => !pt[key].includes(pt["nav.stats"]));
  assert(
    !ptStaleProgressNames.length,
    "PT guidance names the current Progress tab",
    ptStaleProgressNames.join(", ")
  );

  const controlReferences = [
    ["log.unfinished.body", "log.finish"],
  ];
  for (const [lang, dict] of Object.entries({ en, pt })) {
    const staleControls = controlReferences
      .filter(([bodyKey, controlKey]) => !dict[bodyKey].includes(dict[controlKey]))
      .map(([bodyKey, controlKey]) => `${bodyKey} → ${controlKey}`);
    assert(
      !staleControls.length,
      `${lang.toUpperCase()} guidance names the control it points at`,
      staleControls.join(", ")
    );
  }

  const ptPluralAgreementKeys = [
    "review.summary.lifts",
    "review.summary.lifts_flat",
    "toast.workout_forged",
  ];
  const ptPluralVerbs = /\b\w+(?:aram|eram|iram|ãos)\b|\b(?:estáveis|travados|registradas)\b/iu;
  const ptAgreementMisses = ptPluralAgreementKeys.filter((key) => ptPluralVerbs.test(pt[key]));
  assert(
    !ptAgreementMisses.length,
    "PT counted phrases read correctly when the count is one",
    ptAgreementMisses.join(", ")
  );

  const html = readFileSync(join(ROOT, "index.html"), "utf8");
  const domKeys = htmlI18nKeys(html);
  const missingDom = [...domKeys].filter((k) => !(k in en) || !(k in pt));
  assert(!missingDom.length, "Every index.html i18n attribute exists in both languages", missingDom.join(", "));

  checkReaderCoverage(en, pt);
  readerCoverageControl();

  let browserMissing = [];
  try {
    if (!process.argv.includes("--static")) browserMissing = await runBrowserParity(en, pt);
  } catch (err) {
    assert(false, "Browser i18n walk completed", String(err));
  }
  if (!process.argv.includes("--static")) assert(
    !browserMissing.length,
    "Populated EN/PT views never render a raw or fallback key",
    browserMissing
      .slice(0, 8)
      .map((x) => `${x.lang}:${x.key}`)
      .join(", ")
  );

  console.log(`\ni18n: ${results.passed} passed, ${results.failed} failed`);
  process.exit(results.failed > 0 ? 1 : 0);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((err) => {
    console.error("i18n.mjs crashed:", err);
    process.exit(2);
  });
}
