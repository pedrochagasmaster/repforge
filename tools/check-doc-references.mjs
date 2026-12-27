#!/usr/bin/env node
// node tools/check-doc-references.mjs --base <commit>   verify that document removals leave no working-tree references behind
// node tools/check-doc-references.mjs --all             scan every living markdown document for dead repository path references
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { basename, dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { askedForHelp } from "./usage.mjs";

export const ALL_SCAN_EXCLUSIONS = Object.freeze({
  docPrefixes: Object.freeze([
    "plans/",
    "docs/design/",
    "docs/evals/",
    ".agents/",
    ".claude/",
    "docs/agents/handoff/",
    "docs/agents/prompts/",
  ]),
  docFiles: Object.freeze([]),
  // Generated, runtime, archive-internal, or explicitly planned-not-built paths.
  ignoredPaths: Object.freeze([
    "posthog-config.js",
    "package.json",
    "evidence.json",
    "node_modules",
    "programlab/build-manifest.json",
    "studio/sw.js",
    // Planned, not yet written: the trainer-loop field test (docs/field-tests/trainer-loop-2026-12/README.md) creates
    // its results.md when it runs. References are matched as written, so the bare name is listed; remove it with the file.
    "results.md",
  ]),
  ignoredPrefixes: Object.freeze([
    ".ci-results/",
    "dist/",
    "dist-studio/",
    "node_modules/",
    "tools/program-import-eval/reports/runs/",
  ]),
});

const KNOWN_TOP_DIRS = new Set([
  "assets",
  "docs",
  "icons",
  "plans",
  "scripts",
  "services",
  "studio",
  "test",
  "tools",
  "vendor",
  ".github",
  ".claude",
  ".agents",
]);

const SLASH_EXT_RE = /\.(?:md|mjs|cjs|js|ts|html|css|json|webmanifest|ya?ml|toml|py|sh|txt|csv|tsv|png|jpg|jpeg|webp|gif|svg|ico|patch|sql)$/i;
const BARE_CODE_EXT_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]*\.(?:md|mjs|cjs|js|html|css|sh|py)$/i;
const EXCLUDED_DOC_FILES = new Set(ALL_SCAN_EXCLUSIONS.docFiles);
const IGNORED_PATHS = new Set(ALL_SCAN_EXCLUSIONS.ignoredPaths);

function isExcludedDoc(file) {
  return EXCLUDED_DOC_FILES.has(file) ||
    ALL_SCAN_EXCLUSIONS.docPrefixes.some((prefix) => file.startsWith(prefix));
}

function isIgnoredReference(ref) {
  if (!ref) return true;
  if (/^(?:https?:|mailto:|tel:|data:|file:|#)/i.test(ref)) return true;
  if (ref.startsWith("/")) return true;
  if (/[<>*?\[\]$]/.test(ref)) return true;
  if (/\bNNN\b|0XX|XX\b|WIDTHxHEIGHT|\.\.\./.test(ref)) return true;
  if (/^(?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|app|pages\.dev)(?:\/|$)/i.test(ref)) return true;
  if (/^localhost(?::\d+)?(?:\/|$)/i.test(ref)) return true;
  const trimmed = ref.replace(/\/+$/, "");
  if (trimmed.split("/").includes("node_modules")) return true; // installed packages: absent in a fresh checkout
  if (IGNORED_PATHS.has(ref) || IGNORED_PATHS.has(trimmed)) return true;
  if (trimmed === "dist" || trimmed === "dist-studio" || trimmed === ".ci-results") return true;
  return ALL_SCAN_EXCLUSIONS.ignoredPrefixes.some(
    (prefix) => ref.startsWith(prefix) || ref.includes(`/${prefix}`) || trimmed === prefix.replace(/\/+$/, ""),
  );
}

function expandBraces(value) {
  const match = value.match(/^(.*)\{([^{}]+)\}(.*)$/);
  if (!match) return [value];
  const [, pre, inner, post] = match;
  return inner.split(",").flatMap((part) => expandBraces(`${pre}${part.trim()}${post}`));
}

export function removedReferences(file, text, removed) {
  const problems = [];
  for (const [index, line] of text.split("\n").entries()) {
    const paths = line.match(/(?:\.\.\/|\.\/)?[\w.-]+(?:\/[\w.-]+)*\.(?:md|mjs|html|json|py|txt|csv|png|jpg|webp|patch)/g) || [];
    for (const path of new Set(paths)) {
      const relative = posix.normalize(posix.join(posix.dirname(file), path));
      const target = removed.has(path) ? path : removed.has(relative) ? relative : null;
      if (target) problems.push(`${file}:${index + 1}: reference to removed ${target}`);
    }
  }
  return problems;
}

export function checkRemovedReferences(root, base) {
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  const removed = new Set(git("diff", "--no-renames", "--name-only", "--diff-filter=D", "-z", base, "--").split("\0").filter(Boolean));
  const files = new Set(git("ls-files", "--cached", "--others", "--exclude-standard", "-z").split("\0").filter(Boolean));
  const problems = [];
  for (const file of files) {
    if (removed.has(file) || !/\.(?:md|mjs|js|html|json|ya?ml|py|sh|txt|csv|tsv)$/.test(file)) continue;
    const path = join(root, file);
    if (!existsSync(path)) continue;
    problems.push(...removedReferences(file, readFileSync(path, "utf8"), removed));
  }
  return { removed: removed.size, problems };
}

export function checkAllDocReferences(root) {
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  const tracked = git("ls-files", "-z").split("\0").filter(Boolean);
  const trackedBasenames = new Set(tracked.map((file) => basename(file)));
  const mdFiles = tracked.filter((file) => file.endsWith(".md") && !isExcludedDoc(file));
  const problems = [];
  let checked = 0;

  for (const file of mdFiles) {
    const fullPath = join(root, file);
    if (!existsSync(fullPath)) continue;
    const lines = readFileSync(fullPath, "utf8").split("\n");
    let inFence = false;
    let fenceLang = "";

    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      if (/^\s*```/.test(line)) {
        if (!inFence) {
          inFence = true;
          fenceLang = line.trim().slice(3).trim().toLowerCase();
        } else {
          inFence = false;
          fenceLang = "";
        }
        continue;
      }

      if (inFence) {
        if (fenceLang === "" || fenceLang === "sh" || fenceLang === "bash" || fenceLang === "shell") {
          for (const match of line.matchAll(/(?:^|[\s"'`(=])((?:assets|docs|icons|plans|scripts|services|studio|test|tools|vendor|\.github|\.claude|\.agents)\/[A-Za-z0-9_.\/-]+)/g)) {
            const ref = match[1].replace(/[.,;:)'"`]+$/, "").replace(/\/+$/, "");
            if (isIgnoredReference(ref)) continue;
            checked += 1;
            if (!existsSync(join(root, ref)) && !existsSync(resolve(root, dirname(file), ref))) {
              problems.push(`${file}:${index + 1} → ${ref}`);
            }
          }
        }
        continue;
      }

      const linkRanges = [];
      for (const match of line.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+[^)]*)?\)/g)) {
        linkRanges.push([match.index, match.index + match[0].length]);
        const raw = match[1].split(/[?#]/)[0];
        if (isIgnoredReference(raw)) continue;
        for (const expanded of expandBraces(raw)) {
          if (isIgnoredReference(expanded)) continue;
          checked += 1;
          const target = resolve(root, dirname(file), expanded.replace(/\/+$/, ""));
          if (!existsSync(target)) {
            problems.push(`${file}:${index + 1} → ${expanded}`);
          }
        }
      }

      for (const match of line.matchAll(/`([^`]+)`/g)) {
        const insideLink = linkRanges.some(([start, end]) => match.index >= start && match.index + match[0].length <= end);
        if (insideLink) continue;
        const code = match[1].trim();
        const tokens = code.includes(" ") ? code.split(/[\s,;()'"=]+/).filter(Boolean) : [code];
        for (const rawToken of tokens) {
          const clean = rawToken.split(/[?#]/)[0].replace(/[.,;:]+$/, "");
          if (!clean || clean.startsWith("-")) continue;
          for (const expanded of expandBraces(clean)) {
            if (isIgnoredReference(expanded)) continue;
            const noTrail = expanded.replace(/\/+$/, "");
            if (expanded.includes("/")) {
              const firstSeg = noTrail.split("/")[0];
              const isRepoSlash = KNOWN_TOP_DIRS.has(firstSeg) || firstSeg === "." || firstSeg === ".." || SLASH_EXT_RE.test(noTrail);
              if (!isRepoSlash) continue;
              checked += 1;
              const exists = existsSync(join(root, noTrail)) || existsSync(resolve(root, dirname(file), noTrail));
              if (!exists) {
                problems.push(`${file}:${index + 1} → ${expanded}`);
              }
            } else if (BARE_CODE_EXT_RE.test(expanded)) {
              checked += 1;
              const exists = existsSync(join(root, expanded)) ||
                existsSync(resolve(root, dirname(file), expanded)) ||
                trackedBasenames.has(expanded);
              if (!exists) {
                problems.push(`${file}:${index + 1} → ${expanded}`);
              }
            }
          }
        }
      }
    }
  }

  return { files: mdFiles.length, checked, problems };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  if (askedForHelp(import.meta.url)) process.exit(0);
  if (process.argv.includes("--all")) {
    const result = checkAllDocReferences(root);
    for (const problem of result.problems) console.error(problem);
    if (result.problems.length) {
      process.exitCode = 1;
    } else {
      console.log(`Checked ${result.checked} references across ${result.files} documents`);
    }
  } else {
    const base = process.argv[process.argv.indexOf("--base") + 1];
    if (!process.argv.includes("--base") || !base) {
      console.error("Usage: node tools/check-doc-references.mjs --base <commit> | --all");
      process.exit(1);
    }
    const result = checkRemovedReferences(root, base);
    for (const problem of result.problems) console.error(problem);
    console.log(`Checked references to ${result.removed} removed files`);
    process.exitCode = result.problems.length ? 1 : 0;
  }
}
