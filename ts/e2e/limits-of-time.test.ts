// Time limits: huge and endless ones hold, nonsense is refused before anything
// is sent, and giving up still tells you what was made.
import {
  type Beyond,
  type ErrorOf,
  isBeyondError,
  type Snapshot,
} from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { client, owned, removeLeftovers } from "./support.ts";

const requests: string[] = [];
const beyond = client({ onRequest: ({ url }) => requests.push(url) });
const snapshots: string[] = [];
after(async () => {
  await removeLeftovers(beyond);
  for (const id of snapshots) await (await beyond.snapshots.get(id)).delete();
});

const nonsense = [Number.NaN, 0, -1, Number.NEGATIVE_INFINITY];
const badInput = (error: unknown) => isBeyondError(error, "bad_input");

void test("a nonsense limit is refused before anything is sent", async () => {
  const count = requests.length;
  for (const value of nonsense) {
    await assert.rejects(
      beyond.sandboxes.create({ ...owned, waitTimeoutMs: value }),
      badInput,
    );
    await assert.rejects(
      beyond.sandboxes.connect("zzzzzzzzzzzz", { waitTimeoutMs: value }),
      badInput,
    );
    assert.throws(() => client({ requestTimeoutMs: value }), badInput);
  }
  for (const value of [Number.NaN, -1, 1.5]) {
    assert.throws(() => client({ maxRetries: value }), badInput);
  }
  assert.equal(requests.length, count);
});

void test("endless and very long limits hold", async () => {
  for (const value of [Number.POSITIVE_INFINITY, 2 ** 31, 2 ** 40]) {
    const patient = client({ requestTimeoutMs: value, maxRetries: 0 });
    await patient.limits.get("max_snapshots");
    await using sandbox = await patient.sandboxes.create({
      ...owned,
      waitTimeoutMs: value,
    });
    assert.equal(sandbox.state.status, "active");
  }
  await client({ maxRetries: Number.POSITIVE_INFINITY }).limits.list();
});

const LIMIT_MS = 8000;

/** A client whose limit runs out just after the POST to `path` has answered. */
function runsOut(path: RegExp): Beyond {
  const started = Date.now();
  return client({
    onResponse: ({ method, url }) => {
      if (method !== "POST" || !path.test(new URL(url).pathname)) return;
      // Holds the program until the limit has passed.
      const left = started + LIMIT_MS + 100 - Date.now();
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, left);
    },
  });
}

async function gaveUp(
  work: Promise<unknown>,
): Promise<ErrorOf<"wait_timeout">> {
  try {
    await work;
  } catch (error) {
    if (isBeyondError(error, "wait_timeout")) return error;
    throw error;
  }
  throw new Error("it did not time out");
}

void test("giving up on create, fork and snapshot says what exists", async () => {
  const created = await gaveUp(
    runsOut(/^\/v1\/sandboxes$/).sandboxes.create({
      ...owned,
      waitTimeoutMs: LIMIT_MS,
    }),
  );
  const [id] = created.sandboxIds;
  assert.ok(id);
  assert.ok(created.message.includes(id), created.message);
  assert.match(created.message, /still exists.*connect\(.*delete\(\)/);
  const source = await beyond.sandboxes.connect(id);

  const forking = await runsOut(/\/fork$/).sandboxes.connect(id);
  const forked = await gaveUp(
    forking.fork({ count: 2, ttlSeconds: 600, waitTimeoutMs: LIMIT_MS }),
  );
  assert.equal(forked.sandboxIds.length, 2);
  assert.ok(forked.snapshotId);
  for (const child of forked.sandboxIds) {
    assert.ok(forked.message.includes(child), forked.message);
    await (await beyond.sandboxes.connect(child)).delete();
  }

  const saving = await runsOut(/^\/v1\/snapshots$/).sandboxes.connect(id);
  const saved = await gaveUp(
    saving.snapshot({ mode: "filesystem", waitTimeoutMs: LIMIT_MS }),
  );
  assert.ok(saved.snapshotId);
  snapshots.push(saved.snapshotId);
  assert.deepEqual(saved.sandboxIds, [id]);
  assert.ok(saved.message.includes(saved.snapshotId), saved.message);
  const found: Snapshot = await beyond.snapshots.get(saved.snapshotId);
  assert.equal(found.sandboxId, id);
  await source.delete();
});
