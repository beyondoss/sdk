import { isBeyondError, type Job, type Sandbox } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { inspect } from "node:util";
import {
  changed,
  cut,
  e2e,
  eventually,
  field,
  isMint,
  lost,
  ready,
  recording,
  type Sent,
  severable,
  type TestContext,
} from "./kit/index.ts";

/** A sandbox made through a client whose answers `after` can change. */
async function watched(
  t: TestContext,
  after?: (sent: Sent, response: Response) => Response | Promise<Response>,
) {
  const traffic = recording(after);
  const sandbox = await t.client({ fetch: traffic.fetch }).sandboxes.create(
    t.owned,
  );
  return { sandbox, sent: traffic.sent };
}

const isOutput = (sent: Sent) =>
  sent.method === "GET" && /\/v1\/jobs\/[^/]+\/output$/.test(sent.url.pathname);

const posts = (sent: readonly Sent[], path: RegExp) =>
  sent.filter((s) => s.method === "POST" && path.test(s.url.pathname));

async function textOf(job: Job): Promise<string> {
  let text = "";
  for await (const chunk of job.output({ from: 0, encoding: "utf8" })) {
    assert.equal(chunk.dropped, 0);
    text += chunk.data;
  }
  return text;
}

const read = async (sandbox: Sandbox, path: string) =>
  (await sandbox.shell(`cat ${path} 2>/dev/null || true`)).stdout;

const counted = (n: number) =>
  Array.from({ length: n }, (_, i) => `${i + 1}\n`).join("");

/**
 * `curl`, as a person types it in a terminal. What holds a token goes in on
 * stdin, so that no process list shows it.
 */
async function curl(config: readonly string[]): Promise<string> {
  const run = spawn("curl", ["--config", "-"]);
  let out = "";
  run.stdout.setEncoding("utf8").on("data", (chunk) => out += String(chunk));
  run.stdin.end(config.join("\n"));
  await once(run, "close");
  assert.equal(run.exitCode, 0, out);
  return out;
}

e2e(
  "a job started from a terminal is found, with its output and logs",
  async (t) => {
    const sandbox = await t.sandbox();
    const { token, execUrl } = await sandbox.execToken();
    await sandbox.refresh();
    const traffic = sandbox.trafficAccessToken?.reveal();
    const start = async (scope: string, id: string) => {
      const body = JSON.stringify({
        id,
        name: id,
        command: "sh",
        args: ["-c", `echo typed-${id}`],
      });
      const answer = await eventually(async () => {
        const printed = await curl([
          "silent",
          `url = "${new URL(`v1/jobs?scope=${scope}`, execUrl).href}"`,
          `header = "Authorization: Bearer ${token.reveal()}"`,
          ...(traffic === undefined
            ? []
            : [`header = "beyond-traffic-access-token: ${traffic}"`]),
          `header = "Content-Type: application/json"`,
          `data = ${JSON.stringify(body)}`,
          `write-out = "\\n%{http_code}"`,
        ]);
        // Just after `active` the address can answer 503, which started nothing.
        assert.ok(!printed.endsWith("\n503"), printed);
        return printed;
      });
      assert.ok(answer.endsWith("\n201"), answer);
    };
    await start("default", "typed");
    await start("elsewhere", "typed-there");
    assert.deepEqual((await sandbox.jobs.list()).map((j) => j.id), ["typed"]);
    const there = sandbox.jobs.scope("elsewhere");
    assert.deepEqual((await there.list()).map((j) => j.id), ["typed-there"]);
    const job = await sandbox.jobs.get("typed");
    const { stdout } = await job.collect({ encoding: "utf8" });
    assert.equal(stdout, "typed-typed\n");
    await eventually(async () => {
      const lines: string[] = [];
      for await (const entry of sandbox.logs()) {
        if (entry.type === "line") lines.push(entry.line);
      }
      assert.deepEqual(lines.toSorted(), ["typed-typed", "typed-typed-there"]);
    });
  },
);

e2e("jobs started by another client are found, scope by scope", async (t) => {
  const sandbox = await t.sandbox();
  const theirs = await t.client().sandboxes.connect(sandbox.id);
  await theirs.jobs.start("sleep", ["30"], { id: "theirs" });
  await theirs.jobs.scope("elsewhere").start("sleep", ["30"], { id: "other" });
  assert.deepEqual((await sandbox.jobs.list()).map((j) => j.id), ["theirs"]);
  const elsewhere = sandbox.jobs.scope("elsewhere");
  assert.deepEqual((await elsewhere.list()).map((j) => j.id), ["other"]);
  assert.equal((await sandbox.jobs.get("theirs")).id, "theirs");
  await assert.rejects(
    sandbox.jobs.get("other"),
    // Told where else to look.
    (e) =>
      isBeyondError(e, "job_not_found") && e.jobId === "other"
      && e.hint.includes("jobs.scope(name)"),
  );
  await assert.rejects(
    sandbox.jobs.start("sleep", ["1"], { id: "theirs" }),
    (e) => isBeyondError(e, "job_exists"),
  );
});

e2e(
  "a held job ends with its connection, and keeping it stops that",
  async (t) => {
    const held: (() => void)[] = [];
    const { sandbox } = await watched(t, (sent, response) => {
      if (sent.method !== "POST" || !sent.url.pathname.endsWith("/v1/jobs")) {
        return response;
      }
      const one = severable(response);
      held.push(one.sever);
      return one.response;
    });
    const dropped = await sandbox.jobs.start("sleep", ["60"], { hold: true });
    const kept = await sandbox.jobs.start("sleep", ["60"], { hold: true });
    await kept.keep();
    for (const sever of held) sever();
    await eventually(async () => {
      assert.equal((await dropped.info()).state, "ended");
    });
    assert.equal((await kept.info()).state, "running");
  },
);

e2e("output before the last 8 MiB is dropped and shown as a gap", async (t) => {
  const sandbox = await t.sandbox();
  const size = 10 * 1024 * 1024;
  const job = await sandbox.jobs.start("head", ["-c", `${size}`, "/dev/zero"]);
  await job.wait();
  const info = await job.info();
  assert.equal(info.outputEnd, size);
  // At least the last 8 MiB is kept, and not everything.
  assert.ok(info.outputStart > 0);
  assert.ok(info.outputStart <= size - 8 * 1024 * 1024);
  let got = 0;
  let dropped = 0;
  let first: number | undefined;
  for await (const chunk of job.output({ from: 0 })) {
    first ??= chunk.offset;
    got += chunk.data.length;
    dropped += chunk.dropped;
  }
  assert.equal(dropped, info.outputStart);
  assert.equal(first, info.outputStart);
  assert.equal(got + dropped, size);
  await assert.rejects(async () => {
    for await (const _ of job.output({ from: 0, gaps: "error" })) continue;
  }, (e) => isBeyondError(e, "output_lost") && e.bytes === info.outputStart);
});

e2e(
  "output cut mid-stream is neither lost nor repeated",
  async (t) => {
    let cuts = 0;
    const { sandbox, sent } = await watched(t, (s, response) => {
      if (!isOutput(s) || cuts >= 3) return response;
      cuts++;
      return cut(response, 2000);
    });
    const job = await sandbox.jobs.start("sh", [
      "-c",
      "for i in $(seq 1 2000); do echo $i; [ $((i % 100)) = 0 ] && sleep 0.1; done",
    ]);
    assert.equal(await textOf(job), counted(2000));
    assert.ok(sent.filter(isOutput).length > 3);
  },
);

e2e("a job ID used again never gives a follower the other job", async (t) => {
  const sandbox = await t.sandbox();
  const moved = new AbortController();
  const replaced = once(moved.signal, "abort");
  let asked = 0;
  // The follower's stream breaks, and its real next request waits for the ID to move.
  const traffic = recording(async (sent, response) => {
    if (!isOutput(sent) || ++asked > 1) return response;
    return cut(response, 100);
  });
  const follower = await t.client({
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.pathname.endsWith("/output") && asked > 0) await replaced;
      return await traffic.fetch(input, init);
    },
  }).sandboxes.connect(sandbox.id);
  await sandbox.jobs.start("sh", ["-c", "echo first; sleep 30"], { id: "one" });
  const first = await follower.jobs.get("one");
  let seen = "";
  const following = assert.rejects(async () => {
    for await (const chunk of first.output({ encoding: "utf8" })) {
      seen += chunk.data;
    }
  }, (e) => isBeyondError(e, "job_not_found"));
  await eventually(async () => assert.equal(asked, 1));
  await sandbox.jobs.get("one").then((job) => job.kill({ remove: true }));
  await sandbox.jobs.start("echo", ["second"], { id: "one" });
  moved.abort();
  await following;
  assert.ok(!seen.includes("second"), seen);
});

e2e("characters cut between two chunks arrive whole", async (t) => {
  const sandbox = await t.sandbox();
  // One 4-byte character, a byte at a time.
  const job = await sandbox.jobs.start("sh", [
    "-c",
    "for b in '\\360' '\\237' '\\230' '\\200'; do printf \"$b\"; sleep 0.3; done",
  ]);
  const chunks: string[] = [];
  for await (const chunk of job.output({ encoding: "utf8" })) {
    if (chunk.data !== "") chunks.push(chunk.data);
  }
  assert.deepEqual(chunks, ["\u{1f600}"]);
});

e2e(
  "more than 128 KiB of input sent across a cut is read once",
  async (t) => {
    let writes = 0;
    const { sandbox, sent } = await watched(
      t,
      (s, response) =>
        s.url.pathname.endsWith("/stdin") && ++writes === 2
          ? lost(response)
          : response,
    );
    const input = randomBytes(400_000);
    const job = await sandbox.jobs.start("sha256sum", [], { stdin: true });
    await job.stdin.write(input);
    await job.stdin.end();
    const { stdout } = await job.collect();
    const hash = createHash("sha256").update(input).digest("hex");
    assert.equal(Buffer.from(stdout).toString(), `${hash}  -\n`);
    assert.ok(posts(sent, /\/stdin$/).length > 3);
  },
);

e2e("a writer whose input was taken over is told so", async (t) => {
  let taking = false;
  const beyond = t.client({
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (taking && url.pathname.endsWith("/stdin")) {
        taking = false;
        const scope = url.searchParams.get("scope");
        const take = new URL(url.pathname, url);
        if (scope !== null) take.searchParams.set("scope", scope);
        take.searchParams.set("take", "true");
        const headers = init?.headers
          ?? (input instanceof Request ? input.headers : {});
        const taken = await fetch(take, { method: "POST", headers });
        assert.equal(taken.status, 200, await taken.text());
      }
      return await fetch(input, init);
    },
  });
  const sandbox = await beyond.sandboxes.create(t.owned);
  const job = await sandbox.jobs.start("cat", [], { stdin: true });
  await job.stdin.write("mine\n");
  taking = true;
  await assert.rejects(job.stdin.write("late\n"), (error) => {
    assert.ok(isBeyondError(error, "stdin_taken"), String(error));
    assert.match(error.hint ?? "", /took it over|take the input back/);
    assert.equal(error.retryable, false);
    return true;
  });
});

e2e(
  "a command that leaves a child writing has exited and then ended",
  async (t) => {
    const sandbox = await t.sandbox();
    const job = await sandbox.jobs.start("sh", [
      "-c",
      "(sleep 4; echo late) & exit 7",
    ]);
    await eventually(async () => {
      assert.equal((await job.info()).state, "exited");
    }, { every: 200 });
    const end = await job.wait();
    assert.deepEqual([end.type, end.exitCode], ["exited", 7]);
    assert.equal(await textOf(job), "late\n");
    assert.equal((await job.info()).state, "ended");
  },
);

e2e(
  "the callback arrives when a job ends, and its token is in no error or listing",
  async (t) => {
    const sandbox = await t.sandbox();
    const receiver = [
      "import http.server",
      "class H(http.server.BaseHTTPRequestHandler):",
      "  def do_POST(s):",
      "    body = s.rfile.read(int(s.headers.get('content-length', 0)))",
      "    open('/tmp/called', 'ab').write(s.headers.get('authorization', '').encode() + b' ' + body + b'\\n')",
      "    s.send_response(204); s.end_headers()",
      "http.server.HTTPServer(('127.0.0.1', 9000), H).serve_forever()",
    ].join("\n");
    await sandbox.jobs.start("python3", ["-c", receiver]);
    const job = await sandbox.jobs.start("sleep", ["4"]);
    const token = `tok-${randomBytes(12).toString("hex")}`;
    await sleep(500);
    await job.keep({ notify: { url: "http://127.0.0.1:9000/", token } });
    await job.wait();
    await eventually(async () => {
      assert.ok((await read(sandbox, "/tmp/called")).includes(token));
    });
    assert.ok(
      !inspect(await sandbox.jobs.list(), { depth: 9 }).includes(token),
    );
    // Nor in what any job printed, the receiver's request log included.
    let logged = 0;
    for await (const entry of sandbox.logs()) {
      logged++;
      assert.ok(!JSON.stringify(entry).includes(token), "token in the logs");
    }
    assert.ok(logged > 0);
    await assert.rejects(
      job.keep({ notify: { url: "http://example.com/", token } }),
      (error) => {
        assert.ok(isBeyondError(error), String(error));
        assert.ok(!inspect(error, { depth: 10 }).includes(token));
        return true;
      },
    );
  },
);

e2e(
  "a terminal takes typing and a new size, and is the same one after reconnecting",
  async (t) => {
    const sandbox = await t.sandbox();
    const term = await sandbox.jobs.start("sh", [], {
      pty: { cols: 80, rows: 24 },
    });
    await term.stdin.write("stty size\n");
    await term.waitForOutput("24 80", { timeoutMs: 20_000 });
    await term.resize(120, 40);
    await term.stdin.write("stty size; X=kept\n");
    await term.waitForOutput("40 120", { timeoutMs: 20_000 });
    for await (const chunk of term.output({ encoding: "utf8" })) {
      assert.equal(chunk.stream, "pty");
      if (chunk.data.includes("40 120")) break;
    }
    const again = await sandbox.jobs.resume(term.cursor);
    // A handle you come back to can be resized: `terminal` says so.
    assert.ok(again.terminal);
    await again.resize(100, 30);
    await again.stdin.write("stty size\n");
    await again.waitForOutput("30 100", { timeoutMs: 20_000 });
    const got = await sandbox.jobs.get(term.id);
    assert.ok(got.terminal);
    await got.resize(90, 20);
    await again.stdin.write("stty size\n");
    await again.waitForOutput("20 90", { timeoutMs: 20_000 });
    await again.stdin.write("echo still-$X\n");
    await again.waitForOutput("still-kept", { timeoutMs: 20_000 });
    await again.stdin.write("\x04");
    assert.equal((await again.wait({ timeoutMs: 20_000 })).exitCode, 0);
  },
);

e2e(
  "waitForOutput finds text across chunks on either stream, and says why it could not",
  async (t) => {
    const sandbox = await t.sandbox();
    const job = await sandbox.jobs.start("sh", [
      "-c",
      "printf rea; sleep 1; printf 'dy\\n'; printf 'warn 4' >&2; sleep 1; printf '2 ms\\n' >&2; sleep 30",
    ]);
    await job.waitForOutput("ready", { timeoutMs: 20_000 });
    await job.waitForOutput(/warn (\d+) ms\n/, { timeoutMs: 20_000 });
    await assert.rejects(
      job.waitForOutput("never", { timeoutMs: 1000 }),
      (e) => isBeyondError(e, "wait_timeout") && e.waitedMs >= 1000,
    );
    await assert.rejects(
      job.wait({ timeoutMs: 1000 }),
      (e) => isBeyondError(e, "wait_timeout"),
    );
    const stop = new AbortController();
    const reason = new Error("enough");
    setTimeout(() => stop.abort(reason), 500);
    await assert.rejects(
      job.waitForOutput("never", { signal: stop.signal }),
      (e) => e === reason,
    );
    assert.equal((await job.info()).state, "running");
    const ends = await sandbox.jobs.start("sh", ["-c", "echo no luck; exit 2"]);
    await assert.rejects(ends.waitForOutput("never"), (e) => {
      assert.ok(isBeyondError(e, "ended_before_output"), String(e));
      assert.deepEqual(
        [e.exitCode, e.signal, e.outputTail],
        [2, null, "no luck\n"],
      );
      return true;
    });
  },
);

e2e(
  "a signal whose reply is cut is outcome_unknown and was sent once",
  async (t) => {
    const { sandbox, sent } = await watched(
      t,
      (s, response) =>
        s.url.pathname.endsWith("/signal") ? lost(response) : response,
    );
    const job = await sandbox.jobs.start("sh", [
      "-c",
      "trap 'echo got >> /tmp/got' USR1; touch /tmp/up; while true; do sleep 0.2; done",
    ]);
    await eventually(async () => {
      await sandbox.exec("test", ["-e", "/tmp/up"], { check: true });
    });
    await assert.rejects(
      job.signal("SIGUSR1"),
      (e) => isBeyondError(e, "outcome_unknown"),
    );
    await sleep(1000);
    assert.equal(await read(sandbox, "/tmp/got"), "got\n");
    assert.equal(posts(sent, /\/signal$/).length, 1);
  },
);

e2e(
  "a stop whose reply is cut is outcome_unknown and was sent once",
  async (t) => {
    const { sandbox, sent } = await watched(
      t,
      (s, response) =>
        s.url.pathname.endsWith("/stop") ? lost(response) : response,
    );
    const job = await sandbox.jobs.start("sh", [
      "-c",
      "trap 'echo term >> /tmp/got; exit 0' TERM; touch /tmp/up; while true; do sleep 0.1; done",
    ]);
    await eventually(async () => {
      await sandbox.exec("test", ["-e", "/tmp/up"], { check: true });
    });
    await assert.rejects(
      job.kill({ graceMs: 5000 }),
      (e) => isBeyondError(e, "outcome_unknown"),
    );
    await job.wait({ timeoutMs: 20_000 });
    assert.equal(await read(sandbox, "/tmp/got"), "term\n");
    assert.equal(posts(sent, /\/stop$/).length, 1);
  },
);

e2e("a job start whose reply is cut gives the one job", async (t) => {
  let starts = 0;
  const { sandbox, sent } = await watched(
    t,
    (s, response) =>
      s.method === "POST" && s.url.pathname.endsWith("/v1/jobs")
        && ++starts === 1
        ? lost(response)
        : response,
  );
  // A start refused just after `active` would be another request to count.
  await ready(sandbox);
  const job = await sandbox.jobs.start("sh", ["-c", "echo ran >> /tmp/runs"]);
  await job.wait();
  assert.equal(posts(sent, /\/v1\/jobs$/).length, 2);
  assert.equal(await read(sandbox, "/tmp/runs"), "ran\n");
  assert.deepEqual((await sandbox.jobs.list()).map((j) => j.id), [job.id]);
});

e2e(
  "a follow of a sandbox that is paused says so and stops",
  async (t) => {
    const sandbox = await t.sandbox();
    const job = await sandbox.jobs.start("sh", ["-c", "echo up; sleep 120"]);
    let seen = "";
    const following = assert.rejects(async () => {
      for await (const chunk of job.output({ encoding: "utf8" })) {
        seen += chunk.data;
      }
    }, (e) => isBeyondError(e, "paused"));
    await eventually(async () => assert.equal(seen, "up\n"));
    await sandbox.pause();
    await following;
    assert.equal((await sandbox.refresh()).status, "paused");
  },
);

e2e(
  "a token renewed during a long follow does not interrupt it",
  async (t) => {
    let mints = 0;
    const { sandbox, sent } = await watched(t, async (s, response) => {
      if (!isMint(s) || ++mints > 1) return response;
      return await changed(response, () => ({
        expires_at: new Date(Date.now() + 122_000).toISOString(),
      }));
    });
    const job = await sandbox.jobs.start("sh", [
      "-c",
      "for i in $(seq 1 12); do echo $i; sleep 1; done",
    ]);
    // One client renews by itself, another when it is next asked for something.
    const other = sleep(4000).then(() => sandbox.exec("true"));
    assert.equal(await textOf(job), counted(12));
    await other;
    assert.equal(sent.filter(isMint).length, 2);
    assert.equal(sent.filter(isOutput).length, 1);
  },
);

e2e(
  "collect gives text, keeping a character split between two pieces whole",
  async (t) => {
    const sandbox = await t.sandbox();
    // é is two bytes: one now, the other a second later, stderr in between.
    const job = await sandbox.jobs.start("sh", [
      "-c",
      "printf 'a\\303'; sleep 1; printf err >&2; sleep 1; printf '\\251b'",
    ]);
    assert.ok(!job.terminal);
    const text = await job.collect({ encoding: "utf8" });
    assert.deepEqual(
      [text.stdout, text.stderr, text.output, text.end.exitCode],
      ["aéb", "err", "aerréb", 0],
    );
    const bytes = await (await sandbox.jobs.get(job.id)).collect({
      remove: true,
    });
    assert.equal(new TextDecoder().decode(bytes.stdout), "aéb");
  },
);

e2e("collect stops at its limit and leaves the job as it is", async (t) => {
  const sandbox = await t.sandbox();
  const job = await sandbox.jobs.start("sh", ["-c", "yes | head -c 5000"]);
  for (const encoding of ["utf8", undefined] as const) {
    const again = await sandbox.jobs.get(job.id);
    await assert.rejects(
      encoding === undefined
        ? again.collect({ maxBytes: 4999, remove: true })
        : again.collect({ maxBytes: 4999, remove: true, encoding }),
      (error) =>
        isBeyondError(error, "output_too_large") && error.jobId === job.id,
    );
  }
  const { stdout } = await job.collect({ maxBytes: 5000, from: 0 });
  assert.equal(stdout.length, 5000);
});

e2e(
  "a handle never signals or writes to another job under its ID",
  async (t) => {
    const sandbox = await t.sandbox();
    const start = () =>
      sandbox.jobs.start("cat", [], { id: "reused", stdin: true });
    const old = await start();
    await old.kill({ remove: true });
    const now = await start();
    assert.ok(old.stdin && now.stdin);
    await assert.rejects(old.signal("SIGKILL"), isBeyondError);
    await assert.rejects(old.stdin.write("not yours"), isBeyondError);
    await now.stdin.write("mine");
    await now.stdin.end();
    const { end, stdout } = await now.collect({ encoding: "utf8" });
    assert.deepEqual([end.exitCode, stdout], [0, "mine"]);
  },
);

/** What `check` throws for a job that exits 3 after printing "broke". */
const exited3 = (jobId: string) => (error: unknown) => {
  assert.ok(isBeyondError(error, "command_failed"), String(error));
  assert.deepEqual(
    [error.jobId, error.exitCode, error.signal],
    [jobId, 3, null],
  );
  assert.match(error.outputTail ?? "", /broke/);
  return true;
};

e2e("a failed job throws when checked, and only then", async (t) => {
  const sandbox = await t.sandbox();
  const failing = await sandbox.jobs.start("sh", [
    "-c",
    "echo out; echo broke >&2; exit 3",
  ]);
  assert.equal((await failing.wait()).exitCode, 3);
  await assert.rejects(failing.wait({ check: true }), exited3(failing.id));
  await assert.rejects(failing.collect({ check: true }), exited3(failing.id));
  await assert.rejects(
    (await sandbox.jobs.get(failing.id)).collect({
      check: true,
      encoding: "utf8",
    }),
    exited3(failing.id),
  );
  // The tail is read before the job is removed.
  await assert.rejects(
    failing.wait({ check: true, remove: true }),
    exited3(failing.id),
  );
  await assert.rejects(
    sandbox.jobs.get(failing.id),
    (e) => isBeyondError(e, "job_not_found"),
  );

  const killed = await sandbox.jobs.start("sh", ["-c", "echo up; sleep 60"]);
  await killed.waitForOutput("up", { timeoutMs: 20_000 });
  await killed.signal("SIGKILL");
  await assert.rejects(killed.wait({ check: true }), (error) => {
    assert.ok(isBeyondError(error, "command_failed"), String(error));
    assert.ok(error.signal !== null || error.exitCode !== 0);
    assert.match(error.outputTail ?? "", /up/);
    return true;
  });

  const fine = await sandbox.jobs.start("true");
  assert.equal((await fine.wait({ check: true })).exitCode, 0);
});

e2e("aborting a start leaves nothing running", async (t) => {
  const stop = new AbortController();
  // Aborted once the sandbox has started the job, before the SDK hears of it.
  const { sandbox } = await watched(t, (sent, response) => {
    if (sent.method === "POST" && sent.url.pathname.endsWith("/v1/jobs")) {
      stop.abort();
    }
    return response;
  });
  await assert.rejects(
    sandbox.jobs.start("sleep", ["60"], { signal: stop.signal }),
    { name: "AbortError" },
  );
  // Already true when the call returns: no waiting.
  const jobs = await sandbox.jobs.list();
  assert.deepEqual(jobs.map((job) => job.state), ["ended"]);
});

e2e("aborting a start under your own key never stops the job", async (t) => {
  let stop: AbortController | undefined;
  const { sandbox } = await watched(t, (sent, response) => {
    if (sent.method === "POST" && sent.url.pathname.endsWith("/v1/jobs")) {
      stop?.abort();
    }
    return response;
  });
  const idempotencyKey = crypto.randomUUID();
  const first = await sandbox.jobs.start("sleep", ["60"], { idempotencyKey });
  stop = new AbortController();
  await assert.rejects(
    sandbox.jobs.start("sleep", ["60"], {
      idempotencyKey,
      signal: stop.signal,
    }),
    { name: "AbortError" },
  );
  assert.equal((await first.info()).state, "running");
});

e2e("an abort whose stop is not confirmed names the job", async (t) => {
  const stop = new AbortController();
  const { sandbox, sent } = await watched(t, (asked, response) => {
    if (asked.method !== "POST") return response;
    if (asked.url.pathname.endsWith("/v1/jobs")) stop.abort();
    return asked.url.pathname.endsWith("/stop") ? lost(response) : response;
  });
  await assert.rejects(
    sandbox.jobs.start("sleep", ["60"], { signal: stop.signal }),
    (error) => {
      assert.ok(isBeyondError(error, "outcome_unknown"), String(error));
      const { jobId } = error;
      assert.ok(jobId);
      assert.equal(posts(sent, /\/v1\/jobs$/).length, 1);
      assert.equal(
        posts(sent, new RegExp(`/v1/jobs/${jobId}/stop$`)).length,
        1,
      );
      return true;
    },
  );
});

e2e("a job says its process and mark, and prints as its name", async (t) => {
  const sandbox = await t.sandbox();
  const job = await sandbox.jobs.start("sh", ["-c", "echo $$; sleep 60"], {
    id: "shown",
  });
  await job.waitForOutput("\n", { timeoutMs: 20_000 });
  assert.equal(await textOfFirstLine(job), `${job.pid}`);
  assert.equal(
    JSON.stringify(job),
    JSON.stringify({ id: "shown", scope: "default" }),
  );
});

e2e(
  "the same ID started again is another job, with another mark",
  async (t) => {
    const sandbox = await t.sandbox();
    const job = await sandbox.jobs.start("sleep", ["60"], { id: "shown" });
    const { mark } = job;
    assert.ok(mark);
    await job.kill({ remove: true });
    const again = await sandbox.jobs.start("true", [], { id: "shown" });
    assert.notEqual(again.mark, mark);
  },
);

e2e("what a person was shown is remembered with the job", async (t) => {
  const sandbox = await t.sandbox();
  const job = await sandbox.jobs.start("sh", ["-c", "echo shown; sleep 60"]);
  await job.waitForOutput("shown", { timeoutMs: 20_000 });
  await job.keep({ seen: 0 });
  await job.markSeen(6);
  assert.equal((await (await sandbox.jobs.get(job.id)).info()).seen, 6);
});

e2e("ended jobs can be removed, or all of them wiped", async (t) => {
  const sandbox = await t.sandbox();
  const { jobs } = sandbox;
  await (await jobs.start("true", [], { id: "done" })).wait();
  await jobs.start("sleep", ["60"], { id: "running" });
  const ids = async () => (await jobs.list()).map((j) => j.id);
  await jobs.removeEnded();
  assert.deepEqual(await ids(), ["running"]);
  const pid = (await sandbox.shell("pgrep -x sleep")).stdout.trim();
  assert.ok(pid);
  assert.deepEqual(await jobs.wipe({ graceMs: 1000 }), []);
  assert.deepEqual(await ids(), []);
  assert.equal((await sandbox.exec("kill", ["-0", pid])).exitCode, 1);
});

e2e("input can be placed by position, and stops at its end", async (t) => {
  const sandbox = await t.sandbox();
  const job = await sandbox.jobs.start("cat", [], { stdin: true });
  await job.stdin.write("one ");
  assert.equal(await job.stdin.position(), 4);
  // Writing again what was applied changes nothing.
  await job.stdin.writeAt(0, "one two");
  await assert.rejects(
    job.stdin.writeAt(100, "far"),
    (e) => isBeyondError(e, "gap") && e.written === 7,
  );
  await job.stdin.end();
  await assert.rejects(
    job.stdin.write("late"),
    (e) => isBeyondError(e, "stdin_closed") && e.written === 7,
  );
  const { stdout } = await job.collect({ encoding: "utf8" });
  assert.equal(stdout, "one two");
});

e2e("collect can start partway and remove the job", async (t) => {
  const sandbox = await t.sandbox();
  const job = await sandbox.jobs.start("sh", ["-c", "printf abcdef"]);
  await job.wait();
  const got = await job.collect({ encoding: "utf8", from: 2, remove: true });
  assert.equal(got.stdout, "cdef");
  await assert.rejects(
    sandbox.jobs.get(job.id),
    (e) => isBeyondError(e, "job_not_found"),
  );
});

e2e(
  "output can be read in a bounded piece, and waited for without it",
  async (t) => {
    const traffic = recording();
    const sandbox = await t.client({ fetch: traffic.fetch }).sandboxes.create(
      t.owned,
    );
    const job = await sandbox.jobs.start("sh", ["-c", "printf abcdefgh"]);
    // `wait` asks for the end and no output.
    await job.wait();
    const waited = traffic.sent.findLast(isOutput)?.url.searchParams;
    assert.deepEqual(
      [waited?.get("follow"), waited?.get("output")],
      ["true", "false"],
    );
    // The engine under the SDK reads one piece, of at most `max` bytes.
    const piece = await sandbox.engine.transport.jobs.read(
      sandbox.jobs.name,
      job.id,
      2,
      3,
    );
    assert.equal(Buffer.from(piece.data).toString(), "cde");
    assert.equal(piece.end, 8);
  },
);

e2e(
  "a failed job whose output cannot be read still throws how it ended",
  async (t) => {
    let broken = false;
    const { sandbox } = await watched(
      t,
      (sent, response) =>
        broken && isOutput(sent)
          ? new Response("broken", { status: 500 })
          : response,
    );
    const job = await sandbox.jobs.start("sh", ["-c", "echo why; exit 3"]);
    await job.wait();
    broken = true;
    await assert.rejects(job.wait({ check: true }), (error) => {
      assert.ok(isBeyondError(error, "command_failed"), String(error));
      assert.equal(error.exitCode, 3);
      assert.equal(error.outputTail, undefined);
      return true;
    });
  },
);

const isStart = (input: string | URL | Request, init?: RequestInit) =>
  init?.method === "POST"
  && new URL(input instanceof Request ? input.url : input).pathname
    === "/v1/jobs";

e2e("a start with a signal nobody aborts is an ordinary start", async (t) => {
  const sandbox = await t.sandbox();
  const { signal } = new AbortController();
  const job = await sandbox.jobs.start("true", [], { id: "once", signal });
  assert.equal(job.id, "once");
  await assert.rejects(
    sandbox.jobs.start("true", [], { id: "once", signal }),
    (e) => isBeyondError(e, "job_exists"),
  );
});

e2e(
  "a start aborted before it left, or refused, throws your reason",
  async (t) => {
    const reason = new Error("enough");
    let stop = new AbortController();
    let at: "mint" | "answer" | undefined;
    let starts = 0;
    const sandbox = await t.client({
      fetch: async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input);
        if (at === "mint" && url.pathname.endsWith("/exec-token")) {
          stop.abort(reason);
        }
        const response = await fetch(input, init);
        if (isStart(input, init)) {
          starts++;
          if (at === "answer") stop.abort(reason);
        }
        return response;
      },
    }).sandboxes.create(t.owned);
    // A start refused just after `active` would be another request to count.
    await ready(sandbox);
    await sandbox.jobs.start("sleep", ["60"], { id: "taken" });
    // No token, so the start waits for one and is aborted before it leaves.
    await sandbox.revokeExecTokens();
    at = "mint";
    await assert.rejects(
      sandbox.jobs.start("sleep", ["60"], { signal: stop.signal }),
      (e) => e === reason,
    );
    assert.equal(starts, 1);
    // Refused, so there is nothing to stop.
    stop = new AbortController();
    at = "answer";
    await assert.rejects(
      sandbox.jobs.start("sleep", ["60"], {
        id: "taken",
        signal: stop.signal,
      }),
      (e) => e === reason,
    );
    assert.equal(starts, 2);
    assert.deepEqual(
      (await sandbox.jobs.list()).map((j) => [j.id, j.state]),
      [["taken", "running"]],
    );
  },
);

for (
  const [what, answer] of [
    ["is lost", async (response: Response) => await lost(response)],
    [
      "never comes",
      async (_: Response, signal: AbortSignal | null | undefined) =>
        await sleep(60_000, undefined, { signal: signal ?? undefined })
          .then(() => new Response()),
    ],
  ] as const
) {
  e2e(
    `an aborted start whose answer ${what} is outcome_unknown`,
    async (t) => {
      const stop = new AbortController();
      const sandbox = await t.client({
        fetch: async (input, init) => {
          const response = await fetch(input, init);
          if (!isStart(input, init)) return response;
          stop.abort();
          return await answer(response, init?.signal);
        },
      }).sandboxes.create(t.owned);
      await assert.rejects(
        sandbox.jobs.start("sleep", ["60"], { signal: stop.signal }),
        (e) => isBeyondError(e, "outcome_unknown") && e.jobId !== undefined,
      );
    },
  );
}

async function textOfFirstLine(job: Job): Promise<string> {
  for await (const chunk of job.output({ from: 0, encoding: "utf8" })) {
    return chunk.data.split("\n")[0] ?? "";
  }
  return "";
}

e2e("a job takes its variables, name, label and output budget", async (t) => {
  const sandbox = await t.sandbox();
  const size = 10 * 1024 * 1024;
  const job = await sandbox.jobs.start(
    "sh",
    ["-c", `head -c ${size} /dev/zero; printf %s "$WHO" > /tmp/who`],
    {
      env: { WHO: "me" },
      name: "builder",
      label: "the build",
      retainBytes: 2 * size,
    },
  );
  await job.wait();
  const info = await job.info();
  assert.deepEqual([info.name, info.label], ["builder", "the build"]);
  // More than the 8 MiB a job keeps by itself, and none of it dropped.
  assert.deepEqual([info.outputStart, info.outputEnd], [0, size]);
  assert.equal(await read(sandbox, "/tmp/who"), "me");
});

/** A job that takes a second to tidy up when asked to stop. */
const tidy = (path: string) => [
  "-c",
  `trap 'sleep 1; echo clean > ${path}; exit 0' TERM; touch ${path}.up; while :; do sleep 0.1; done`,
];

async function up(sandbox: Sandbox, path: string): Promise<void> {
  await eventually(async () => {
    await sandbox.exec("test", ["-e", `${path}.up`], { check: true });
  });
}

for (const remove of [false, true]) {
  const how = remove ? "removing" : "stopping";
  e2e(
    `${how} a job gives it the grace asked for, in its scope only`,
    async (t) => {
      const sandbox = await t.sandbox();
      const mine = sandbox.jobs.scope("mine");
      const start = async (path: string) => {
        const job = await mine.start("sh", tidy(path), { id: path.slice(5) });
        await up(sandbox, path);
        return job;
      };
      // The same ID in another scope, which nothing here may touch.
      await sandbox.jobs.start("sleep", ["60"], { id: "slow" });
      const slow = await start("/tmp/slow");
      const fast = await start("/tmp/fast");
      await slow.kill({ graceMs: 10_000, remove });
      await fast.kill({ graceMs: 0, remove });
      // Longer than the tidying takes: what was killed at once never did it.
      await sleep(1500);
      assert.equal(await read(sandbox, "/tmp/slow"), "clean\n");
      assert.equal(await read(sandbox, "/tmp/fast"), "");
      assert.equal((await mine.list()).length, remove ? 0 : 2);
      assert.equal(
        (await (await sandbox.jobs.get("slow")).info()).state,
        "running",
      );
    },
  );
}

e2e("wiping a scope gives its jobs the grace, and no other", async (t) => {
  const sandbox = await t.sandbox();
  const mine = sandbox.jobs.scope("mine");
  await sandbox.jobs.start("sleep", ["60"], { id: "kept" });
  await mine.start("sh", tidy("/tmp/a"));
  await up(sandbox, "/tmp/a");
  assert.deepEqual(await mine.wipe({ graceMs: 10_000 }), []);
  assert.equal(await read(sandbox, "/tmp/a"), "clean\n");
  await mine.start("sh", tidy("/tmp/b"));
  await up(sandbox, "/tmp/b");
  assert.deepEqual(await mine.wipe({ graceMs: 0 }), []);
  await sleep(1500);
  assert.equal(await read(sandbox, "/tmp/b"), "");
  assert.deepEqual(await mine.list(), []);
  assert.deepEqual((await sandbox.jobs.list()).map((j) => j.state), [
    "running",
  ]);
});

e2e("every signal reaches the program as itself", async (t) => {
  const sandbox = await t.sandbox();
  const names = ["HUP", "INT", "QUIT", "USR1", "USR2", "TERM"] as const;
  const job = await sandbox.jobs.scope("signals").start("sh", [
    "-c",
    `for s in ${
      names.join(" ")
    }; do trap "echo $s >> /tmp/got" $s; done; touch /tmp/x.up; while :; do sleep 0.1; done`,
  ]);
  await up(sandbox, "/tmp/x");
  let expected = "";
  for (const name of names) {
    await job.signal(`SIG${name}`);
    expected += `${name}\n`;
    await eventually(async () => {
      assert.equal(await read(sandbox, "/tmp/got"), expected);
    });
  }
  await job.signal("SIGKILL");
  assert.equal((await job.wait()).signal, "SIGKILL");
});

e2e(
  "a job's number, kind and input are kept in its own scope",
  async (t) => {
    const sandbox = await t.sandbox();
    const mine = sandbox.jobs.scope("mine");
    const start = () => mine.start("cat", [], { id: "one", stdin: true });
    const job = await start();
    await job.keep({ num: 7, kind: "server" });
    const info = await (await mine.get("one")).info();
    assert.deepEqual([info.num, info.kind], [7, "server"]);
    assert.ok(job.stdin);
    await job.stdin.write("in scope");
    await job.stdin.end();
    const { stdout } = await job.collect({ encoding: "utf8" });
    assert.equal(stdout, "in scope");
    // Another job under the ID: the old handle changes and stops nothing.
    await job.kill({ remove: true });
    const now = await start();
    await assert.rejects(job.keep({ num: 9 }), isBeyondError);
    for (const remove of [false, true]) {
      // It may answer that there is nothing left of its own to stop.
      await job.kill({ graceMs: 0, remove }).catch((e: unknown) => {
        assert.ok(isBeyondError(e), String(e));
      });
    }
    const left = await now.info();
    assert.deepEqual([left.state, left.num], ["running", null]);
  },
);

e2e(
  "retainBytes is how much output is kept: the oldest goes, and is counted",
  async (t) => {
    const sandbox = await t.sandbox();
    const mib = 1024 * 1024;
    const run = async (retainBytes: number) => {
      const job = await sandbox.jobs.start(
        "head",
        ["-c", `${20 * mib}`, "/dev/zero"],
        { retainBytes },
      );
      await job.wait();
      const { outputStart } = await job.info();
      let got = 0;
      let dropped = 0;
      for await (const chunk of job.output({ from: 0 })) {
        got += chunk.data.length;
        dropped += chunk.dropped;
      }
      assert.equal(dropped, outputStart);
      assert.equal(got + dropped, 20 * mib);
      return got;
    };
    const small = await run(8 * mib);
    const large = await run(16 * mib);
    assert.ok(small >= 8 * mib && small < 16 * mib, `${small} kept`);
    assert.ok(large >= 16 * mib && large < 20 * mib, `${large} kept`);
    await assert.rejects(
      sandbox.jobs.start("true", [], { retainBytes: mib }),
      /retain_bytes/,
    );
  },
);

e2e(
  "input nobody reads outlasts the sandbox's 30 s wait, and fails with what got in when the job is stopped",
  async (t) => {
    const answers: unknown[] = [];
    const traffic = recording(async (sent, response) => {
      if (sent.url.pathname.endsWith("/stdin")) {
        answers.push(await response.clone().json());
      }
      return response;
    });
    const sandbox = await t.client({ fetch: traffic.fetch }).sandboxes.create(
      t.owned,
    );
    const job = await sandbox.jobs.start("sleep", ["120"], { stdin: true });
    let settled = false;
    const refused = assert.rejects(
      job.stdin.write(new Uint8Array(1 << 17)),
      (e) => isBeyondError(e, "stdin_closed") && e.written === 65_536,
    ).finally(() => settled = true);
    // A pipe's worth got in. The wait ran out, and the rest was sent again.
    await eventually(
      () => assert.equal(field(answers[0], "written"), 65_536),
      { within: 45_000 },
    );
    assert.equal(settled, false);
    await job.kill();
    await refused;
  },
);

e2e(
  "heartbeatSeconds is sent as Keepalive-Ping-Interval, and sets how often a quiet job's stream beats",
  async (t) => {
    const streams: { asked: string | null; text: string }[] = [];
    const sandbox = await t.client({
      fetch: async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input);
        const response = await fetch(input, init);
        if (!url.pathname.endsWith("/output") || response.body === null) {
          return response;
        }
        const asked = new Headers(init?.headers).get("keepalive-ping-interval");
        const stream = { asked, text: "" };
        streams.push(stream);
        const decoder = new TextDecoder();
        const seen = new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            stream.text += decoder.decode(chunk, { stream: true });
            controller.enqueue(chunk);
          },
        });
        return new Response(response.body.pipeThrough(seen), response);
      },
    }).sandboxes.create(t.owned);
    for (const heartbeatSeconds of [undefined, 1]) {
      const job = await sandbox.jobs.start("sleep", ["8"]);
      for await (const _ of job.output(
        heartbeatSeconds === undefined ? {} : { heartbeatSeconds },
      )) continue;
    }
    const beats = streams.map((s) =>
      s.text.split("\n").filter((line) => line === "{}").length
    );
    assert.deepEqual(streams.map((s) => s.asked), [null, "1"]);
    const [usual = 0, often = 0] = beats;
    assert.ok(usual <= 2 && often >= 5, `${beats.join()} beats`);
  },
);
