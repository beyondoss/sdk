// A command the kernel stopped for memory says so. A 137 by itself does not.
import { type AnyBeyondError, isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { e2e } from "./kit/index.ts";

/** Reads zeros into one line until there is no memory left. */
const HOG = "exec tail /dev/zero";
const OUT_OF_MEMORY = /^Out of memory\. .*`memory(Mb|_mb)`\)\.$/;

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
  "a command and a job say whether memory ran out, and check says what to do",
  async (t) => {
    const sandbox = await t.sandbox({ vcpus: 1, memoryMb: 512 });

    const killed = await sandbox.shell(HOG);
    assert.deepEqual([killed.exitCode, killed.oomKilled], [137, true]);
    const plain = await sandbox.shell("exit 137");
    assert.deepEqual([plain.exitCode, plain.oomKilled], [137, false]);

    const last = [];
    for await (const frame of sandbox.stream("sh", ["-c", HOG])) {
      if (frame.type === "exit" || frame.type === "signal") last.push(frame);
    }
    assert.deepEqual(last.map((frame) => frame.oomKilled), [true]);

    const job = await sandbox.jobs.start("sh", ["-c", HOG]);
    const end = await job.wait({ timeoutMs: 120_000 });
    assert.equal(end.oomKilled, true);
    assert.equal((await job.info()).end?.oomKilled, true);
    const rows = await sandbox.jobs.list();
    assert.equal(rows.find((row) => row.id === job.id)?.end?.oomKilled, true);

    for (
      const work of [
        () => sandbox.shell(HOG, { check: true }),
        () => job.wait({ check: true }),
      ]
    ) {
      const error = await failure(work());
      assert.ok(isBeyondError(error, "command_failed"), String(error));
      assert.equal(error.oomKilled, true);
      assert.match(error.hint, OUT_OF_MEMORY);
    }
    const other = await failure(sandbox.shell("exit 137", { check: true }));
    assert.ok(isBeyondError(other, "command_failed"), String(other));
    assert.equal(other.oomKilled, false);
    assert.doesNotMatch(other.hint, OUT_OF_MEMORY);

    const late = await failure(
      sandbox.shell("tail /dev/zero; sleep 120", { timeoutMs: 30_000 }),
    );
    assert.ok(isBeyondError(late, "command_timeout"), String(late));
    assert.equal(late.oomKilled, true);
  },
);
