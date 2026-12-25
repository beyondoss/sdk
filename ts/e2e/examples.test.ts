// Every file in `ts/examples`, run as a user runs it: its own process, with the
// built package. Only names shared by a whole workspace are changed.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  globSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { text } from "node:stream/consumers";
import { all, e2e, eventually } from "./kit/index.ts";
import { PYTHON } from "./kit/mode.ts";
import { skip } from "./kit/skip.ts";

/** What each prints when it did what its comments say. */
const PRINTS: Readonly<Record<string, RegExp>> = {
  "01-run-code": /^0\n45\n/,
  "02-files": /index\.html:1 .*TODO/,
  "03-keep-running": /^\S{12,13} \S+\n$/m,
  "04-terminal": /made-42/,
  "05-debug": /card declined[\s\S]*exited with 1[\s\S]*oom_kills/,
  "06-come-back": /^0 imported 1200 rows\n\n\S+ active /,
  "07-stop-paying": /^ready\n/,
  "08-prepared-state": /^\S{12,13}\n$/,
  "09-secrets": /^$/,
  "10-limits": /^0\n[1-9]\d*\n[1-9]\d*\n$/,
  "11-preview": /https:\/\/\S+ /,
  "12-anything-else": /Snapshot\.list\(\)/,
  "13-keep-files": /remember me\n/,
  "14-agent-tools": /stdout: '42\\n'|42/,
};

const ts = resolve(import.meta.dirname, "..");
const files = globSync("examples/*.ts", { cwd: ts }).toSorted();
assert.deepEqual(
  files.map((file) => basename(file, ".ts")),
  Object.keys(PRINTS),
);

// Python's examples are its own files.
for (const file of PYTHON ? [] : files) {
  const example = basename(file, ".ts");
  e2e(`the example ${example} runs`, { sandboxes: 5 }, async (t) => {
    if (example === "09-secrets" && !process.env["STRIPE_KEY"]) {
      skip("it calls Stripe: set the keys it names to run it");
    }
    const mine = t.name("example");
    t.defer(async () => {
      const labels = t.owned.labels;
      for (const left of await all(t.beyond.sandboxes.list({ labels }))) {
        await left.delete();
      }
      for (
        const { id } of await all(t.beyond.templates.list({ search: mine }))
      ) {
        await t.beyond.templates.delete(id);
      }
      if (example === "09-secrets") {
        // Refused until the deleted sandbox has let go of it.
        await eventually(() => t.beyond.envGroups.delete(mine));
      }
      for (const each of await all(t.beyond.volumes.list())) {
        if (each.name?.startsWith(mine)) await t.beyond.volumes.delete(each.id);
      }
    });
    // Inside the package, so that its own name resolves to the build.
    const folder = mkdtempSync(join(ts, "example-"));
    t.defer(async () => rmSync(folder, { recursive: true, force: true }));
    const path = join(folder, basename(file));
    writeFileSync(
      path,
      readFileSync(join(ts, file), "utf8")
        .replaceAll("hello-server", mine)
        .replaceAll("sdk-example", mine)
        .replaceAll("demo-${Date.now()}", mine),
    );
    const node = [
      process.execPath,
      "--import",
      resolve(import.meta.dirname, "kit/example-labels.ts"),
      path,
    ];
    const terminal = example === "04-terminal";
    const [command = "", ...args] = terminal
      // A terminal of its own, with a size.
      ? [
        "script",
        "-qec",
        `stty cols 80 rows 24; exec ${node.map((a) => `'${a}'`).join(" ")}`,
        "/dev/null",
      ]
      : node;
    const child = spawn(command, args, {
      env: { ...process.env, EXAMPLE_LABELS: JSON.stringify(t.owned.labels) },
      stdio: ["pipe", "pipe", "pipe"],
    });
    if (terminal) child.stdin.write("echo made-$((6*7)); exit\n");
    else child.stdin.end();
    const ended = new Promise((done) => child.once("close", done));
    const [printed, said] = await Promise.all([
      text(child.stdout),
      text(child.stderr),
    ]);
    assert.equal(await ended, 0, `${printed}\n${said}`);
    assert.match(printed, PRINTS[example] ?? /$^/);
  });
}
