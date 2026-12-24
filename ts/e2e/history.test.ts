import assert from "node:assert/strict";
import { e2e, eventually } from "./kit/index.ts";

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
