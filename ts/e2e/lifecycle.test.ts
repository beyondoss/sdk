import { isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { inspect } from "node:util";
import {
  client,
  inside,
  isGone,
  owned,
  removeLeftovers,
  run,
} from "./support.ts";

const requests: string[] = [];
const beyond = client({
  onRequest: ({ method, url }) =>
    requests.push(`${method} ${new URL(url).pathname}`),
});
after(() => removeLeftovers(beyond));

void test("create returns a running sandbox, fetches one token, and await using deletes it", async () => {
  let id: string;
  {
    await using sandbox = await beyond.sandboxes.create(owned);
    id = sandbox.id;
    assert.equal(sandbox.state.status, "active");
    assert.match(sandbox.name, /^[a-z]+-[a-z]+-[0-9a-f]{8}$/);
    assert.deepEqual(sandbox.state.labels, { run });
    assert.ok(sandbox.expiresAt);
    assert.equal(
      requests.filter((r) => r.endsWith(`${id}/exec-token`)).length,
      1,
    );
    assert.equal((await inside(sandbox, "echo hello")).stdout, "hello\n");

    const url = sandbox.url();
    assert.ok(url);
    assert.equal(sandbox.url(9999), null);

    const traffic = sandbox.trafficAccessToken;
    assert.ok(traffic);
    const token = await sandbox.execToken();
    const anything: unknown = traffic;
    for (const printed of [
      inspect(sandbox, { depth: 10, showHidden: true }),
      JSON.stringify(sandbox),
      // What `String()` and template strings call.
      String(anything),
      inspect(traffic),
      JSON.stringify({ traffic, token }),
      inspect(token, { depth: 5 }),
      inspect(beyond, { depth: 10, showHidden: true }),
      JSON.stringify(beyond),
    ]) {
      // Fixed messages: a failure must not print the value it found.
      assert.ok(!printed.includes(traffic.reveal()), "traffic token shown");
      assert.ok(!printed.includes(token.token.reveal()), "exec token shown");
      assert.ok(!printed.includes(process.env["BEYOND_API_KEY"] ?? "?"));
    }
  }
  assert.ok(await isGone(beyond, id));
  // Deleting a gone sandbox is not an error.
  const again = await beyond.sandboxes.create(owned);
  await again.delete();
  await again.delete();
});

void test("pause, resume and restart return once the state is reached", async () => {
  await using sandbox = await beyond.sandboxes.create(owned);
  await inside(sandbox, "echo kept > /root/state");
  const boot = () => inside(sandbox, "cat /proc/sys/kernel/random/boot_id");

  await sandbox.pause();
  assert.equal(sandbox.state.status, "paused");
  assert.equal(sandbox.state.pendingAction, undefined);
  await sandbox.pause(); // already there

  // connect never wakes or resumes.
  const seen = await beyond.sandboxes.connect(sandbox.id);
  assert.equal(seen.state.status, "paused");
  await assert.rejects(sandbox.restart(), (e) => isBeyondError(e, "paused"));
  await assert.rejects(sandbox.snapshot(), (e) => isBeyondError(e, "paused"));
  await assert.rejects(sandbox.fork(), (e) => isBeyondError(e, "paused"));

  await sandbox.resume();
  assert.equal(sandbox.state.status, "active");
  assert.equal((await inside(sandbox, "cat /root/state")).stdout, "kept\n");

  const before = (await boot()).stdout;
  await sandbox.restart();
  assert.equal(sandbox.state.pendingAction, undefined);
  assert.notEqual((await boot()).stdout, before);
  assert.equal((await inside(sandbox, "cat /root/state")).stdout, "kept\n");

  // Still pending is its own error, and the work carries on.
  await assert.rejects(
    sandbox.pause({ waitTimeoutMs: 1 }),
    (e) => isBeyondError(e, "wait_timeout") && e.waitedMs >= 1,
  );
});

void test("update applies changes, and a stale version is refused", async () => {
  await using sandbox = await beyond.sandboxes.create(owned);
  const reach = () =>
    inside(sandbox, "curl -s -o /dev/null --max-time 5 https://1.1.1.1");
  assert.equal((await reach()).exitCode, 0);
  await sandbox.refresh();
  const { version, expiresAt } = sandbox.state;

  const state = await sandbox.update({
    labels: { stage: "two" },
    ttlSeconds: 900,
    outbound: { mode: "deny_all" },
  });
  assert.deepEqual(state.labels, { run, stage: "two" });
  assert.ok(state.expiresAt && expiresAt && state.expiresAt > expiresAt);
  assert.equal(state.outbound?.mode, "deny_all");
  assert.equal(state.outbound?.pending, false);
  assert.notEqual((await reach()).exitCode, 0);

  await assert.rejects(
    sandbox.update({ labels: { stage: "three" } }, { ifVersion: version }),
    (e) => isBeyondError(e, "version_conflict"),
  );
  assert.equal((await sandbox.refresh()).labels["stage"], "two");

  const smaller = await sandbox.update({ memoryMb: 1024 });
  assert.equal(smaller.needsRestart, true);
  await sandbox.restart();
  assert.equal(sandbox.state.needsRestart, false);
  assert.equal(sandbox.state.memoryMb, 1024);
});

void test("abort stops the wait and nothing more is sent", async () => {
  const reason = new Error("stop");
  const count = requests.length;
  await assert.rejects(
    beyond.sandboxes.create({ ...owned, signal: AbortSignal.abort(reason) }),
    (e) => e === reason,
  );
  assert.equal(requests.length, count);

  const controller = new AbortController();
  const slow = client({
    onResponse: ({ method }) => {
      if (method === "POST") controller.abort(reason);
    },
    onRequest: ({ method, url }) =>
      requests.push(`${method} ${new URL(url).pathname}`),
  });
  await assert.rejects(
    slow.sandboxes.create({ ...owned, signal: controller.signal }),
    (e) => e === reason,
  );
});

void test("list pages through this run, and a listed handle says it has no URL", async () => {
  await using first = await beyond.sandboxes.create(owned);
  await using second = await beyond.sandboxes.create(owned);
  const filter = { labels: { run }, order: "oldest", limit: 1 } as const;
  const page = await beyond.sandboxes.list(filter).page();
  assert.equal(page.items.length, 1);
  assert.ok(page.next);
  const ids: string[] = [];
  for await (
    const sandbox of beyond.sandboxes.list({ ...filter, status: ["active"] })
  ) ids.push(sandbox.id);
  // Sandboxes of earlier tests may still be on their way out.
  assert.deepEqual(ids.slice(-2), [first.id, second.id]);
  const [listed] = page.items;
  assert.ok(listed);
  assert.throws(() => listed.url(), (e) => isBeyondError(e, "bad_input"));
  await listed.refresh();
  assert.ok(listed.url());
});
