/**
 * Shape contracts for results that cross a module boundary (Plan 088, packet C3).
 *
 * A spec describes what a producer returns today. Objects are closed by default: a field the producer
 * starts returning, or stops returning, fails the contract until the contract is updated with it.
 *
 *   import { assertShape, object, arrayOf, oneOf, literal, record, declaredPaths } from "./lib/shape.mjs";
 *   const Entry = object({ id: "string", sets: arrayOf("integer") }, { note: oneOf("string", "null") });
 *   const seen = new Set();
 *   assertShape(value, Entry, { seen });            // throws ShapeError naming the path on a mismatch
 *   [...declaredPaths(Entry)].filter((p) => !seen.has(p)); // declared paths no fixture reached
 *
 * Primitive specs are strings: "string", "text" (non-empty string), "number" (finite), "integer", "boolean",
 * "null", "undefined" (a key present with no value), "any". `oneOf` takes alternatives; `literal` takes allowed values; `arrayOf(spec, { min, max })`;
 * `record(valueSpec)` is an object used as a map; `object(required, optional, { open })`.
 * Paths are abstract: `$.a.b`, `$.list[]`, `$.map{}`, so `seen` counts a field once however many items carry it.
 */
export class ShapeError extends Error {
  constructor(path, message) {
    super(`${path}: ${message}`);
    this.name = "ShapeError";
    this.path = path;
  }
}

const PRIMITIVES = {
  string: (value) => typeof value === "string",
  text: (value) => typeof value === "string" && value.length > 0,
  number: (value) => Number.isFinite(value),
  integer: (value) => Number.isSafeInteger(value),
  boolean: (value) => typeof value === "boolean",
  null: (value) => value === null,
  undefined: (value) => value === undefined,
  any: () => true,
};

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const describe = (value) => value === null ? "null" : Array.isArray(value) ? "array" : typeof value;

export function literal(...values) {
  if (!values.length) throw new Error("literal: give at least one value");
  return { kind: "literal", values };
}
export function oneOf(...specs) {
  if (specs.length < 2) throw new Error("oneOf: give at least two alternatives");
  specs.forEach(check);
  return { kind: "oneOf", specs };
}
export function arrayOf(spec, { min = 0, max = Infinity } = {}) {
  check(spec);
  return { kind: "array", spec, min, max };
}
export function record(spec) {
  check(spec);
  return { kind: "record", spec };
}
export function object(required = {}, optional = {}, { open = false } = {}) {
  for (const key of Object.keys(required)) if (Object.hasOwn(optional, key)) throw new Error(`object: ${key} is both required and optional`);
  Object.values(required).forEach(check);
  Object.values(optional).forEach(check);
  return { kind: "object", required, optional, open };
}

function check(spec) {
  if (typeof spec === "string") {
    if (!Object.hasOwn(PRIMITIVES, spec)) throw new Error(`unknown primitive spec ${JSON.stringify(spec)}`);
    return;
  }
  if (!spec || typeof spec !== "object" || !["literal", "oneOf", "array", "record", "object"].includes(spec.kind)) {
    throw new Error(`not a shape spec: ${JSON.stringify(spec)}`);
  }
}

function validate(value, spec, path, seen) {
  if (typeof spec === "string") {
    if (!PRIMITIVES[spec](value)) throw new ShapeError(path, `expected ${spec}, got ${describe(value)} ${JSON.stringify(value)?.slice(0, 80)}`);
    return;
  }
  switch (spec.kind) {
    case "literal":
      if (!spec.values.some((allowed) => Object.is(allowed, value))) {
        throw new ShapeError(path, `expected one of ${JSON.stringify(spec.values)}, got ${JSON.stringify(value)}`);
      }
      return;
    case "oneOf": {
      const errors = [];
      for (const alternative of spec.specs) {
        const local = new Set();
        try {
          validate(value, alternative, path, local);
          for (const entry of local) seen.add(entry);
          return;
        } catch (error) {
          if (!(error instanceof ShapeError)) throw error;
          errors.push(error.message);
        }
      }
      throw new ShapeError(path, `matched no alternative:\n    ${errors.join("\n    ")}`);
    }
    case "array":
      if (!Array.isArray(value)) throw new ShapeError(path, `expected array, got ${describe(value)}`);
      if (value.length < spec.min) throw new ShapeError(path, `expected at least ${spec.min} item(s), got ${value.length}`);
      if (value.length > spec.max) throw new ShapeError(path, `expected at most ${spec.max} item(s), got ${value.length}`);
      value.forEach((item) => validate(item, spec.spec, `${path}[]`, seen));
      return;
    case "record":
      if (!isPlainObject(value)) throw new ShapeError(path, `expected object map, got ${describe(value)}`);
      for (const item of Object.values(value)) validate(item, spec.spec, `${path}{}`, seen);
      return;
    case "object": {
      if (!isPlainObject(value)) throw new ShapeError(path, `expected object, got ${describe(value)}`);
      for (const [key, inner] of Object.entries(spec.required)) {
        if (!Object.hasOwn(value, key)) throw new ShapeError(`${path}.${key}`, "required field is missing");
        seen.add(`${path}.${key}`);
        validate(value[key], inner, `${path}.${key}`, seen);
      }
      for (const [key, item] of Object.entries(value)) {
        if (Object.hasOwn(spec.required, key)) continue;
        if (Object.hasOwn(spec.optional, key)) {
          seen.add(`${path}.${key}`);
          validate(item, spec.optional[key], `${path}.${key}`, seen);
        } else if (!spec.open) {
          throw new ShapeError(`${path}.${key}`, "field is not in the contract");
        }
      }
      return;
    }
    default:
      throw new Error(`not a shape spec: ${JSON.stringify(spec)}`);
  }
}

/** Throws a ShapeError naming the first path that does not match. Adds every field path it visits to `seen`. */
export function assertShape(value, spec, { path = "$", seen = new Set() } = {}) {
  check(spec);
  validate(value, spec, path, seen);
  return seen;
}

/** True when `value` matches; never throws a ShapeError. */
export function matchesShape(value, spec) {
  try {
    assertShape(value, spec);
    return true;
  } catch (error) {
    if (error instanceof ShapeError) return false;
    throw error;
  }
}

/** Every field path the spec declares, in the notation `seen` uses. */
export function declaredPaths(spec, path = "$", out = new Set()) {
  if (typeof spec === "string" || spec.kind === "literal") return out;
  if (spec.kind === "oneOf") spec.specs.forEach((inner) => declaredPaths(inner, path, out));
  else if (spec.kind === "array") declaredPaths(spec.spec, `${path}[]`, out);
  else if (spec.kind === "record") declaredPaths(spec.spec, `${path}{}`, out);
  else if (spec.kind === "object") {
    for (const [key, inner] of [...Object.entries(spec.required), ...Object.entries(spec.optional)]) {
      out.add(`${path}.${key}`);
      declaredPaths(inner, `${path}.${key}`, out);
    }
  }
  return out;
}

/** Declared paths no validated value reached: a contract field the fixtures never exercise. */
export function unseenPaths(spec, seen, path = "$") {
  return [...declaredPaths(spec, path)].filter((entry) => !seen.has(entry)).sort();
}

/**
 * The negative control: each mutation of a known-good value must fail the contract. A mutation is
 * `[label, (clone) => void]`; it edits a deep clone in place. Returns the labels of mutations the contract accepted.
 */
export function acceptedMutations(value, spec, mutations) {
  const accepted = [];
  for (const [label, mutate] of mutations) {
    const clone = structuredClone(value);
    mutate(clone);
    if (matchesShape(clone, spec)) accepted.push(label);
  }
  return accepted;
}
