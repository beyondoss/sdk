// What a volume keeps, and how exactly. Everything is made inside a sandbox
// from a seed, and read and hashed again in the next one.
import { type Sandbox } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import {
  e2e,
  eventually,
  field,
  free,
  mounted,
  type TestContext,
} from "./kit/index.ts";

const MiB = 1024 ** 2;
const long = { sandboxes: 2, timeoutMs: 600_000 };

/** A Python program in the sandbox, which must succeed. Gives what it prints. */
async function python(
  sandbox: Sandbox,
  program: string,
  ...args: readonly string[]
): Promise<string> {
  const ran = await sandbox.exec("python3", ["-c", program, ...args], {
    check: true,
  });
  return ran.stdout;
}

async function sh(sandbox: Sandbox, script: string): Promise<string> {
  const ran = await sandbox.shell(script, { check: true });
  return ran.stdout;
}

/**
 * Everything under a folder: for each entry its type and mode, owner, group,
 * time of change, and what a link names or a file holds. `count` also has the
 * folders. A folder of many entries is reduced to a count and one hash.
 */
const MANIFEST = `
import hashlib, json, os, stat, sys
root = os.fsencode(sys.argv[1])
entries = {}
for folder, folders, files in os.walk(root):
    for name in folders + files:
        path = os.path.join(folder, name)
        s = os.lstat(path)
        entry = [stat.filemode(s.st_mode), s.st_uid, s.st_gid, str(s.st_mtime_ns)]
        if stat.S_ISLNK(s.st_mode):
            entry.append(repr(os.readlink(path)))
        elif stat.S_ISREG(s.st_mode):
            hash = hashlib.sha256()
            with open(path, "rb") as file:
                while chunk := file.read(1 << 20):
                    hash.update(chunk)
            entry += [s.st_size, s.st_nlink, hash.hexdigest()]
        entries[repr(os.path.relpath(path, root))] = entry
if len(sys.argv) > 2:
    whole = hashlib.sha256(json.dumps(entries, sort_keys=True).encode()).hexdigest()
    files = sum(1 for e in entries.values() if e[0].startswith("-"))
    print(json.dumps({"files": files, "count": len(entries), "hash": whole}))
else:
    print(json.dumps(entries, sort_keys=True))
`;

/** Files of 0 bytes, 1 byte, 4 KB and 64 MB from a seed. */
const RANDOM = `
import os, random
os.makedirs("/data/random")
seeded = random.Random(20261224)
for name, size in [("empty", 0), ("one", 1), ("4k", 4096), ("64m", 1 << 26)]:
    with open("/data/random/" + name, "wb") as file:
        left = size
        while left:
            chunk = seeded.randbytes(min(left, 1 << 20))
            file.write(chunk)
            left -= len(chunk)
`;

/** 100,000 small files, 100 to a folder, and one folder 40 deep. */
const MANY = `
import os
for i in range(100_000):
    folder = f"/data/many/{i // 10_000}/{i // 100}"
    if i % 100 == 0:
        os.makedirs(folder)
    with open(f"{folder}/{i}", "w") as file:
        file.write(f"file {i}\\n")
deep = "/data/many/" + "/".join(f"d{n}" for n in range(40))
os.makedirs(deep)
with open(deep + "/bottom", "w") as file:
    file.write("bottom")
`;

/** Permissions, owners, links, dates and odd names. */
const ATTRIBUTES = `
import os
root = b"/data/attrs"
os.mkdir(root)
os.chdir(root)
def make(name, text=b"x"):
    with open(name, "wb") as file:
        file.write(text)
for name, mode in [(b"private", 0o600), (b"exec", 0o755), (b"suid", 0o4755),
                   (b"sgid", 0o2755), (b"none", 0o000)]:
    make(name)
    os.chmod(name, mode)
os.mkdir(b"sticky")
os.chmod(b"sticky", 0o1777)
make(b"owned")
os.chown(b"owned", 1000, 1000)
make(b"nobody")
os.chown(b"nobody", 65534, 65534)
make(b"target", b"the target")
os.link(b"target", b"hard")
os.symlink(b"target", b"relative")
os.symlink(b"/data/attrs/target", b"absolute")
os.symlink(b"nowhere", b"dangling")
for name, ns in [(b"epoch", 0), (b"old", 946_684_799_123_456_789),
                 (b"far", 4_102_444_800_000_000_001)]:
    make(name)
    os.utime(name, ns=(ns, ns))
for name in [b"with space", b" leading", b"trailing ", b"-dash", b".hidden",
             "snowman \\u2603 \\U0001F600".encode(), b"new\\nline", b"quote'\\"",
             b"back\\\\slash", b"not utf8 \\xff\\xfe", b"n" * 255]:
    make(name, name)
`;

/** Written, then overwritten, appended, shortened, renamed and deleted. */
const CHANGES = `
import os
os.mkdir("/data/changes")
os.chdir("/data/changes")
def write(name, text, mode="w"):
    with open(name, mode) as file:
        file.write(text)
for name in ["over", "append", "short", "from", "gone"]:
    write(name, f"first {name} " * 100)
os.mkdir("folder")
write("folder/inside", "inside")
os.sync()
write("over", "second")
write("append", "+more", "a")
os.truncate("short", 5)
os.rename("from", "to")
os.rename("folder", "moved")
os.remove("gone")
`;

/** Committed rows left in the write-ahead log: nothing is closed. */
const SQLITE = `
import os, sqlite3
os.mkdir("/data/sqlite")
db = sqlite3.connect("/data/sqlite/db")
db.execute("PRAGMA journal_mode=WAL")
db.execute("PRAGMA wal_autocheckpoint=0")
db.execute("CREATE TABLE rows (id INTEGER PRIMARY KEY, text TEXT)")
for batch in range(100):
    with db:
        db.executemany("INSERT INTO rows VALUES (?, ?)",
                       [(i, f"row {i}") for i in range(batch * 100, batch * 100 + 100)])
os._exit(0)
`;

const SQLITE_READ = `
import hashlib, json, os, sqlite3
wal = os.path.getsize("/data/sqlite/db-wal")
db = sqlite3.connect("/data/sqlite/db")
check = db.execute("PRAGMA integrity_check").fetchall()
rows = db.execute("SELECT id, text FROM rows ORDER BY id").fetchall()
right = rows == [(i, f"row {i}") for i in range(10_000)]
print(json.dumps({"check": check, "rows": len(rows), "right": right, "wal": wal > 0}))
`;

const CASES = ["random", "many", "attrs", "changes"] as const;

/** Every case's folder, as a sandbox sees it. */
async function seen(sandbox: Sandbox): Promise<Record<string, unknown>> {
  const found: Record<string, unknown> = {};
  for (const name of CASES) {
    const args = name === "many" ? ["sum"] : [];
    found[name] = JSON.parse(
      await python(sandbox, MANIFEST, `/data/${name}`, ...args),
    );
  }
  return found;
}

/** An entry of a manifest: a name is written as Python writes its bytes. */
function entry(manifest: unknown, name: string): unknown[] {
  assert.ok(typeof manifest === "object" && manifest !== null);
  const found: unknown = Reflect.get(manifest, `b'${name}'`);
  assert.ok(Array.isArray(found), `no ${name} in ${JSON.stringify(manifest)}`);
  return found;
}

e2e(
  "a volume keeps files exactly, and a full disk loses none of them",
  long,
  async (t) => {
    const name = t.name("exact");
    const first = await t.sandbox({ volumes: [{ name, path: "/data" }] });
    for (const program of [RANDOM, MANY, ATTRIBUTES, CHANGES, SQLITE]) {
      await python(first, program);
    }
    await sh(first, "sync");
    const before = await seen(first);

    // Past what the volume can hold. A request for the space, not the bytes.
    const full = await first.shell("fallocate -l 1100G /data/huge");
    assert.notEqual(full.exitCode, 0, "full disk: the space was given");
    assert.match(full.stderr, /No space left on device/, "full disk");
    const small = await first.shell("head -c 1M /dev/zero > /data/more");
    assert.notEqual(small.exitCode, 0, "full disk: a write still went in");
    assert.match(small.stderr, /No space left on device/, "full disk");
    await sh(first, "rm /data/huge /data/more && echo room > /data/after");
    await sh(first, "sync");
    await first.delete();

    const next = await t.sandbox({ volumes: [{ name, path: "/data" }] });
    const after = await seen(next);
    for (const each of CASES) {
      assert.deepEqual(after[each], before[each], `case ${each}`);
    }
    assert.equal(await sh(next, "cat /data/after"), "room\n", "full disk");

    // That what was compared is what each case asks for.
    const { random, many, attrs, changes } = after;
    for (
      const [file, size] of [
        ["empty", 0],
        ["one", 1],
        ["4k", 4096],
        ["64m", 64 * MiB],
      ] as const
    ) assert.equal(entry(random, file)[4], size, `case random ${file}`);
    assert.deepEqual(
      field(many, "files"),
      100_001,
      "case many: count",
    );
    for (
      const [file, mode] of [
        ["private", "-rw-------"],
        ["suid", "-rwsr-xr-x"],
        ["sgid", "-rwxr-sr-x"],
        ["none", "----------"],
        ["sticky", "drwxrwxrwt"],
      ] as const
    ) assert.equal(entry(attrs, file)[0], mode, `case permissions ${file}`);
    assert.deepEqual(entry(attrs, "owned").slice(1, 3), [1000, 1000], "owner");
    assert.equal(entry(attrs, "hard")[5], 2, "case hard link");
    assert.equal(entry(attrs, "dangling")[4], "b'nowhere'", "case symlink");
    assert.equal(
      entry(attrs, "old")[3],
      "946684799123456789",
      "case dates",
    );
    assert.equal(entry(attrs, "far")[3], "4102444800000000001", "case dates");
    assert.equal(entry(attrs, "n".repeat(255))[4], 255, "case long name");
    assert.deepEqual(
      Object.keys(changes ?? {}).toSorted(),
      ["append", "moved", "moved/inside", "over", "short", "to"]
        .map((file) => `b'${file}'`),
      "case changes: names",
    );
    assert.equal(
      await sh(next, "cat /data/changes/over; cat /data/changes/short"),
      "secondfirst",
      "case changes: contents",
    );
    assert.equal(entry(changes, "append")[4], 100 * 13 + 5, "case append");

    assert.deepEqual(
      JSON.parse(await python(next, SQLITE_READ)),
      { check: [["ok"]], rows: 10_000, right: true, wal: true },
      "case sqlite",
    );
  },
);

const ROWS = `
SELECT count(*), md5(string_agg(id || ':' || body, ',' ORDER BY id)) FROM rows`;

/** Postgres from the distribution, its data on the volume. */
async function postgres(sandbox: Sandbox) {
  await sh(
    sandbox,
    "apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql >/dev/null",
  );
  const bin = (await sh(sandbox, "ls -d /usr/lib/postgresql/*/bin")).trim();
  const as = (command: string) =>
    sh(sandbox, `cd /tmp && runuser -u postgres -- ${command}`);
  return {
    init: () => as(`${bin}/initdb -D /data/pg`),
    /** As a job: what a command leaves running is killed when it ends. */
    start: async () => {
      const server = await sandbox.jobs.start("runuser", [
        "-u",
        "postgres",
        "--",
        `${bin}/postgres`,
        "-D",
        "/data/pg",
        "-k",
        "/tmp",
        "-p",
        "5444",
      ]);
      await server.waitForOutput("ready to accept connections", {
        timeoutMs: 60_000,
      });
      return server;
    },
    stop: () => as(`${bin}/pg_ctl -D /data/pg -m fast -w stop`),
    sql: (query: string) =>
      as(
        `psql -h /tmp -p 5444 -d postgres -tAc "${
          query.replaceAll("\n", " ")
        }"`,
      ),
  };
}

async function volume(t: TestContext, name: string) {
  return await t.sandbox({ volumes: [{ name, path: "/data" }] });
}

e2e(
  "Postgres stopped cleanly starts in the next sandbox with every row",
  long,
  async (t) => {
    const name = t.name("postgres");
    const first = await volume(t, name);
    const a = await postgres(first);
    await sh(first, "mkdir /data/pg && chown postgres /data/pg");
    await a.init();
    const running = await a.start();
    await a.sql(
      "CREATE TABLE rows AS SELECT g AS id, md5(g::text) AS body FROM generate_series(1, 100000) g",
    );
    const rows = await a.sql(ROWS);
    assert.match(rows, /^100000\|/);
    await a.stop();
    await running.wait({ check: true });
    await sh(first, "sync");
    await first.delete();

    const next = await volume(t, name);
    const b = await postgres(next);
    const server = await b.start();
    assert.equal(await b.sql(ROWS), rows);
    await b.stop();
    // It was a clean stop: nothing to recover.
    const log = await server.collect({ encoding: "utf8" });
    assert.match(log.output, /database system was shut down at/);
    assert.doesNotMatch(log.output, /recovery|not properly shut down/);
  },
);

const PATHS = [
  "/mnt/nested/a/b/c",
  "/mnt/v1.2.d",
  "/mnt/with space",
  "/brand-new/never/made",
  "/etc/apt",
  "/mnt/six",
  "/mnt/seven",
  "/mnt/eight",
] as const;
const IMAGE = 4;

/** What each path holds, and whether it is a disk of its own. */
const LOOK = `
import json, os, sys
found = {}
for path in sys.argv[1:]:
    mine = sorted(n for n in os.listdir(path) if n != "lost+found")
    found[path] = [os.path.ismount(path), mine,
                   [open(os.path.join(path, n)).read() for n in mine if n == "marker"]]
print(json.dumps(found))
`;

e2e(
  "8 volumes at once are each at their own path with their own contents",
  long,
  async (t) => {
    const volumes = PATHS.map((path, i) => ({
      name: t.name(`eight${i}`),
      path,
    }));
    const first = await t.sandbox({ volumes });
    assert.equal(first.state.volumes?.length, 8);
    assert.equal(
      new Set(first.state.volumes?.map((v) => v.volumeId)).size,
      8,
    );
    // The image has files at this path: the volume takes their place.
    await sh(first, "test ! -e /etc/apt/sources.list");
    for (const [i, path] of PATHS.entries()) {
      await sh(first, `echo ${i} > '${path}/marker' && sync`);
    }
    await first.delete();

    // The volume that was over the image's files goes elsewhere.
    const moved = volumes.map((v, i) =>
      i === IMAGE ? { name: v.name, path: "/elsewhere" } : v
    );
    const next = await t.sandbox({ volumes: moved });
    const paths = moved.map((v) => v.path);
    assert.deepEqual(
      JSON.parse(await python(next, LOOK, ...paths)),
      Object.fromEntries(
        paths.map((path, i) => [path, [true, ["marker"], [`${i}\n`]]]),
      ),
    );
    await sh(
      next,
      "test -s /etc/apt/sources.list && test ! -e /etc/apt/marker",
    );
  },
);

/** An empty file in the volume, made by a user who is not root. */
const touch = (sandbox: Sandbox, file: string) =>
  sandbox.exec("runuser", ["-u", "ubuntu", "--", "touch", `/data/${file}`]);

e2e(
  "a user who is not root writes to a volume after one chown, kept with it",
  { sandboxes: 3 },
  async (t) => {
    const name = t.name("user");
    const first = await volume(t, name);
    const refused = await touch(first, "before");
    assert.notEqual(refused.exitCode, 0, "a new volume belongs to root");
    assert.match(refused.stderr, /Permission denied/);

    await sh(first, "chown ubuntu /data");
    const wrote = await touch(first, "first");
    assert.equal(wrote.exitCode, 0, wrote.stderr);
    await sh(first, "sync");
    await first.delete();

    const next = await volume(t, name);
    const [child] = await next.fork({ mode: "filesystem", ttlSeconds: 600 });
    for (const [sandbox, what] of [[next, "next"], [child, "fork"]] as const) {
      const again = await touch(sandbox, what);
      assert.equal(again.exitCode, 0, `${what}: ${again.stderr}`);
      assert.equal(
        await sh(sandbox, `cd /data && stat -c '%n %U' . first ${what}`),
        `. ubuntu\nfirst ubuntu\n${what} ubuntu\n`,
      );
    }
  },
);

/** An empty volume already holds 82 MiB: its own file system. */
const OVERHEAD = 128 * MiB;

e2e(
  "a volume's size is what was written to it, within 128 MiB",
  { sandboxes: 1, timeoutMs: 420_000 },
  async (t) => {
    const name = t.name("sized");
    const sandbox = await t.sandbox({ volumes: [{ name, path: "/data" }] });
    const { volumeId } = mounted(sandbox);
    const written = 128 * MiB;
    // Random, so that nothing can store it in less.
    await sh(sandbox, "head -c 128M /dev/urandom > /data/file && sync");
    const size = async () => (await t.beyond.volumes.get(volumeId)).sizeBytes;
    const within = (bytes: number) =>
      assert.ok(
        bytes >= written && bytes <= written + OVERHEAD,
        `size_bytes is ${bytes} after writing ${written}`,
      );
    // Counted once saved, which has happened when the volume is free.
    await sandbox.delete();
    await free(t, volumeId);
    await eventually(async () => within(await size()));
  },
);
