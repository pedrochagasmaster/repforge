/**
 * Shared pass/fail check reporter for suites using the dominant output format:
 *   pass:   `  ✓ ${message}` to stdout (increments `passed`)
 *   fail:   `  ✗ ${message}` to stderr (pushes `message` onto `failures`), plus
 *           `    ${detail}` to stderr when `detail !== undefined` (strings print verbatim;
 *           other values are JSON-stringified and sliced to `maxDetail` characters)
 *   finish: `\n${name}: ${passed} passed, ${failures.length} failed` to stdout (or
 *           `\n${passed} passed, ${failures.length} failed` when `name` is empty/omitted),
 *           setting `process.exitCode = 1` when `failures.length > 0`.
 *
 *   const { check, failures, finish } = createChecker("P067 adaptive result");
 *   check(actual === expected, "values match", { actual, expected });
 *   finish();
 *
 * createChecker(name, options)
 *   name       optional summary prefix (default `""`).
 *   maxDetail  character cap applied to `JSON.stringify(detail)` on failure (default `2000`;
 *              pass `Infinity` for no truncation). String details are never truncated.
 *   out        sink for pass and summary lines (default `console.log`).
 *   err        sink for failure and detail lines (default `console.error`).
 *
 * Returns `{ check, failures, passed, finish }`:
 *   check(condition, message, detail)  records a pass or failure.
 *   failures                           mutable array of failure strings (suites may push caught errors).
 *   passed                             live getter for the passing check count.
 *   finish()                           prints the summary, sets `process.exitCode = 1` on failure,
 *                                      and returns `failures.length === 0`.
 */
export function createChecker(name = "", { maxDetail = 2000, out = console.log, err = console.error } = {}) {
  if (typeof name !== "string") throw new Error("createChecker: name must be a string");
  if (maxDetail !== Infinity && (!Number.isInteger(maxDetail) || maxDetail < 0)) {
    throw new Error(`createChecker: maxDetail must be a non-negative integer or Infinity, not ${JSON.stringify(maxDetail)}`);
  }
  if (typeof out !== "function") throw new Error("createChecker: out must be a function");
  if (typeof err !== "function") throw new Error("createChecker: err must be a function");

  const failures = [];
  let passed = 0;

  function check(condition, message, detail) {
    if (condition) {
      passed++;
      out(`  ✓ ${message}`);
      return;
    }
    failures.push(message);
    err(`  ✗ ${message}`);
    if (detail !== undefined) {
      const text = typeof detail === "string"
        ? detail
        : (JSON.stringify(detail) ?? String(detail));
      err(`    ${typeof detail === "string" || !Number.isFinite(maxDetail) ? text : text.slice(0, maxDetail)}`);
    }
  }

  function finish() {
    const prefix = name ? `${name}: ` : "";
    out(`\n${prefix}${passed} passed, ${failures.length} failed`);
    if (failures.length) process.exitCode = 1;
    return failures.length === 0;
  }

  return {
    check,
    failures,
    get passed() { return passed; },
    finish,
  };
}
