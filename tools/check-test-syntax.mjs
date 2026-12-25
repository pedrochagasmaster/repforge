#!/usr/bin/env node
/**
 * Syntax gate for every test, tool and script file: nested runners and regression fixtures too, not just a shallow glob.
 *
 *   node tools/check-test-syntax.mjs            every tracked or new file under test/, tools/ and scripts/
 *   node tools/check-test-syntax.mjs <file>...  only these files
 *
 * One process parses all the modules, because starting `node --check` once per file cost about 35 ms each. A file that
 * does not parse goes to `node --check`, whose verdict and message stand.
 */
import { existsSync, readFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const inventory = () => execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", "test", "tools", "scripts"], { encoding: "utf8" })
  .split("\0").filter((file) => /\.(mjs|js)$/.test(file) && existsSync(file));

/** True when V8 parses the file as a module. A .js file's goal depends on its package.json, so node decides that one. */
function parsesAsModule(file) {
  if (!file.endsWith(".mjs")) return false;
  const source = readFileSync(file, "utf8");
  try { return Boolean(new vm.SourceTextModule(source, { identifier: file })); }
  catch (error) {
    if (error instanceof SyntaxError) return false;
    throw error;
  }
}

function main(named) {
  const files = [...new Set(named.length ? named : inventory())].sort();
  let failed = 0;
  for (const file of files) {
    if (parsesAsModule(file)) continue;
    const result = spawnSync(process.execPath, ["--check", file], { stdio: "inherit" });
    if (result.status !== 0) { console.error(`Syntax failed: ${file}`); failed++; }
  }
  console.log(`Syntax: ${files.length} test/tool/script files, ${failed} failures`);
  return failed ? 1 : 0;
}

// vm.SourceTextModule exists only behind this flag, so the gate starts itself once with it.
process.exitCode = vm.SourceTextModule
  ? main(process.argv.slice(2))
  : spawnSync(process.execPath, ["--experimental-vm-modules", "--disable-warning=ExperimentalWarning", fileURLToPath(import.meta.url), ...process.argv.slice(2)], { stdio: "inherit" }).status ?? 1;
