import { isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { e2e, eventually } from "./kit/index.ts";

const badInput = (error: unknown) => isBeyondError(error, "bad_input");

const around = () => ({
  start: new Date(Date.now() - 600_000),
  end: new Date(Date.now() + 60_000),
});

e2e("metrics give a value for every time", async (t) => {
  const sandbox = await t.sandbox();
  const metrics = await sandbox.metrics({
    ...around(),
    names: ["running_seconds"],
  });
  assert.equal(metrics.metrics[0]?.name, "running_seconds");
  assert.equal(metrics.metrics[0]?.values.length, metrics.timestamps.length);
});

e2e("status changes are listed as events", async (t) => {
  const sandbox = await t.sandbox();
  await sandbox.pause();
  await sandbox.resume();
  const range = around();
  await eventually(async () => {
    const types = new Set<string>();
    for await (const event of sandbox.events({ ...range, limit: 1 })) {
      assert.ok(event.at >= range.start);
      types.add(event.type);
    }
    assert.ok(types.size > 0, "no events");
  });
});

e2e("activity says null where there is nothing to say", async (t) => {
  const sandbox = await t.sandbox();
  assert.equal(sandbox.state.idleTtlSeconds, null);
  const off = await sandbox.activity();
  assert.equal(off.eligibleAt, null);
  for (const at of [off.lastActiveAt, off.observedAt]) {
    assert.ok(at === null || at.getTime() > 0);
  }
  assert.ok(["active", "idle", "unknown"].includes(off.state));
});

e2e("with an idle limit, activity says when it applies", async (t) => {
  const sandbox = await t.sandbox({ idleTtlSeconds: 3600 });
  assert.equal(sandbox.state.idleTtlSeconds, 3600);
  const on = await sandbox.activity();
  assert.ok(on.eligibleAt && on.eligibleAt > sandbox.state.createdAt);
});

e2e("a date that is not one is bad input", async (t) => {
  const sandbox = await t.sandbox();
  const bad = new Date("x");
  await assert.rejects(sandbox.metrics({ ...around(), start: bad }), badInput);
  await assert.rejects(sandbox.metrics({ ...around(), end: bad }), badInput);
  assert.throws(() => sandbox.events({ ...around(), start: bad }), badInput);
  await assert.rejects(sandbox.execToken({ expiresAt: bad }), badInput);
});

e2e("what the API says about a history comes through", async (t) => {
  const sandbox = await t.sandbox();
  await sandbox.env.set("TOKEN", {
    value: "made-up",
    allowedHosts: ["api.example.com"],
  });
  await eventually(async () => {
    const [event] =
      (await t.beyond.envEvents.list({ sandboxId: sandbox.id }).page()).items;
    assert.ok(event, "no variable events");
    assert.equal(event.action, "set");
    assert.equal(event.secret, true);
    assert.deepEqual(event.allowedHosts, ["api.example.com"]);
    assert.equal(event.generation, 1n);
  });
  await eventually(async () => {
    const [event] = (await sandbox.events(around()).page()).items;
    assert.ok(event, "no status events");
    assert.match(event.instanceId, /^[0-9a-z]+$/);
  });
  const activity = await sandbox.activity();
  assert.ok(activity.staleAfterSeconds > 0);
  assert.ok((activity.freshnessSeconds ?? 0) >= 0);
  const page = await sandbox.storedLogs({ start: new Date(0) }).page();
  assert.equal(page.clamped, true);
  assert.ok(page.retention > new Date(0) && page.retention < new Date());
});
