import { Beyond, isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { inspect } from "node:util";
import {
  changed,
  e2e,
  eventually,
  gone,
  inside,
  output,
  proxy,
  type TestContext,
} from "./kit/index.ts";
import { field } from "./kit/ledger.ts";
import { fits } from "./kit/memory.ts";

// /dev/shm is memory: it survives a memory copy and not a filesystem one.
const mark = "echo disk > /root/disk && echo memory > /dev/shm/memory";
const look = "cat /root/disk /dev/shm/memory 2>/dev/null";

e2e("a memory fork keeps memory", { sandboxes: 3 }, async (t) => {
  const source = await t.sandbox();
  await inside(source, mark);
  let children: string[];
  {
    await using forks = await source.fork({
      mode: "memory",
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
      assert.ok(fork.expiresAt);
      const life = fork.expiresAt.getTime() - fork.state.createdAt.getTime();
      assert.ok(Math.abs(life - 600_000) < 30_000, `${life} ms`);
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
  // The size is the child's own, seen from inside it.
  assert.ok(await fits(source, 1500));
  assert.ok(await fits(cold, 300));
  assert.ok(!await fits(cold, 1500));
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
      // Remove the child outside the Python bridge while its fork is waiting
      // for the answer. A retry would run the fixture a second time.
      // The deliberate hold includes the child's entire startup and delete.
      // The scenario still has its original five-minute deadline.
      requestTimeoutMs: 180_000,
      maxRetries: 0,
      fetch: losingAChild(new Beyond(), made),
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

e2e(
  "a memory fork carries a program on, a filesystem fork does not",
  { sandboxes: 2 },
  async (t) => {
    const source = await t.sandbox();
    // The count is in memory and on disk, and the program holds it. Each file
    // is replaced whole, so a read never meets an empty one.
    await source.jobs.start("sh", [
      "-c",
      "i=0; while true; do i=$((i+1)); for d in /dev/shm /root; do echo $i > $d/next; mv $d/next $d/count; done; sleep 0.2; done",
    ], { id: "counter" });
    const count = async (sandbox: typeof source, file = "/dev/shm/count") =>
      Number(await output(sandbox, `cat ${file}`));
    const running = "pgrep -fc 'mv [$]d/next [$]d/coun[t]' || true";
    await eventually(async () => assert.ok(await count(source) > 10));
    assert.equal(await output(source, running), "1");
    const before = await count(source);
    {
      await using forks = await source.fork({ ttlSeconds: 600 });
      const [warm] = forks;
      const first = await count(warm);
      assert.ok(first >= before, `${first} after ${before}`);
      await eventually(async () => assert.ok(await count(warm) > first));
      const job = await warm.jobs.get("counter");
      assert.equal((await job.info()).state, "running");
    }
    await using forks = await source.fork({
      mode: "filesystem",
      ttlSeconds: 600,
    });
    const [cold] = forks;
    const kept = await count(cold, "/root/count");
    assert.ok(kept >= before, `${kept} after ${before}`);
    assert.equal(await output(cold, running), "0");
    assert.equal(await count(cold, "/root/count"), kept);
    assert.equal((await inside(cold, "test -e /dev/shm/count")).exitCode, 1);
  },
);

e2e(
  "a fork takes its own cpu, labels, idle limit and 20 minutes",
  { sandboxes: 2 },
  async (t) => {
    const source = await t.sandbox({ labels: { dropped: "yes" } });
    await using forks = await source.fork({
      mode: "filesystem",
      vcpus: 1,
      labels: { dropped: null, added: "yes" },
      idleTtlSeconds: 3600,
    });
    const [child] = forks;
    assert.equal(child.state.vcpus, 1);
    assert.equal(await output(child, "nproc"), "1");
    assert.deepEqual(child.state.labels, { ...t.owned.labels, added: "yes" });
    assert.equal(child.state.idleTtlSeconds, 3600);
    const { eligibleAt } = await child.activity();
    assert.ok(eligibleAt);
    const idle = eligibleAt.getTime() - child.state.createdAt.getTime();
    assert.ok(Math.abs(idle - 3_600_000) < 60_000, `${idle} ms`);
    // Not the source's 10 minutes: its own default.
    assert.ok(child.expiresAt);
    const life = child.expiresAt.getTime() - child.state.createdAt.getTime();
    assert.ok(Math.abs(life - 1_200_000) < 30_000, `${life} ms`);
  },
);

e2e(
  "a fork that really fails says why, and leaves no child",
  { sandboxes: 2 },
  async (t) => {
    for (const mode of ["memory", "filesystem"] as const) {
      // The copy can be done before the delete arrives, and then the fork works.
      // So it is tried again until the delete comes first.
      let failed = false;
      for (let tries = 0; !failed && tries < 8; tries++) {
        failed = await forkOfDeleted(t, mode);
      }
      assert.ok(failed, `${mode}: every copy was made before the delete`);
    }
  },
);

/**
 * Forks a sandbox that is deleted as soon as the API has accepted the fork.
 * Returns whether the fork failed, after checking how it did.
 */
async function forkOfDeleted(
  t: TestContext,
  mode: "memory" | "filesystem",
): Promise<boolean> {
  const source = await t.sandbox();
  const children: string[] = [];
  const here = await t.client({
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const response = await fetch(input, init);
      if (!url.pathname.endsWith("/fork")) return response;
      const answer: unknown = await response.clone().json();
      const made = field(answer, "sandboxes");
      assert.ok(Array.isArray(made));
      for (const child of made) children.push(String(field(child, "id")));
      await source.delete();
      return response;
    },
  }).sandboxes.connect(source.id);
  try {
    const forked = await here.fork({ mode, ttlSeconds: 600 });
    await forked[Symbol.asyncDispose]();
    return false;
  } catch (error) {
    assert.ok(isBeyondError(error, "fork_failed"), String(error));
    assert.equal(error.sandboxId, children[0]);
    // The platform's reason, which depends on how far the delete had come.
    assert.match(
      error.message,
      /^The fork failed: The sandbox(?:'s node)? \w.*\.$/,
    );
    assert.deepEqual(error.sandboxIds, []);
  }
  assert.equal(children.length, 1);
  for (const id of children) await gone(t.beyond, id);
  return true;
}

/** A client to which deleting any sandbox but `kept` seems to fail. */
function undeletable(t: TestContext, kept: string, childFails: boolean) {
  return t.client({
    maxRetries: 0,
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const response = await fetch(input, init);
      const one = /^\/v1\/sandboxes\/([^/]+)$/.exec(url.pathname)?.[1];
      if (one === undefined || one === kept) return response;
      if (init?.method === "DELETE") {
        return new Response("", { status: 500 });
      }
      return childFails && response.ok
        ? await changed(response, () => ({
          status: "failed",
          error_message: "the copy was lost",
        }))
        : response;
    },
  });
}

e2e(
  "a fork that cannot delete its failed child names it",
  { sandboxes: 2 },
  async (t) => {
    const source = await t.sandbox();
    const here = await undeletable(t, source.id, true).sandboxes.connect(
      source.id,
    );
    await assert.rejects(here.fork({ ttlSeconds: 600 }), (error) => {
      assert.ok(isBeyondError(error, "fork_failed"), String(error));
      assert.deepEqual(field(error, "sandboxIds"), [error.sandboxId]);
      assert.ok(error.message.includes(error.sandboxId), error.message);
      return true;
    });
  },
);

e2e(
  "leaving the scope of a fork throws what could not be deleted",
  { sandboxes: 2 },
  async (t) => {
    const source = await t.sandbox();
    const here = await undeletable(t, source.id, false).sandboxes.connect(
      source.id,
    );
    await assert.rejects(async () => {
      await using _ = await here.fork({ ttlSeconds: 600 });
    }, (e) => isBeyondError(e, "internal"));
  },
);
