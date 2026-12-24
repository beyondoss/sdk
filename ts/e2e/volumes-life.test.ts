// A volume through a sandbox's life, through forks and snapshots, and through
// lost replies. Every check of a file is a command in a sandbox.
import { isBeyondError, type Sandbox } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import {
  all,
  e2e,
  eventually,
  free,
  gone,
  goneVolume,
  loseFirstReply,
  mounted,
  proxy,
  ready,
  slowReply,
  type TestContext,
} from "./kit/index.ts";

async function sh(sandbox: Sandbox, script: string): Promise<string> {
  const ran = await sandbox.shell(script, { check: true });
  return ran.stdout.trim();
}

/** From the disk, not from what the kernel still holds. */
const read = (sandbox: Sandbox, files: string) =>
  sh(sandbox, `sync && echo 3 > /proc/sys/vm/drop_caches && cat ${files}`);

async function withVolume(t: TestContext, name: string, memoryMb?: number) {
  return await t.sandbox({ volumes: [{ name, path: "/data" }], memoryMb });
}

const held = (volumeId: string, sandboxId: string) => (e: unknown) =>
  isBeyondError(e, "volume_in_use") && e.volumeId === volumeId
  && e.sandboxId === sandboxId;

/** Numbers one to a line, each on disk before the next. */
const WRITER = `
import os, time
file = open("/data/seq", "a")
i = 0
while True:
    i += 1
    file.write(f"{i}\\n")
    file.flush()
    os.fsync(file.fileno())
    time.sleep(0.01)
`;

/** How far the numbers go. None may be missing or there twice. */
async function counted(sandbox: Sandbox, what: string): Promise<number> {
  const text = (await sandbox.shell("cat /data/seq", { check: true })).stdout;
  // The last line may be half written.
  const lines = text.split("\n").slice(0, -1);
  const wrong = lines.findIndex((line, i) => line !== String(i + 1));
  assert.equal(wrong, -1, `${what}: line ${wrong + 1} is ${lines[wrong]}`);
  return lines.length;
}

async function past(sandbox: Sandbox, n: number, what: string) {
  return await eventually(async () => {
    const found = await counted(sandbox, what);
    assert.ok(found > n, `${what}: at ${found}, not past ${n}`);
    return found;
  });
}

e2e(
  "a volume stays whole over a pause, a restart, a crash and running out of memory",
  { sandboxes: 2, timeoutMs: 420_000 },
  async (t) => {
    const name = t.name("life");
    const sandbox = await withVolume(t, name, 512);
    const { volumeId } = mounted(sandbox);
    await sandbox.jobs.start("python3", ["-c", WRITER]);
    const started = await past(sandbox, 100, "writing");

    await sandbox.pause();
    await assert.rejects(
      t.sandbox({ volumes: [{ volumeId, path: "/a" }] }),
      held(volumeId, sandbox.id),
      "a second mount while the holder is paused",
    );
    await sandbox.resume();
    await ready(sandbox);
    // The same program, with the same open file, goes on.
    const resumed = await past(sandbox, started + 100, "paused while writing");

    await sandbox.restart();
    await ready(sandbox);
    assert.ok(await counted(sandbox, "restart") >= resumed, "restart");
    assert.deepEqual(sandbox.state.volumes, [{
      volumeId,
      name,
      path: "/data",
    }]);
    await sh(sandbox, "mountpoint -q /data && echo restarted > /data/after");

    const crash = await sandbox.exec("python3", [
      "-c",
      `import os; f = open("/data/crash", "w"); f.write("synced"); f.flush(); os.fsync(f.fileno()); os.abort()`,
    ]);
    assert.notEqual(crash.exitCode, 0, "the program did not crash");
    assert.equal(await sh(sandbox, "cat /data/crash"), "synced", "crash");

    const hungry = await sandbox.exec("python3", [
      "-c",
      `kept = []\nwhile True: kept.append(b"x" * (64 << 20))`,
    ]);
    assert.equal(hungry.exitCode, 137, `out of memory: ${hungry.stderr}`);
    await ready(sandbox);
    await sh(sandbox, "echo alive > /data/memory && sync");
    const last = await counted(sandbox, "after it all");
    await sandbox.delete();

    const next = await withVolume(t, name);
    assert.equal(mounted(next).volumeId, volumeId);
    assert.equal(
      await read(next, "/data/after /data/crash /data/memory"),
      "restarted\nsyncedalive",
    );
    assert.ok(await counted(next, "in the next sandbox") >= last);
  },
);

e2e(
  "a sandbox asleep keeps its volume, and its first command wakes it",
  { sandboxes: 2, timeoutMs: 720_000 },
  async (t) => {
    const sandbox = await withVolume(t, t.name("asleep"));
    const { volumeId } = mounted(sandbox);
    await sh(sandbox, "echo kept > /data/file && sync");
    const uptime = async () =>
      Number((await sh(sandbox, "cat /proc/uptime")).split(" ")[0]);
    const before = await uptime();
    const since = performance.now();
    // Nothing may be sent meanwhile, so this one is not an `eventually`. The
    // lab puts a sandbox to sleep after about four minutes of nothing.
    await sleep(360_000);

    await assert.rejects(
      t.sandbox({ volumes: [{ volumeId, path: "/a" }] }),
      held(volumeId, sandbox.id),
      "a second mount while the holder is asleep",
    );
    let first: unknown;
    try {
      await sandbox.shell("true");
    } catch (error) {
      first = error;
    }
    await ready(sandbox);
    const away = (performance.now() - since) / 1000;
    const ran = await uptime() - before;
    assert.ok(ran < away - 60, `it never slept: ran ${ran} s of ${away} s`);
    assert.equal(await read(sandbox, "/data/file"), "kept");
    await sh(sandbox, "mountpoint -q /data && echo more >> /data/file");
    assert.equal(await read(sandbox, "/data/file"), "kept\nmore");
    assert.equal(first, undefined, `the first command: ${String(first)}`);
  },
);

e2e(
  "a sandbox that reaches its time limit frees its volume, files kept",
  { sandboxes: 2, timeoutMs: 420_000 },
  async (t) => {
    const name = t.name("expires");
    const short = await t.sandbox({
      ttlSeconds: 60,
      volumes: [{ name, path: "/data" }],
    });
    const { volumeId } = mounted(short);
    await sh(short, "echo kept > /data/file && sync");
    await eventually(() => gone(t.beyond, short.id), {
      within: 300_000,
      every: 5000,
    });
    await free(t, volumeId);
    const next = await withVolume(t, name);
    assert.equal(mounted(next).volumeId, volumeId);
    assert.equal(await read(next, "/data/file"), "kept");
  },
);

/** The copies there are of a volume. */
async function copiesOf(t: TestContext, appId: string, volumeId: string) {
  const volumes = await all(t.beyond.volumes.list({ appId }));
  return volumes.filter((v) => v.sourceVolumeId === volumeId).map((v) => v.id);
}

e2e(
  "forks three deep each have their own copy, which outlives the first",
  { sandboxes: 4, timeoutMs: 420_000 },
  async (t) => {
    const a = await withVolume(t, t.name("deep"));
    const { volumeId: root } = mounted(a);
    const { appId } = a.state;
    await sh(a, "echo a > /data/a && sync");

    await a.pause();
    await assert.rejects(
      a.fork({ ttlSeconds: 600 }),
      (e) => isBeyondError(e, "paused"),
      "a fork of a paused sandbox",
    );
    assert.deepEqual(await copiesOf(t, appId, root), [], "no copies made");
    await a.resume();
    await ready(a);

    const next = async (from: Sandbox, file: string) => {
      const [child] = await from.fork({ ttlSeconds: 600 });
      await sh(child, `echo ${file} > /data/${file} && sync`);
      return child;
    };
    const b = await next(a, "b");
    const c = await next(b, "c");
    const d = await next(c, "d");
    for (const [parent, child] of [[a, b], [b, c], [c, d]] as const) {
      const copy = await t.beyond.volumes.get(mounted(child).volumeId);
      assert.equal(copy.sourceVolumeId, mounted(parent).volumeId);
    }
    const files = (sandbox: Sandbox) => sh(sandbox, "ls /data | grep -v lost");
    assert.deepEqual(
      await Promise.all([a, b, c, d].map(files)),
      ["a", "a\nb", "a\nb\nc", "a\nb\nc\nd"],
    );

    // An unnamed copy stays while its sandbox only pauses or restarts.
    const copy = mounted(b);
    await b.pause();
    await b.resume();
    await ready(b);
    await b.restart();
    await ready(b);
    assert.deepEqual(mounted(b), copy);
    assert.equal(copy.name, null);
    assert.equal(await read(b, "/data/a /data/b"), "a\nb", "unnamed copy");
    assert.equal((await t.beyond.volumes.get(copy.volumeId)).name, null);

    await a.delete();
    await free(t, root);
    await t.beyond.volumes.delete(root);
    await goneVolume(t, root);
    assert.equal(await read(b, "/data/a /data/b"), "a\nb", "parent deleted");
    assert.equal(await read(d, "/data/a /data/d"), "a\nd", "parent deleted");
  },
);

e2e(
  "two sandboxes of a snapshot have separate copies, which outlive it",
  { sandboxes: 3, timeoutMs: 420_000 },
  async (t) => {
    const source = await withVolume(t, t.name("snapped"));
    await sh(source, "echo saved > /data/file && sync");
    const snapshot = await source.snapshot();
    const one = await t.sandbox({ snapshotId: snapshot.id });
    const two = await t.sandbox({ snapshotId: snapshot.id });
    const each = [source, one, two];
    assert.equal(new Set(each.map((s) => mounted(s).volumeId)).size, 3);
    for (const [i, sandbox] of each.entries()) {
      await sh(sandbox, `echo ${i} >> /data/file && sync`);
    }
    const expected = ["saved\n0", "saved\n1", "saved\n2"];
    const contents = () => Promise.all(each.map((s) => read(s, "/data/file")));
    assert.deepEqual(await contents(), expected, "separate copies");

    await snapshot.delete();
    await assert.rejects(
      t.beyond.snapshots.get(snapshot.id),
      (e) => isBeyondError(e, "not_found"),
    );
    await one.restart();
    await ready(one);
    assert.deepEqual(await contents(), expected, "snapshot deleted");
  },
);

e2e(
  "a fork repeated after a lost reply gives the same children and copies",
  { sandboxes: 3 },
  async (t) => {
    const source = await withVolume(t, t.name("refork"));
    const original = mounted(source).volumeId;
    const { appId } = source.state;
    await sh(source, "echo kept > /data/file && sync");
    await using cutting = await proxy(loseFirstReply(/\/fork$/));
    const client = t.client({ baseUrl: cutting.url, maxRetries: 0 });
    const here = await client.sandboxes.connect(source.id);
    const options = {
      count: 2,
      ttlSeconds: 600,
      idempotencyKey: randomUUID(),
    };
    await assert.rejects(here.fork(options), "the reply was not lost");
    const made = await eventually(async () => {
      const found = await copiesOf(t, appId, original);
      assert.equal(found.length, 2);
      return found.toSorted();
    }, { within: 60_000, every: 1000 });

    const children = await here.fork(options);
    assert.deepEqual(
      children.map((child) => mounted(child).volumeId).toSorted(),
      made,
    );
    assert.deepEqual((await copiesOf(t, appId, original)).toSorted(), made);
    for (const child of children) {
      assert.equal(await read(child, "/data/file"), "kept");
    }
  },
);

const oneVolume = /^\/v1\/volumes\/[^/]+$/;

async function named(t: TestContext, name: string): Promise<string[]> {
  return (await all(t.beyond.volumes.list({ name }))).map((v) => v.id);
}

e2e(
  "a create with a volume whose reply was lost makes one sandbox and one volume",
  { sandboxes: 2 },
  async (t) => {
    await using cutting = await proxy(loseFirstReply(/^\/v1\/sandboxes$/));
    const client = t.client({ baseUrl: cutting.url });
    const name = t.name("mounted");
    const sandbox = await client.sandboxes.create({
      ...t.owned,
      volumes: [{ name, path: "/data" }],
    });
    const { volumeId } = mounted(sandbox);
    const creates = cutting.seen.filter((r) =>
      r.method === "POST" && r.path === "/v1/sandboxes"
    );
    assert.ok(creates.length > 1, "the create was not asked again");
    assert.equal(new Set(creates.map((r) => r.key)).size, 1, "by its key");
    assert.deepEqual(await named(t, name), [volumeId], "one volume");
    const users = await all(t.beyond.sandboxes.list({ volumeId }));
    assert.deepEqual(users.map((s) => s.id), [sandbox.id]);
    const mine = await all(
      t.beyond.sandboxes.list({ labels: t.owned.labels }),
    );
    assert.deepEqual(mine.map((s) => s.id), [sandbox.id], "one sandbox");
    await sh(sandbox, "echo kept > /data/file && sync");
    await sandbox.delete();
    const next = await withVolume(t, name);
    assert.equal(await read(next, "/data/file"), "kept");
  },
);

const none = { sandboxes: 0 };

/** A client whose first reply to such a change of a volume never arrives. */
async function losing(t: TestContext, method: string, path: RegExp) {
  let lost = false;
  const cutting = await proxy((request) => {
    if (lost || request.method !== method || !path.test(request.path)) {
      return "pass";
    }
    lost = true;
    return "lose-reply";
  });
  t.defer(() => cutting[Symbol.asyncDispose]());
  return t.client({ baseUrl: cutting.url });
}

e2e("a volume create whose reply was lost makes one", none, async (t) => {
  const client = await losing(t, "POST", /^\/v1\/volumes$/);
  const name = t.name("alone");
  const volume = await client.volumes.create({ name });
  assert.deepEqual(await named(t, name), [volume.id]);
});

// A change is never sent twice: by then someone else may have made a newer one.
e2e(
  "a rename whose reply was lost says so, and is made once",
  none,
  async (t) => {
    const client = await losing(t, "PATCH", oneVolume);
    const name = t.name("before");
    const { id } = await t.beyond.volumes.create({ name });
    const renamed = t.name("after");
    const volume = await client.volumes.get(id);
    await assert.rejects(
      volume.update({ name: renamed }),
      (error) =>
        isBeyondError(error, "transport")
        && /whether a change took effect/.test(error.hint ?? ""),
    );
    assert.deepEqual(await named(t, renamed), [id]);
    assert.deepEqual(await named(t, name), []);
  },
);

e2e("a volume delete whose reply was lost is made", none, async (t) => {
  const client = await losing(t, "DELETE", oneVolume);
  const { id } = await t.beyond.volumes.create({ name: t.name("doomed") });
  await client.volumes.delete(id);
  await goneVolume(t, id);
});

e2e(
  "giving up on a create says which sandbox has the volume",
  async (t) => {
    const name = t.name("gaveup");
    const slow = t.client({ fetch: slowReply(/^\/v1\/sandboxes$/, 6000) });
    let id: string | undefined;
    await assert.rejects(
      slow.sandboxes.create({
        ...t.owned,
        volumes: [{ name, path: "/data" }],
        waitTimeoutMs: 6000,
      }),
      (e) => {
        assert.ok(isBeyondError(e, "wait_timeout"), String(e));
        [id] = e.sandboxIds;
        assert.ok(id !== undefined && e.message.includes(id), e.message);
        return true;
      },
    );
    const [volume, ...more] = await all(t.beyond.volumes.list({ name }));
    assert.ok(volume !== undefined && more.length === 0);
    assert.equal(volume.inUse, true);
    const users = await all(t.beyond.sandboxes.list({ volumeId: volume.id }));
    assert.deepEqual(users.map((s) => s.id), [id]);
  },
);

e2e(
  "giving up on a fork says which children have the copies",
  { sandboxes: 3 },
  async (t) => {
    const source = await withVolume(t, t.name("slowfork"));
    const original = mounted(source).volumeId;
    const slow = t.client({ fetch: slowReply(/\/fork$/, 6000) });
    const here = await slow.sandboxes.connect(source.id);
    let children: readonly string[] = [];
    await assert.rejects(
      here.fork({ count: 2, ttlSeconds: 600, waitTimeoutMs: 6000 }),
      (e) => {
        assert.ok(isBeyondError(e, "wait_timeout"), String(e));
        children = e.sandboxIds;
        for (const id of children) assert.ok(e.message.includes(id), e.message);
        return true;
      },
    );
    assert.equal(children.length, 2);
    const copies = await Promise.all(children.map(async (id) => {
      const child = await t.beyond.sandboxes.connect(id);
      return mounted(child).volumeId;
    }));
    assert.deepEqual(
      copies.toSorted(),
      (await copiesOf(t, source.state.appId, original)).toSorted(),
    );
  },
);

e2e(
  "20 children of a fork each have their own copy, also of what is being written",
  // More than a run holds at once, so it runs alone.
  { sandboxes: 21, exclusive: true, timeoutMs: 600_000 },
  async (t) => {
    const source = await withVolume(t, t.name("twenty"), 1024);
    const original = mounted(source).volumeId;
    const hash = "sha256sum /data/static";
    await sh(source, "head -c 4M /dev/urandom > /data/static && sync");
    const kept = await sh(source, hash);
    await source.jobs.start("python3", ["-c", WRITER]);
    await past(source, 100, "source");

    for (const mode of ["memory", "filesystem"] as const) {
      const before = await counted(source, "source");
      await using children = await source.fork({
        mode,
        count: 20,
        ttlSeconds: 600,
      });
      assert.equal(children.length, 20, mode);
      const copies = children.map((child) => mounted(child).volumeId);
      assert.equal(new Set([original, ...copies]).size, 21, `${mode}: ids`);
      await Promise.all(children.map(async (child, i) => {
        const what = `${mode} child ${i}`;
        assert.equal(await sh(child, hash), kept, what);
        const at = await counted(child, what);
        assert.ok(at >= before, `${what}: ${at} of ${before} synced`);
        // In memory the program goes on in the child.
        if (mode === "memory") await past(child, at, what);
        await sh(child, `echo ${child.id} > /data/mine && sync`);
      }));
      // All have written: nobody sees another's.
      await Promise.all(children.map(async (child, i) => {
        assert.equal(
          await read(child, "/data/mine"),
          child.id,
          `${mode} child ${i} kept its own`,
        );
        const copy = await t.beyond.volumes.get(mounted(child).volumeId);
        assert.equal(copy.sourceVolumeId, original, `${mode} child ${i}`);
      }));
      await sh(source, "test ! -e /data/mine");
      await past(source, before, `${mode}: the source goes on`);
    }
  },
);
