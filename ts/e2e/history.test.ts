import {
  isBeyondError,
  type StatusEvent,
  type StatusEventsOptions,
} from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { atOnce, e2e, eventually, output, ready } from "./kit/index.ts";
import { made, OTHER, secret } from "./kit/variables.ts";

const badInput = (error: unknown) => isBeyondError(error, "bad_input");

const around = () => ({
  start: new Date(Date.now() - 600_000),
  end: new Date(Date.now() + 60_000),
});

const ids = (events: readonly StatusEvent[]) => events.map((e) => e.id);

async function every<T>(list: AsyncIterable<T>): Promise<T[]> {
  const found: T[] = [];
  for await (const item of list) found.push(item);
  return found;
}

e2e("metrics give a value for every time", async (t) => {
  const sandbox = await t.sandbox();
  const metrics = await sandbox.metrics({
    ...around(),
    names: ["running_seconds"],
  });
  assert.equal(metrics.metrics[0]?.name, "running_seconds");
  assert.equal(metrics.metrics[0]?.values.length, metrics.timestamps.length);
});

e2e(
  "a pause and a resume are listed in order, and only for this sandbox",
  { sandboxes: 2 },
  async (t) => {
    const [sandbox, other] = await Promise.all([t.sandbox(), t.sandbox()]);
    await sandbox.pause();
    await sandbox.resume();
    const window = around();
    // The changes reach the history a moment after they happen, in any order.
    const wake = await eventually(async () => {
      const events = await every(sandbox.events(window));
      assert.equal(events[0]?.type, "create");
      const slept = events.findIndex((event) => event.type === "sleep");
      assert.ok(slept > 0, "no pause after the start");
      const woke = events.slice(slept).find((event) => event.type === "wake");
      assert.ok(woke, "no resume after the pause");
      return woke;
    });
    // A sandbox left alone sleeps again, so the history read here ends at the resume.
    const range = { ...window, end: new Date(wake.at.getTime() + 1) };
    const list = (options: Partial<StatusEventsOptions> = {}) =>
      every(sandbox.events({ ...range, ...options }));
    const all = await list();
    assert.equal(all.at(-1)?.id, wake.id);
    assert.equal(wake.status, "running");
    const times = all.map((event) => event.at.getTime());
    assert.deepEqual(times, times.toSorted((a, b) => a - b));
    assert.equal(new Set(all.map((event) => event.id)).size, all.length);
    const others = await every(other.events(window));
    assert.ok(others.length > 0);
    const mine = new Set(all.map((event) => event.instanceId));
    assert.ok(others.every((event) => !mine.has(event.instanceId)));

    const paused = all.findLast((event) => event.type === "sleep");
    assert.ok(paused);
    // Page by page gives the same list, and a page goes on where it is told to.
    assert.deepEqual(ids(await list({ limit: 1 })), ids(all));
    const first = await sandbox.events({ ...range, limit: 1 }).page();
    assert.deepEqual(ids(first.items), ids(all.slice(0, 1)));
    assert.ok(first.next);
    assert.deepEqual(ids(await list({ after: first.next })), ids(all.slice(1)));
    // Times here are whole milliseconds; the API keeps finer ones.
    const after = new Date(paused.at.getTime() + 1);
    const later = all.filter((event) => event.at >= after);
    assert.deepEqual(ids(await list({ start: after })), ids(later));
    assert.deepEqual(
      ids(await list({ end: paused.at })),
      ids(all.filter((event) => event.at < paused.at)),
    );
    assert.deepEqual(ids(await list({ start: after, includePrevious: true })), [
      paused.id,
      ...ids(later),
    ]);
  },
);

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

e2e("without names, metrics are the sandbox's own, each known", async (t) => {
  const sandbox = await t.sandbox();
  const { metrics } = await sandbox.metrics(around());
  const names = metrics.map((metric) => metric.name);
  assert.equal(names.length, 17);
  assert.equal(new Set(names).size, 17);
  assert.ok(!names.includes("unknown"));
  assert.ok(names.includes("cpu_utilization"));
});

e2e("an empty filter is bad input, not everything", async (t) => {
  const sandbox = await t.sandbox();
  await assert.rejects(sandbox.metrics({ ...around(), names: [] }), badInput);
  await atOnce(() => sandbox.storedLogs({ sources: [] }), badInput);
  const { sandboxes, snapshots } = t.beyond;
  await atOnce(() => sandboxes.list({ status: [] }), badInput);
  await atOnce(() => snapshots.list({ status: [] }), badInput);
  await atOnce(() => sandboxes.list({ labels: {} }), badInput);
  const range = { start: around().start, end: around().end };
  await assert.rejects(
    t.beyond.logs.count(
      { sandboxId: sandbox.id },
      { ...range, calculations: [] },
    ),
    badInput,
  );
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
    // A session's history is asked for by its own ID.
    await assert.rejects(
      t.beyond.envEvents.list({ sessionId: "zzzzzzzzzzzz" }).page(),
      (e) => isBeyondError(e, "not_found") && /session/i.test(e.message),
    );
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
