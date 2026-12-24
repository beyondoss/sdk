// The twelve things customers come to do, each written as their program would
// be. These are the docs' examples: the kit only gives the client, marks what
// is made (`t.owned`) and cleans up. The asserts at the end of a test are not
// part of the program.
import { isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { resolve4 } from "node:dns/promises";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { e2e, eventually, type TestContext } from "./kit/index.ts";
import { received } from "./kit/variables.ts";

async function folder(t: TestContext): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "site-"));
  t.defer(() => rm(path, { recursive: true, force: true }));
  return path;
}

e2e("job: run generated code with no network", async (t) => {
  const { sandboxes: Sandbox } = t.beyond;
  const generated = `print(sum(range(10)))`;

  await using sandbox = await Sandbox.create({
    ...t.owned,
    outbound: { mode: "deny_all" },
  });
  await sandbox.files.write("/tmp/main.py", generated);
  const result = await sandbox.exec("python3", ["/tmp/main.py"], {
    timeoutMs: 30_000,
  });
  const failed = await sandbox.exec("python3", ["-c", "raise SystemExit(3)"]);
  const piped = await sandbox.shell("python3 /tmp/main.py | wc -c");
  // Untrusted text as an argument is not parsed by a shell.
  const echoed = await sandbox.exec("echo", ["; touch /tmp/pwned $(id)"]);
  const network = await sandbox.exec("curl", [
    "-s",
    "--max-time",
    "5",
    "https://one.one.one.one",
  ]);

  assert.equal(result.exitCode, 0);
  assert.equal(result.stdout, "45\n");
  assert.equal(failed.exitCode, 3);
  assert.equal(piped.stdout.trim(), "3");
  assert.equal(echoed.stdout, "; touch /tmp/pwned $(id)\n");
  assert.equal(await sandbox.files.stat("/tmp/pwned"), null);
  assert.notEqual(network.exitCode, 0);
});

e2e("job: read, write, search and copy files", async (t) => {
  const { sandboxes: Sandbox } = t.beyond;
  const local = await folder(t);
  await writeFile(join(local, "index.html"), "<h1>TODO: a title</h1>\n");

  await using sandbox = await Sandbox.create({ ...t.owned });
  const { files } = sandbox;

  const config = "/workspace/app/config.json";
  await files.write(config, JSON.stringify({ port: 3000 }));
  const text = await files.read(config);
  const bytes = await files.readBytes(config);

  // Don't overwrite a change someone made since you looked.
  const seen = await files.stat(config);
  if (seen === null) throw new Error("no config");
  await files.write(config, "{}", { ifUnchanged: seen.etag });
  const stale = await files.write(config, "lost", { ifUnchanged: seen.etag })
    .catch((error: unknown) => {
      if (!isBeyondError(error, "precondition_failed")) throw error;
      return error.code;
    });

  await sandbox.upload(local, "/workspace/site");
  const found = await files.search("TODO", {
    path: "/workspace",
    literal: true,
  });
  const listing = await files.list("/workspace", { depth: 2 });
  // Paths found are relative to the folder searched.
  const [match] = found.matches;
  if (match === undefined) throw new Error("nothing found");
  const matched = await files.read(posix.join("/workspace", match.path));
  await sandbox.shell("mkdir dist && cp index.html dist/", {
    cwd: "/workspace/site",
    check: true,
  });
  await sandbox.download("/workspace/site/dist", join(local, "dist"));
  await files.delete("/workspace/site", { recursive: true });

  assert.equal(text, `{"port":3000}`);
  assert.equal(bytes.length, text.length);
  assert.equal(stale, "precondition_failed");
  assert.equal((await sandbox.exec("cat", [config])).stdout, "{}");
  assert.deepEqual(
    found.matches.map((m) => `${m.path}:${m.line} ${m.text.trim()}`),
    ["site/index.html:1 <h1>TODO: a title</h1>"],
  );
  assert.equal(found.truncated, false);
  assert.equal(matched, "<h1>TODO: a title</h1>\n");
  assert.ok(listing.entries.some((e) => e.path === "app/config.json"));
  assert.equal(
    await readFile(join(local, "dist", "index.html"), "utf8"),
    "<h1>TODO: a title</h1>\n",
  );
  assert.equal(await files.stat("/workspace/site"), null);
});

e2e("job: keep a server or build running", async (t) => {
  const { sandboxes: Sandbox } = t.beyond;
  await using sandbox = await Sandbox.create({ ...t.owned });
  const cwd = "/workspace/app";
  await sandbox.files.write(
    `${cwd}/package.json`,
    JSON.stringify({
      scripts: { build: "node --check server.js", start: "node server.js" },
    }),
  );
  await sandbox.files.write(
    `${cwd}/server.js`,
    `require("node:http")
  .createServer((_, response) => response.end("ok"))
  .listen(8080, () => console.log("listening"));`,
  );

  // A build you wait for.
  const build = await sandbox.jobs.start("npm", ["run", "build"], { cwd });
  let printed = "";
  for await (const chunk of build.output({ encoding: "utf8" })) {
    printed += chunk.data;
  }
  const end = await build.wait();
  if (end.exitCode !== 0) throw new Error(`build failed: ${end.exitCode}`);

  // A server you leave running. This throws if it exits before it is up.
  const server = await sandbox.jobs.start("npm", ["run", "start"], { cwd });
  await server.waitForOutput("listening", { timeoutMs: 30_000 });

  assert.match(printed, /node --check server\.js/);
  const answer = await sandbox.exec("curl", ["-sf", "localhost:8080"]);
  assert.equal(answer.stdout, "ok");
  assert.equal((await server.info()).state, "running");
});

e2e("job: give someone a terminal", async (t) => {
  const { sandboxes: Sandbox } = t.beyond;
  await using sandbox = await Sandbox.create({ ...t.owned });
  const term = await sandbox.jobs.start("bash", [], {
    pty: { cols: 80, rows: 24 },
  });
  await term.stdin.write("echo made-$((6*7))\n");
  await term.waitForOutput("made-42", { timeoutMs: 30_000 });
  await term.resize(120, 40);

  // The viewer drops, and comes back to the same shell.
  const again = await sandbox.jobs.resume(term.cursor);
  await again.stdin.write("stty size; exit\n");
  let screen = "";
  for await (const chunk of again.output({ encoding: "utf8" })) {
    screen += chunk.data;
  }

  assert.match(screen, /40 120/);
  assert.equal((await again.wait()).exitCode, 0);
});

e2e("job: see what went wrong", async (t) => {
  const { sandboxes: Sandbox } = t.beyond;
  await using sandbox = await Sandbox.create({ ...t.owned });

  let failure = "";
  try {
    await sandbox.exec(
      "node",
      ["-e", `console.error("no such table"); process.exit(1)`],
      { check: true },
    );
  } catch (error) {
    if (!isBeyondError(error, "command_failed")) throw error;
    failure = `${error.result.exitCode} ${error.result.stderr}`;
  }

  const job = await sandbox.jobs.start("node", [
    "-e",
    `console.log("charging");
     console.log(JSON.stringify({ level: "error", message: "card declined" }));
     process.exit(1);`,
  ]);
  await job.wait();

  const lines: string[] = [];
  const exits: (number | null)[] = [];
  for await (
    const entry of sandbox.logs({
      query: "level:error",
      since: "15m",
      context: 3,
    })
  ) {
    if (entry.type === "line") lines.push(entry.line);
    if (entry.type === "exited") exits.push(entry.code);
  }

  const { metrics } = await sandbox.metrics({
    start: new Date(Date.now() - 3_600_000),
    end: new Date(),
    names: ["oom_kills", "memory_used_bytes_max"],
  });

  assert.equal(failure, "1 no such table\n");
  assert.ok(lines.some((l) => l.includes("card declined")), lines.join("\n"));
  assert.ok(lines.includes("charging"), lines.join("\n"));
  assert.deepEqual(exits, [1]);
  assert.deepEqual(
    metrics.map((m) => m.name).toSorted(),
    ["memory_used_bytes_max", "oom_kills"],
  );
});

e2e("job: come back later", async (t) => {
  const { sandboxes: Sandbox } = t.beyond;
  const task = t.name("import");

  // Today: start something and keep the ID.
  const first = await Sandbox.create({
    ...t.owned,
    labels: { ...t.owned.labels, task },
  });
  await first.jobs.start("sh", ["-c", "sleep 5; echo imported 1200 rows"], {
    id: "import",
  });

  // Later, in another process: the ID is enough.
  const { sandboxes: Later } = t.client();
  const sandbox = await Later.connect(first.id);
  const job = await sandbox.jobs.get("import");
  const { stdout, end } = await job.collect();

  // Lost the ID? Find it by label.
  const found: string[] = [];
  for await (const each of Later.list({ labels: { task } })) {
    found.push(each.id);
  }
  await sandbox.delete();

  assert.equal(new TextDecoder().decode(stdout), "imported 1200 rows\n");
  assert.equal(end.exitCode, 0);
  assert.deepEqual(found, [first.id]);
});

e2e("job: stop paying while idle", async (t) => {
  const { sandboxes: Sandbox } = t.beyond;
  await using sandbox = await Sandbox.create({
    ...t.owned,
    idleTtlSeconds: 3600,
  });
  await sandbox.shell("echo ready > /tmp/state", { check: true });

  await sandbox.pause(); // compute stops; only resume() brings it back
  const paused = sandbox.state.status;
  const refused = await sandbox.exec("true").catch((error: unknown) => {
    if (!isBeyondError(error, "paused")) throw error;
    return error.code;
  });
  await sandbox.resume();
  const { stdout } = await sandbox.exec("cat", ["/tmp/state"]);

  assert.equal(paused, "paused");
  assert.equal(refused, "paused");
  assert.equal(stdout, "ready\n");
});

e2e(
  "job: start from a prepared state",
  { sandboxes: 3, timeoutMs: 600_000 },
  async (t) => {
    const { sandboxes: Sandbox } = t.beyond;
    const template = t.name("server");
    const check = ["-sf", "localhost:8080"];

    // Set up once: write the server, start it, and save it running.
    {
      await using base = await Sandbox.create({ ...t.owned });
      await base.files.write(
        "/workspace/app/server.js",
        `require("node:http")
  .createServer((_, response) => response.end("ok"))
  .listen(8080);`,
      );
      await base.snapshot({
        startup: {
          command: "node /workspace/app/server.js",
          readyCommand: "curl -sf localhost:8080",
        },
        template,
        tags: ["prod"],
      });
    }

    // This has the server already answering.
    await using copy = await Sandbox.create({
      ...t.owned,
      template: `${template}:prod`,
    });
    const first = await copy.exec("curl", check, { check: true });

    // Or branch a live one, programs and all.
    await using attempts = await copy.fork({
      count: 2,
      ttlSeconds: t.owned.ttlSeconds,
    });
    const all = await Promise.all(
      attempts.map((a) => a.exec("curl", check, { check: true })),
    );

    assert.equal(first.stdout, "ok");
    assert.deepEqual(all.map((r) => r.stdout), ["ok", "ok"]);
  },
);

e2e("job: use a key without exposing it", async (t) => {
  const { beyond } = t;
  const { sandboxes: Sandbox } = beyond;
  const [key, next, shared] = ["one", "two", "three"].map(
    (word) => `made-up-${word}-${crypto.randomUUID()}`,
  );
  assert.ok(key && next && shared);
  const HOST = "httpbin.org";
  const group = t.name("example");
  const to = { allowedHosts: [HOST] } as const;

  // A secret your whole project shares. It needs the project's ID.
  const { data: apps } = await beyond.api.GET("/v1/apps");
  const app = apps.find((each) => each.name === "default");
  if (app === undefined) throw new Error("no default app");
  await beyond.envGroups.replace(app.id, group, {
    OPENAI_KEY: { value: shared, ...to },
  });

  await using sandbox = await Sandbox.create({
    ...t.owned,
    appId: app.id,
    envVars: {
      STRIPE_KEY: { value: key, ...to }, // a secret
      NODE_ENV: { value: "test", secret: false }, // a setting
      OPENAI_KEY: { from: `groups.${group}.OPENAI_KEY` }, // shared
    },
  });

  // The program sees a placeholder. The host sees the key.
  const ask = (name: string) =>
    sandbox.shell(
      `curl -sf -m 20 https://${HOST}/bearer -H "Authorization: Bearer $${name}"`,
      { check: true },
    );
  const inside = await sandbox.shell(`printf '%s %s' "$STRIPE_KEY" $NODE_ENV`);
  const sent = await ask("STRIPE_KEY");

  // Rotate it: a running program's next request uses the new value.
  const change = await sandbox.env.set("STRIPE_KEY", { value: next, ...to });

  assert.ok(!inside.stdout.includes(key), "the program sees the key");
  assert.match(inside.stdout, / test$/);
  // The value is swapped back for the placeholder in what the host answers.
  assert.ok(!sent.stdout.includes(key), "the answer shows the key");
  assert.deepEqual(change.appliesNow, ["STRIPE_KEY"]);
  assert.equal(await received(sandbox, "OPENAI_KEY", shared), "200");
  await eventually(async () =>
    assert.equal(await received(sandbox, "STRIPE_KEY", next), "200")
  );
});

e2e("job: limit what code can reach", async (t) => {
  const { sandboxes: Sandbox } = t.beyond;
  const HOST = "one.one.one.one";
  const [open, closed] = (await resolve4(HOST)).toSorted();
  assert.ok(open && closed);

  await using sandbox = await Sandbox.create({
    ...t.owned,
    outbound: { mode: "allow_list", allow: [`${open}/32`] },
    privateNetworking: false,
    publicTraffic: false,
    vcpus: 2,
    memoryMb: 2048,
  });
  const reach = (address: string) =>
    sandbox.exec("curl", [
      "-s",
      "-o",
      "/dev/null",
      "--max-time",
      "8",
      "--resolve",
      `${HOST}:443:${address}`,
      `https://${HOST}/`,
    ]);
  const allowed = await reach(open);
  const refused = await reach(closed);

  // Tighten it once the work that needs the network is done.
  await sandbox.update({ outbound: { mode: "deny_all" } });
  const after = await reach(open);

  assert.equal(allowed.exitCode, 0, "the allowed address");
  assert.notEqual(refused.exitCode, 0, "an address not listed");
  assert.notEqual(after.exitCode, 0, "after deny_all");
  const memory = await sandbox.shell("nproc; grep MemTotal /proc/meminfo");
  assert.match(memory.stdout, /^2\n/);
});

e2e("job: show a running app", async (t) => {
  const { sandboxes: Sandbox } = t.beyond;
  await using sandbox = await Sandbox.create({
    ...t.owned,
    httpPorts: [3000],
  });
  await sandbox.files.write("/workspace/site/index.html", "<h1>Hello</h1>");

  // -u: unbuffered, so the line we wait for is printed at once.
  const server = await sandbox.jobs.start("python3", [
    "-u",
    "-m",
    "http.server",
    "3000",
    "--directory",
    "/workspace/site",
  ]);
  await server.waitForOutput("Serving HTTP", { timeoutMs: 30_000 });
  const { url, expiresAt } = await sandbox.previewUrl({ port: 3000 });

  // What a browser opening the link gets: a cookie, then the page.
  const opened = await fetch(url, { redirect: "manual" });
  const location = opened.headers.get("location");
  assert.ok(location, `the link answered ${opened.status}`);
  const page = await fetch(new URL(location, url), {
    headers: {
      cookie: opened.headers.getSetCookie().map((c) => c.split(";")[0])
        .join("; "),
    },
  });
  assert.equal(page.status, 200);
  assert.equal(await page.text(), "<h1>Hello</h1>");
  assert.ok(expiresAt !== null && expiresAt.getTime() > Date.now());
});

e2e("job: do anything else on Beyond", { sandboxes: 0 }, async (t) => {
  const { beyond } = t;
  const { data: apps } = await beyond.api.GET("/v1/apps");
  const names = apps.map((app) => app.name);

  let hint = "";
  try {
    await beyond.api.GET("/v1/snapshots/{snapshot_id}", {
      params: { path: { snapshot_id: "0123456789abc" } },
    });
  } catch (error) {
    if (!isBeyondError(error, "not_found")) throw error;
    hint = error.hint;
  }

  assert.ok(names.includes("default"), names.join());
  assert.notEqual(hint, "");
});
