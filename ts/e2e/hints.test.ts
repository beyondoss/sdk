// An error says what to do next, with names that exist.
import { type AnyBeyondError, isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { e2e } from "./kit/index.ts";

const none = { sandboxes: 0 };
const absent = "zzzzzzzzzzzz";

async function failure(work: Promise<unknown>): Promise<AnyBeyondError> {
  try {
    await work;
  } catch (error) {
    assert.ok(isBeyondError(error), String(error));
    return error;
  }
  throw new Error("it succeeded");
}

e2e(
  "a missing file, sandbox, job and snapshot each get their own next step",
  async (t) => {
    const sandbox = await t.sandbox();
    const missing = {
      "files.list()": await failure(sandbox.files.read("/nope")),
      "Sandbox.list()": await failure(t.beyond.sandboxes.connect(absent)),
      "jobs.list()": await failure(sandbox.jobs.get("nope")),
      "Snapshot.list()": await failure(t.beyond.snapshots.get(absent)),
    };
    for (const [next, error] of Object.entries(missing)) {
      assert.ok(error.hint.includes(next), `${next}: ${error.hint}`);
    }
    assert.equal(
      new Set(Object.values(missing).map((e) => e.hint)).size,
      4,
    );
  },
);

e2e(
  "a shell line given as a program says to run it with sh -c",
  async (t) => {
    const sandbox = await t.sandbox();
    const started = await failure(sandbox.jobs.start("echo hi"));
    assert.equal(started.code, "spawn_failed");
    assert.match(started.hint, /"-c"/);
    const checked = await failure(
      sandbox.exec("echo hi", [], { check: true }),
    );
    assert.equal(checked.code, "command_failed");
    assert.match(checked.hint, /"-c"/);
    const absentProgram = await failure(sandbox.jobs.start("nope"));
    assert.equal(absentProgram.code, "spawn_failed");
    assert.doesNotMatch(absentProgram.hint, /"-c"/);
  },
);

e2e(
  "a job that ended first is read through the fields its error has",
  async (t) => {
    const sandbox = await t.sandbox();
    const job = await sandbox.jobs.start("true");
    const ended = await failure(job.waitForOutput("never"));
    assert.equal(ended.code, "ended_before_output");
    assert.match(ended.hint, /outputTail/);
    for (const [name] of ended.hint.matchAll(/outputTail|exitCode|signal/g)) {
      assert.ok(name in ended, name);
    }
  },
);

e2e(
  "a template named where its ID goes says how to find the ID",
  none,
  async (t) => {
    for (
      const work of [
        () => t.beyond.templates.get("my-template"),
        () => t.beyond.templates.delete("my-template"),
      ]
    ) {
      const error = await failure(work());
      assert.equal(error.code, "bad_input");
      assert.ok(error.message.includes("\"my-template\""), error.message);
      assert.match(error.hint, /Template\.list\(\{ search \}\)/);
    }
    const unknown = await failure(t.beyond.templates.get(absent));
    assert.match(unknown.hint, /Template\.list\(\{ search \}\)/);
  },
);

e2e(
  "a create from a template that is not there names it and what it needs",
  async (t) => {
    const name = t.name("never-built");
    const error = await failure(t.sandbox({ template: name }));
    assert.equal(error.code, "not_found");
    assert.ok(error.message.includes(name), error.message);
    assert.match(error.hint, /ready/);
  },
);

e2e(
  "a preview of a port that is not published names those that are",
  async (t) => {
    const sandbox = await t.sandbox({ httpPorts: [8080] });
    const error = await failure(sandbox.previewUrl({ port: 3000 }));
    assert.equal(error.code, "bad_input");
    assert.match(error.message, /3000.*8080/);
    assert.match(error.hint, /update\(\{ httpPorts: \[8080, 3000\] \}\)/);
    await sandbox.update({ httpPorts: [8080, 3000] });
    assert.ok((await sandbox.previewUrl({ port: 3000 })).url);
  },
);

e2e("jobs hands out no raw engine", async (t) => {
  const sandbox = await t.sandbox();
  assert.ok(!("transport" in sandbox.jobs));
  assert.ok(!("transport" in sandbox.jobs.scope("other")));
});

e2e(
  "an error shows a control character, and never sends it to the terminal",
  async (t) => {
    const sandbox = await t.sandbox();
    const error = await failure(
      sandbox.exec("\x1b[2Jgone", [], { check: true }),
    );
    assert.equal(error.code, "command_failed");
    assert.match(error.message, /\\x1b\[2Jgone/);
    assert.ok(!error.message.includes("\x1b"));
  },
);
