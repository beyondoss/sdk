// Which operations real test traffic reached. What the SDK must have reached is
// read from specs/coverage.json, never from a list someone keeps.
import { operations, sentBySdk } from "./coverage.mts";

const specs = ["platform", "guest"] as const;
type Spec = (typeof specs)[number];

/** Both documents have a `/v1/logs`, so a sandbox's operations say so. */
const named = (spec: Spec, name: string) =>
  spec === "guest" ? `guest ${name}` : name;

/**
 * `GET /v1/sandboxes/{sandbox_id}` for `GET /v1/sandboxes/abc`. A call to a
 * sandbox starts with `guest `.
 */
export function operationsCalled(calls: readonly string[]): string[] {
  const templates = specs.flatMap((spec) =>
    [...operations(`specs/${spec}.json`).keys()].map((name) => ({
      name: named(spec, name),
      holes: name.split("{").length,
      pattern: new RegExp(
        `^${named(spec, name).replaceAll(/\{\w+\}/g, "[^/]+")}$`,
      ),
    }))
  )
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
  const uncalled: string[] = [];
  const required: string[] = [];
  for (const spec of specs) {
    const ours = sentBySdk(spec);
    for (const name of operations(`specs/${spec}.json`).keys()) {
      if (called.has(named(spec, name))) continue;
      // The engine reads a sandbox's logs with GET, or with POST when that suits.
      if (
        spec === "guest" && name.startsWith("GET /v1/logs")
        && called.has(named(spec, name.replace("GET", "POST")))
      ) continue;
      uncalled.push(named(spec, name));
      if (ours.has(name)) required.push(named(spec, name));
    }
  }
  return { uncalled, required };
}
