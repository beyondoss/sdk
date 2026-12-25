// Time limits: huge and endless ones hold, nonsense is refused before anything
// is sent, and giving up still tells you what was made.
import { isBeyondError, type Sandbox } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  all,
  changed,
  e2e,
  eventually,
  gaveUp,
  holdReads,
  holdReply,
  lostAnswer,
  readsDown,
} from "./kit/index.ts";

const badInput = (error: unknown) => isBeyondError(error, "bad_input");

for (
  const value of [Number.NaN, 0, -1, Number.NEGATIVE_INFINITY]
) {
  e2e(
    `a time limit of ${value} is refused before anything is sent`,
    { sandboxes: 0 },
    async (t) => {
      await assert.rejects(
        t.beyond.sandboxes.create({ ...t.owned, waitTimeoutMs: value }),
        badInput,
      );
      await assert.rejects(
        t.beyond.sandboxes.connect("zzzzzzzzzzzz", { waitTimeoutMs: value }),
        badInput,
      );
      assert.throws(() => t.client({ requestTimeoutMs: value }), badInput);
      assert.deepEqual(t.requests, []);
    },
  );
}

for (const value of [Number.NaN, -1, 1.5]) {
  e2e(`maxRetries of ${value} is refused`, { sandboxes: 0 }, async (t) => {
    assert.throws(() => t.client({ maxRetries: value }), badInput);
  });
}

for (const value of [Number.POSITIVE_INFINITY, 1e9, 2 ** 31, 2 ** 40]) {
  e2e(`a time limit of ${value} holds`, async (t) => {
    const patient = t.client({ requestTimeoutMs: value, maxRetries: 0 });
    await patient.limits.get("max_snapshots");
    const sandbox = await patient.sandboxes.create({
      ...t.owned,
      waitTimeoutMs: value,
    });
    assert.equal(sandbox.state.status, "active");
  });
}

e2e("endless retries are allowed", { sandboxes: 0 }, async (t) => {
  await t.client({ maxRetries: Number.POSITIVE_INFINITY }).limits.list();
});

const LIMIT_MS = 6000;

e2e("giving up on create says which sandbox exists", async (t) => {
  const slow = t.client({
    fetch: holdReply(/^\/v1\/sandboxes$/, LIMIT_MS * 2),
  });
  const error = await lostAnswer(
    slow.sandboxes.create({ ...t.owned, waitTimeoutMs: LIMIT_MS }),
  );
  const { idempotencyKey, sandboxName } = error;
  assert.ok(sandboxName !== undefined && error.message.includes(sandboxName));
  // The same call with that key finds the same one, not a second.
  const again = await t.beyond.sandboxes.create({
    ...t.owned,
    idempotencyKey,
  });
  assert.equal(again.name, sandboxName);
  const mine = await all(t.beyond.sandboxes.list({ labels: t.owned.labels }));
  assert.deepEqual(mine.map((s) => s.id), [again.id]);
});

e2e("giving up on a started create names the sandbox", async (t) => {
  const slow = t.client({
    fetch: holdReads(/^\/v1\/sandboxes\/[^/]+$/, LIMIT_MS * 2),
  });
  const error = await gaveUp(
    slow.sandboxes.create({ ...t.owned, waitTimeoutMs: LIMIT_MS }),
  );
  const [id] = error.sandboxIds;
  assert.ok(id);
  assert.ok(error.message.includes(id), error.message);
  assert.match(error.message, /still exists.*connect\(.*delete\(\)/);
  assert.equal((await t.beyond.sandboxes.connect(id)).id, id);
});

e2e(
  "giving up on fork says which children exist",
  { sandboxes: 3 },
  async (t) => {
    const source = await t.sandbox();
    const slow = t.client({ fetch: holdReply(/\/fork$/, LIMIT_MS * 2) });
    const here = await slow.sandboxes.connect(source.id);
    const options = { count: 2, ttlSeconds: 600 };
    const { idempotencyKey } = await lostAnswer(
      here.fork({ ...options, waitTimeoutMs: LIMIT_MS }),
    );
    // The same call with that key finds the same ones, not two more.
    const source2 = await t.beyond.sandboxes.connect(source.id);
    const [first, again] = [
      await source2.fork({ ...options, idempotencyKey }),
      await source2.fork({ ...options, idempotencyKey }),
    ];
    assert.equal(first.length, 2);
    assert.deepEqual(
      again.map((s) => s.id).toSorted(),
      first.map((s) => s.id).toSorted(),
    );
  },
);

e2e(
  "giving up on a started fork names the children",
  { sandboxes: 3 },
  async (t) => {
    const source = await t.sandbox();
    let forking = false;
    const slow = t.client({
      fetch: holdReads(
        /^\/v1\/sandboxes\/[^/]+$/,
        LIMIT_MS * 2,
        () => forking,
      ),
    });
    const here = await slow.sandboxes.connect(source.id);
    forking = true;
    const error = await gaveUp(
      here.fork({ count: 2, ttlSeconds: 600, waitTimeoutMs: LIMIT_MS }),
    );
    assert.equal(error.sandboxIds.length, 2);
    assert.ok(error.snapshotId);
    for (const child of error.sandboxIds) {
      assert.ok(error.message.includes(child), error.message);
      assert.equal((await t.beyond.sandboxes.connect(child)).id, child);
    }
  },
);

e2e("giving up on snapshot says which one exists", async (t) => {
  const source = await t.sandbox();
  const slow = t.client({
    fetch: holdReply(/^\/v1\/snapshots$/, LIMIT_MS * 2),
  });
  const here = await slow.sandboxes.connect(source.id);
  const template = t.name("slow");
  const { idempotencyKey } = await lostAnswer(
    here.snapshot({ template, waitTimeoutMs: LIMIT_MS }),
  );
  // The same call with that key finds the same one, not a second.
  const source2 = await t.beyond.sandboxes.connect(source.id);
  const first = await source2.snapshot({ template, idempotencyKey });
  const again = await source2.snapshot({ template, idempotencyKey });
  assert.equal(again.id, first.id);
});

e2e("giving up on a started snapshot names it", async (t) => {
  const source = await t.sandbox();
  const slow = t.client({
    fetch: holdReads(/^\/v1\/snapshots\/[^/]+$/, LIMIT_MS * 2),
  });
  const here = await slow.sandboxes.connect(source.id);
  const error = await gaveUp(
    here.snapshot({ template: t.name("slow"), waitTimeoutMs: LIMIT_MS }),
  );
  assert.ok(error.snapshotId);
  assert.deepEqual(error.sandboxIds, [source.id]);
  assert.ok(error.message.includes(error.snapshotId), error.message);
  const found = await t.beyond.snapshots.get(error.snapshotId);
  assert.equal(found.sandboxId, source.id);
});

e2e("connect waits while a sandbox starts", async (t) => {
  const urls: string[] = [];
  const watched = t.client({
    onRequest: ({ url }) => urls.push(url),
    // It may have started by the first look, which is told that it has not.
    fetch: async (input, init) => {
      const response = await fetch(input, init);
      return urls.length > 1
        ? response
        : await changed(response, () => ({ status: "created" }));
    },
  });
  // Made without waiting, as another program would have.
  const data = await t.beyond.api.POST("/v1/sandboxes", {
    params: { header: { "Idempotency-Key": randomUUID() } },
    body: {
      name: t.name("starting"),
      labels: { ...t.owned.labels },
      ttl_seconds: t.owned.ttlSeconds,
    },
  });
  assert.equal(data.status, "created");
  const sandbox = await watched.sandboxes.connect(data.id);
  assert.equal(sandbox.state.status, "active");
  assert.ok(urls.some((url) => url.endsWith(`${data.id}?wait=active`)));
});

e2e("a create outlives an API that is away for a few seconds", async (t) => {
  let since: number | undefined;
  let refused = 0;
  const beyond = t.client({
    fetch: async (input, init) => {
      const asked = new Request(input, init);
      const reads = asked.method === "GET"
        && /^\/v1\/sandboxes\/[^/]+$/.test(new URL(asked.url).pathname);
      if (reads) since ??= Date.now();
      if (!reads || Date.now() - (since ?? 0) > 5000) {
        return await fetch(input, init);
      }
      refused++;
      return new Response("<html>bad gateway</html>", { status: 502 });
    },
  });
  const sandbox = await beyond.sandboxes.create(t.owned);
  assert.equal(sandbox.state.status, "active");
  assert.ok(refused > 3, `${refused} reads refused`);
});

const changes = [
  ["pause", (s: Sandbox) => s.pause(), "paused"],
  ["resume", (s: Sandbox) => s.resume(), "active"],
  ["restart", (s: Sandbox) => s.restart(), "active"],
  ["resize", (s: Sandbox) => s.update({ memoryMb: 1536 }), "active"],
] as const;

for (const [name, change, status] of changes) {
  e2e(`a ${name} outlives an API that is away for a few seconds`, async (t) => {
    const sandbox = await t.sandbox();
    if (name === "resume") await sandbox.pause();
    const away = readsDown(8000);
    const here = await t.client({ fetch: away.fetch }).sandboxes.connect(
      sandbox.id,
    );
    await change(here);
    assert.ok(away.served() > 0, "no read was answered 502");
    assert.equal(here.state.status, status);
    assert.equal(here.state.pendingAction, undefined);
    if (name === "resize") assert.equal(here.state.memoryMb, 1536);
  });
}

for (
  const [limit, waitTimeoutMs, code] of [
    ["the wait's limit", 5000, "wait_timeout"],
    ["a minute of silence", undefined, "internal"],
  ] as const
) {
  e2e(`giving up on a pause after ${limit} says it was accepted`, async (t) => {
    const sandbox = await t.sandbox();
    const away = readsDown(Number.POSITIVE_INFINITY);
    const here = await t.client({ fetch: away.fetch }).sandboxes.connect(
      sandbox.id,
    );
    await assert.rejects(here.pause({ waitTimeoutMs }), (error) => {
      assert.ok(isBeyondError(error, code), String(error));
      assert.match(error.message, /was accepted and carries on/);
      assert.ok(error.message.includes(`connect("${sandbox.id}")`));
      return true;
    });
    await eventually(async () =>
      assert.equal((await sandbox.refresh()).status, "paused")
    );
  });
}
