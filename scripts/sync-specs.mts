// Takes Beyond's current OpenAPI documents, regenerates the types and says what
// that changed. The daily workflow runs it and opens a pull request.
//
//   node scripts/sync-specs.mts --from <API address or folder> [--report <file>]
//
// A folder holds `platform.json` and `guest.json`. Nothing is written unless
// both documents arrive and look like OpenAPI. It needs `mise run install:ts`.
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const root = resolve(import.meta.dirname, "..");

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const { values } = parseArgs({
  options: { from: { type: "string" }, report: { type: "string" } },
});
const from = values.from ?? fail("Say where from: --from <address or folder>.");

async function take(served: string, file: string): Promise<string> {
  let text: string;
  if (from.startsWith("https://")) {
    const address = new URL(served, from);
    const response = await fetch(address, {
      signal: AbortSignal.timeout(60_000),
      redirect: "error",
    });
    if (!response.ok) fail(`${address.href} answered ${response.status}.`);
    text = await response.text();
  } else {
    text = readFileSync(join(resolve(from), file), "utf8");
  }
  const document: unknown = JSON.parse(text);
  if (
    typeof document !== "object" || document === null
    || !("openapi" in document) || !("paths" in document)
    || typeof document.paths !== "object" || document.paths === null
    || Object.keys(document.paths).length === 0
  ) fail(`${file} from ${from} is not an OpenAPI document with operations.`);
  return text;
}

const taken = [
  ["specs/platform.json", await take("/openapi.json", "platform.json")],
  ["specs/guest.json", await take("/sandbox/openapi.json", "guest.json")],
] as const;
const changed = taken.filter(([path, text]) =>
  readFileSync(join(root, path), "utf8") !== text
);

function note(name: string, value: string): void {
  const file = process.env["GITHUB_OUTPUT"];
  if (file !== undefined) appendFileSync(file, `${name}=${value}\n`);
}

note("changed", String(changed.length > 0));
if (changed.length === 0) {
  console.log("The API has not changed.");
  process.exit(0);
}
for (const [path, text] of changed) writeFileSync(join(root, path), text);
execFileSync("node", ["ts/tools/generate/generate.mts"], {
  cwd: root,
  stdio: "inherit",
});

/** A check's answer, indented so that nothing in it is read as Markdown. */
function check(
  title: string,
  command: string,
  args: string[],
  cwd = root,
): string {
  const ran = spawnSync(command, args, { cwd, encoding: "utf8" });
  if (ran.error) fail(`${command}: ${ran.error.message}`);
  const said = `${ran.stdout}${ran.stderr}`.trim();
  const verdict = ran.status === 0 ? "passes" : "fails";
  const block = said === ""
    ? ""
    : `\n${said.slice(0, 20_000).replaceAll(/^/gm, "    ")}\n`;
  return `### ${title}: ${verdict}\n${block}`;
}

// Python's generator stops on some changes, such as a removed secret field. The
// report says so, and the rest of the change still goes out.
const uv = ["run", "--locked", "python"];
const py = join(root, "py");
const python = [
  check("Python code", "uv", [...uv, "tools/generate"], py),
  check("Python sync client", "uv", [
    ...uv,
    "tools/sync_twin.py",
    "src/beyond_sdk/_async",
    "src/beyond_sdk/_sync",
    "--names",
    "tools/sync_names.txt",
  ], py),
];

const stat = execFileSync(
  "git",
  ["diff", "--stat", "--", "specs", "ts/src/generated", "py"],
  { cwd: root, encoding: "utf8" },
);
const report = [
  "Beyond's API changed. This takes the new documents and regenerates the types.",
  "`beyond.api` has the change already. Before merging, account for every line",
  "below in `specs/coverage.json` and the SDK, then run `mise run check:ts` and",
  "`mise run check:py`.",
  "Checks do not start by themselves on this pull request.",
  "",
  stat.trimEnd().replaceAll(/^/gm, "    "),
  "",
  check("Spec coverage", "node", ["scripts/coverage.mts"]),
  check("Types", "ts/node_modules/.bin/tsc", ["-p", "ts"]),
  ...python,
].join("\n");
console.log(report);
if (values.report !== undefined) writeFileSync(values.report, report);
