// Fails when a spec has an operation, input, output field or enum choice that
// specs/coverage.json does not account for, or the file names one that is gone.
//
// An operation is one of:
//   "api"                      reached through beyond.api, typed from the spec
//   { "leftOut": "why" }       deliberately not exposed
//   { "name", "in", "out" }    has a handwritten method; every field is listed
// `in` and `out` are space-separated fields, as one string or a list of lines: `a.b`, `a.*.b`, `query:limit`,
// `header:ETag`, `status=active|failed`. `@Shape` or `data.@Shape` includes a
// shared list. `skip` maps a field we leave out to the reason.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

type Json = Record<string, unknown>;

export interface Operation {
  readonly inputs: ReadonlySet<string>;
  readonly outputs: ReadonlySet<string>;
  readonly errors: ReadonlySet<string>;
}

const root = resolve(import.meta.dirname, "..");
const methods = ["get", "put", "post", "patch", "delete"];

function object(value: unknown): Json {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

function list(value: unknown): Json[] {
  return Array.isArray(value) ? value.map(object) : [];
}

function read(path: string): Json {
  return object(JSON.parse(readFileSync(join(root, path), "utf8")));
}

export function operations(path: string): Map<string, Operation> {
  const document = read(path);

  function deref(node: Json): Json {
    const ref = node["$ref"];
    if (typeof ref !== "string") return node;
    let target: unknown = document;
    for (const key of ref.slice(2).split("/")) target = object(target)[key];
    return deref(object(target));
  }

  /** Adds the leaf fields and enum choices under `schema`. */
  function walk(schema: Json, at: string, into: Set<string>): void {
    const node = deref(schema);
    const before = into.size;
    let nested = false;
    for (const key of ["allOf", "oneOf", "anyOf"]) {
      for (const part of list(node[key])) {
        nested = true;
        walk(part, at, into);
      }
    }
    const choices: unknown = node["enum"];
    if (Array.isArray(choices) && node["type"] !== "boolean") {
      for (const choice of choices) {
        if (choice !== null) into.add(`${at || "body"}=${String(choice)}`);
      }
      return;
    }
    if (node["items"] !== undefined) {
      walk(object(node["items"]), at, into);
      return;
    }
    for (const [name, value] of Object.entries(object(node["properties"]))) {
      nested = true;
      walk(object(value), at ? `${at}.${name}` : name, into);
    }
    const extra = node["additionalProperties"];
    if (typeof extra === "object" && extra !== null) {
      nested = true;
      walk(object(extra), at ? `${at}.*` : "*", into);
    }
    if (!nested && into.size === before) into.add(at || "body");
  }

  function content(holder: Json, into: Set<string>): void {
    for (const media of Object.values(object(holder["content"]))) {
      walk(object(object(media)["schema"]), "", into);
    }
  }

  const found = new Map<string, Operation>();
  for (const [route, item] of Object.entries(object(document["paths"]))) {
    const shared = list(object(item)["parameters"]);
    for (const [method, value] of Object.entries(object(item))) {
      if (!methods.includes(method)) continue;
      const operation = object(value);
      const inputs = new Set<string>();
      const outputs = new Set<string>();
      const errors = new Set<string>();
      for (const raw of [...shared, ...list(operation["parameters"])]) {
        const parameter = deref(raw);
        walk(
          object(parameter["schema"]),
          `${String(parameter["in"])}:${String(parameter["name"])}`,
          inputs,
        );
      }
      content(deref(object(operation["requestBody"])), inputs);
      for (
        const [status, raw] of Object.entries(object(operation["responses"]))
      ) {
        const response = deref(object(raw));
        const into = /^[23]/.test(status) ? outputs : errors;
        content(response, into);
        for (const header of Object.keys(object(response["headers"]))) {
          into.add(`header:${header}`);
        }
      }
      found.set(`${method.toUpperCase()} ${route}`, {
        inputs,
        outputs,
        errors,
      });
    }
  }
  return found;
}

/**
 * The operations of one spec the SDK itself sends: those with their fields
 * listed. The rest are reached through `beyond.api` or left out.
 */
export function sentBySdk(spec: "platform" | "guest"): Set<string> {
  const listed = object(read("specs/coverage.json")[spec]);
  return new Set(
    Object.entries(listed)
      .filter(([, entry]) =>
        typeof entry === "object" && object(entry)["leftOut"] === undefined
      )
      .map(([name]) => name),
  );
}

function check(): void {
  const coverage = read("specs/coverage.json");
  const shapes = object(coverage["shapes"]);
  const problems: string[] = [];
  const usedShapes = new Set<string>();

  function expand(value: unknown, where: string, open: string[]): Set<string> {
    const fields = new Set<string>();
    const text: unknown = Array.isArray(value) ? value.join(" ") : value;
    if (typeof text !== "string") {
      problems.push(`${where}: expected fields, as a string or lines`);
      return fields;
    }
    for (const token of text.split(" ").filter(Boolean)) {
      const include = /^(.*?)@([A-Za-z]+)$/.exec(token);
      if (include) {
        const [, prefix = "", name = ""] = include;
        usedShapes.add(name);
        if (open.includes(name) || shapes[name] === undefined) {
          problems.push(`${where}: unknown or circular shape @${name}`);
          continue;
        }
        for (const field of expand(shapes[name], `@${name}`, [...open, name])) {
          fields.add(prefix + field);
        }
        continue;
      }
      const at = token.indexOf("=");
      if (at < 0) fields.add(token);
      else {
        for (const choice of token.slice(at + 1).split("|")) {
          fields.add(`${token.slice(0, at)}=${choice}`);
        }
      }
    }
    return fields;
  }

  const shared = expand(coverage["sharedInputs"], "sharedInputs", []);
  const errors = expand(coverage["errors"], "errors", []);
  const seenShared = new Set<string>();
  const seenErrors = new Set<string>();

  for (const spec of ["platform", "guest"]) {
    const actual = operations(`specs/${spec}.json`);
    const listed = object(coverage[spec]);
    for (const name of Object.keys(listed)) {
      if (!actual.has(name)) {
        problems.push(`${spec}: "${name}" is no longer in the spec`);
      }
    }
    for (const [name, operation] of actual) {
      const where = `${spec}: ${name}`;
      const entry = listed[name];
      if (entry === undefined) {
        problems.push(
          `${where}: new operation. Mark it "api", { "leftOut": "why" } or give it "name", "in" and "out"`,
        );
        continue;
      }
      if (entry === "api") continue;
      const handled = object(entry);
      if (typeof handled["leftOut"] === "string" && handled["leftOut"]) {
        continue;
      }
      const skip = object(handled["skip"]);
      for (const [field, why] of Object.entries(skip)) {
        if (typeof why !== "string" || !why) {
          problems.push(`${where}: "${field}" is left out without a reason`);
        }
        if (
          !operation.inputs.has(field) && !operation.outputs.has(field)
        ) problems.push(`${where}: skipped "${field}" is not in the spec`);
      }
      const sides = [
        ["input", "in", operation.inputs, shared],
        ["output", "out", operation.outputs, new Set<string>()],
      ] as const;
      for (const [side, key, spec_, common] of sides) {
        const ours = expand(handled[key], `${where} ${key}`, []);
        for (const field of spec_) {
          if (common.has(field)) seenShared.add(field);
          else if (!ours.has(field) && skip[field] === undefined) {
            const kind = field.includes("=") ? "enum choice" : "field";
            problems.push(`${where}: new ${side} ${kind} "${field}"`);
          }
        }
        for (const field of ours) {
          if (!spec_.has(field)) {
            problems.push(`${where}: ${side} "${field}" is not in the spec`);
          }
        }
      }
      for (const field of operation.errors) {
        seenErrors.add(field);
        if (!errors.has(field)) {
          problems.push(`${where}: new error field or choice "${field}"`);
        }
      }
    }
  }
  for (const field of shared) {
    if (!seenShared.has(field)) {
      problems.push(`sharedInputs: "${field}" is not in any handled operation`);
    }
  }
  for (const field of errors) {
    if (!seenErrors.has(field)) {
      problems.push(`errors: "${field}" is not in any handled operation`);
    }
  }
  for (const name of Object.keys(shapes)) {
    if (!usedShapes.has(name)) problems.push(`shape @${name} is not used`);
  }

  if (problems.length > 0) {
    console.error(
      `specs/coverage.json does not match the specs:\n${
        [...new Set(problems)].join("\n")
      }`,
    );
    process.exit(1);
  }
}

if (import.meta.main) check();
