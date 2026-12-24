import assert from "node:assert/strict";
import { inspect } from "node:util";
import { e2e, gone, inside, setting } from "./kit/index.ts";

e2e("create returns a running sandbox and fetches one token", async (t) => {
  const sandbox = await t.sandbox();
  assert.equal(sandbox.state.status, "active");
  assert.match(sandbox.name, /^[a-z]+-[a-z]+-[0-9a-f]{8}$/);
  assert.deepEqual(sandbox.state.labels, t.owned.labels);
  assert.ok(sandbox.expiresAt);
  const tokens = t.requests.filter((r) =>
    r.endsWith(`${sandbox.id}/exec-token`)
  );
  assert.equal(tokens.length, 1);
  assert.equal((await inside(sandbox, "echo hello")).stdout, "hello\n");
  assert.ok(sandbox.url());
  assert.equal(sandbox.url(9999), null);
});

e2e("await using deletes, and deleting twice is not an error", async (t) => {
  let id: string;
  {
    await using sandbox = await t.sandbox();
    id = sandbox.id;
  }
  await gone(t.beyond, id);
  const again = await t.sandbox();
  await again.delete();
  await again.delete();
});

e2e("printing a sandbox or a client shows no token or key", async (t) => {
  const sandbox = await t.sandbox();
  const traffic = sandbox.trafficAccessToken;
  assert.ok(traffic);
  const token = await sandbox.execToken();
  const anything: unknown = traffic;
  for (
    const printed of [
      inspect(sandbox, { depth: 10, showHidden: true }),
      JSON.stringify(sandbox),
      // What `String()` and template strings call.
      String(anything),
      inspect(traffic),
      JSON.stringify({ traffic, token }),
      inspect(token, { depth: 5 }),
      inspect(t.beyond, { depth: 10, showHidden: true }),
      JSON.stringify(t.beyond),
    ]
  ) {
    // Fixed messages: a failure must not print the value it found.
    assert.ok(!printed.includes(traffic.reveal()), "traffic token shown");
    assert.ok(!printed.includes(token.token.reveal()), "exec token shown");
    assert.ok(!printed.includes(setting("BEYOND_API_KEY")), "key shown");
  }
});

e2e("a create aborted before it starts sends nothing", async (t) => {
  const reason = new Error("stop");
  await assert.rejects(
    t.beyond.sandboxes.create({
      ...t.owned,
      signal: AbortSignal.abort(reason),
    }),
    (e) => e === reason,
  );
  assert.deepEqual(t.requests, []);
});

e2e("abort stops the wait of a create", async (t) => {
  const reason = new Error("stop");
  const controller = new AbortController();
  const slow = t.client({
    onResponse: ({ method }) => {
      if (method === "POST") controller.abort(reason);
    },
  });
  await assert.rejects(
    slow.sandboxes.create({ ...t.owned, signal: controller.signal }),
    (e) => e === reason,
  );
});

e2e(
  "list pages through sandboxes, and a listed handle says it has no URL",
  { sandboxes: 2 },
  async (t) => {
    const first = await t.sandbox();
    const second = await t.sandbox();
    const filter = {
      labels: t.owned.labels,
      order: "oldest",
      limit: 1,
    } as const;
    const page = await t.beyond.sandboxes.list(filter).page();
    assert.equal(page.items.length, 1);
    assert.ok(page.next);
    const ids: string[] = [];
    for await (
      const sandbox of t.beyond.sandboxes.list({
        ...filter,
        status: ["active"],
      })
    ) ids.push(sandbox.id);
    assert.deepEqual(ids, [first.id, second.id]);
    const [listed] = page.items;
    assert.ok(listed);
    assert.throws(() => listed.url(), { code: "bad_input" });
    await listed.refresh();
    assert.ok(listed.url());
  },
);
