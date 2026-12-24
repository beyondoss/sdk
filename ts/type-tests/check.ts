// Fails unless every block of `mistakes.ts` fails to compile exactly as it says.
// Usage: node check.ts <tsc> <tsconfig that includes only mistakes.ts>
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const [tsc, project] = process.argv.slice(2);
if (tsc === undefined || project === undefined) throw new Error("usage: check.ts <tsc> <tsconfig>");

interface Mistake {
  readonly name: string;
  readonly first: number;
  last: number;
  code: string;
  message: string;
  found: string[];
}

const mistakes: Mistake[] = [];
const lines = readFileSync(new URL("./mistakes.ts", import.meta.url), "utf8").split("\n");
for (const [index, line] of lines.entries()) {
  const start = /^\/\/ (?:mistake: (\S+)|end$)/.exec(line);
  const previous = mistakes.at(-1);
  if (start && previous) previous.last = Math.min(previous.last, index);
  if (start?.[1] !== undefined) {
    mistakes.push({ name: start[1], first: index + 1, last: lines.length, code: "", message: "", found: [] });
  }
  const expected = /^\/\/ expect: (TS\d+) (.+)$/.exec(line);
  const current = mistakes.at(-1);
  if (expected && current) {
    current.code = expected[1] ?? "";
    current.message = expected[2] ?? "";
  }
}

const run = spawnSync(tsc, ["-p", project, "--pretty", "false"], { encoding: "utf8" });
if (run.error) throw run.error;

const problems: string[] = [];
// A diagnostic is one unindented line, followed by indented detail.
const diagnostics: string[] = [];
for (const line of run.stdout.split("\n")) {
  if (line.startsWith(" ") && diagnostics.length > 0) diagnostics.push(`${diagnostics.pop()}\n${line}`);
  else if (line !== "") diagnostics.push(line);
}
for (const diagnostic of diagnostics) {
  const at = /mistakes\.ts\((\d+),\d+\): error (TS\d+)/.exec(diagnostic);
  const line = Number(at?.[1]);
  const owner = mistakes.find((m) => line >= m.first && line <= m.last);
  if (owner) owner.found.push(diagnostic);
  else problems.push(`unexpected: ${diagnostic}`);
}

for (const m of mistakes) {
  const [only, ...more] = m.found;
  if (only === undefined) problems.push(`${m.name}: compiled`);
  else if (more.length > 0) problems.push(`${m.name}: ${m.found.length} errors\n${m.found.join("\n")}`);
  else if (!only.includes(`error ${m.code}:`) || !only.includes(m.message)) {
    problems.push(`${m.name}: wanted ${m.code} "${m.message}", got\n${only}`);
  }
}

if (mistakes.length === 0) problems.push("no mistakes found to check");
if (problems.length > 0) {
  console.error(problems.join("\n\n"));
  process.exit(1);
}
console.log(`${mistakes.length} mistakes fail to compile for the stated reasons`);
