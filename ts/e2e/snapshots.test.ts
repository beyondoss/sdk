import { isBeyondError, type ListSnapshotsFilter } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { inspect } from "node:util";
import { changed, e2e, eventually, inside, output } from "./kit/index.ts";

e2e("a snapshot can be named, tagged, found and listed", async (t) => {
  const source = await t.sandbox();
  const template = t.name("template");
  const saved = await source.snapshot({
    mode: "filesystem",
    template,
    tags: ["first"],
  });
  assert.equal(saved.state.status, "ready");
  assert.equal(saved.mode, "filesystem");
  assert.equal(saved.restores, "filesystem");
  assert.equal(saved.sandboxId, source.id);

  await saved.addTag("second");
  assert.deepEqual(saved.tags.toSorted(), ["first", "second"]);
  await saved.removeTag("first");
  assert.deepEqual(saved.tags, ["second"]);

  const found = await t.beyond.snapshots.get(saved.id);
  assert.equal(found.template, template);
  const listed: string[] = [];
  for await (
    const each of t.beyond.snapshots.list({ template, tag: "second" })
  ) listed.push(each.id);
  assert.deepEqual(listed, [saved.id]);
  // A template alone lists only what is in it.
  const loose = await source.snapshot({ mode: "filesystem" });
  const of = async (filter: ListSnapshotsFilter) =>
    (await t.beyond.snapshots.list(filter).page()).items.map((s) => s.id);
  assert.deepEqual(await of({ template }), [saved.id]);
  assert.deepEqual(await of({ sandboxId: source.id }), [loose.id, saved.id]);
});

e2e(
  "a snapshot in use or tagged is not deleted",
  { sandboxes: 2 },
  async (t) => {
    const source = await t.sandbox();
    await inside(source, "echo disk > /root/disk && echo ram > /dev/shm/ram");
    const template = t.name("template");
    const saved = await source.snapshot({
      mode: "filesystem",
      template,
      tags: ["kept"],
    });
    {
      await using copy = await t.sandbox({ template: `${template}:kept` });
      assert.equal((await inside(copy, "cat /root/disk")).stdout, "disk\n");
      // Files only: what was in memory is not there.
      assert.equal(copy.state.source?.restored, "filesystem");
      assert.equal((await inside(copy, "test -e /dev/shm/ram")).exitCode, 1);
      await saved.setTags([]);
      await assert.rejects(
        saved.delete(),
        (e) => isBeyondError(e, "snapshot_in_use") && e.sandboxes === 1,
      );
      await saved.setTags(["kept"]);
    }
    // The copy is deleted in the background: then only the tag holds it.
    await eventually(() =>
      assert.rejects(
        saved.delete(),
        (e) => isBeyondError(e, "snapshot_tagged") && e.tags.includes("kept"),
      )
    );
    await saved.setTags([]);
    await saved.delete();
    await assert.rejects(
      t.beyond.snapshots.get(saved.id),
      (e) => isBeyondError(e, "not_found"),
    );
  },
);

e2e(
  "a started program is saved, and the copy answers at once",
  { sandboxes: 2 },
  async (t) => {
    const source = await t.sandbox();
    await inside(source, "echo ram > /dev/shm/ram");
    const saved = await source.snapshot({
      mode: "memory",
      template: t.name("served"),
      startup: {
        command: "cd /tmp && echo up > at && exec python3 -m http.server 3000",
        readyCommand: "curl -sf localhost:3000/at",
        timeoutSeconds: 60,
      },
    });
    assert.equal(saved.mode, "memory");
    assert.equal(saved.restores, "memory");
    const copy = await t.sandbox({ snapshotId: saved.id });
    // One try: nothing is left to wait for.
    assert.equal(await output(copy, "curl -s -m 2 localhost:3000/at"), "up");
    assert.equal(await output(copy, "cat /dev/shm/ram"), "ram");
  },
);

e2e("a snapshot says what it holds, and prints it", async (t) => {
  const sandbox = await t.sandbox();
  const snapshot = await sandbox.snapshot();
  const { vcpus, memoryMb, appId } = sandbox.state;
  assert.deepEqual(
    [snapshot.appId, snapshot.sandboxId, snapshot.vcpus, snapshot.memoryMb],
    [appId, sandbox.id, vcpus, memoryMb],
  );
  assert.ok(Date.now() - snapshot.createdAt.getTime() < 120_000);
  const printed = inspect(snapshot);
  assert.ok(printed.includes(snapshot.id), printed);
  assert.deepEqual(
    JSON.parse(JSON.stringify(snapshot)),
    JSON.parse(
      JSON.stringify({
        id: snapshot.id,
        appId,
        sandboxId: sandbox.id,
        createdAt: snapshot.createdAt,
        state: snapshot.state,
        mode: snapshot.mode,
        restores: snapshot.restores,
        vcpus,
        memoryMb,
        tags: [],
      }),
    ),
  );
  // A status newer than this SDK.
  const newer = await t.client({
    fetch: async (input, init) =>
      await changed(await fetch(input, init), () => ({ status: "frozen" })),
  }).snapshots.get(snapshot.id);
  assert.deepEqual(newer.state, { status: "unknown", apiStatus: "frozen" });
});

e2e("a snapshot is creating until ready, and get waits", async (t) => {
  const source = await t.sandbox();
  // Asked for without waiting, as another program would have.
  const data = await t.beyond.api.POST("/v1/snapshots", {
    params: { header: { "Idempotency-Key": randomUUID() } },
    body: {
      sandbox_id: source.id,
      mode: "memory",
      template: t.name("slow"),
      startup: {
        command: "sleep 300",
        ready_command: "sleep 8",
        timeout_seconds: 60,
      },
    },
  });
  const of = async (status: "creating" | "ready") => {
    const page = await t.beyond.snapshots.list({
      sandboxId: source.id,
      status: [status],
    }).page();
    return page.items.map((each) => each.id);
  };
  assert.deepEqual(await of("creating"), [data.id]);
  assert.deepEqual(await of("ready"), []);
  const urls: string[] = [];
  const watched = t.client({ onRequest: ({ url }) => urls.push(url) });
  const found = await watched.snapshots.get(data.id);
  assert.equal(found.state.status, "ready");
  assert.ok(urls.some((url) => url.endsWith(`${data.id}?wait=ready`)));
  assert.deepEqual(await of("ready"), [data.id]);
});

// The second is the start that is refused.
e2e("a program never ready fails, saying why", { sandboxes: 2 }, async (t) => {
  const source = await t.sandbox();
  const good = await source.snapshot({ mode: "filesystem" });
  let id = "";
  const began = Date.now();
  await assert.rejects(
    source.snapshot({
      template: t.name("never"),
      startup: {
        command: "sleep 300",
        readyCommand: "false",
        timeoutSeconds: 5,
      },
    }),
    (e) => isBeyondError(e, "snapshot_failed") && /ready/.test(e.message),
  );
  // Your 5 seconds, not the default, which is much longer.
  assert.ok(Date.now() - began < 60_000, `${Date.now() - began} ms`);
  const failed = await t.beyond.snapshots.list({
    sandboxId: source.id,
    status: ["failed"],
  }).page();
  [id = ""] = failed.items.map((each) => each.id);
  assert.equal(failed.items.length, 1);
  assert.notEqual(id, good.id);
  const found = await t.beyond.snapshots.get(id);
  assert.equal(found.state.status, "failed");
  await assert.rejects(
    t.sandbox({ snapshotId: id }),
    (e) => isBeyondError(e, "snapshot_failed"),
  );
});

e2e("snapshots are listed in either order, a page at a time", async (t) => {
  const source = await t.sandbox();
  const take = () =>
    source.snapshot({ mode: "filesystem", template: t.name("many") });
  const older = await take();
  const newer = await take();
  const listed = async (filter: ListSnapshotsFilter) => {
    const page = await t.beyond.snapshots.list({
      sandboxId: source.id,
      ...filter,
    }).page();
    return { ids: page.items.map((each) => each.id), next: page.next };
  };
  const both = [newer.id, older.id];
  assert.deepEqual((await listed({})).ids, both);
  assert.deepEqual((await listed({ order: "newest" })).ids, both);
  assert.deepEqual(
    (await listed({ order: "oldest" })).ids,
    [older.id, newer.id],
  );
  const first = await listed({ limit: 1 });
  assert.deepEqual(first.ids, [newer.id]);
  assert.ok(first.next);
  assert.deepEqual((await listed({ after: first.next })).ids, [older.id]);
});

e2e("a snapshot is named later, and a moved tag leaves the rest", async (t) => {
  const source = await t.sandbox();
  const template = t.name("later");
  const older = await source.snapshot({
    mode: "filesystem",
    template,
    tags: ["prod", "old"],
  });
  const newer = await source.snapshot({ mode: "filesystem" });
  assert.equal(newer.template, undefined);
  await newer.setTemplate(template, { tags: ["new"] });
  assert.equal(newer.template, template);
  assert.deepEqual(newer.tags, ["new"]);
  await newer.addTag("prod");
  assert.deepEqual(newer.tags.toSorted(), ["new", "prod"]);
  await older.refresh();
  assert.deepEqual(older.tags, ["old"]);
  // Both are in the template: the tag picks one.
  const tagged = async (tag?: string) =>
    (await t.beyond.snapshots.list({ template, tag }).page()).items
      .map((each) => each.id);
  assert.deepEqual(await tagged(), [newer.id, older.id]);
  assert.deepEqual(await tagged("old"), [older.id]);
  assert.deepEqual(await tagged("prod"), [newer.id]);
});

e2e(
  "a snapshot can be deleted right after the sandbox made from it",
  { sandboxes: 2 },
  async (t) => {
    const source = await t.sandbox();
    const saved = await source.snapshot({ mode: "filesystem" });
    t.defer(() => saved.delete());
    const made = await t.sandbox({ snapshotId: saved.id });
    await assert.rejects(
      saved.delete(),
      (e) => isBeyondError(e, "snapshot_in_use") && e.sandboxes === 1,
    );
    await made.delete();
    await saved.delete();
    await assert.rejects(
      t.beyond.snapshots.get(saved.id),
      (e) => isBeyondError(e, "not_found"),
    );
  },
);
