import { isBeyondError, type Sandbox } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  changed,
  cut,
  cutUpload,
  e2e,
  eventually,
  field,
  inside,
  lost,
  output,
  recording,
  renamedMember,
  type TestContext,
  toSandbox,
} from "./kit/index.ts";

const digest = (bytes: Uint8Array | string) =>
  createHash("sha256").update(bytes).digest("hex");

const quoted = (path: string) => `'${path.replaceAll("'", `'\\''`)}'`;

const digestInside = async (sandbox: Sandbox, path: string) =>
  (await output(sandbox, `sha256sum < ${quoted(path)}`)).split(" ")[0];

/** A folder on this machine, removed with the test. */
async function local(t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "beyond-e2e-"));
  t.defer(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

const is = (code: Parameters<typeof isBeyondError>[1]) => (error: unknown) => {
  assert.ok(isBeyondError(error, code), `not ${code}: ${String(error)}`);
  return true;
};

/** `chunks` mebibytes of zeros, then whatever `end` does. */
function zeros(
  chunks: number,
  end: (
    controller: ReadableStreamDefaultController<Uint8Array>,
  ) => void | Promise<void>,
): { readonly stream: ReadableStream<Uint8Array>; cancelled: boolean } {
  let sent = 0;
  const made = {
    cancelled: false,
    stream: new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (sent++ < chunks) controller.enqueue(new Uint8Array(1024 * 1024));
        else await end(controller);
      },
      cancel() {
        made.cancelled = true;
      },
    }),
  };
  return made;
}

async function collect(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  return Buffer.from(await new Response(stream).arrayBuffer());
}

e2e("files arrive exactly, both ways", async (t) => {
  const sandbox = await t.sandbox();
  const { files } = sandbox;
  const contents: [string, Uint8Array | string][] = [
    ["text", "\uFEFFhéllo, 世界\r\nno newline at the end"],
    ["binary", new Uint8Array([0, 255, 254, 195, 40, 10, 0, 128])],
    ["empty", new Uint8Array()],
    ["large", new Uint8Array(randomBytes(6 * 1024 * 1024))],
  ];
  for (const [name, content] of contents) {
    const path = `/tmp/exact/${name}`;
    const bytes = Buffer.from(content);
    const stat = await files.write(path, content);
    assert.equal(stat.size, bytes.length);
    assert.equal(await digestInside(sandbox, path), digest(bytes), name);
    assert.equal(digest(await files.readBytes(path)), digest(bytes), name);
    assert.equal(
      digest(await collect(await files.readStream(path))),
      digest(bytes),
      name,
    );
  }
  assert.equal(await files.read("/tmp/exact/text"), contents[0]?.[1]);
  // Made inside, read from outside, and a part of it.
  await inside(sandbox, "printf '\\377\\000abcdef' > /tmp/exact/made");
  assert.deepEqual(
    [...await files.readBytes("/tmp/exact/made")],
    [255, 0, 97, 98, 99, 100, 101, 102],
  );
  const part = { offset: 2, length: 3 };
  assert.equal(await files.read("/tmp/exact/made", part), "abc");
  assert.equal(
    (await collect(await files.readStream("/tmp/exact/made", part))).toString(),
    "abc",
  );
  assert.equal(await files.read("/tmp/exact/made", { offset: 100 }), "");
  // A later range reads the file as it is then, and only the etag says so.
  const before = await files.stat("/tmp/exact/made", { etag: true });
  await inside(sandbox, "printf 'XYZXYZXY' > /tmp/exact/made");
  assert.equal(await files.read("/tmp/exact/made", part), "ZXY");
  const after = await files.stat("/tmp/exact/made", { etag: true });
  assert.ok(before && after);
  assert.equal(after.size, before.size);
  assert.notEqual(after.etag, before.etag);
  for (
    const missing of [
      () => files.read("/tmp/exact/none"),
      () => files.readBytes("/tmp/exact/made/below"),
      () => files.readStream("/tmp/exact/none"),
    ]
  ) await assert.rejects(missing(), is("not_found"));
  await assert.rejects(files.read("/tmp/exact"), is("is_directory"));
});

e2e("files go over the file routes, and a read asks for no etag", async (t) => {
  const asked: { route: string; etag: string | null; answer: string }[] = [];
  const sandbox = await t.client({
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const response = await fetch(input, init);
      if (url.pathname.startsWith("/v1/") && url.hostname.includes("-")) {
        asked.push({
          route: `${init?.method ?? "GET"} ${url.pathname}`,
          etag: url.searchParams.get("etag"),
          answer: `${response.status} ${response.headers.get("etag")}`,
        });
      }
      return response;
    },
  }).sandboxes.create(t.owned);
  await sandbox.files.write("/tmp/routed", "0123456789");
  assert.equal(await sandbox.files.read("/tmp/routed"), "0123456789");
  const part = { offset: 2, length: 3 };
  assert.equal(await sandbox.files.read("/tmp/routed", part), "234");
  // No command ran: every request was for the file itself. A 503 is the
  // address not answering yet, which ran nothing.
  const ran = asked.filter((a) => !a.answer.startsWith("503"));
  assert.deepEqual(ran.map((a) => [a.route, a.etag]), [
    ["PUT /v1/files", null],
    ["GET /v1/files", "false"],
    ["GET /v1/files", "false"],
  ]);
  // Nothing was hashed, so there is no ETag, and the part was read as a range.
  assert.deepEqual(ran.slice(1).map((a) => a.answer), ["200 null", "206 null"]);
});

e2e("a hostile path names exactly that file", async (t) => {
  const sandbox = await t.sandbox();
  const { files } = sandbox;
  const names = [
    "with space",
    "'quoted' \"twice\"",
    "-rf",
    "two\nlines",
    "$(touch pwned) ; `id` *",
  ];
  for (const name of names) {
    const path = `/tmp/hostile/${name}`;
    await files.write(path, name);
    assert.equal(await output(sandbox, `cat ${quoted(path)}`), name);
    assert.equal(await files.read(path), name);
    assert.equal((await files.stat(path))?.path.endsWith(name), true);
  }
  const listed = await files.list("/tmp/hostile");
  assert.deepEqual(
    listed.entries.map((e) => e.path).toSorted(),
    names.map((name) => `/tmp/hostile/${name}`).toSorted(),
  );
  const found = await files.search("lines", { path: "/tmp/hostile" });
  assert.deepEqual(found.matches.map((m) => m.path), [
    "/tmp/hostile/two\nlines",
  ]);
  for (const name of names) await files.delete(`/tmp/hostile/${name}`);
  assert.equal(await output(sandbox, "ls -A /tmp/hostile | wc -l"), "0");
  assert.equal((await inside(sandbox, "test -e pwned")).exitCode, 1);
});

e2e("a write never overwrites someone else's change", async (t) => {
  const sandbox = await t.sandbox();
  const { files } = sandbox;
  const path = "/tmp/safe/deep/config";
  assert.equal(await files.stat(path), null);
  const first = await files.write(path, "one", { createOnly: true });
  assert.equal(first.kind, "file");
  assert.equal(await output(sandbox, `cat ${path}`), "one");
  await assert.rejects(
    files.write(path, "clobber", { createOnly: true }),
    is("precondition_failed"),
  );
  const seen = await files.stat(path, { etag: true });
  assert.ok(seen !== null && seen.etag !== "");
  assert.equal(seen.etag, first.etag);
  assert.ok(Math.abs(seen.modifiedAt.getTime() - Date.now()) < 5 * 60_000);
  const second = await files.write(path, "two", { ifUnchanged: seen.etag });
  assert.notEqual(second.etag, seen.etag);
  await inside(sandbox, `echo theirs > ${path}`);
  await assert.rejects(
    files.write(path, "mine", { ifUnchanged: second.etag }),
    is("precondition_failed"),
  );
  assert.equal(await output(sandbox, `cat ${path}`), "theirs");
  assert.equal(await files.stat(`${path}/below`), null);
});

e2e("a write whose answer is lost says what can be known", async (t) => {
  const sandbox = await t.sandbox();
  let lose = 0;
  const traffic = recording((sent, response) => {
    if (sent.method !== "PUT" || lose === 0 || !response.ok) return response;
    lose--;
    return lost(response);
  });
  const through = await t.client({ fetch: traffic.fetch }).sandboxes.connect(
    sandbox.id,
  );
  // A new sandbox's address can answer 503 for a moment.
  await inside(sandbox, "true");
  lose = 1;
  await assert.rejects(
    through.files.write("/tmp/lost", "guarded", { createOnly: true }),
    is("outcome_unknown"),
  );
  assert.equal(await output(sandbox, "cat /tmp/lost"), "guarded");
  lose = 1;
  await assert.rejects(
    through.files.write("/tmp/lost", "plain"),
    (e) => isBeyondError(e, "outcome_unknown") && e.retryable,
  );
  // A stream is spent, so without a guard too its caller has to know.
  lose = 1;
  await assert.rejects(
    through.files.write("/tmp/lost", new Blob(["streamed"]).stream()),
    is("outcome_unknown"),
  );
  assert.equal(await output(sandbox, "cat /tmp/lost"), "streamed");
  // Sent once, and doing it again ends the same way.
  assert.equal(traffic.sent.filter((s) => s.method === "PUT").length, 3);
  await through.files.write("/tmp/lost", "plain");
  assert.equal(await output(sandbox, "cat /tmp/lost"), "plain");
});

const run = promisify(execFile);

e2e("a stream of 300 MB is written without being held", async (t) => {
  const sandbox = await t.sandbox();
  const script = join(import.meta.dirname, "kit", "stream-write.ts");
  const { stdout } = await run(process.execPath, [
    script,
    sandbox.id,
    "/var/tmp/streamed",
    "300",
  ]);
  const told: unknown = JSON.parse(stdout);
  const grew = field(told, "grew");
  console.log(`300 MB stream: resident memory grew ${String(grew)} bytes`);
  assert.equal(field(told, "size"), 300 * 1024 * 1024);
  assert.equal(
    await digestInside(sandbox, "/var/tmp/streamed"),
    field(told, "digest"),
  );
  assert.ok(typeof grew === "number" && grew < 64 * 1024 * 1024, String(grew));
});

/**
 * Stops a stream in each way it can stop half way, once the sandbox has some of
 * it, and checks what the call throws. `after` runs after each.
 */
async function stopHalfWay(
  t: TestContext,
  sandbox: Sandbox,
  path: string,
  after: () => Promise<void>,
): Promise<void> {
  const { files } = sandbox;
  const folder = path.slice(0, path.lastIndexOf("/"));
  // The staged file beside the old one says the sandbox is receiving.
  const arriving = () =>
    eventually(async () => {
      assert.equal(await output(sandbox, `ls -A ${folder} | wc -l`), "2");
    });

  const mine = new Error("the source broke");
  const broken = zeros(4, async () => {
    await arriving();
    throw mine;
  });
  await assert.rejects(files.write(path, broken.stream), (e) => e === mine);
  await after();

  // Also when it fails with an error of the engine, which the SDK translates
  // everywhere else.
  let theirs: unknown;
  const reading = zeros(4, async () => {
    await sandbox.engine.files.read(`${folder}/none`).catch((e: unknown) => {
      theirs = e;
      throw e;
    });
  });
  await assert.rejects(
    files.write(path, reading.stream),
    (e) => e === theirs && !isBeyondError(e),
  );
  await after();

  const reason = new Error("stop");
  const stop = new AbortController();
  const stalled = zeros(4, async () => {
    await arriving();
    stop.abort(reason);
    await new Promise<void>(() => {});
  });
  await assert.rejects(
    files.write(path, stalled.stream, { signal: stop.signal }),
    (e) => e === reason,
  );
  await eventually(() => assert.ok(stalled.cancelled, "not cancelled"));
  await after();

  const through = await t.client({ fetch: cutUpload(3 * 1024 * 1024) })
    .sandboxes.connect(sandbox.id);
  const whole = zeros(8, (controller) => controller.close());
  await assert.rejects(through.files.write(path, whole.stream), (e) => {
    assert.ok(isBeyondError(e, "transport"), String(e));
    assert.match(e.message, /Nothing was written\.$/);
    return true;
  });
  await after();
}

e2e("a stream that stops half way says how", async (t) => {
  const sandbox = await t.sandbox();
  const path = "/tmp/said/file";
  await sandbox.files.write(path, "old");
  await stopHalfWay(t, sandbox, path, async () => {
    // Whatever the last one left, the next starts from the old file alone.
    await eventually(async () => {
      await inside(sandbox, `find /tmp/said -type f ! -name file -delete`);
      assert.equal(await output(sandbox, "ls -A /tmp/said"), "file");
    });
  });
  // A guard is kept for a stream too.
  await assert.rejects(
    sandbox.files.write(path, new Blob(["new"]).stream(), {
      createOnly: true,
    }),
    is("precondition_failed"),
  );
});

e2e("a stream that stops half way leaves the old file", async (t) => {
  const sandbox = await t.sandbox();
  const path = "/tmp/half/file";
  await sandbox.files.write(path, "old");
  await stopHalfWay(t, sandbox, path, async () => {
    await eventually(async () => {
      assert.equal(await output(sandbox, "ls -A /tmp/half"), "file");
    });
    assert.equal(await output(sandbox, `head -c 16 ${path}`), "old");
    assert.equal(await output(sandbox, `stat -c %s ${path}`), "3");
  });
});

e2e("delete removes what it is told to, and no more", async (t) => {
  const sandbox = await t.sandbox();
  const { files } = sandbox;
  await files.write("/tmp/del/dir/file", "x");
  await files.write("/tmp/del/target", "kept");
  await inside(sandbox, "ln -s target /tmp/del/link");
  await files.delete("/tmp/del/none");
  await files.delete("/tmp/del/target/below");
  await files.delete("/tmp/del/link");
  assert.equal(await output(sandbox, "cat /tmp/del/target"), "kept");
  await assert.rejects(
    files.delete("/tmp/del/dir"),
    is("directory_not_empty"),
  );
  await assert.rejects(files.delete("/tmp/del/target/"), is("not_a_directory"));
  await files.delete("/tmp/del/dir", { recursive: true });
  assert.equal(await output(sandbox, "ls -A /tmp/del"), "target");
});

e2e("a long list or search says it was cut", async (t) => {
  const sandbox = await t.sandbox();
  const { files } = sandbox;
  await inside(
    sandbox,
    "mkdir -p /tmp/cut && cd /tmp/cut && git init -q && echo hidden > .gitignore"
      + " && for n in 1 2 3 4; do echo needle > f$n; done && echo needle > hidden",
  );
  const all = await files.list("/tmp/cut");
  assert.equal(all.truncated, false);
  assert.equal(all.skippedUnreadable, 0);
  assert.equal(all.skippedIgnored, false);
  const names = all.entries.map((e) => e.path);
  for (const name of [".git", ".gitignore", "f1", "hidden"]) {
    assert.ok(
      names.includes(`/tmp/cut/${name}`),
      `${name} is not in ${names.join()}`,
    );
  }
  const short = await files.list("/tmp/cut", { limit: 2 });
  assert.equal(short.entries.length, 2);
  assert.ok(short.truncated && short.truncatedBy === "limit");
  const some = await files.list("/tmp/cut", { ignore: true });
  assert.equal(some.skippedIgnored, true);
  assert.deepEqual(
    some.entries.map((e) => e.path),
    [".gitignore", "f1", "f2", "f3", "f4"].map((n) => `/tmp/cut/${n}`),
  );
  const globbed = await files.list("/tmp/cut", { glob: "f[12]" });
  assert.deepEqual(
    globbed.entries.map((e) => e.path),
    ["/tmp/cut/f1", "/tmp/cut/f2"],
  );
  const within = await files.search("needle", {
    path: "/tmp/cut",
    glob: "f3",
  });
  assert.deepEqual(within.matches.map((m) => m.path), ["/tmp/cut/f3"]);
  await files.write("/tmp/around/a", "one\ntwo\n");
  const around = await files.search("two", {
    path: "/tmp/around",
    before: 1,
  });
  assert.deepEqual(around.matches.map((m) => m.text), ["one", "two"]);
  const found = await files.search("needle", { path: "/tmp/cut" });
  assert.equal(found.truncated, false);
  assert.equal(found.skippedUnreadable, 0);
  // `hidden` holds the needle too: its absence below is said.
  assert.equal(found.skippedIgnored, true);
  assert.deepEqual(
    found.matches.map((m) => m.path),
    ["f1", "f2", "f3", "f4"].map((n) => `/tmp/cut/${n}`),
  );
  const first = await files.search("NEEDLE", {
    path: "/tmp/cut",
    ignoreCase: true,
    limit: 1,
  });
  assert.ok(first.truncated && first.truncatedBy === "limit");
  assert.equal(first.matches.length, 1);
  const every = await files.search("needle", {
    path: "/tmp/cut",
    ignore: false,
    literal: true,
  });
  assert.ok(every.matches.some((m) => m.path === "/tmp/cut/hidden"));
  assert.equal(every.skippedIgnored, false);
  const after = await files.search("one", { path: "/tmp/around", after: 1 });
  assert.deepEqual(
    after.matches.map((m) => [m.text, m.isMatch]),
    [["one", true], ["two", false]],
  );
  await files.write("/tmp/deep/a/b/c", "x");
  const depthOf = async (depth: number) =>
    (await files.list("/tmp/deep", { depth })).entries.map((e) => e.path);
  assert.deepEqual(await depthOf(1), ["/tmp/deep/a"]);
  assert.deepEqual(await depthOf(2), ["/tmp/deep/a", "/tmp/deep/a/b"]);
});

e2e("a search counts what it could not read", async (t) => {
  const sandbox = await t.sandbox();
  // Some kernel settings can only be written, even by root.
  const found = await sandbox.files.search("needle", { path: "/proc/sys/vm" });
  assert.ok(found.skippedUnreadable > 0, `${found.skippedUnreadable}`);
});

/** A folder here with a nest, a link, modes and an empty folder. */
async function tree(t: TestContext): Promise<string> {
  const dir = await local(t);
  await mkdir(join(dir, "nest/deeper"), { recursive: true });
  await mkdir(join(dir, "empty"));
  await chmod(join(dir, "empty"), 0o755);
  await writeFile(join(dir, "nest/deeper/-a b'c\n"), "odd");
  await writeFile(join(dir, "run.sh"), "#!/bin/sh\necho ran\n");
  await chmod(join(dir, "run.sh"), 0o755);
  await writeFile(join(dir, "private"), randomBytes(2 * 1024 * 1024));
  await chmod(join(dir, "private"), 0o600);
  await symlink("nest/deeper", join(dir, "link"));
  return dir;
}

e2e("a whole folder goes up and comes back as it was", async (t) => {
  const sandbox = await t.sandbox();
  const from = await tree(t);
  const sent = await sandbox.upload(from, "/tmp/up/new");
  assert.equal(sent.links, 1);
  assert.equal(sent.files, 3);
  assert.equal(await output(sandbox, "/tmp/up/new/run.sh"), "ran");
  assert.equal(
    await output(
      sandbox,
      "cd /tmp/up/new && stat -c '%a %F %n' run.sh private empty"
        + " && readlink link && cat link/-a*",
    ),
    "755 regular file run.sh\n600 regular file private\n"
      + "755 directory empty\nnest/deeper\nodd",
  );
  const to = await local(t);
  const got = await sandbox.download("/tmp/up/new", to);
  assert.deepEqual(got, sent);
  assert.equal(await readlink(join(to, "link")), "nest/deeper");
  assert.deepEqual(await readdir(join(to, "empty")), []);
  assert.equal(await readFile(join(to, "link/-a b'c\n"), "utf8"), "odd");
  for (const name of ["run.sh", "private"]) {
    const [a, b] = [join(from, name), join(to, name)];
    assert.equal(digest(await readFile(b)), digest(await readFile(a)), name);
    assert.equal((await lstat(b)).mode & 0o777, (await lstat(a)).mode & 0o777);
  }
  // A list of paths lands under their names, and one file comes out alone.
  await sandbox.upload([join(from, "run.sh"), join(from, "nest")], "/tmp/up/l");
  assert.equal(await output(sandbox, "ls /tmp/up/l"), "nest\nrun.sh");
  const one = await local(t);
  await sandbox.download("/tmp/up/new/run.sh", one);
  assert.deepEqual(await readdir(one), ["run.sh"]);
  // A file where a folder is changes nothing.
  const clash = await local(t);
  await writeFile(join(clash, "added"), "x");
  await writeFile(join(clash, "nest"), "x");
  await assert.rejects(
    sandbox.upload(clash, "/tmp/up/new"),
    is("archive_conflict"),
  );
  assert.equal(
    (await inside(sandbox, "test -e /tmp/up/new/added")).exitCode,
    1,
  );
});

e2e("a download of one file makes that file, and only it", async (t) => {
  const sandbox = await t.sandbox();
  const script = "#!/bin/sh\necho ran\n";
  await sandbox.files.write("/tmp/one/run.sh", script);
  await inside(sandbox, "chmod 755 /tmp/one/run.sh");
  const there = await sandbox.files.stat("/tmp/one/run.sh");
  assert.ok(there);
  const base = await local(t);
  const traffic = recording();
  const through = await t.client({ fetch: traffic.fetch }).sandboxes.connect(
    sandbox.id,
  );
  const got = async (to: string, path: string) => {
    assert.deepEqual(await through.download("/tmp/one/run.sh", to), {
      files: 1,
      dirs: 0,
      links: 0,
      bytes: script.length,
      skippedLinks: [],
      skippedLinkCount: 0,
    });
    const made = await lstat(path);
    assert.ok(made.isFile(), path);
    assert.equal(made.mode & 0o777, 0o755);
    assert.ok(Math.abs(made.mtimeMs - there.modifiedAt.getTime()) < 1000);
    assert.equal(await readFile(path, "utf8"), script);
  };
  // To a name, whose folders are made; into a folder; into one not there yet.
  const named = join(base, "made/deeper/got.sh");
  await got(named, named);
  assert.deepEqual(await readdir(join(base, "made/deeper")), ["got.sh"]);
  const folder = join(base, "folder");
  await mkdir(folder);
  await got(folder, join(folder, "run.sh"));
  const fresh = join(base, "fresh");
  await got(`${fresh}/`, join(fresh, "run.sh"));
  assert.deepEqual(await readdir(fresh), ["run.sh"]);
  // A link standing where the file lands is replaced, never written through.
  const kept = join(base, "kept");
  await writeFile(kept, "kept");
  await symlink(kept, join(base, "at"));
  await got(join(base, "at"), join(base, "at"));
  await rm(join(folder, "run.sh"));
  await symlink(kept, join(folder, "run.sh"));
  await got(folder, join(folder, "run.sh"));
  assert.equal(await readFile(kept, "utf8"), "kept");
  assert.deepEqual(await readdir(folder), ["run.sh"]);
  const before = await readdir(base);
  await assert.rejects(
    through.download("/tmp/one/none", join(base, "no/where")),
    is("not_found"),
  );
  assert.deepEqual(await readdir(base), before);
  assert.ok(!traffic.sent.some((s) => s.url.pathname.endsWith("/archive")));
});

e2e("an upload of one file puts that file in the folder", async (t) => {
  const sandbox = await t.sandbox();
  const from = await tree(t);
  const sent = await sandbox.upload(join(from, "run.sh"), "/tmp/single");
  assert.equal(sent.files, 1);
  assert.equal(await output(sandbox, "ls -A /tmp/single"), "run.sh");
  assert.equal(await output(sandbox, "/tmp/single/run.sh"), "ran");
});

e2e(
  "a download leaves out and lists links that lead out, and keeps the rest",
  async (t) => {
    const sandbox = await t.sandbox();
    // A project with a virtual environment, and links that try to get out.
    await inside(
      sandbox,
      "mkdir -p /tmp/links/d /tmp/links/.venv/bin && cd /tmp/links"
        + " && echo x > f && ln -s ../f d/up"
        + " && ln -s /usr/bin/python3 .venv/bin/python"
        + " && ln -s ../outside one && ln -s d/../../outside two"
        + " && ln -s . self && ln -s self/.. three",
    );
    const base = await local(t);
    await writeFile(join(base, "outside"), "mine");
    const to = join(base, "to");
    const got = await sandbox.download("/tmp/links", to);
    assert.deepEqual(
      got.skippedLinks.toSorted((a, b) => a.path < b.path ? -1 : 1),
      [
        { path: ".venv/bin/python", target: "/usr/bin/python3" },
        { path: "one", target: "../outside" },
        { path: "three", target: "self/.." },
        { path: "two", target: "d/../../outside" },
      ],
    );
    assert.equal(got.skippedLinkCount, 4);
    assert.deepEqual((await readdir(to)).toSorted(), [
      ".venv",
      "d",
      "f",
      "self",
    ]);
    assert.deepEqual(await readdir(join(to, ".venv/bin")), []);
    assert.equal(await readlink(join(to, "d/up")), "../f");
    assert.equal(await readFile(join(to, "d/up"), "utf8"), "x\n");
    assert.equal(await readFile(join(base, "outside"), "utf8"), "mine");
  },
);

/** The error has `code`, and its message is words rather than JSON. */
const worded =
  (code: "spawn_failed" | "job_exists", says: RegExp) => (error: unknown) => {
    assert.ok(isBeyondError(error, code), `not ${code}: ${String(error)}`);
    assert.match(error.message, says);
    assert.ok(!error.message.includes("{"), error.message);
    return true;
  };

e2e("an error from the sandbox says its message, not its JSON", async (t) => {
  const sandbox = await t.sandbox();
  await assert.rejects(
    sandbox.jobs.start("nope-cmd"),
    worded("spawn_failed", /nope-cmd: command not found/),
  );
  await sandbox.jobs.start("true", [], { id: "twice" });
  await assert.rejects(
    sandbox.jobs.start("true", [], { id: "twice" }),
    worded("job_exists", /twice/),
  );
});

e2e("a copy cut half way is an error in both directions", async (t) => {
  const sandbox = await t.sandbox();
  const from = await tree(t);
  await writeFile(join(from, "zz-large"), randomBytes(8 * 1024 * 1024));
  const sending = await t.client({ fetch: cutUpload(3 * 1024 * 1024) })
    .sandboxes.connect(sandbox.id);
  await assert.rejects(sending.upload(from, "/tmp/cut-up"), is("transport"));
  await eventually(async () => {
    assert.equal(
      await output(sandbox, "find /tmp/cut-up -type f 2>/dev/null | wc -l"),
      "0",
    );
  });
  await sandbox.upload(from, "/tmp/cut-down");
  const traffic = recording((sent, response) =>
    sent.url.pathname.endsWith("/files/archive")
      ? cut(response, 3 * 1024 * 1024)
      : response
  );
  const receiving = await t.client({ fetch: traffic.fetch }).sandboxes.connect(
    sandbox.id,
  );
  const to = await local(t);
  await assert.rejects(
    receiving.download("/tmp/cut-down", to),
    is("transport"),
  );
  // One file cut half way leaves what was there, and nothing beside it.
  const halved = recording((sent, response) =>
    sent.method === "GET" && sent.url.pathname === "/v1/files"
      ? cut(response, 3 * 1024 * 1024)
      : response
  );
  const one = await t.client({ fetch: halved.fetch }).sandboxes.connect(
    sandbox.id,
  );
  const kept = await local(t);
  await writeFile(join(kept, "zz-large"), "old");
  await assert.rejects(
    one.download("/tmp/cut-down/zz-large", kept),
    is("transport"),
  );
  assert.deepEqual(await readdir(kept), ["zz-large"]);
  assert.equal(await readFile(join(kept, "zz-large"), "utf8"), "old");
});

e2e("a read cut half way is an error, not a short file", async (t) => {
  const sandbox = await t.sandbox();
  await inside(sandbox, "head -c 4000000 /dev/urandom > /tmp/big");
  const traffic = recording((sent, response) =>
    sent.method === "GET" && sent.url.pathname === "/v1/files"
      ? cut(response, 1_000_000)
      : response
  );
  const through = await t.client({ fetch: traffic.fetch }).sandboxes.connect(
    sandbox.id,
  );
  await assert.rejects(through.files.readBytes("/tmp/big"), is("transport"));
  const stream = await through.files.readStream("/tmp/big");
  await assert.rejects(collect(stream), is("transport"));
});

e2e("a download writes nothing outside its folder", async (t) => {
  const sandbox = await t.sandbox();
  await inside(
    sandbox,
    "mkdir -p /tmp/out/sub && echo a > /tmp/out/victim-name"
      + " && echo b > /tmp/out/sub/file",
  );
  const base = await local(t);
  const outside = join(base, "outside");
  const to = join(base, "to");
  await mkdir(outside);
  await mkdir(to);
  const traffic = recording((sent, response) =>
    sent.url.pathname.endsWith("/files/archive")
      ? renamedMember(response, "./victim-name", "../escaped")
      : response
  );
  const through = await t.client({ fetch: traffic.fetch }).sandboxes.connect(
    sandbox.id,
  );
  await assert.rejects(
    through.download("/tmp/out", to),
    (e) => isBeyondError(e) && e.message.includes("unsafe archive member"),
  );
  assert.deepEqual((await readdir(base)).toSorted(), ["outside", "to"]);
  // A link already there is replaced, never written through.
  await rm(join(to, "sub"), { recursive: true, force: true });
  await symlink(outside, join(to, "sub"));
  await sandbox.download("/tmp/out", to);
  assert.deepEqual(await readdir(outside), []);
  assert.ok((await lstat(join(to, "sub"))).isDirectory());
});

const MIB = 1024 * 1024;

e2e("a whole read holds no more than it may", async (t) => {
  const sandbox = await t.sandbox();
  const { files } = sandbox;
  await inside(
    sandbox,
    "truncate -s 65M /tmp/huge && printf abcdefgh > /tmp/small",
  );
  await assert.rejects(files.readBytes("/tmp/huge"), is("output_too_large"));
  await assert.rejects(files.read("/tmp/huge"), is("output_too_large"));
  const raised = await files.readBytes("/tmp/huge", { maxBytes: 65 * MIB });
  assert.equal(raised.length, 65 * MIB);
  await assert.rejects(
    files.readBytes("/tmp/small", { maxBytes: 7 }),
    is("output_too_large"),
  );
  assert.equal(await files.read("/tmp/small", { maxBytes: 8 }), "abcdefgh");
  await assert.rejects(
    files.read("/tmp/small", { maxBytes: 0 }),
    is("bad_input"),
  );
  // A range is held to its own length, whatever is then sent.
  const unbounded = await t.client({
    fetch: async (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("range", "bytes=0-7");
      return await fetch(input, { ...init, headers });
    },
  }).sandboxes.connect(sandbox.id);
  await assert.rejects(
    unbounded.files.readBytes("/tmp/small", { length: 3 }),
    is("output_too_large"),
  );
});

e2e("a folder download that stops changes nothing here", async (t) => {
  const sandbox = await t.sandbox();
  await inside(
    sandbox,
    "mkdir -p /tmp/whole/ro /tmp/whole/sub && cd /tmp/whole"
      + " && echo new > same && echo r > ro/f && chmod 555 ro"
      + " && head -c 8000000 /dev/urandom > sub/big",
  );
  const abort = new AbortController();
  // The caller gives up once part of the folder has arrived.
  const traffic = recording((sent, response) => {
    if (!sent.url.pathname.endsWith("/files/archive") || !response.body) {
      return response;
    }
    let passed = 0;
    return new Response(
      response.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          async transform(chunk, controller) {
            passed += chunk.length;
            controller.enqueue(chunk);
            if (passed <= 3 * MIB) return;
            abort.abort();
            // Nothing more arrives, so only giving up can end it.
            await new Promise<never>(() => {});
          },
        }),
      ),
      response,
    );
  });
  const through = await t.client({ fetch: traffic.fetch }).sandboxes.connect(
    sandbox.id,
  );
  const base = await local(t);
  const stopped = () =>
    assert.rejects(
      through.download("/tmp/whole", join(base, "made/to"), {
        signal: abort.signal,
      }),
      { name: "AbortError" },
    );
  await stopped();
  assert.deepEqual(await readdir(base), []);

  // A folder already there is merged into, and only by a copy that finishes.
  const to = join(base, "to");
  await mkdir(to);
  await writeFile(join(to, "same"), "old");
  await writeFile(join(to, "mine"), "mine");
  const untouched = async () => {
    assert.deepEqual((await readdir(to)).toSorted(), ["mine", "same"]);
    assert.equal(await readFile(join(to, "same"), "utf8"), "old");
  };
  const cutting = recording((sent, response) =>
    sent.url.pathname.endsWith("/files/archive")
      ? cut(response, 3 * MIB)
      : response
  );
  const halved = await t.client({ fetch: cutting.fetch }).sandboxes.connect(
    sandbox.id,
  );
  await assert.rejects(halved.download("/tmp/whole", to), is("transport"));
  await untouched();
  // A folder where a file is to land is refused before anything moves.
  await rm(join(to, "mine"));
  await rm(join(to, "same"));
  await mkdir(join(to, "same"));
  await writeFile(join(to, "mine"), "mine");
  await assert.rejects(
    sandbox.download("/tmp/whole", to),
    is("is_directory"),
  );
  assert.deepEqual((await readdir(to)).toSorted(), ["mine", "same"]);
  await rm(join(to, "same"), { recursive: true });
  await mkdir(join(to, "sub"));
  await writeFile(join(to, "sub/kept"), "kept");
  try {
    await sandbox.download("/tmp/whole", to);
    assert.deepEqual((await readdir(to)).toSorted(), [
      "mine",
      "ro",
      "same",
      "sub",
    ]);
    assert.deepEqual((await readdir(join(to, "sub"))).toSorted(), [
      "big",
      "kept",
    ]);
    assert.equal(await readFile(join(to, "same"), "utf8"), "new\n");
    assert.equal((await lstat(join(to, "ro"))).mode & 0o777, 0o555);
  } finally {
    await chmod(join(to, "ro"), 0o755).catch(() => {});
  }
});

e2e("a folder with a pipe or a device in it is refused", async (t) => {
  const sandbox = await t.sandbox();
  await inside(
    sandbox,
    "mkdir -p /tmp/odd/a /tmp/dev && cd /tmp/odd && echo x > a/f"
      + " && mkfifo a/pipe && echo y > z && mknod /tmp/dev/null c 1 3",
  );
  const base = await local(t);
  for (const [folder, entry] of [["/tmp/odd", "pipe"], ["/tmp/dev", "null"]]) {
    await assert.rejects(
      sandbox.download(folder ?? "", join(base, "to")),
      (error) => {
        assert.ok(isBeyondError(error, "io"), String(error));
        assert.match(error.message, new RegExp(`${entry}.*FIFO or a device`));
        return true;
      },
    );
    assert.deepEqual(await readdir(base), []);
  }
});

e2e("files throw paused on a paused sandbox, and leave it so", async (t) => {
  const sandbox = await t.sandbox();
  const { files } = sandbox;
  await files.write("/tmp/kept", "kept");
  const from = await local(t);
  await writeFile(join(from, "a"), "a");
  await sandbox.pause();
  for (
    const call of [
      () => sandbox.upload(from, "/tmp/up"),
      () => files.read("/tmp/kept"),
      () => files.readStream("/tmp/kept"),
      () => files.write("/tmp/kept", "new"),
      () => files.write("/tmp/kept", new Blob(["new"]).stream()),
      () => files.stat("/tmp/kept"),
      () => files.list("/tmp"),
      () => files.search("kept", { path: "/tmp" }),
      () => files.delete("/tmp/kept"),
      () => sandbox.download("/tmp", from),
    ]
  ) await assert.rejects(call(), is("paused"), String(call));
  await sandbox.refresh();
  assert.equal(sandbox.state.status, "paused");
});

e2e("a deleted sandbox has no missing files, only an error", async (t) => {
  const sandbox = await t.sandbox();
  await sandbox.files.write("/tmp/a", "a");
  const other = await t.beyond.sandboxes.connect(sandbox.id);
  await other.delete();
  // With the token it still holds. The edge no longer knows the address, and
  // the API is asked why: that answer has a request ID.
  const answers: unknown[] = [];
  await eventually(async () => {
    const answer: unknown = await sandbox.files.stat("/tmp/a").catch(
      (error: unknown) => error,
    );
    answers.push(answer);
    assert.ok(isBeyondError(answer, "not_found") && answer.requestId);
  }, { within: 60_000, every: 1000 });
  assert.ok(!answers.includes(null), "a file of a deleted sandbox was missing");
  // The edge's own answer is a web page, which nobody should be shown.
  for (
    const call of [
      () => sandbox.exec("true"),
      () => sandbox.jobs.list(),
      () => sandbox.files.write("/tmp/b", new Blob(["b"]).stream()),
    ]
  ) {
    await assert.rejects(
      call(),
      (error) =>
        isBeyondError(error, "not_found")
        && !error.message.includes("<"),
    );
  }
  await assert.rejects(sandbox.files.delete("/tmp/a"), is("not_found"));
});

e2e("a mistake sends nothing, and an abort throws its reason", async (t) => {
  const traffic = recording();
  const sandbox = await t.client({ fetch: traffic.fetch }).sandboxes.create(
    t.owned,
  );
  const { files } = sandbox;
  const sentTo = () =>
    traffic.sent.filter((s) => toSandbox(s, sandbox.id)).length;
  const before = sentTo();
  const reason = new Error("stop");
  const signal = AbortSignal.abort(reason);
  for (
    const call of [
      () => files.read(""),
      () => files.readBytes("/tmp/a", { offset: -1 }),
      () => files.list("/tmp", { limit: 1.5 }),
      () => sandbox.upload([""], "/tmp"),
    ]
  ) await assert.rejects(call(), is("bad_input"), String(call));
  const locked = new ReadableStream<Uint8Array>();
  locked.getReader();
  await assert.rejects(files.write("/tmp/a", locked), is("bad_input"));
  const unsent = zeros(1, () => {});
  await assert.rejects(
    files.write("/tmp/a", unsent.stream, { signal }),
    (e) => e === reason,
  );
  assert.ok(unsent.cancelled, "an aborted write left the stream open");
  await assert.rejects(files.read("/tmp/a", { signal }), (e) => e === reason);
  await assert.rejects(
    sandbox.download("/tmp", "/nowhere", { signal }),
    (e) => e === reason,
  );
  assert.equal(sentTo(), before);
  await files.write("/tmp/a", randomBytes(8 * 1024 * 1024));
  const stop = new AbortController();
  const stream = await files.readStream("/tmp/a", { signal: stop.signal });
  const reader = stream.getReader();
  await reader.read();
  stop.abort(reason);
  await assert.rejects(async () => {
    while (!(await reader.read()).done);
  }, (e) => e === reason);
});

e2e("paths found are paths read opens as they are", async (t) => {
  const sandbox = await t.sandbox();
  const { files } = sandbox;
  await files.write("/tmp/found/sub/a.txt", "needle");
  // A folder that holds an entry of its own name, searched by a relative path.
  await sandbox.shell("mkdir -p same && echo needle > same/same", {
    check: true,
  });
  await sandbox.shell("mkdir -p rel/sub && echo needle > rel/sub/b.txt", {
    check: true,
  });
  const paths = [
    "/tmp/found",
    "/tmp/found/",
    "/tmp/found/sub/a.txt",
    "rel",
    "rel/sub/b.txt",
    "./rel",
    ".",
    "same",
  ];
  for (const path of paths) {
    const { matches } = await files.search("needle", { path });
    assert.ok(matches.length > 0, `nothing found in ${path}`);
    for (const match of matches) {
      assert.match(await files.read(match.path), /needle/, path);
    }
  }
  for (const path of ["/tmp/found", "/tmp/found/", "rel", "./rel", "."]) {
    const { entries } = await files.list(path, { depth: 3 });
    const found = entries.filter((e) => e.kind === "file");
    assert.ok(found.length > 0, `no file listed in ${path}`);
    for (const entry of found) {
      assert.equal(
        (await files.stat(entry.path))?.kind,
        "file",
        `${path}: ${entry.path}`,
      );
    }
  }
});

e2e("stat has an etag only when asked, and write always", async (t) => {
  const { files } = await t.sandbox();
  const written = await files.write("/tmp/tagged", "one");
  const plain = await files.stat("/tmp/tagged");
  const asked = await files.stat("/tmp/tagged", { etag: true });
  assert.ok(plain && asked);
  assert.ok(!("etag" in plain), "an etag nobody asked for");
  assert.equal(asked.etag, written.etag);
  await files.write("/tmp/tagged", "two", { ifUnchanged: asked.etag });
  await assert.rejects(
    files.write("/tmp/tagged", "three", { ifUnchanged: asked.etag }),
    (e) => isBeyondError(e, "precondition_failed"),
  );
  assert.equal(await files.read("/tmp/tagged"), "two");
});

e2e("a file the sandbox cannot read is an io error", async (t) => {
  const sandbox = await t.sandbox();
  await inside(sandbox, "true");
  // The kernel refuses a read at address 0: execd answers `io_error`.
  await assert.rejects(sandbox.files.read("/proc/self/mem"), is("io"));
});

e2e("a local path that is not there is said to be local", async (t) => {
  const sandbox = await t.sandbox();
  await inside(sandbox, "true");
  const missing = join(await local(t), "nowhere");
  await assert.rejects(sandbox.upload(missing, "/tmp/to"), (error) => {
    assert.ok(isBeyondError(error, "not_found"), String(error));
    assert.match(error.hint, /this machine/);
    assert.ok(error.hint.includes(missing), error.hint);
    return true;
  });
  await sandbox.files.write("/tmp/from", "x");
  const file = join(await local(t), "file");
  await writeFile(file, "x");
  await assert.rejects(
    sandbox.download("/tmp/from", join(file, "below")),
    (error) => {
      assert.ok(isBeyondError(error, "not_a_directory"), String(error));
      assert.match(error.hint, /this machine/);
      return true;
    },
  );
});

e2e(
  "a write or delete answered by a gateway may have happened",
  async (t) => {
    const made = await t.sandbox();
    const sandbox = await t.client({
      maxRetries: 0,
      fetch: async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input);
        const response = await fetch(input, init);
        return url.pathname === "/v1/files" && init?.method !== "GET"
          ? new Response("", { status: 502 })
          : response;
      },
    }).sandboxes.connect(made.id);
    for (
      const work of [
        () => sandbox.files.write("/tmp/g", "x"),
        () => sandbox.files.delete("/tmp/g"),
      ]
    ) {
      await assert.rejects(
        work(),
        (e) =>
          isBeyondError(e, "outcome_unknown") && e.status === 502
          && e.message.includes("/tmp/g"),
      );
    }
  },
);

e2e("a stream left early, either way, is closed", async (t) => {
  const sandbox = await t.sandbox();
  await inside(sandbox, "head -c 4000000 /dev/zero > /tmp/big");
  const reader = (await sandbox.files.readStream("/tmp/big")).getReader();
  assert.ok((await reader.read()).value);
  await reader.cancel();
  assert.equal((await sandbox.files.stat("/tmp/big"))?.size, 4_000_000);

  // Never taken: the sandbox is paused before a byte is sent.
  await sandbox.pause();
  let closed = false;
  const source = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.enqueue(new Uint8Array(1));
    },
    cancel() {
      closed = true;
    },
  });
  await assert.rejects(
    sandbox.files.write("/tmp/never", source),
    (e) => isBeyondError(e, "paused"),
  );
  await eventually(() => assert.ok(closed));
});

e2e("an oversized reply is refused, not held", async (t) => {
  const sandbox = await t.sandbox();
  await sandbox.files.write("/tmp/big/a", "x");
  await sandbox.jobs.start("true", [], { id: "small" });
  // The sandbox's own answer, padded past what an answer may be (16 MiB for a
  // job's, 64 MiB for a file's): a hostile program controls what it says.
  const traffic = recording(async (sent, response) =>
    response.ok && /\/v1\/(jobs|files\/list)$/.test(sent.url.pathname)
      ? await changed(response, () => ({
        pad: "x".repeat(
          (sent.url.pathname.endsWith("/jobs") ? 17 : 65) * 1024 * 1024,
        ),
      }))
      : response
  );
  const through = await t.client({ fetch: traffic.fetch }).sandboxes.connect(
    sandbox.id,
  );
  for (
    const call of [
      () => through.jobs.list(),
      () => through.files.list("/tmp/big"),
    ]
  ) await assert.rejects(call(), is("too_large"), String(call));
});

e2e("a literal search takes pattern characters as they are", async (t) => {
  const sandbox = await t.sandbox();
  await sandbox.files.write("/tmp/literal/a", "a.c(1)\nabc1\n");
  const found = async (literal?: boolean) =>
    (await sandbox.files.search("a.c(1)", { path: "/tmp/literal", literal }))
      .matches.map((m) => m.text);
  assert.deepEqual(await found(true), ["a.c(1)"]);
  assert.deepEqual(await found(), ["abc1"]);
});
