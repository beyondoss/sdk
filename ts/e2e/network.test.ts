// Lost replies, lost connections and redirects, made between the SDK and the
// real API.
import { type AnyBeyondError, isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { inspect } from "node:util";
import {
  downAfter,
  e2e,
  eventually,
  holdReply,
  inside,
  listen,
  loseFirstReply,
  proxy,
  ready,
  type TestContext,
} from "./kit/index.ts";

/** The same request, sent twice, byte for byte. */
function sameBytesTwice(
  seen: readonly { method: string; path: string }[],
  path: RegExp,
): void {
  const sent = seen.filter((r) => r.method === "POST" && path.test(r.path));
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1], sent[0]);
}

async function sandboxIds({ beyond, owned }: TestContext): Promise<string[]> {
  const ids: string[] = [];
  for await (
    const each of beyond.sandboxes.list({ labels: owned.labels })
  ) ids.push(each.id);
  return ids.toSorted();
}

e2e("a lost reply to create gives back the same sandbox", async (t) => {
  const path = /^\/v1\/sandboxes$/;
  await using lossy = await proxy(loseFirstReply(path));
  const through = t.client({ baseUrl: lossy.url });
  const sandbox = await through.sandboxes.create(t.owned);
  sameBytesTwice(lossy.seen, path);
  assert.deepEqual(await sandboxIds(t), [sandbox.id]);
});

e2e(
  "a lost reply to fork gives back the same child",
  { sandboxes: 2 },
  async (t) => {
    const source = await t.sandbox();
    const path = /\/fork$/;
    await using lossy = await proxy(loseFirstReply(path));
    const through = t.client({ baseUrl: lossy.url });
    const here = await through.sandboxes.connect(source.id);
    await using forks = await here.fork({ ttlSeconds: 600 });
    sameBytesTwice(lossy.seen, path);
    assert.deepEqual(
      await sandboxIds(t),
      [source.id, forks[0].id].toSorted(),
    );
  },
);

e2e("a lost reply to snapshot gives back the same snapshot", async (t) => {
  const source = await t.sandbox();
  const path = /^\/v1\/snapshots$/;
  await using lossy = await proxy(loseFirstReply(path));
  const through = t.client({ baseUrl: lossy.url });
  const here = await through.sandboxes.connect(source.id);
  const saved = await here.snapshot({
    template: t.name("lost"),
  });
  sameBytesTwice(lossy.seen, path);
  const listed: string[] = [];
  for await (
    const each of t.beyond.snapshots.list({ sandboxId: source.id })
  ) listed.push(each.id);
  assert.deepEqual(listed, [saved.id]);
});

e2e(
  "a connection lost while create waits names the sandbox it made",
  async (t) => {
    await using dying = await proxy(downAfter(/^\/v1\/sandboxes$/));
    const through = t.client({ baseUrl: dying.url });
    let id = "";
    await assert.rejects(through.sandboxes.create(t.owned), (error) => {
      assert.ok(isBeyondError(error, "transport"), String(error));
      [id = ""] = error.sandboxIds ?? [];
      assert.ok(id, "no sandbox is named");
      assert.ok(error.message.includes(`connect("${id}")`), error.message);
      return true;
    });
    assert.equal((await t.beyond.sandboxes.connect(id)).id, id);
  },
);

e2e(
  "a connection lost while fork waits names the children",
  { sandboxes: 2 },
  async (t) => {
    const source = await t.sandbox();
    await using dying = await proxy(downAfter(/\/fork$/));
    const through = t.client({ baseUrl: dying.url });
    const here = await through.sandboxes.connect(source.id);
    await assert.rejects(here.fork({ ttlSeconds: 600 }), (error) => {
      assert.ok(isBeyondError(error, "transport"), String(error));
      const [child = ""] = error.sandboxIds ?? [];
      assert.ok(child && child !== source.id, "no child is named");
      assert.ok(error.snapshotId);
      assert.ok(error.message.includes(child), error.message);
      return true;
    });
  },
);

e2e("a connection lost while snapshot waits names it", async (t) => {
  const source = await t.sandbox();
  await using dying = await proxy(downAfter(/^\/v1\/snapshots$/));
  const through = t.client({ baseUrl: dying.url });
  const here = await through.sandboxes.connect(source.id);
  let id = "";
  await assert.rejects(
    here.snapshot({ template: t.name("cut") }),
    (error) => {
      assert.ok(isBeyondError(error, "transport"), String(error));
      id = error.snapshotId ?? "";
      assert.ok(error.message.includes(id) && id, error.message);
      return true;
    },
  );
  assert.equal((await t.beyond.snapshots.get(id)).sandboxId, source.id);
});

/** The error of a call whose reply the proxy threw away. */
async function lostReply(work: Promise<unknown>): Promise<AnyBeyondError> {
  try {
    await work;
  } catch (error) {
    assert.ok(isBeyondError(error, "transport"), String(error));
    assert.ok(error.idempotencyKey, "no key to repeat with");
    assert.ok(error.message.includes(error.idempotencyKey), error.message);
    return error;
  }
  throw new Error("the reply arrived");
}

e2e("a create that lost its reply can be repeated by its key", async (t) => {
  await using lossy = await proxy(loseFirstReply(/^\/v1\/sandboxes$/));
  const through = t.client({ baseUrl: lossy.url, maxRetries: 0 });
  const error = await lostReply(through.sandboxes.create(t.owned));
  assert.equal(error.retryable, false);
  assert.ok(error.sandboxName);
  assert.ok(error.message.includes(error.sandboxName), error.message);
  const sandbox = await through.sandboxes.create({
    ...t.owned,
    idempotencyKey: error.idempotencyKey,
  });
  assert.equal(sandbox.name, error.sandboxName);
  assert.deepEqual(await sandboxIds(t), [sandbox.id]);
});

e2e("giving up before create answers says how to repeat it", async (t) => {
  const held = t.client({ fetch: holdReply(/^\/v1\/sandboxes$/, 60_000) });
  let key = "";
  await assert.rejects(
    held.sandboxes.create({ ...t.owned, waitTimeoutMs: 6000 }),
    (error) => {
      assert.ok(isBeyondError(error, "wait_timeout"), String(error));
      assert.equal(error.retryable, false);
      assert.ok(error.sandboxName);
      key = error.idempotencyKey ?? "";
      assert.ok(key && error.message.includes(key), error.message);
      return true;
    },
  );
  const sandbox = await t.sandbox({ idempotencyKey: key });
  assert.deepEqual(await sandboxIds(t), [sandbox.id]);
});

e2e(
  "a fork that lost its reply can be repeated by its key",
  { sandboxes: 2 },
  async (t) => {
    const source = await t.sandbox();
    await using lossy = await proxy(loseFirstReply(/\/fork$/));
    const through = t.client({ baseUrl: lossy.url, maxRetries: 0 });
    const here = await through.sandboxes.connect(source.id);
    const options = { ttlSeconds: 600, idempotencyKey: t.name("fork") };
    const error = await lostReply(here.fork(options));
    assert.equal(error.retryable, true, "the caller chose the key");
    await using forks = await here.fork(options);
    assert.deepEqual(
      await sandboxIds(t),
      [source.id, forks[0].id].toSorted(),
    );
  },
);

e2e("a snapshot that lost its reply can be repeated by its key", async (t) => {
  const source = await t.sandbox();
  await using lossy = await proxy(loseFirstReply(/^\/v1\/snapshots$/));
  const through = t.client({ baseUrl: lossy.url, maxRetries: 0 });
  const here = await through.sandboxes.connect(source.id);
  const template = t.name("again");
  const error = await lostReply(here.snapshot({ template }));
  assert.equal(error.retryable, false);
  const saved = await here.snapshot({
    template,
    idempotencyKey: error.idempotencyKey,
  });
  const listed: string[] = [];
  for await (
    const each of t.beyond.snapshots.list({ sandboxId: source.id })
  ) listed.push(each.id);
  assert.deepEqual(listed, [saved.id]);
});

e2e("a restart that lost its reply can be repeated by its key", async (t) => {
  const source = await t.sandbox();
  await using lossy = await proxy(loseFirstReply(/\/restart$/));
  const through = t.client({ baseUrl: lossy.url, maxRetries: 0 });
  const here = await through.sandboxes.connect(source.id);
  const error = await lostReply(here.restart());
  assert.equal(error.retryable, false);
  await eventually(async () => {
    const state = await source.refresh();
    assert.equal(state.pendingAction, undefined);
    assert.equal(state.status, "active");
  }, { within: 60_000, every: 500 });
  await ready(source);
  // Memory does not survive a reboot: the mark tells whether there was another.
  await inside(source, "echo once > /dev/shm/mark");
  await here.restart({ idempotencyKey: error.idempotencyKey });
  await ready(source);
  assert.equal((await inside(source, "cat /dev/shm/mark")).stdout, "once\n");
});

for (const status of [301, 302, 303, 307, 308]) {
  e2e(`a ${status} redirect is refused and nothing follows it`, async (t) => {
    const reached: string[] = [];
    await using elsewhere = await listen(createServer((request, response) => {
      reached.push(request.url ?? "");
      response.end();
    }));
    let asked = 0;
    await using redirecting = await listen(
      createServer((request, response) => {
        asked++;
        response.writeHead(status, {
          location: elsewhere.url + request.url,
        });
        response.end();
      }),
    );
    await assert.rejects(
      t.client({ baseUrl: redirecting.url }).sandboxes.create(t.owned),
      (e) => isBeyondError(e, "protocol") && e.status === status,
    );
    assert.equal(asked, 1);
    assert.deepEqual(reached, []);
  });
}

for (const status of [301, 302, 303, 307, 308]) {
  e2e(
    `a ${status} redirect from a sandbox's address is refused, not followed`,
    async (t) => {
      const reached: string[] = [];
      await using elsewhere = await listen(
        createServer((request, response) => {
          reached.push(request.url ?? "");
          response.end("{}");
        }),
      );
      await using redirecting = await listen(
        createServer((request, response) => {
          request.resume();
          response.writeHead(status, {
            location: elsewhere.url + request.url,
          });
          response.end();
        }),
      );
      const { id } = await t.sandbox();
      // What the sandbox's address answers, as a program on its port could. The
      // request goes on as the SDK made it, `redirect` included.
      let sent = 0;
      const sandbox = await t.client({
        maxRetries: 0,
        fetch: async (input, init) => {
          const url = new URL(input instanceof Request ? input.url : input);
          if (!url.hostname.startsWith(`${id}-`)) {
            return await fetch(input, init);
          }
          sent++;
          return await fetch(redirecting.url + url.pathname, init);
        },
      }).sandboxes.connect(id);
      const signal = AbortSignal.timeout(30_000);
      const calls = [
        () => sandbox.exec("true", [], { signal }),
        () => sandbox.jobs.start("true", [], { signal }),
        () => sandbox.files.read("/etc/hostname", { signal }),
        () => sandbox.files.write("/tmp/a", "a", { signal }),
        async () => {
          for await (const _ of sandbox.logs({ signal })) continue;
        },
        () => sandbox.countLogs({
          start: new Date(0),
          end: new Date(),
          calculations: [{ op: "count" }],
          signal,
        }),
        () => sandbox.download("/etc", "/tmp/never-made", { signal }),
      ];
      for (const call of calls) {
        const before = sent;
        await assert.rejects(call(), (error) => {
          assert.ok(isBeyondError(error), `${String(call)}: ${String(error)}`);
          assert.ok(
            !inspect(error, { depth: 10, showHidden: true })
              .includes("Bearer"),
          );
          return true;
        }, String(call));
        assert.ok(sent > before, String(call));
      }
      assert.deepEqual(reached, []);
    },
  );
}
