#!/usr/bin/env node
/**
 * EN/PT dictionary, DOM, and JavaScript key parity (Plan 041 Step 9).
 * Run: node test/i18n.mjs
 */
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { createRequire } from "module";
import vm from "vm";
import { launchChromium, waitForAppBoot } from "./browser.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";
const KEY = "repforge_v1";
const DRAFT = "repforge_draft_v1";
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
  const code = readFileSync(join(ROOT, "i18n.js"), "utf8");
  const sandbox = {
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
  };
  vm.runInNewContext(code, sandbox);
  const api = sandbox.RepForgeI18n || sandbox.module.exports;
  if (!api?.STRINGS) throw new Error("could not extract runtime dictionaries from i18n.js");
  return { en: { ...api.STRINGS.en }, pt: { ...api.STRINGS.pt }, api };
}

function htmlI18nKeys(html) {
  const keys = new Set();
  for (const attr of ["data-i18n", "data-i18n-aria", "data-i18n-placeholder", "data-i18n-title", "data-i18n-alt"]) {
    const re = new RegExp(`${attr}="([^"]+)"`, "g");
    let m;
    while ((m = re.exec(html))) keys.add(m[1]);
  }
  return keys;
}

export function extractJsKeys(src) {
  const literals = new Set();
  const dyn = [];
  const litRe = /\bt\(\s*(["'])((?:\\.|(?!\1).)*)\1\s*[,)]/g;
  let m;
  while ((m = litRe.exec(src))) literals.add(m[2].replace(/\\"/g, '"').replace(/\\'/g, "'"));
  const ternRe = /\bt\(\s*[^)"'`]{0,80}?(["'])([a-zA-Z][\w.]+)\1\s*:\s*(["'])([a-zA-Z][\w.]+)\3/g;
  while ((m = ternRe.exec(src))) {
    literals.add(m[2]);
    literals.add(m[4]);
  }
  const tplRe = /\bt\(\s*(`[^`]+`)/g;
  while ((m = tplRe.exec(src))) dyn.push(m[1]);
  const concatRe = /\bt\(\s*(["'])([^"'`]+)\1\s*\+/g;
  while ((m = concatRe.exec(src))) dyn.push(`"${m[2]}"+`);
  const tpRe = /\btp\(\s*[^,]+,\s*(["'])([^"']+)\1/g;
  const plurals = new Set();
  while ((m = tpRe.exec(src))) plurals.add(m[2]);
  return { literals, dyn, plurals };
}

const FOCUS_PREV_LINE_FAMILIES = Object.freeze([
  "per_side_load",
  "total_load_reps_per_side",
  "both_per_side",
  "bodyweight_reps_per_side",
]);
const FOCUS_PREV_LINE_ENDINGS = Object.freeze(["rir", "norir", "effort"]);

const { DIFFERENCES: GIF_DIFFERENCES } = await import("../tools/vendor-exercise-gifs.mjs");
const DYNAMIC_FAMILIES = [
  { test: (s) => s.includes("profile.stage_name.${stage}"), keys: () => ["first", "learning", "solid", "checked", "calibrated", "bias_understood", "long_record", "established"].map((stage) => `profile.stage_name.${stage}`) },
  { test: (s) => s.includes("finding.need.${next.id}${suffix}"), keys: () => ["finding.need.weights_found", "finding.need.weights_found_one", "finding.need.first_target", "finding.need.first_check", "finding.need.effort_read", "finding.need.effort_read_one", "finding.need.effort_read_agreement", "finding.need.first_solid", "finding.need.first_solid_one", "finding.need.first_solid_sessions", "finding.need.first_solid_agreement", "finding.need.first_trend", "finding.need.month_one", "finding.need.month_one_one"] },
  { test: (s) => s.includes("review.proposal.applied.${record.kind}"), keys: () => ["review.proposal.applied.swap_exercise", "review.proposal.applied.drop_exercise", "review.proposal.applied.reduce_sets"] },
  { test: (s) => s.includes("review.proposal.evaluation.${record.evaluation.outcome}"), keys: () => ["review.proposal.evaluation.pattern_stopped", "review.proposal.evaluation.pattern_continued", "review.proposal.evaluation.insufficient"] },
  { test: (s) => s.includes("review.proposal.${proposal.kind}"), keys: () => ["review.proposal.swap_exercise", "review.proposal.drop_exercise", "review.proposal.reduce_sets"] },
  { test: (s) => s.includes("review.why.${cause}"), keys: () => ["review.why.time", "review.why.equipment", "review.why.pain", "review.why.preference", "review.why.other", "review.why.recovery", "review.why.schedule"] },
  { test: (s) => s.includes("review.pattern.${pattern.pattern}"), keys: () => ["review.pattern.recurring_skip", "review.pattern.recurring_pain", "review.pattern.recurring_fatigue", "review.pattern.stall_hard"] },
  { test: (s) => s.includes("review.proposal.${action}"), keys: () => ["review.proposal.accept", "review.proposal.change", "review.proposal.later", "review.proposal.decline"] },
  { test: (s) => s.includes("maxset.invite_reason_${offer.reason}"), keys: () => ["maxset.invite_reason_learning", "maxset.invite_reason_recheck"] },
  { test: (s) => s.includes("focus.evidence.${cue.ramp.record.basis}"), keys: () => ["focus.evidence.prior", "focus.evidence.floor", "focus.evidence.ratio"] },
  { test: (s) => s.includes("landing.check.${kind}"), keys: () => ["landing.check.more", "landing.check.fewer", "landing.check.equal"] },
  { test: (s) => s.includes("why.standing.${reason}") || s.includes("why.standing.${standing.reasons[0]||\"evidence\"}"), keys: () => ["why.standing.no_history", "why.standing.live_only", "why.standing.few_sets", "why.standing.few_sessions", "why.standing.disagreement", "why.standing.inconsistent_checks", "why.standing.break", "why.standing.evidence"] },
  { test: (s) => s.includes("review.week.sessions_only.${"), keys: () => ["one", "other"].map((form) => `review.week.sessions_only.${form}`) },
  { test: (s) => s.includes("review.week.${event.kind}"), keys: () => ["pain", "discomfort"].flatMap((kind) => ["", "_swapped"].map((ending) => `review.week.${kind}${ending}`)) },
  { test: (s) => s.includes("focus.skip_reason.${"), keys: () => ["time", "recovery", "pain", "equipment", "schedule", "trim", "other"].map((reason) => `focus.skip_reason.${reason}`) },
  { test: (s) => s.includes("review.week.${outcome}"), keys: () => ["improved", "maintained", "declined"].map((outcome) => `review.week.${outcome}`) },
  { test: (s) => s.includes("review.week.card_facts.${"), keys: () => ["improved", "stalled", "pain"].map((fact) => `review.week.card_facts.${fact}`) },
  // The landing's feature tabs: the conversation's menu and the Home Screen's app labels (2026-10-31).
  { test: (s) => s === '"landing.features.chat."+', keys: () => ["reply", "forward", "copy"].map((key) => `landing.features.chat.${key}`) },
  { test: (s) => s === '"landing.features.home."+', keys: () => ["calendar", "clock", "notes", "maps", "reminders", "files", "stocks", "home", "fitness", "settings"].map((key) => `landing.features.home.${key}`) },
  // The landing's feature tabs name History's sessions by the generated program's day keys (owner, 2026-10-30).
  // What a similar exercise animation shows differently: the closed DIFFERENCES list in tools/vendor-exercise-gifs.mjs.
  { test: (s) => s === '"media.shown."+', keys: () => GIF_DIFFERENCES.map((code) => `media.shown.${code}`) },
  { test: (s) => s === '"program.day."+', keys: () => ["strength_4_d1", "strength_4_d2", "strength_4_d3", "strength_4_d4"].map((day) => `program.day.${day}`) },
  // The Focus hero's evidence line (#518): the no-suggestion reasons, and the anchor and target sentences per source.
  { test: (s) => s.includes("focus.evidence.none_${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("focus.evidence.none_")) },
  { test: (s) => s.includes("exercise.chart.per_side.${"), keys: () => ["exercise.chart.per_side.both", "exercise.chart.per_side.load", "exercise.chart.per_side.reps"] },
  { test: (s) => s.includes("focus.evidence.${source}"), keys: (en) => ["session", "session_effort", "history", "history_effort"].map((k) => `focus.evidence.${k}`) },
  { test: (s) => s.includes("focus.evidence.target${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("focus.evidence.target")) },
  { test: (s) => s.includes("guide.${id}.title") || s.includes("guide.${id}.body") || s.includes("guide.${guide.id}.title") || s.includes("guide.${guide.id}.body"), keys: (en) => Object.keys(en).filter((k) => /^guide\.[^.]+\.(title|body)$/.test(k)) },
  { test: (s) => s.includes("onb.title.${onbStep}"), keys: (en) => Object.keys(en).filter((k) => /^onb\.title\.\d+$/.test(k)) },
  { test: (s) => s.includes("entry.desired_result.${"), keys: (en) => Object.keys(en).filter((k) => /^entry\.desired_result\.[^.]+\.(label|sub)$/.test(k)) },
  { test: (s) => s.includes("entry.background.experience.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.background.experience.") && k !== "entry.background.experience.label") },
  { test: (s) => s.includes("entry.background.consistency.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.background.consistency.") && k !== "entry.background.consistency.label") },
  { test: (s) => s.includes("entry.schedule.minutes.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.schedule.minutes.")) },
  { test: (s) => s.includes("entry.schedule.rest.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.schedule.rest.")) },
  { test: (s) => s.includes("entry.environment.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.environment.") && !k.endsWith(".title") && !k.endsWith(".lede")) },
  { test: (s) => s.includes("entry.abilities.choice.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.abilities.choice.")) },
  { test: (s) => s.includes("entry.abilities.question.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.abilities.question.")) },
  { test: (s) => s.includes("entry.result.why_environment.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.result.why_environment.")) },
  { test: (s) => s.includes("entry.review.job.${"), keys: (en) => Object.keys(en).filter((k) => /^entry\.review\.job\.[^.]+$/.test(k)) },
  { test: (s) => s.includes("entry.equip.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.equip.")) },
  // Onboarding B (Plan 072).
  { test: (s) => s.includes("entry.sex.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.sex.") && !k.endsWith(".title")) },
  { test: (s) => s.includes("entry.cardio.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.cardio.")) },
  { test: (s) => s.includes("entry.hub.b.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.hub.b.")) },
  { test: (s) => s.includes("entry.section.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.section.")) },
  { test: (s) => s.includes("entry.intro.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.intro.") && !k.endsWith(".title") && !k.endsWith(".lede") && !k.endsWith(".start")) },
  { test: (s) => s.includes("entry.lifting.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.lifting.") && !k.endsWith(".title")) },
  { test: (s) => s.includes("entry.gym.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.gym.") && !k.endsWith(".title") && !k.endsWith(".lede")) },
  { test: (s) => s.includes("entry.goal.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.goal.") && !k.endsWith(".title")) },
  { test: (s) => s.includes("entry.equipment.group.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.equipment.group.")) },
  { test: (s) => s.includes("entry.muscle_priorities.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.muscle_priorities.") && !k.endsWith(".title") && !k.endsWith(".lede") && !k.endsWith(".limit")) },
  // The deload's When: one key and its caption per position.
  { test: (s) => s.includes("entry.deload.${"), keys: () => ["entry.deload.start", "entry.deload.start.sub", "entry.deload.end", "entry.deload.end.sub"] },
  { test: (s) => s.includes("entry.cap.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.cap.")) },
  { test: (s) => s.includes("entry.priorities.reason.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.priorities.reason.")) },
  { test: (s) => s.includes("entry.muscle.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.muscle.")) },
  { test: (s) => s.includes("entry.movement.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.movement.")) },
  { test: (s) => s.includes("entry.chip.what.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.chip.what.")) },
  { test: (s) => s.includes("entry.chip.goal.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.chip.goal.")) },
  { test: (s) => s.includes("entry.chip.cons.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.chip.cons.")) },
  { test: (s) => s.includes("entry.chip.rest.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.chip.rest.")) },
  { test: (s) => s.includes("entry.chip.fact.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("entry.chip.fact.")) },
  { test: (s) => /entry\.\$\{stepId\}\.title|`entry\.\$\{/.test(s) || s.includes("entry.${stepId}.title"), keys: (en) => Object.keys(en).filter((k) => /^entry\.[^.]+\.title$/.test(k)) },
  { test: (s) => s.includes("glossary.term.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("glossary.term.")) },
  { test: (s) => s.includes("glossary.${termKey}") || s.includes("glossary.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("glossary.") && !k.startsWith("glossary.term.")) },
  { test: (s) => s.includes("block_rec.${"), keys: (en) => Object.keys(en).filter((k) => /^block_rec\.[^.]+\.(line|why)$/.test(k)) },
  { test: (s) => s.includes("review.summary.adherence.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("review.summary.adherence.")) },
  { test: (s) => s.includes("review.recovery.outcome.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("review.recovery.outcome.")) },
  { test: (s) => s.includes("review.recovery.answer.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("review.recovery.answer.")) },
  { test: (s) => s.includes("review.recovery.reason.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("review.recovery.reason.")) },
  { test: (s) => s.includes("review.recovery.pattern.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("review.recovery.pattern.")) },
  { test: (s) => s.includes("stats.evidence.${series.presentation}"), keys: (en) => Object.keys(en).filter((k) => /^stats\.evidence\.[^.]+$/.test(k)) },
  { test: (s) => s.includes("stats.evidence.reason.${series.reason}"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("stats.evidence.reason.")) },
  { test: (s) => s.includes("stats.recommendation.${"), keys: () => ["stats.recommendation.progress", "stats.recommendation.repeat", "stats.recommendation.review"] },
  { test: (s) => s.includes("rec.block.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("rec.block.")) },
  { test: (s) => s.includes('"why.rule."'), keys: () => ["why.rule.top", "why.rule.cap_top", "why.rule.cap_top2", "why.rule.below_range", "why.rule.stalled", "why.rule.recover", "why.rule.push_reps", "why.rule.hold"] },
  { test: (s) => s.includes("why.setup.mode.${"), keys: () => ["why.setup.mode.bilateral", "why.setup.mode.unilateral"] },
  { test: (s) => s.includes("focus.cue.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("focus.cue.")) },
  { test: (s) => s.includes("focus.prev_line.${family}.${ending}"), keys: () => FOCUS_PREV_LINE_FAMILIES.flatMap((family) => FOCUS_PREV_LINE_ENDINGS.map((ending) => `focus.prev_line.${family}.${ending}`)) },
  { test: (s) => s.includes("draft.recovery.${kind}.title"), keys: (en) => Object.keys(en).filter((k) => /^draft\.recovery\.[^.]+\.title$/.test(k)) },
  { test: (s) => s.includes("draft.recovery.${kind}.body"), keys: (en) => Object.keys(en).filter((k) => /^draft\.recovery\.[^.]+\.body$/.test(k)) },
  { test: (s) => s.includes('"settings.lang."'), keys: () => ["settings.lang.en", "settings.lang.pt"] },
  { test: (s) => s.includes('"settings.appearance."'), keys: () => ["settings.appearance.system", "settings.appearance.light", "settings.appearance.dark"] },
  { test: (s) => s.includes('"month_short."'), keys: () => range(0, 11).map((i) => `month_short.${i}`) },
  { test: (s) => s.includes('"month."'), keys: () => range(0, 11).map((i) => `month.${i}`) },
  { test: (s) => s.includes('"weekday."'), keys: () => range(0, 6).map((i) => `weekday.${i}`) },
  { test: (s) => s.includes('"effort.hint."'), keys: () => ["effort.hint.easy", "effort.hint.hard", "effort.hint.max"] },
  { test: (s) => s.includes('"effort."') && !s.includes("hint"), keys: () => ["effort.easy", "effort.hard", "effort.max"] },
  { test: (s) => s.includes('"onb.goal."'), keys: (en) => Object.keys(en).filter((k) => /^onb\.goal\.[^.]+\.label$/.test(k)) },
  { test: (s) => s.includes('"split."'), keys: (en) => Object.keys(en).filter((k) => k.startsWith("split.")) },
  { test: (s) => s.includes('"equipment."'), keys: (en) => Object.keys(en).filter((k) => k.startsWith("equipment.")) },
  { test: (s) => s.includes('"muscle."'), keys: (en) => Object.keys(en).filter((k) => k.startsWith("muscle.")) },
  { test: (s) => s.includes("program.share_setup_blocked.${"), keys: (en) => Object.keys(en).filter((k) => /^program\.share_setup_blocked\.(one|other)$/.test(k)) },
  { test: (s) => s.includes("program.share_setup_reason.${"), keys: (en) => Object.keys(en).filter((k) => k.startsWith("program.share_setup_reason.")) },
  // Plan 086 slice 2: the relay gate's four errors, each a title, a sub and a hint.
  { test: (s) => (s.includes("relay.open.${relayError}.") || s.includes("relay.open.${update.kind}.")), keys: (en) => Object.keys(en).filter((k) => /^relay\.open\.(unavailable|expired|newer|incomplete)\.(title|sub|hint)$/.test(k)) },
  // Plan 086 slice 4: the send card's count (since the last send, or since the program started) and the sheet's.
  { test: (s) => s.includes('relay.send.${sent?"card_body":"card_body_first"}.'), keys: (en) => Object.keys(en).filter((k) => /^relay\.send\.card_body(_first)?\.(one|other)$/.test(k)) },
  { test: (s) => s.includes("relay.send.too_many_rest.${"), keys: (en) => Object.keys(en).filter((k) => /^relay\.send\.too_many_rest\.(one|other)$/.test(k)) },
  { test: (s) => s.includes("relay.send.go_sessions.${"), keys: (en) => Object.keys(en).filter((k) => /^relay\.send\.go_sessions\.(one|other)$/.test(k)) },
  { test: (s) => s.includes('"seed.ex."'), keys: (en) => Object.keys(en).filter((k) => k.startsWith("seed.ex.")) },
  { test: (s) => s.includes('"seed.note."'), keys: (en) => Object.keys(en).filter((k) => k.startsWith("seed.note.")) },
  { test: (s) => s.includes('"picker.equipment."'), keys: (en) => Object.keys(en).filter((k) => k.startsWith("picker.equipment.")) },
  { test: (s) => s.includes('"picker.group."'), keys: (en) => Object.keys(en).filter((k) => k.startsWith("picker.group.")) },
  { test: (s) => s.includes('"picker.tab_head."'), keys: (en) => Object.keys(en).filter((k) => k.startsWith("picker.tab_head.")) },
  { test: (s) => s.includes('"picker.tab."'), keys: (en) => Object.keys(en).filter((k) => k.startsWith("picker.tab.")) },
  { test: (s) => s.includes("program.progression.strategy.${"), keys: () => [
    "program.progression.strategy.range", "program.progression.strategy.rep_goal",
    "program.progression.strategy.anchor_backoff", "program.progression.strategy.manual",
    "program.progression.strategy.unsupported",
  ] },
];

async function runBrowserParity(en, pt) {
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
  const template=extractJsKeys('t(`review.week.sessions_only.${facts.completedSessions===1?"one":"other"}`,{done:1})');
  assert(template.dyn.length===1&&!template.literals.has("one")&&!template.literals.has("other"),
    "A conditional inside a template key does not invent standalone translation keys",JSON.stringify({...template,literals:[...template.literals]}));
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
    key.startsWith("focus.exmeta.") || ["focus.evidence.session", "focus.evidence.history",
      "focus.evidence.target", "focus.evidence.target_fatigue", "focus.evidence.what_rir",
      "focus.shelf.pad_rir", "today.target", "stats.table.rir", "stats.outcome_short.missing_effort",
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

  const todayTabKeys = ["history.empty.body", "exercise.session_history.lede"];
  for (const [lang, dict] of Object.entries({ en, pt })) {
    const staleTabNames = todayTabKeys.filter((key) => !dict[key].includes(dict["nav.log"]));
    assert(
      !staleTabNames.length,
      `${lang.toUpperCase()} guidance names the current Today tab`,
      staleTabNames.join(", ")
    );
  }

  const colonCrutchKeys = [
    "log.prev",
    "log.substitute.label",
    "session_banner.today.title",
    "settings.notifications.permission",
    "settings.storage.last_backup",
    "settings.storage.last_backup_never",
    "toast.workout_pr",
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
    "confirm.import_program_replace",
  ];
  const enTerminologyMisses = exerciseTemplatePromptKeys.filter((k) => !/\bexercise templates?\b/i.test(en[k]));
  const ptTerminologyMisses = exerciseTemplatePromptKeys.filter((k) => !/\bmodelos? de exercício\b/i.test(pt[k]));
  assert(!enTerminologyMisses.length, "Destructive EN program prompts use exercise-template terminology", enTerminologyMisses.join(", "));
  assert(!ptTerminologyMisses.length, "Destructive PT program prompts use exercise-template terminology", ptTerminologyMisses.join(", "));
  assert(
    !/\bprogram template\b/i.test(en["confirm.replace_program_template"]) &&
      !/\bmodelo de programa\b/i.test(pt["confirm.replace_program_template"]),
    "Whole-program replacement prompts call the object a program"
  );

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

  const ptProgressTabKeys = ["stats.aria", "stats.title", "program.planned_volume.lede"];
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
    "delta.count.improved",
    "delta.count.flat",
    "delta.count.regressed",
    "review.lifts_summary",
    "review.summary.lifts",
    "review.summary.lifts_flat",
    "stats.this_week.improved",
    "stats.this_week.stable",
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

  const jsFiles = ["app.js", "notify.js", "schedule.js"].map((f) => ({ f, src: readFileSync(join(ROOT, f), "utf8") }));
  const needed = new Set();
  const unmatched = [];
  for (const { f, src } of jsFiles) {
    const { literals, dyn, plurals } = extractJsKeys(src);
    for (const k of literals) needed.add(k);
    for (const word of plurals) {
      needed.add(`plural.${word}.one`);
      needed.add(`plural.${word}.other`);
    }
    for (const expr of dyn) {
      const fam = DYNAMIC_FAMILIES.filter((family) => family.test(expr));
      if (!fam.length) unmatched.push(`${f}: ${expr}`);
      for (const family of fam) for (const k of family.keys(en)) needed.add(k);
    }
  }
  assert(!unmatched.length, "Every dynamic t() expression has an enumerated family", unmatched.join(" | "));
  const missingJs = [...needed].filter((k) => !(k in en) || !(k in pt));
  assert(!missingJs.length, "Every JS t()/tp() family key exists in both languages", missingJs.slice(0, 12).join(", "));

  let browserMissing = [];
  try {
    browserMissing = await runBrowserParity(en, pt);
  } catch (err) {
    assert(false, "Browser i18n walk completed", String(err));
  }
  assert(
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
