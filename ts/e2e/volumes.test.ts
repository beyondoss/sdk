// Files that outlive a sandbox. Every check of a file is a command in a sandbox.
import { isBeyondError, type Sandbox, type Volume } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { inspect } from "node:util";
import {
  all,
  e2e,
  eventually,
  free,
  gone,
  goneVolume,
  inside,
  mounted,
  output,
  type TestContext,
} from "./kit/index.ts";
import { defaultApp } from "./kit/variables.ts";

const missing = "zzzzzzzzzzzz";
const none = { sandboxes: 0 };

/** Written and synced, so that deleting the sandbox at once keeps it. */
async function write(sandbox: Sandbox, path: string, value: string) {
  const { exitCode } = await inside(sandbox, `echo ${value} > ${path} && sync`);
  assert.equal(exitCode, 0);
}

const read = (sandbox: Sandbox, path: string) => output(sandbox, `cat ${path}`);

async function make(t: TestContext, word: string): Promise<Volume> {
  return await t.beyond.volumes.create({ name: t.name(word) });
}

e2e(
  "files in a volume are there in the next sandbox, by name and by ID",
  { sandboxes: 2 },
  async (t) => {
    const name = t.name("work");
    const first = await t.sandbox({ volumes: [{ name, path: "/data" }] });
    const { volumeId } = mounted(first);
    assert.deepEqual(first.state.volumes, [{ volumeId, name, path: "/data" }]);
    await write(first, "/data/file", "kept");
    await write(first, "/root/disk", "lost");
    await first.delete();

    // Asked for at once: it waits for the first to let go.
    const byName = await t.sandbox({ volumes: [{ name, path: "/data" }] });
    assert.equal(mounted(byName).volumeId, volumeId);
    assert.equal(await read(byName, "/data/file"), "kept");
    assert.notEqual((await inside(byName, "cat /root/disk")).exitCode, 0);
    await write(byName, "/data/file", "again");
    await byName.delete();

    const byId = await t.sandbox({
      volumes: [{ volumeId, path: "/elsewhere" }],
    });
    assert.deepEqual(byId.state.volumes, [
      { volumeId, name, path: "/elsewhere" },
    ]);
    assert.equal(await read(byId, "/elsewhere/file"), "again");
  },
);

e2e("a second create of a name is the same volume", async (t) => {
  const name = t.name("same");
  const made = await t.beyond.volumes.create({ name });
  const again = await t.beyond.volumes.create({ name });
  assert.equal(again.id, made.id);
  assert.deepEqual(
    [made.name, made.shared, made.sizeBytes, made.inUse, made.sourceVolumeId],
    [name, false, 0, false, null],
  );
  assert.ok(Date.now() - made.createdAt.getTime() < 120_000);
  assert.deepEqual(
    JSON.parse(JSON.stringify(made)),
    JSON.parse(JSON.stringify({
      id: made.id,
      appId: made.appId,
      name,
      shared: false,
      sizeBytes: 0,
      inUse: false,
      sourceVolumeId: null,
      createdAt: made.createdAt,
    })),
  );
  assert.ok(inspect(made).includes(made.id));

  const sandbox = await t.sandbox({ volumes: [{ name, path: "/data" }] });
  assert.equal(mounted(sandbox).volumeId, made.id);
  assert.equal(sandbox.state.appId, made.appId);
});

// The second and third are the creates that are refused.
e2e(
  "a volume in use is refused, to a mount and to a delete",
  { sandboxes: 3 },
  async (t) => {
    const name = t.name("held");
    const holder = await t.sandbox({ volumes: [{ name, path: "/data" }] });
    const { volumeId } = mounted(holder);
    const held = (e: unknown) =>
      isBeyondError(e, "volume_in_use") && e.volumeId === volumeId
      && e.sandboxId === holder.id;
    await assert.rejects(t.sandbox({ volumes: [{ name, path: "/a" }] }), held);
    await assert.rejects(
      t.sandbox({ volumes: [{ volumeId, path: "/a" }] }),
      held,
    );
    const found = await t.beyond.volumes.get(volumeId);
    assert.equal(found.inUse, true);
    await assert.rejects(found.delete(), held);
    await assert.rejects(t.beyond.volumes.delete(volumeId), held);

    const users = await all(t.beyond.sandboxes.list({ volumeId }));
    assert.deepEqual(users.map((each) => each.id), [holder.id]);
    // A list does not say what is mounted: a read of one does.
    const [listed] = users;
    assert.equal(listed?.state.volumes, undefined);
    await listed?.refresh();
    assert.deepEqual(listed?.state.volumes, holder.state.volumes);

    await holder.delete();
    await free(t, volumeId);
    assert.deepEqual(await all(t.beyond.sandboxes.list({ volumeId })), []);
    await found.delete();
    // Again, both ways, and of one that never was.
    await found.delete();
    await t.beyond.volumes.delete(volumeId);
    await t.beyond.volumes.delete(missing);
    await goneVolume(t, volumeId);
    // The name is free, and what it had is not.
    assert.notEqual((await t.beyond.volumes.create({ name })).id, volumeId);
  },
);

e2e("a volume is renamed, not to a name in use", none, async (t) => {
  const first = await make(t, "first");
  const other = await make(t, "other");
  const name = t.name("renamed");
  const { id } = first;
  await first.update({ name });
  assert.deepEqual([first.id, first.name], [id, name]);
  assert.equal((await t.beyond.volumes.get(id)).name, name);
  await assert.rejects(
    first.update({ name: other.name ?? "" }),
    (e) =>
      isBeyondError(e, "conflict") && e.volumeId === other.id
      && e.hint.includes("Volume.get"),
  );
  assert.equal(first.name, name);
});

e2e(
  "volumes are listed, filtered and read a page at a time",
  none,
  async (t) => {
    const made = [
      await make(t, "a"),
      await make(t, "b"),
      await make(t, "c"),
    ];
    const ids = made.map((each) => each.id);
    const [, second] = made;
    assert.ok(second !== undefined && second.name !== null);
    const named = await t.beyond.volumes.list({ name: second.name }).page();
    assert.deepEqual(named.items.map((each) => each.id), [second.id]);
    assert.equal(named.next, undefined);

    const { appId } = second;
    const newest = await t.beyond.volumes.list({ appId, limit: 1 }).page();
    assert.equal(newest.items.length, 1);
    assert.ok(newest.next !== undefined);
    const older = await t.beyond.volumes.list({ appId }).page({
      after: newest.next,
      limit: 1,
    });
    assert.notEqual(older.items[0]?.id, newest.items[0]?.id);

    // Every page, newest first, each volume once.
    const listed = (await all(t.beyond.volumes.list({ appId, limit: 2 })))
      .map((each) => each.id);
    assert.equal(new Set(listed).size, listed.length);
    assert.deepEqual(
      listed.filter((id) => ids.includes(id)),
      ids.toReversed(),
    );
  },
);

e2e(
  "a fork gets its own copies; a named one outlives it, an unnamed one not",
  { sandboxes: 3 },
  async (t) => {
    const name = t.name("source");
    const source = await t.sandbox({ volumes: [{ name, path: "/data" }] });
    const original = mounted(source).volumeId;
    await write(source, "/data/file", "before");

    const [kept, dropped] = await source.fork({ count: 2 });
    assert.ok(dropped !== undefined);
    const keptId = mounted(kept).volumeId;
    const droppedId = mounted(dropped).volumeId;
    assert.equal(new Set([original, keptId, droppedId]).size, 3);
    assert.deepEqual(kept.state.volumes, [
      { volumeId: keptId, name: null, path: "/data" },
    ]);
    assert.equal(await read(kept, "/data/file"), "before");
    await write(kept, "/data/file", "fork");
    await write(source, "/data/file", "source");
    assert.equal(await read(source, "/data/file"), "source");
    assert.equal(await read(kept, "/data/file"), "fork");
    assert.equal(await read(dropped, "/data/file"), "before");

    const copy = await t.beyond.volumes.get(keptId);
    assert.deepEqual([copy.name, copy.sourceVolumeId], [null, original]);
    const winner = t.name("winner");
    await copy.update({ name: winner });
    await kept.delete();
    await dropped.delete();
    await goneVolume(t, droppedId);

    const next = await t.sandbox({
      volumes: [{ name: winner, path: "/data" }],
    });
    assert.equal(mounted(next).volumeId, keptId);
    assert.equal(await read(next, "/data/file"), "fork");
  },
);

e2e(
  "a snapshot keeps the volumes, and a mount of yours takes their place",
  { sandboxes: 4 },
  async (t) => {
    const source = await t.sandbox({
      volumes: [{ name: t.name("saved"), path: "/data" }],
    });
    const original = mounted(source).volumeId;
    await write(source, "/data/file", "before");
    await write(source, "/dev/shm/ram", "ram");
    // Replacing a captured mount needs a filesystem boot.
    const snapshot = await source.snapshot();
    await write(source, "/data/file", "after");

    const copy = await t.sandbox({ snapshotId: snapshot.id });
    const { volumeId, name } = mounted(copy);
    assert.equal(name, null);
    assert.notEqual(volumeId, original);
    assert.equal(await read(copy, "/data/file"), "before");
    assert.equal(copy.state.source?.restored, "memory");
    assert.equal(await read(copy, "/dev/shm/ram"), "ram");
    assert.equal(
      (await t.beyond.volumes.get(volumeId)).sourceVolumeId,
      original,
    );

    const mine = t.name("mine");
    const other = await t.sandbox({
      snapshotId: snapshot.id,
      volumes: [{ name: mine, path: "/data" }],
    });
    assert.equal(other.state.source?.restored, "filesystem");
    assert.equal((await inside(other, "test -e /dev/shm/ram")).exitCode, 1);
    assert.equal(mounted(other).name, mine);
    assert.notEqual((await inside(other, "cat /data/file")).exitCode, 0);

    // A new path takes a spare drive and preserves the captured memory.
    const own = await make(t, "beside");
    const both = await t.sandbox({
      snapshotId: snapshot.id,
      volumes: [{ volumeId: own.id, path: "/mine" }],
    });
    assert.equal(both.state.source?.restored, "memory");
    assert.equal(await read(both, "/dev/shm/ram"), "ram");
    assert.equal(await read(both, "/data/file"), "before");
    await write(both, "/mine/file", "mine");
    const at = Object.fromEntries(
      (both.state.volumes ?? []).map((v) => [v.path, v.volumeId]),
    );
    assert.deepEqual(Object.keys(at).toSorted(), ["/data", "/mine"]);
    assert.equal(at["/mine"], own.id);
    assert.ok(at["/data"] !== original && at["/data"] !== volumeId);
    assert.equal(await output(both, "mountpoint -q /mine && echo yes"), "yes");
  },
);

for (const mode of ["memory", "filesystem"] as const) {
  e2e(
    `a ${mode} snapshot and a ${mode} fork copy every volume`,
    { sandboxes: 2 },
    async (t) => {
      const paths = ["/one", "/two"];
      const source = await t.sandbox({
        volumes: paths.map((path) => ({
          name: t.name(`${mode}${path.slice(1)}`),
          path,
        })),
      });
      const originals = source.state.volumes ?? [];
      assert.equal(originals.length, 2);
      for (const path of paths) await write(source, `${path}/file`, path);

      /** Its own copy of each, at the same path, with the same file. */
      const copies = async (copy: Sandbox) => {
        const volumes = copy.state.volumes ?? [];
        assert.deepEqual(volumes.map((v) => v.path).toSorted(), paths);
        for (const { volumeId, path } of volumes) {
          assert.equal(await read(copy, `${path}/file`), path);
          const original = originals.find((v) => v.path === path);
          assert.notEqual(volumeId, original?.volumeId);
          assert.equal(
            (await t.beyond.volumes.get(volumeId)).sourceVolumeId,
            original?.volumeId,
          );
        }
      };
      {
        await using forks = await source.fork({ mode });
        await copies(forks[0]);
      }
      const snapshot = await source.snapshot({ mode });
      await copies(await t.sandbox({ snapshotId: snapshot.id }));
    },
  );
}

// The one sandbox is asked for and never made.
e2e("a volume ID that does not exist makes nothing", async (t) => {
  await assert.rejects(
    t.sandbox({ volumes: [{ volumeId: missing, path: "/data" }] }),
    (e) => isBeyondError(e, "not_found") && e.hint.includes("Volume.list"),
  );
  await assert.rejects(
    t.beyond.volumes.get(missing),
    (e) => isBeyondError(e, "not_found") && e.hint.includes("Volume.list"),
  );
});

const at = (path: string) => ({ name: "w", path });

async function refused(names: string, work: () => unknown): Promise<void> {
  await assert.rejects(async () => await work(), (error) => {
    assert.ok(isBeyondError(error, "bad_input"), String(error));
    assert.ok(error.message.includes(names), error.message);
    return true;
  });
}

/** Calls as JavaScript would, past what the types allow. */
function call(owner: object, name: string, ...args: unknown[]): unknown {
  const method: unknown = Reflect.get(owner, name);
  assert.ok(typeof method === "function", `no method ${name}`);
  return Reflect.apply(method, owner, args);
}

e2e(
  "a start that fails lets go of its volume once the sandbox is deleted",
  { sandboxes: 3 },
  async (t) => {
    const name = t.name("stuck");
    const before = await t.sandbox({ volumes: [{ name, path: "/data" }] });
    const { volumeId } = mounted(before);
    await write(before, "/data/file", "kept");
    await before.delete();
    await free(t, volumeId);

    // A volume cannot be mounted on a file: the API takes the create, and the
    // start fails.
    let failed: string | undefined;
    await assert.rejects(
      t.sandbox({ volumes: [{ volumeId, path: "/etc/hostname" }] }),
      (e) => {
        assert.ok(isBeyondError(e, "start_failed"), String(e));
        failed = e.sandboxId;
        return true;
      },
    );
    assert.ok(failed !== undefined);
    const sandbox = await t.beyond.sandboxes.connect(failed);
    assert.equal(sandbox.state.status, "failed");
    await sandbox.delete();
    await gone(t.beyond, failed);
    await free(t, volumeId);

    const after = await t.sandbox({ volumes: [{ name, path: "/data" }] });
    assert.equal(mounted(after).volumeId, volumeId);
    assert.equal(await read(after, "/data/file"), "kept");
  },
);

e2e(
  "a mistake in a volume is refused before anything is sent",
  none,
  async (t) => {
    const mistakes: readonly (readonly [string, unknown])[] = [
      ["list", { name: "w", path: "/w" }],
      ["exactly one", [{ name: "w", volumeId: missing, path: "/w" }]],
      ["exactly one", [{ path: "/w" }]],
      ["exactly one", [{ name: 1, path: "/w" }]],
      ["readOnly", [{ name: "w", path: "/w", readOnly: true }]],
      ["path", [{ name: "w" }]],
      ["path", [at("data")]],
      ["path", [at("/")]],
      ["path", [at("/proc")]],
      ["path", [at("/sys/a")]],
      ["path", [at("/dev/shm")]],
      ["path", [at("/run/a")]],
      ["inside", [at("/w"), at("/w")]],
      ["inside", [at("/w"), at("/w/in")]],
      ["inside", [at("/w/in"), at("/w")]],
    ];
    for (const [names, volumes] of mistakes) {
      await refused(
        names,
        () => call(t.beyond.sandboxes, "create", { ...t.owned, volumes }),
      );
    }
    await refused(
      "shared",
      () => call(t.beyond.volumes, "create", { name: "w", shared: true }),
    );
    await refused("size", () => call(t.beyond.volumes, "list", { size: 1 }));
    assert.deepEqual(t.requests, []);
  },
);

e2e(
  "a volume made in a named app is in it, and lists by app leave the other's out",
  { sandboxes: 3 },
  async (t) => {
    const usual = await defaultApp(t.beyond);
    const app = await t.beyond.api.POST("/v1/apps", {
      body: { name: t.name("app") },
    });
    // Registered first, so run after what is in it has been deleted.
    t.defer(() =>
      eventually(
        () =>
          t.beyond.api.DELETE("/v1/apps/{app_id}", {
            params: { path: { app_id: app.id } },
          }),
        { within: 120_000, every: 2000 },
      )
    );
    const elsewhere = await t.beyond.volumes.create({
      name: t.name("there"),
      appId: app.id,
    });
    const here = await make(t, "here");
    assert.deepEqual([elsewhere.appId, here.appId], [app.id, usual]);
    const volumes = async (appId: string) =>
      (await all(t.beyond.volumes.list({ appId }))).map((each) => each.id);
    assert.deepEqual(await volumes(app.id), [elsewhere.id]);
    const inUsual = await volumes(usual);
    assert.ok(inUsual.includes(here.id) && !inUsual.includes(elsewhere.id));

    // Another app's volume cannot be mounted, and the lists below have no sandbox
    // of the attempt.
    await assert.rejects(
      t.sandbox({ volumes: [{ volumeId: elsewhere.id, path: "/data" }] }),
      (e) => isBeyondError(e, "not_found") && e.hint.includes(elsewhere.id),
    );

    const other = await t.sandbox({ appId: app.id });
    const own = await t.sandbox();
    const sandboxes = async (appId: string) =>
      (await all(
        t.beyond.sandboxes.list({ appId, labels: t.owned.labels }),
      )).map((each) => each.id);
    assert.deepEqual(await sandboxes(app.id), [other.id]);
    assert.deepEqual(await sandboxes(usual), [own.id]);
  },
);

e2e("a volume can be deleted right after its sandbox", async (t) => {
  const sandbox = await t.sandbox({
    volumes: [{ name: t.name("gone-with"), path: "/data" }],
  });
  const { volumeId } = mounted(sandbox);
  await assert.rejects(
    t.beyond.volumes.delete(volumeId),
    (e) => isBeyondError(e, "volume_in_use") && e.sandboxId === sandbox.id,
  );
  await sandbox.delete();
  await t.beyond.volumes.delete(volumeId);
  await assert.rejects(
    t.beyond.volumes.get(volumeId),
    (e) => isBeyondError(e, "not_found"),
  );
});
