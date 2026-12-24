import { isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { e2e, eventually, output, ready } from "./kit/index.ts";
import { made, OTHER, secret } from "./kit/variables.ts";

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

e2e(
  "a variable's history says what was done to it, page by page",
  async (t) => {
    const sandbox = await t.sandbox();
    await sandbox.env.set("TOKEN", secret());
    await sandbox.env.set("TOKEN", secret());
    await sandbox.env.set("GONE", { value: "made-up", secret: false });
    await sandbox.env.delete("GONE");
    // A secret sent to another secret's host is refused on the way out.
    await sandbox.env.set("OTHER_KEY", {
      value: made(),
      allowedHosts: [OTHER],
    });
    await sandbox.restart();
    await ready(sandbox);
    assert.match(
      await output(
        sandbox,
        `curl -s -m 20 -w ' %{http_code}' -H "x-k: $TOKEN" https://${OTHER}/get || true`,
      ),
      /secret_host_not_allowed.* 403$/s,
    );
    const subject = { sandboxId: sandbox.id } as const;
    const of = async (action: "set" | "rotate" | "delete" | "refused") => {
      const found: string[] = [];
      for await (const event of t.beyond.envEvents.list(subject, { action })) {
        assert.equal(event.action, action);
        found.push(event.key);
      }
      return found.toSorted();
    };
    await eventually(async () => {
      assert.deepEqual(await of("set"), ["GONE", "OTHER_KEY", "TOKEN"]);
      assert.deepEqual(await of("rotate"), ["TOKEN"]);
      assert.deepEqual(await of("delete"), ["GONE"]);
      assert.deepEqual(await of("refused"), ["TOKEN"]);
    });
    const first = await t.beyond.envEvents.list(subject, { limit: 1 }).page();
    assert.equal(first.items.length, 1);
    assert.ok(first.next);
    const second = await t.beyond.envEvents
      .list(subject, { limit: 1, after: first.next })
      .page();
    assert.equal(second.items.length, 1);
    assert.notEqual(second.items[0]?.id, first.items[0]?.id);
  },
);

e2e("metrics keep to the range and the step asked for", async (t) => {
  const sandbox = await t.sandbox();
  const range = around();
  const asked = {
    ...range,
    names: ["running_seconds", "vcpus_max"],
    granularitySeconds: 120,
  } as const;
  const metrics = await sandbox.metrics(asked);
  const times = metrics.timestamps.map((at) => at.getTime());
  assert.ok(times.length >= 5);
  for (const [i, at] of times.entries()) {
    assert.ok(at > range.start.getTime() - 120_000);
    assert.ok(at < range.end.getTime());
    if (i > 0) assert.equal(at - (times[i - 1] ?? 0), 120_000);
  }
  assert.deepEqual(
    metrics.metrics.map((m) => [m.name, m.values.length]),
    [["running_seconds", times.length], ["vcpus_max", times.length]],
  );
});
