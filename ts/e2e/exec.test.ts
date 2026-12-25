import { isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { inspect } from "node:util";
import {
  changed,
  e2e,
  isMint,
  lost,
  ready,
  recording,
  setting,
  text,
  toSandbox,
} from "./kit/index.ts";

const lines = (stdout: string) => stdout.split("\n").filter((l) => l !== "");

e2e(
  "a hostile file name reaches the program unchanged, and shell runs a pipeline",
  async (t) => {
    const sandbox = await t.sandbox();
    const hostile = "'; touch /tmp/x; '";
    const echoed = await sandbox.exec("printf", ["%s", hostile]);
    assert.equal(echoed.stdout, hostile);
    // A file name cannot hold a slash.
    const name = "'; touch x; '";
    await sandbox.exec("mkdir", ["/tmp/d"], { check: true });
    await sandbox.exec("touch", [name], { cwd: "/tmp/d", check: true });
    const listed = await sandbox.exec("ls", ["-A", "/tmp/d"]);
    assert.equal(listed.stdout, `${name}\n`);
    for (const made of ["/tmp/x", "/tmp/d/x"]) {
      assert.equal((await sandbox.exec("test", ["-e", made])).exitCode, 1);
    }
    const piped = await sandbox.shell("printf 'b\\na\\n' | sort | tr a-z A-Z");
    assert.equal(piped.stdout, "A\nB\n");
    const fed = await sandbox.exec("cat", [], {
      stdin: new Uint8Array([0, 255, 10]),
    });
    assert.deepEqual([...fed.stdoutBytes], [0, 255, 10]);
    const set = await sandbox.exec("sh", ["-c", "echo $WHO; pwd"], {
      env: { WHO: "me" },
      cwd: "/tmp",
    });
    assert.equal(set.stdout, "me\n/tmp\n");
  },
);

e2e(
  "a failing command returns its exit code, and with check on it throws with the output",
  async (t) => {
    const sandbox = await t.sandbox();
    const script = "echo out; echo err >&2; exit 3";
    const result = await sandbox.shell(script);
    assert.deepEqual(
      [result.exitCode, result.stdout, result.stderr],
      [3, "out\n", "err\n"],
    );
    await assert.rejects(sandbox.shell(script, { check: true }), (error) => {
      assert.ok(isBeyondError(error, "command_failed"), String(error));
      assert.deepEqual(
        [error.exitCode, error.signal, error.outputTail],
        [3, null, "err\n"],
      );
      assert.equal(error.result?.stdout, "out\n");
      return true;
    });
  },
);

e2e(
  "100 commands are 100 requests to the sandbox and one token request",
  async (t) => {
    const traffic = recording();
    const sandbox = await t.client({ fetch: traffic.fetch }).sandboxes.create(
      t.owned,
    );
    await sandbox.exec("true", [], { check: true });
    const before = traffic.sent.filter((s) => toSandbox(s, sandbox.id)).length;
    const results = await Promise.all(
      Array.from({ length: 100 }, (_, i) => sandbox.exec("echo", [`${i}`])),
    );
    assert.deepEqual(
      results.map((r) => r.stdout),
      Array.from({ length: 100 }, (_, i) => `${i}\n`),
    );
    const after = traffic.sent.filter((s) => toSandbox(s, sandbox.id)).length;
    assert.equal(after - before, 100);
    const mints = traffic.sent.filter(isMint);
    assert.equal(mints.length, 1);
    // Ten minutes, by the server's clock.
    const asked: unknown = JSON.parse(mints[0]?.body ?? "{}");
    const lifetime = Date.parse(text(asked, "expires_at")) - Date.now();
    assert.ok(lifetime > 8 * 60_000 && lifetime < 11 * 60_000, `${lifetime}`);
    // No API key goes to a sandbox: in no header, address or body.
    const key = setting("BEYOND_API_KEY");
    const inside = traffic.sent.filter((s) => toSandbox(s, sandbox.id));
    assert.ok(inside.length >= 100);
    for (const { url, headers, body } of inside) {
      // A fixed message: a failure must not print the key.
      assert.ok(
        ![url.href, body, ...[...headers].flat()].some((s) => s.includes(key)),
        "the API key went to a sandbox",
      );
    }
  },
);

e2e("a token renewed partway through delays no command", async (t) => {
  // Shorter than the 5 s after which a renewal nobody waits for is given up.
  const held = 4000;
  let mints = 0;
  let renewing = false;
  const traffic = recording(async (sent, response) => {
    if (!isMint(sent)) return response;
    mints++;
    if (mints > 1) {
      renewing = true;
      await sleep(held);
      renewing = false;
      return response;
    }
    // Said to end a little over the two minutes before which it is renewed.
    return await changed(response, () => ({
      expires_at: new Date(Date.now() + 122_000).toISOString(),
    }));
  });
  // Warm first: a first command that waits for the start would outlast the
  // renewal, and nothing would run beside it.
  const warm = await t.sandbox();
  await ready(warm);
  const sandbox = await t.client({ fetch: traffic.fetch }).sandboxes.connect(
    warm.id,
  );
  await sandbox.exec("true", [], { check: true });
  let ranMeanwhile = 0;
  for (const until = Date.now() + 8000; Date.now() < until;) {
    const before = renewing;
    await sandbox.exec("true", [], { check: true });
    if (before && renewing) ranMeanwhile++;
    await sleep(200);
  }
  assert.equal(traffic.sent.filter(isMint).length, 2);
  assert.ok(ranMeanwhile > 0, "no command ran while the token was renewed");
});

e2e(
  "a five-minute command finishes when no limit is set",
  { timeoutMs: 420_000 },
  async (t) => {
    const sandbox = await t.sandbox();
    const result = await sandbox.shell("sleep 300; echo done");
    assert.deepEqual([result.exitCode, result.stdout], [0, "done\n"]);
  },
);

e2e("a command stops at the caller's limit, and exec names it", async (t) => {
  const sandbox = await t.sandbox();
  await assert.rejects(
    sandbox.exec("sleep", ["60"], { timeoutMs: 2000 }),
    (error) => {
      assert.ok(isBeyondError(error, "command_timeout"), String(error));
      assert.equal(error.timeoutMs, 2000);
      return true;
    },
  );
});

e2e("a stream stops at the caller's limit and names it", async (t) => {
  const sandbox = await t.sandbox();
  const seen: string[] = [];
  await assert.rejects(async () => {
    const frames = sandbox.stream("sh", ["-c", "echo on; sleep 60"], {
      timeoutMs: 2000,
    });
    for await (const frame of frames) seen.push(frame.type);
  }, (error) => isBeyondError(error, "command_timeout"));
  assert.deepEqual(seen, ["stdout", "timed_out"]);
});

e2e("a program left running is reported as killed", async (t) => {
  const sandbox = await t.sandbox();
  // Long enough for the shell to have started the program.
  const result = await sandbox.shell(
    "sleep 120 >/dev/null 2>&1 & sleep 0.2; echo ok",
  );
  assert.equal(result.stdout, "ok\n");
  assert.deepEqual(result.killed.map((p) => p.argv0), ["sleep"]);
  assert.match(result.hint ?? "", /jobs\.start/);
  const [left] = result.killed;
  assert.ok(left);
  assert.equal(
    (await sandbox.exec("kill", ["-0", `${left.pid}`])).exitCode,
    1,
  );
  const clean = await sandbox.exec("true");
  assert.deepEqual([clean.killed, clean.hint], [[], undefined]);
});

e2e("output over 16 MiB says the command ran, once", async (t) => {
  const sandbox = await t.sandbox();
  await assert.rejects(
    sandbox.shell("echo run >> /tmp/runs; head -c 17000000 /dev/zero"),
    (error) =>
      isBeyondError(error, "output_too_large")
      && error.message.startsWith("The command ran")
      && /job/.test(error.hint),
  );
  const runs = await sandbox.exec("cat", ["/tmp/runs"]);
  assert.deepEqual(lines(runs.stdout), ["run"]);
});

e2e(
  "a command whose reply is cut is outcome_unknown and ran once",
  async (t) => {
    const traffic = recording((sent, response) =>
      sent.body.includes("marker") ? lost(response) : response
    );
    const sandbox = await t.client({ fetch: traffic.fetch }).sandboxes.create(
      t.owned,
    );
    await sandbox.exec("true", [], { check: true });
    await assert.rejects(
      sandbox.shell("echo marker >> /tmp/runs"),
      (error) => isBeyondError(error, "outcome_unknown"),
    );
    const runs = await sandbox.exec("cat", ["/tmp/runs"]);
    assert.deepEqual(lines(runs.stdout), ["marker"]);
  },
);

e2e(
  "a paused sandbox refuses a command and stays paused; a resumed and a restarted one run it",
  async (t) => {
    const sandbox = await t.sandbox();
    await sandbox.exec("true", [], { check: true });
    await sandbox.pause();
    for (let i = 0; i < 2; i++) {
      await assert.rejects(
        sandbox.exec("true"),
        (error) => isBeyondError(error, "paused"),
      );
    }
    assert.equal((await sandbox.refresh()).status, "paused");
    await sandbox.resume();
    assert.equal((await sandbox.exec("echo", ["on"])).stdout, "on\n");
    await sandbox.restart();
    assert.equal((await sandbox.exec("echo", ["up"])).stdout, "up\n");
  },
);

/** One character of `url` changed, at the first match of `part`. */
const off = (url: string, part: RegExp) =>
  url.replace(
    part,
    (found) => found.slice(0, -1) + (found.endsWith("a") ? "b" : "a"),
  );

e2e("an address one character off gets no token", async (t) => {
  const sandbox = await t.sandbox();
  await sandbox.exec("true", [], { check: true });
  const api = new URL(process.env["BEYOND_BASE_URL"] ?? "").origin;
  const wrong: readonly (readonly [string, (url: string) => string])[] = [
    ["id", (url) => off(url, /[a-z0-9]+(?=-)/)],
    ["port", (url) => url.replace("-8788.", "-8789.")],
    ["domain", (url) => off(url, /\.[a-z0-9-]+(?=\.)/)],
    ["path", (url) => `${url}a`],
    ["scheme", (url) => url.replace("https:", "http:")],
  ];
  for (const [what, change] of wrong) {
    // In the token's answer alone, and in both places the API says it.
    for (const both of [false, true]) {
      // A port changed in both places is a port the API may really use.
      if (both && (what === "port" || what === "id")) continue;
      let real = "";
      const traffic = recording(async (sent, response) => {
        const detail = sent.method === "GET"
          && sent.url.pathname.endsWith(`/sandboxes/${sandbox.id}`);
        if (!(isMint(sent) || (both && detail))) return response;
        return await changed(response, (answer) => {
          real = text(answer, "exec_url");
          return { exec_url: change(real) };
        });
      });
      const found = await t.client({ fetch: traffic.fetch }).sandboxes.connect(
        sandbox.id,
      );
      await assert.rejects(found.exec("true"), (error) => {
        assert.ok(
          isBeyondError(error, "protocol"),
          `${what}: ${String(error)}`,
        );
        assert.ok(!inspect(error, { depth: 10 }).includes("Bearer"));
        return true;
      }, `${what} ${String(both)}`);
      assert.notEqual(change(real), real, what);
      const elsewhere = traffic.sent.filter((s) => s.url.origin !== api);
      assert.deepEqual(elsewhere, [], `${what} ${both}`);
    }
  }
});

e2e(
  "an address on a published port gets no token",
  async (t) => {
    const sandbox = await t.sandbox();
    const traffic = recording(async (_, response) => {
      if (!response.headers.get("content-type")?.includes("json")) {
        return response;
      }
      return await changed(response, (answer) => {
        const url = text(answer, "exec_url");
        return url === ""
          ? {}
          : { exec_url: url.replace("-8788.", "-8080.") };
      });
    });
    const found = await t.client({ fetch: traffic.fetch }).sandboxes.connect(
      sandbox.id,
    );
    await assert.rejects(
      found.exec("true"),
      (error) => isBeyondError(error, "protocol"),
    );
  },
);

e2e("input that nobody reads runs into the command's timeout", async (t) => {
  const sandbox = await t.sandbox();
  const stdin = new Uint8Array(1 << 20);
  // Read, the same input is no trouble in the same time.
  const read = await sandbox.exec("wc", ["-c"], { stdin, timeoutMs: 5000 });
  assert.equal(read.stdout.trim(), `${stdin.length}`);
  await assert.rejects(
    sandbox.exec("sleep", ["60"], { stdin, timeoutMs: 5000 }),
    (e) => isBeyondError(e, "command_timeout") && e.timeoutMs === 5000,
  );
});
