/** `--help` for a tool: its own header comment, so the usage has one source and asking for it never starts the tool. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The first comment of a source file, without its comment marks. */
export function headerComment(source) {
  const text = source.replace(/^#!.*\n/, "").trimStart();
  const block = /^\/\*\*?([\s\S]*?)\*\//.exec(text)?.[1];
  const lines = block === undefined ? /^(?:\/\/.*\n?)*/.exec(text)[0].split("\n").map((line) => line.replace(/^\/\/ ?/, ""))
    : block.split("\n").map((line) => line.replace(/^\s*\* ?/, ""));
  return lines.join("\n").trim();
}

/** Prints the header and returns true when the command line asks for help. */
export function askedForHelp(url, argv = process.argv.slice(2)) {
  if (!argv.includes("--help") && !argv.includes("-h")) return false;
  console.log(headerComment(readFileSync(fileURLToPath(url), "utf8")));
  return true;
}
