// Runs the end-to-end tests. A missing key or an empty test folder is a
// failure, so this can never pass without having tested anything.
import { spawnSync } from "node:child_process";
import { existsSync, globSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

if (!process.env["BEYOND_API_KEY"]) {
  fail(
    "BEYOND_API_KEY is not set. Copy .env.example to .env and add your key.",
  );
}
const tests = globSync("ts/e2e/**/*.test.ts");
if (tests.length === 0) fail("There are no end-to-end tests in ts/e2e yet.");

// One file at a time: each keeps to a few sandboxes, and the account is shared.
const { status } = spawnSync(
  process.execPath,
  ["--test", "--test-concurrency=1", ...tests],
  { stdio: "inherit" },
);
process.exit(status ?? 1);
