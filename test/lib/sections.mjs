/**
 * Named sections of a browser suite that CI runs as several commands side by side.
 *
 *   const runs = suiteSections(["draft", "finish"]);
 *   if (runs("draft")) await draftJourneys(browser);
 *
 * `node test/x.mjs` runs every section; `node test/x.mjs --only draft[,finish]` runs the named ones. test/ci.mjs checks
 * that test/suites.mjs schedules each declared section exactly once.
 */
export function suiteSections(sections, args = process.argv.slice(2)) {
  if (args.length && (args.length !== 2 || args[0] !== "--only" || !args[1])) throw new Error("Usage: [--only section[,section]]");
  const only = args.length ? args[1].split(",") : sections;
  const unknown = only.filter((name) => !sections.includes(name));
  if (unknown.length) throw new Error(`Unknown section ${unknown.join(", ")}; choose from ${sections.join(", ")}`);
  return (name) => {
    if (!sections.includes(name)) throw new Error(`Undeclared section: ${name}`);
    return only.includes(name);
  };
}
