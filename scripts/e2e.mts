// Runs the end-to-end tests in one process, writes e2e-report.json and says
// which operations no test called. A missing key or no test is a failure, so
// this can never pass without having tested anything.
//
//   node scripts/e2e.mts [file words…] [--name <pattern>]… [--seed <n>]
import { execFileSync } from "node:child_process";
import { existsSync, globSync, readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { run } from "node:test";
import { spec } from "node:test/reporters";
import { parseArgs } from "node:util";
import { PYTHON, SDK } from "../ts/e2e/kit/mode.ts";
import { run as runId } from "../ts/e2e/kit/names.ts";
import { driveTests } from "../ts/e2e/kit/python/hook.ts";
import { NOT_FOR_PYTHON } from "../ts/e2e/kit/python/skipped.ts";
import { records } from "../ts/e2e/kit/report.ts";
import { coverageGaps, operationsCalled } from "./e2e-coverage.mts";

if (existsSync(".env")) process.loadEnvFile(".env");

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    name: { type: "string", multiple: true },
    seed: { type: "string" },
  },
});

for (const name of ["BEYOND_API_KEY", "BEYOND_BASE_URL"]) {
  if (!process.env[name]) {
    fail(`${name} is not set. Copy .env.example to .env and fill it in.`);
  }
}
if (values.seed !== undefined) process.env["BEYOND_E2E_SEED"] = values.seed;

const files = globSync("ts/e2e/**/*.test.ts")
  .filter((file) =>
    positionals.length === 0
    || positionals.some((word) => basename(file).includes(word))
  )
  .toSorted();
if (files.length === 0) fail("No test file in ts/e2e matches.");
const whole = positionals.length === 0 && values.name === undefined;

function git(...args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function commit(): string {
  const dirty = git("status", "--porcelain") === "" ? "" : "-dirty";
  return git("rev-parse", "HEAD") + dirty;
}

/** The version of the SDK under test. */
function sdkVersion(): string {
  const manifest: unknown = JSON.parse(
    readFileSync("ts/package.json", "utf8"),
  );
  if (
    typeof manifest !== "object" || manifest === null
    || !("version" in manifest) || typeof manifest.version !== "string"
  ) fail("ts/package.json has no version.");
  return manifest.version;
}

if (PYTHON) {
  // The tests drive the package as installed from this folder.
  execFileSync("uv", ["sync", "--locked", "--project", "py"], {
    stdio: "inherit",
  });
  driveTests();
}
console.log(`run ${runId} against ${SDK}`);
const startedAt = new Date();
const stream = run({
  files: files.map((file) => resolve(file)),
  isolation: "none",
  // Every test starts at once; the kit lets them in as sandboxes free up.
  concurrency: 10_000,
  ...(values.name === undefined ? {} : { testNamePatterns: values.name }),
});
let passed = false;
let failed = 0;
stream.on("test:summary", (summary) => {
  passed = summary.success;
  // The last summary is the whole run's. It also counts a test that failed
  // before it began, such as one that needs more sandboxes than the run allows.
  failed = summary.counts.tests - summary.counts.passed
    - summary.counts.skipped;
});
const counted = (result: string) =>
  records.filter((each) => each.result === result);
stream.on("end", () => {
  const tests = records.map(({ calls, ...record }) => ({
    ...record,
    operations: operationsCalled(calls),
  }));
  const reasons = new Map<string, number>();
  for (const { reason = "" } of counted("skip")) {
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  }
  if (PYTHON) {
    // Said every time, so that none of them is forgotten.
    console.log("\nTests of TypeScript alone, by name:");
    for (const [name, why] of NOT_FOR_PYTHON) console.log(`  ${name}: ${why}`);
  }
  console.log(
    `\n${SDK}: ${counted("pass").length} passed, ${failed} failed, ${
      counted("skip").length
    } skipped${
      [...reasons].map(([why, count]) => `\n  ${count}  ${why}`).join("")
    }`,
  );
  writeFileSync(
    "e2e-report.json",
    `${
      JSON.stringify(
        {
          sdk: sdkVersion(),
          language: SDK,
          commit: commit(),
          run: runId,
          startedAt,
          ms: Date.now() - startedAt.getTime(),
          whole,
          tests,
        },
        null,
        2,
      )
    }\n`,
  );
  const gaps = coverageGaps(new Set(tests.flatMap((t) => t.operations)));
  console.log(
    `\nOperations no test called (${gaps.uncalled.length}):\n  ${
      gaps.uncalled.join("\n  ")
    }`,
  );
  if (gaps.required.length > 0) {
    console.log(
      `\nThe SDK sends these and no test called them:\n  ${
        gaps.required.join("\n  ")
      }`,
    );
  }
  const ok = passed && records.length > 0
    && (!whole || gaps.required.length === 0);
  if (records.length === 0) console.error("No test ran.");
  process.exitCode = ok ? 0 : 1;
});
stream.compose(spec).pipe(process.stdout);
