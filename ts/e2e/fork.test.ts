import { type Beyond, isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { inspect } from "node:util";
import { e2e, gone, inside, proxy } from "./kit/index.ts";
import { field } from "./kit/ledger.ts";

// /dev/shm is memory: it survives a memory copy and not a filesystem one.
const mark = "echo disk > /root/disk && echo memory > /dev/shm/memory";
const look = "cat /root/disk /dev/shm/memory 2>/dev/null";

e2e("a memory fork keeps memory", { sandboxes: 3 }, async (t) => {
  const source = await t.sandbox();
  await inside(source, mark);
  let children: string[];
  {
    await using forks = await source.fork({
      count: 2,
      labels: { child: "yes" },
      ttlSeconds: 600,
    });
    children = forks.map((fork) => fork.id);
    assert.equal(forks.length, 2);
    for (const fork of forks) {
      assert.equal(fork.state.status, "active");
      assert.deepEqual(fork.state.labels, { ...t.owned.labels, child: "yes" });
      assert.equal(fork.state.source?.restored, "memory");
      assert.equal((await inside(fork, look)).stdout, "disk\nmemory\n");
    }
  }
  for (const id of children) await gone(t.beyond, id);
});

e2e("a filesystem fork keeps only files", { sandboxes: 2 }, async (t) => {
  const source = await t.sandbox();
  await inside(source, mark);
  await using forks = await source.fork({
    mode: "filesystem",
    memoryMb: 1024,
    ttlSeconds: 600,
  });
  const [cold] = forks;
  assert.equal(cold.state.memoryMb, 1024);
  assert.equal(cold.state.source?.restored, "filesystem");
  assert.equal((await inside(cold, look)).stdout, "disk\n");
});

/** Deletes the first child of a fork before the SDK hears it was made. */
function losingAChild(beyond: Beyond, made: string[]): typeof fetch {
  return async (input, init) => {
    const response = await fetch(input, init);
    const url = new URL(input instanceof Request ? input.url : input);
    if (init?.method !== "POST" || !url.pathname.endsWith("/fork")) {
      return response;
    }
    const body = await response.text();
    const children = field(JSON.parse(body), "sandboxes");
    assert.ok(Array.isArray(children));
    for (const child of children) made.push(String(field(child, "id")));
    // Once it runs: a delete while it starts can leave it in `deleting`.
    const doomed = await beyond.sandboxes.connect(made[0] ?? "");
    await doomed.delete();
    return new Response(body, response);
  };
}

e2e(
  "a failed fork deletes its children even if the reason cannot be read",
  { sandboxes: 3 },
  async (t) => {
    const source = await t.sandbox();
    await using cutting = await proxy(({ method, path }) =>
      method === "GET" && path.startsWith("/v1/snapshots/") ? "cut" : "pass"
    );
    const made: string[] = [];
    const through = t.client({
      baseUrl: cutting.url,
      fetch: losingAChild(t.beyond, made),
    });
    const here = await through.sandboxes.connect(source.id);
    await assert.rejects(
      here.fork({ count: 2, ttlSeconds: 600 }),
      (error) => {
        assert.ok(isBeyondError(error, "fork_failed"), String(error));
        assert.equal(error.sandboxId, made[0]);
        assert.deepEqual(error.sandboxIds, []);
        assert.ok(!inspect(error, { depth: 5 }).includes("still exists"));
        return true;
      },
    );
    assert.ok(cutting.seen.some((r) => r.path.startsWith("/v1/snapshots/")));
    assert.equal(made.length, 2);
    for (const id of made) await gone(t.beyond, id);
  },
);
