// Packs the built package and fails on anything that should not be in it, or
// that is missing or older than the source. Run it through `mise run pack:ts`,
// which installs and builds first.
import { execFileSync } from "node:child_process";
import { globSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const ts = resolve(import.meta.dirname, "..", "ts");

const expected = [
  "GUIDE.md",
  "LICENSE",
  "README.md",
  "SECURITY-LIMITS.md",
  "dist/index.d.mts",
  "dist/index.mjs",
  "dist/tools.d.mts",
  "dist/tools.mjs",
  "llms.txt",
  "package.json",
];
/** What both entry points share, named by the build. */
const shared = /^dist\/[\w-]+-[\w-]{8}\.(d\.mts|mjs)$/;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const changed = Math.max(
  ...globSync("src/**/*.ts", { cwd: ts }).map((file) =>
    statSync(join(ts, file)).mtimeMs
  ),
);
for (const file of expected.filter((name) => name.startsWith("dist/"))) {
  const built = statSync(join(ts, file), { throwIfNoEntry: false });
  if (built === undefined) fail(`${file} is missing: build first.`);
  if (built.mtimeMs < changed) {
    fail(`${file} is older than the source: build first.`);
  }
}

const answer: unknown = JSON.parse(
  execFileSync("npm", ["pack", "--json", "--ignore-scripts"], {
    cwd: ts,
    encoding: "utf8",
  }),
);
const packed: unknown = Array.isArray(answer) ? answer[0] : undefined;
if (
  typeof packed !== "object" || packed === null || !("files" in packed)
  || !Array.isArray(packed.files) || !("filename" in packed)
) fail("npm pack did not say what it packed.");

const files = packed.files.map((file: unknown) =>
  typeof file === "object" && file !== null && "path" in file
    ? String(file.path)
    : fail("npm pack named a file without a path.")
).toSorted();
console.log(files.join("\n"));

const extra = files.filter((file) =>
  !expected.includes(file) && !shared.test(file)
);
const missing = expected.filter((file) => !files.includes(file));
if (extra.length > 0) fail(`Not expected: ${extra.join(", ")}`);
if (missing.length > 0) fail(`Missing: ${missing.join(", ")}`);
console.log(`\nts/${String(packed.filename)}`);
