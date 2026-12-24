// Fails unless every `@example` of the public types and every `ts` block of the
// guide compiles.
import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { ts, writeExamples } from "./examples.mts";

const { folder, examples } = writeExamples();
let problems = "";
try {
  writeFileSync(
    join(folder, "tsconfig.json"),
    JSON.stringify({
      extends: "../tsconfig.json",
      // An example shows a value and stops there, and may import a type.
      compilerOptions: {
        noUnusedLocals: false,
        verbatimModuleSyntax: false,
        isolatedModules: false,
        paths: {
          "@beyond.dev/sdk": ["../src/index.ts"],
          "@beyond.dev/sdk/tools": ["../src/tools.ts"],
        },
      },
      include: [".", "../src/**/*.d.ts"],
    }),
  );
  const run = spawnSync(
    join(ts, "node_modules", ".bin", "tsc"),
    ["-p", basename(folder), "--pretty", "false"],
    { cwd: ts, encoding: "utf8" },
  );
  if (run.error) throw run.error;
  if (run.status !== 0) {
    problems = run.stdout.replaceAll(
      /^[^\s(]*?(\d+)\.ts\((\d+),\d+\)/gm,
      (_, index: string, line: string) =>
        `${examples[Number(index)]?.at} (line ${line} of the module)`,
    );
  }
} finally {
  rmSync(folder, { recursive: true, force: true });
}

if (problems !== "") {
  console.error(problems);
  process.exit(1);
}
console.log(`${examples.length} examples compile`);
