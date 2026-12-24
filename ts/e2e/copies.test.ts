import { isBeyondError, type Snapshot } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import {
  client,
  inside,
  isGone,
  owned,
  removeLeftovers,
  run,
} from "./support.ts";

const beyond = client();
const snapshots: Snapshot[] = [];
after(async () => {
  await removeLeftovers(beyond);
  for (const snapshot of snapshots) {
    await snapshot.setTags([]).catch(() => {});
    await snapshot.delete();
  }
});

// /dev/shm is memory: it survives a memory copy and not a filesystem one.
const mark = "echo disk > /root/disk && echo memory > /dev/shm/memory";
const look = "cat /root/disk /dev/shm/memory 2>/dev/null";

void test("a memory fork keeps memory, a filesystem fork only files", async () => {
  await using source = await beyond.sandboxes.create(owned);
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
      assert.deepEqual(fork.state.labels, { run, child: "yes" });
      assert.equal(fork.state.source?.restored, "memory");
      assert.equal((await inside(fork, look)).stdout, "disk\nmemory\n");
    }
  }
  for (const id of children) assert.ok(await isGone(beyond, id));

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

void test("a snapshot can be named, tagged, started from and deleted", async () => {
  await using source = await beyond.sandboxes.create(owned);
  await inside(source, mark);
  const template = `${run}-template`;
  const saved = await source.snapshot({
    mode: "filesystem",
    template,
    tags: ["first"],
  });
  snapshots.push(saved);
  assert.equal(saved.state.status, "ready");
  assert.equal(saved.mode, "filesystem");
  assert.equal(saved.restores, "filesystem");
  assert.equal(saved.sandboxId, source.id);

  await saved.addTag("second");
  assert.deepEqual(saved.tags.toSorted(), ["first", "second"]);
  await saved.removeTag("first");
  assert.deepEqual(saved.tags, ["second"]);

  const found = await beyond.snapshots.get(saved.id);
  assert.equal(found.template, template);
  const listed: string[] = [];
  for await (
    const each of beyond.snapshots.list({ template, tag: "second" })
  ) listed.push(each.id);
  assert.deepEqual(listed, [saved.id]);

  {
    await using copy = await beyond.sandboxes.create({
      ...owned,
      template: `${template}:second`,
    });
    assert.equal((await inside(copy, look)).stdout, "disk\n");
    await saved.setTags([]);
    await assert.rejects(
      saved.delete(),
      (e) => isBeyondError(e, "snapshot_in_use") && e.sandboxes === 1,
    );
    await saved.setTags(["second"]);
  }
  await assert.rejects(
    async () => {
      // The copy is deleted in the background.
      for (;;) {
        try {
          await saved.delete();
          return;
        } catch (error) {
          if (!isBeyondError(error, "snapshot_in_use")) throw error;
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      }
    },
    (e) => isBeyondError(e, "snapshot_tagged") && e.tags.includes("second"),
  );
  await saved.setTags([]);
  await saved.delete();
  snapshots.pop();
  await assert.rejects(
    beyond.snapshots.get(saved.id),
    (e) => isBeyondError(e, "not_found"),
  );
});
