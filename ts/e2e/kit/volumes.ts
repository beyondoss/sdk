// What the tests of volumes share.
import { isBeyondError, type Sandbox } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { inspect } from "node:util";
import { eventually } from "./eventually.ts";
import type { TestContext } from "./test.ts";

/** The one volume a sandbox mounts. */
export function mounted(sandbox: Sandbox) {
  const [volume, ...more] = sandbox.state.volumes ?? [];
  assert.ok(volume !== undefined && more.length === 0, inspect(sandbox.state));
  return volume;
}

/** Deletion of the sandbox that had it finishes a moment after `delete()`. */
export async function free(t: TestContext, id: string): Promise<void> {
  await eventually(
    async () => assert.equal((await t.beyond.volumes.get(id)).inUse, false),
    { within: 90_000, every: 1000 },
  );
}

export async function goneVolume(t: TestContext, id: string): Promise<void> {
  await eventually(
    () =>
      assert.rejects(
        t.beyond.volumes.get(id),
        (e) => isBeyondError(e, "not_found") && e.hint.includes("Volume.list"),
      ),
    { within: 90_000, every: 1000 },
  );
}
