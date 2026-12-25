// Refuses comments that switch a checker off. The linter cannot police its own
// disable comments, so this reads the sources itself.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const directive =
  /(?:\/\/|\/\*)[\s*]*(?:@ts-(?:ignore|expect-error|nocheck)|(?:oxlint|eslint)-(?:disable|enable)|(?:dprint|biome)-ignore)/;

const files = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
  { encoding: "utf8" },
)
  .split("\0")
  .filter((file) => /\.[cm]?[jt]sx?$/.test(file));

const found = files.flatMap((file) =>
  readFileSync(file, "utf8")
    .split("\n")
    .flatMap((line, index) =>
      directive.test(line) ? [`${file}:${index + 1}: ${line.trim()}`] : []
    )
);

if (found.length > 0) {
  console.error(`Ignore comments are not allowed:\n${found.join("\n")}`);
  process.exit(1);
}
