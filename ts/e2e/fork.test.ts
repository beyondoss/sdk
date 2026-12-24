import assert from "node:assert/strict";
import { e2e, gone, inside } from "./kit/index.ts";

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
