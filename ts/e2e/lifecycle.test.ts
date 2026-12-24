import { isBeyondError, type Sandbox } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { e2e, inside, ready } from "./kit/index.ts";

const boot = async (sandbox: Sandbox) =>
  (await inside(sandbox, "cat /proc/sys/kernel/random/boot_id")).stdout;

e2e("pause and resume keep the files, and are not repeated", async (t) => {
  const sandbox = await t.sandbox();
  await inside(sandbox, "echo kept > /root/state");
  await sandbox.pause();
  assert.equal(sandbox.state.status, "paused");
  assert.equal(sandbox.state.pendingAction, undefined);
  await sandbox.pause(); // already there
  await sandbox.resume();
  assert.equal(sandbox.state.status, "active");
  assert.equal((await inside(sandbox, "cat /root/state")).stdout, "kept\n");
});

e2e(
  "nothing wakes a paused sandbox by surprise",
  { sandboxes: 2 },
  async (t) => {
    const sandbox = await t.sandbox();
    await sandbox.pause();
    const seen = await t.beyond.sandboxes.connect(sandbox.id);
    assert.equal(seen.state.status, "paused");
    for (
      const refused of [
        () => sandbox.restart(),
        () => sandbox.snapshot({ template: t.name("paused") }),
        () => sandbox.fork({ ttlSeconds: 600 }),
      ]
    ) {
      await assert.rejects(refused(), (e) => isBeyondError(e, "paused"));
    }
  },
);

e2e("restart boots again and keeps the files", async (t) => {
  const sandbox = await t.sandbox();
  await inside(sandbox, "echo kept > /root/state");
  const before = await boot(sandbox);
  await sandbox.restart();
  assert.equal(sandbox.state.pendingAction, undefined);
  await ready(sandbox);
  assert.notEqual(await boot(sandbox), before);
  assert.equal((await inside(sandbox, "cat /root/state")).stdout, "kept\n");
});

e2e("a wait that runs out says so and the work carries on", async (t) => {
  const sandbox = await t.sandbox();
  await assert.rejects(
    sandbox.pause({ waitTimeoutMs: 1 }),
    (e) => isBeyondError(e, "wait_timeout") && e.waitedMs >= 1,
  );
});

e2e("update applies changes, and a stale version is refused", async (t) => {
  const sandbox = await t.sandbox();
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
  assert.equal(state.labels["stage"], "two");
  assert.ok(state.expiresAt && expiresAt && state.expiresAt > expiresAt);
  assert.equal(state.outbound?.mode, "deny_all");
  assert.equal(state.outbound?.pending, false);
  assert.notEqual((await reach()).exitCode, 0);

  await assert.rejects(
    sandbox.update({ labels: { stage: "three" } }, { ifVersion: version }),
    (e) => isBeyondError(e, "version_conflict"),
  );
  assert.equal((await sandbox.refresh()).labels["stage"], "two");
});

e2e("a smaller memory size applies at the restart", async (t) => {
  const sandbox = await t.sandbox();
  const smaller = await sandbox.update({ memoryMb: 1024 });
  assert.equal(smaller.needsRestart, true);
  await sandbox.restart();
  assert.equal(sandbox.state.needsRestart, false);
  assert.equal(sandbox.state.memoryMb, 1024);
});
