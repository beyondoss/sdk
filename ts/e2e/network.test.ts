// Lost replies, lost connections and redirects, made between the SDK and the
// real API.
import { isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import {
  downAfter,
  e2e,
  listen,
  loseFirstReply,
  proxy,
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
