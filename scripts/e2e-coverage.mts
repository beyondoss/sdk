// Which operations real test traffic reached. "The SDK has a method for it" is
// read from specs/coverage.json (it is handled by name) and from the SDK's own
// source (its path is written there), never from a list someone keeps.
import { globSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { methodsOf, operations } from "./coverage.mts";

const root = resolve(import.meta.dirname, "..");
const specs = ["platform", "guest"] as const;

/** `GET /v1/sandboxes/{sandbox_id}` for `GET /v1/sandboxes/abc`. */
export function operationsCalled(calls: readonly string[]): string[] {
  const templates = specs.flatMap((spec) => [
    ...operations(`specs/${spec}.json`).keys(),
  ]).map((name) => ({
    name,
    holes: name.split("{").length,
    pattern: new RegExp(`^${name.replaceAll(/\{\w+\}/g, "[^/]+")}$`),
  }))
    // A path written out in full wins over one with a hole in it.
    .toSorted((a, b) => a.holes - b.holes);
  const found = calls.map((call) =>
    templates.find(({ pattern }) => pattern.test(call))?.name
      ?? "outside the spec"
  );
  return [...new Set(found)].toSorted();
}

export function coverageGaps(
  called: ReadonlySet<string>,
): { uncalled: string[]; required: string[] } {
  const source = globSync("ts/src/core/**/*.ts", { cwd: root })
    .map((file) => readFileSync(join(root, file), "utf8"))
    .join("\n");
  const uncalled: string[] = [];
  const required: string[] = [];
  for (const spec of specs) {
    const methods = methodsOf(spec);
    for (const name of operations(`specs/${spec}.json`).keys()) {
      if (called.has(name)) continue;
      uncalled.push(name);
      const path = name.slice(name.indexOf(" ") + 1);
      if (methods.has(name) && source.includes(`"${path}"`)) {
        required.push(name);
      }
    }
  }
  return { uncalled, required };
}
