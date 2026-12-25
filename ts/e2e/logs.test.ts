import { isBeyondError, type LogEntry, type Sandbox } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { inspect } from "node:util";
import {
  changed,
  cut,
  e2e,
  eventually,
  field,
  recording,
  type Sent,
  type TestContext,
} from "./kit/index.ts";
import { atOnce } from "./kit/refused.ts";

const isLogs = (sent: Sent) =>
  sent.method === "POST" && sent.url.pathname.endsWith("/v1/logs");

async function all(entries: AsyncIterable<LogEntry>): Promise<LogEntry[]> {
  const got: LogEntry[] = [];
  for await (const entry of entries) got.push(entry);
  return got;
}

const lines = (entries: readonly LogEntry[]) =>
  entries.flatMap((e) => e.type === "line" ? [e.line] : []);

async function ran(sandbox: Sandbox, script: string, id?: string) {
  const options = id === undefined ? {} : { id };
  const job = await sandbox.jobs.start("sh", ["-c", script], options);
  await job.wait();
  return job;
}

const APP = [
  `echo '{"level":"info","msg":"started","status":200}'`,
  `echo '{"level":"error","msg":"disk full now","status":500}'`,
  `echo 'plain disk text'`,
  `echo 'request 4711 done'`,
].join("; ");

async function withApp(t: TestContext) {
  const sandbox = await t.sandbox();
  await ran(sandbox, APP, "app");
  return sandbox;
}

e2e(
  "logs hold the output of jobs of every scope, and not one-off commands",
  async (t) => {
    const sandbox = await t.sandbox();
    await sandbox.shell("echo one-off");
    const none = sandbox.logs();
    assert.deepEqual(await all(none), []);
    assert.match(none.hint ?? "", /not of exec.*jobs\.start/);
    await ran(sandbox, "echo mine");
    const some = sandbox.logs();
    await all(some);
    assert.equal(some.hint, undefined);
    const other = await t.client().sandboxes.connect(sandbox.id);
    const theirs = await other.jobs.scope("elsewhere").start("echo", [
      "theirs",
    ]);
    await theirs.wait();
    const seen = lines(await all(sandbox.logs()));
    assert.deepEqual(seen.toSorted(), ["mine", "theirs"]);
    const own = lines(await all(sandbox.logs({ allScopes: false })));
    assert.deepEqual(own, ["mine"]);
  },
);

const found = async (sandbox: Sandbox, query: string) =>
  lines(await all(sandbox.logs({ query }))).join("\n");

e2e("a query on levels finds the lines of that level", async (t) => {
  const sandbox = await withApp(t);
  const got = await found(sandbox, "level:error");
  assert.match(got, /disk full now/);
  assert.doesNotMatch(got, /started|plain|4711/);
  const counts = await sandbox.countLogs({
    start: new Date(Date.now() - 600_000),
    end: new Date(Date.now() + 60_000),
    query: "level:error",
    calculations: [{ op: "count" }],
  });
  assert.equal(counts.complete, true);
  assert.deepEqual(counts.series.map((s) => s.total), [1]);
  assert.ok(counts.timestamps.every((at) => at instanceof Date));
});

e2e("a query on fields finds the lines with that value", async (t) => {
  const sandbox = await withApp(t);
  const got = await found(sandbox, "status:500");
  assert.match(got, /disk full now/);
  assert.doesNotMatch(got, /started|plain|4711/);
  const fields = await sandbox.logFields();
  const status = fields.find((f) => f.name === "status");
  assert.equal(status?.type, "number");
  assert.deepEqual(status.commonValues.toSorted(), ["200", "500"]);
});

e2e("a query on a phrase finds the lines that hold it", async (t) => {
  const sandbox = await withApp(t);
  const got = await found(sandbox, "\"disk full\"");
  assert.match(got, /disk full now/);
  assert.doesNotMatch(got, /plain disk text|started|4711/);
});

e2e("a query with a pattern finds the lines that match", async (t) => {
  const sandbox = await withApp(t);
  assert.equal(
    await found(sandbox, "/request [0-9]+ done/"),
    "request 4711 done",
  );
});

e2e("a bad query says where it is wrong", async (t) => {
  const sandbox = await withApp(t);
  for (const follow of [false, true]) {
    await assert.rejects(
      all(sandbox.logs({ query: "level:error AND (", follow })),
      (e) => {
        assert.ok(isBeyondError(e, "invalid_query"), String(e));
        assert.equal(typeof e.at, "number");
        return true;
      },
    );
  }
  const misspelt = { follow: false, folow: true };
  await atOnce(
    () => sandbox.logs(misspelt),
    (e) => isBeyondError(e, "bad_input") && e.message.includes("folow"),
  );
});

e2e(
  "stored logs without log export are an empty list: the API does not say why",
  async (t) => {
    const sandbox = await withApp(t);
    const page = await sandbox.storedLogs({ sources: ["app"] }).page();
    assert.deepEqual(page.items, []);
    const beyond = t.client();
    const counts = await beyond.logs.count(
      { sandboxId: sandbox.id },
      {
        start: new Date(Date.now() - 600_000),
        end: new Date(),
        calculations: [{ op: "count" }],
      },
    );
    assert.equal(counts.complete, true);
    assert.ok(counts.series.every((s) => s.values.every((v) => v === 0)));
    for await (const row of beyond.logs.search(
      { sandboxId: sandbox.id },
      { order: "oldest" },
    )) {
      assert.equal(typeof row.message, "string");
    }
    await atOnce(
      () => beyond.logs.search({ sandboxId: "" }),
      (e) => isBeyondError(e, "bad_input"),
    );
  },
);

const counted = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `${from + i}`);

e2e(
  "a follow that is cut reads on from the cursor, with nothing lost or repeated",
  async (t) => {
    let cuts = 0;
    const traffic = recording((s, response) => {
      if (!isLogs(s) || cuts >= 2) return response;
      cuts++;
      return cut(response, 1500);
    });
    const sandbox = await t.client({ fetch: traffic.fetch }).sandboxes.create(
      t.owned,
    );
    await sandbox.jobs.start("sh", [
      "-c",
      "for i in $(seq 1 100); do echo $i; [ $((i % 10)) = 0 ] && sleep 0.5; done",
    ]);
    const got: string[] = [];
    for await (const entry of sandbox.logs({ follow: true, since: "10m" })) {
      if (entry.type === "line") got.push(entry.line);
      if (got.at(-1) === "100") break;
    }
    assert.deepEqual(got, counted(1, 100));
    assert.ok(cuts === 2 && traffic.sent.filter(isLogs).length >= 3);
    // The cursor goes back to the sandbox as it came.
    const reads = sandbox.logs({ since: "10m" });
    await all(reads);
    const cursor = reads.cursor;
    assert.ok(cursor !== undefined);
    await ran(sandbox, "echo after");
    // The end of a command is logged a moment after its answer.
    const more = await eventually(async () => {
      const read = sandbox.logs({ cursor });
      const entries = await all(read);
      assert.deepEqual(lines(entries), ["after"]);
      // The first command's end can be logged as late, so not just any end.
      const said = entries.findIndex((entry) => entry.type === "line");
      assert.ok(entries.slice(said).some((entry) => entry.type === "exited"));
      return read;
    });
    const sent = traffic.sent.filter(isLogs).at(-1);
    assert.equal(field(JSON.parse(sent?.body ?? "{}"), "cursor"), cursor);
    // An empty page leaves a cursor to go on from.
    const empty = sandbox.logs({ cursor: more.cursor ?? "" });
    assert.deepEqual(await all(empty), []);
    assert.ok(empty.cursor !== undefined);
    await ran(sandbox, "echo last");
    assert.deepEqual(lines(await all(sandbox.logs({ cursor: empty.cursor }))), [
      "last",
    ]);
  },
);

e2e("output that was dropped is shown in the logs as a gap", async (t) => {
  const sandbox = await t.sandbox();
  await ran(sandbox, "yes 0123456789012345678901234567890 | head -c 10485760");
  const entries = await all(sandbox.logs({ since: "10m", limit: 5 }));
  assert.equal(entries.filter((e) => e.type === "gap").length > 0, true);
});

e2e("aborting a follow throws the reason", async (t) => {
  const sandbox = await t.sandbox();
  const stop = new AbortController();
  const reason = new Error("enough");
  setTimeout(() => stop.abort(reason), 1500);
  await assert.rejects(
    all(sandbox.logs({ follow: true, signal: stop.signal })),
    (e) => e === reason,
  );
});

e2e("a follow of a sandbox that is paused says so and stops", async (t) => {
  const traffic = recording();
  const sandbox = await t.client({ fetch: traffic.fetch }).sandboxes.create(
    t.owned,
  );
  await ran(sandbox, "echo up");
  let seen = "";
  const following = assert.rejects(async () => {
    for await (const entry of sandbox.logs({ follow: true, since: "10m" })) {
      if (entry.type === "line") seen += entry.line;
    }
  }, (e) => {
    assert.ok(isBeyondError(e, "paused"), inspect(e));
    return true;
  });
  await eventually(async () => assert.equal(seen, "up"));
  await sandbox.pause();
  await following;
  const asked = traffic.sent.length;
  await assert.rejects(all(sandbox.logs()), (e) => isBeyondError(e, "paused"));
  assert.ok(traffic.sent.length - asked < 6);
  assert.equal((await sandbox.refresh()).status, "paused");
});

e2e(
  "an entry of a type this version does not know keeps its place",
  async (t) => {
    const sandbox = await withApp(t);
    const known = await all(sandbox.logs());
    // The sandbox's real answer, with one type it could have gained since.
    const traffic = recording(async (sent, response) =>
      isLogs(sent) && response.ok
        ? new Response(
          (await response.text()).replaceAll(
            "\"type\":\"exited\"",
            "\"type\":\"hibernated\"",
          ),
          response,
        )
        : response
    );
    const through = await t.client({ fetch: traffic.fetch }).sandboxes.connect(
      sandbox.id,
    );
    const got = await all(through.logs());
    assert.deepEqual(
      got.map((e) => e.type === "unknown" ? e.kind : e.type),
      known.map((e) => e.type === "exited" ? "hibernated" : e.type),
    );
    const [unread] = got.filter((e) => e.type === "unknown");
    assert.equal(unread?.raw["job"], "app");
  },
);

e2e("logs say where to go on from, and sum a field", async (t) => {
  const sandbox = await withApp(t);
  const logs = sandbox.logs({ tail: 2 });
  // `tail` counts lines, and gives the other entries among them too.
  assert.equal(lines(await all(logs)).length, 2);
  assert.ok(logs.cursor);
  assert.ok(logs.before);
  assert.equal(logs.truncated, false);
  assert.equal(logs.skippedLongLines, 0);
  const counts = await sandbox.countLogs({
    start: new Date(Date.now() - 600_000),
    end: new Date(Date.now() + 60_000),
    granularitySeconds: 60,
    calculations: [{ op: "sum", field: "status" }],
  });
  const [series] = counts.series;
  assert.deepEqual(series?.calculation, { op: "sum", field: "status" });
  assert.equal(series?.total, 700);
  await ran(sandbox, "echo to-stderr >&2", "err");
  const errors = await all(sandbox.logs({ stream: "stderr" }));
  assert.deepEqual(lines(errors), ["to-stderr"]);
  const [last] = errors.flatMap((e) => e.type === "line" ? [e] : []);
  assert.ok(last);
  const earlier = lines(await all(sandbox.logs({ until: last.t })));
  assert.equal(earlier.length, 4);
});

e2e("a field that was two types is mixed", async (t) => {
  const sandbox = await t.sandbox();
  await ran(
    sandbox,
    `echo '{"v":1}'; echo '{"v":"one"}'; echo '{"v":"one"}'`,
  );
  const fields = await sandbox.logFields();
  const v = fields.find((f) => f.name === "v");
  assert.equal(v?.type, "mixed");
  assert.equal(v?.commonValues[0], "one");
  // More is said to be left, with no way to get it.
  const stuck = await t.client({
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const response = await fetch(input, init);
      return url.pathname === "/v1/logs/fields"
        ? await changed(response, () => ({ more: true, cursor: null }))
        : response;
    },
  }).sandboxes.connect(sandbox.id);
  await assert.rejects(
    stuck.logFields(),
    (e) => isBeyondError(e, "protocol"),
  );
});

e2e("logs can be narrowed to a job, a run, a time and a stream", async (t) => {
  const sandbox = await t.sandbox();
  const named = async (name: string, script: string) => {
    const job = await sandbox.jobs.start("sh", ["-c", script], { name });
    await job.wait();
  };
  await named("web", "echo web-1");
  await named("web", "echo web-2; echo web-2-err >&2");
  await named("db", "echo db-1");
  const got = async (options: Parameters<Sandbox["logs"]>[0]) =>
    lines(await all(sandbox.logs(options))).toSorted();
  assert.deepEqual(await got({ job: "db" }), ["db-1"]);
  assert.deepEqual(await got({ job: "web", run: 1 }), ["web-1"]);
  assert.deepEqual(await got({ job: "web", stream: "stdout" }), [
    "web-1",
    "web-2",
  ]);
  assert.deepEqual(await got({ job: "web", run: 2, stream: "both" }), [
    "web-2",
    "web-2-err",
  ]);
  const every = (await all(sandbox.logs()))
    .flatMap((e) => e.type === "line" ? [e] : []);
  const db = every.find((e) => e.line === "db-1");
  assert.ok(db);
  assert.deepEqual(await got({ since: db.t }), ["db-1"]);
  const last = sandbox.logs({ tail: 1 });
  assert.deepEqual(lines(await all(last)), ["db-1"]);
  assert.ok(last.before !== undefined);
  assert.deepEqual(await got({ before: last.before }), [
    "web-1",
    "web-2",
    "web-2-err",
  ]);
  assert.equal((await got({ limit: 2 })).length, 2);
});

e2e("counts take every calculation, a breakdown and a range", async (t) => {
  const sandbox = await withApp(t);
  const range = {
    start: new Date(Date.now() - 600_000),
    end: new Date(Date.now() + 60_000),
    granularitySeconds: 3600,
  };
  const of = "status";
  const percentiles = ["p50", "p75", "p90", "p95", "p99", "p999"] as const;
  // At most 8 in one request.
  const calculated = async (
    ops: readonly (
      | typeof percentiles[number]
      | "count_distinct"
      | "avg"
      | "min"
      | "max"
    )[],
  ) =>
    (await sandbox.countLogs({
      ...range,
      calculations: ops.map((op) => ({ op, field: of })),
    })).series.map((s) =>
      // Only counts and sums have a total: the lines are in one bucket.
      [s.calculation.op, s.values.find((v) => v > 0)] as const
    );
  const total = new Map(
    await calculated(["count_distinct", "avg", "min", "max"]),
  );
  const ops = ["count_distinct", "avg", "min", "max"] as const;
  assert.deepEqual(ops.map((op) => total.get(op)), [2, 350, 200, 500]);
  // Enough values that each percentile has its own: 1 to 100.
  await ran(sandbox, `seq 1 100 | sed 's/.*/{"n":&}/'`);
  const ranks = (await sandbox.countLogs({
    ...range,
    calculations: percentiles.map((op) => ({ op, field: "n" })),
  })).series.map((s) => s.values.find((v) => v > 0) ?? 0);
  // Estimates, within 3 of the rank asked for.
  for (const [i, rank] of [50, 75, 90, 95, 99, 100].entries()) {
    const value = ranks[i] ?? 0;
    assert.ok(Math.abs(value - rank) <= 3, `${percentiles[i]} is ${value}`);
  }
  const by = await sandbox.countLogs({
    ...range,
    breakdowns: ["level"],
    calculations: [{ op: "count" }],
  });
  const levels = by.series.map((s) => [s.group["level"], s.total]);
  assert.ok(levels.some(([l, n]) => l === "error" && n === 1), String(levels));
  assert.ok(levels.some(([l, n]) => l === "info" && n === 1), String(levels));
  const later = await sandbox.countLogs({
    start: new Date(Date.now() + 3_600_000),
    end: new Date(Date.now() + 7_200_000),
    calculations: [{ op: "count" }],
  });
  assert.ok(later.series.every((s) => s.values.every((v) => v === 0)));
});

e2e(
  "fields and counts of more than one search reads go on where it stopped",
  async (t) => {
    const made = await t.sandbox({ memoryMb: 4096 });
    // Every page of a search: the cursor it was sent and what it answered.
    const pages: {
      path: string;
      sent: unknown;
      more: boolean;
      next: unknown;
    }[] = [];
    const traffic = recording(async (sent, response) => {
      const { pathname } = sent.url;
      if (!/\/v1\/logs\/(fields|aggregations)$/.test(pathname)) return response;
      const answer: unknown = await response.clone().json();
      pages.push({
        path: pathname.slice(pathname.lastIndexOf("/") + 1),
        sent: sent.url.searchParams.get("cursor")
          ?? (sent.body === ""
            ? undefined
            : field(JSON.parse(sent.body), "cursor")),
        more: field(answer, "more") === true,
        next: field(answer, "cursor") ?? undefined,
      });
      return response;
    });
    const sandbox = await t.client({ fetch: traffic.fetch }).sandboxes.connect(
      made.id,
    );
    // Far more lines than one search gets through: it runs out of time and says
    // where it stopped. `b` is only in the second half.
    const half = 16_000_000;
    const line = (name: string) => `yes '{"${name}":1}' | head -n ${half}`;
    const written = await sandbox.jobs.start(
      "sh",
      ["-c", `${line("a")}; ${line("b")}`],
      // Each line is 8 bytes, and all are kept.
      { retainBytes: 2 * half * 8 },
    );
    await written.wait();
    // The sandbox is kept busy, so that a fast node takes more than one page too.
    await sandbox.jobs.start("sh", [
      "-c",
      "for i in $(seq 1000); do (while :; do :; done) & done; wait",
    ]);
    const paged = (path: string) => {
      const of = pages.filter((page) => page.path === path);
      assert.ok(of.length > 1, `${path} came in ${of.length} page`);
      for (const [i, page] of of.entries()) {
        assert.equal(page.more, i < of.length - 1);
        assert.equal(page.sent, of[i - 1]?.next);
      }
      return of.length;
    };

    const fields = await sandbox.logFields();
    assert.deepEqual(
      fields
        .toSorted((a, b) => a.name.localeCompare(b.name))
        .map((f) => [f.name, f.type, f.commonValues]),
      [["a", "number", ["1"]], ["b", "number", ["1"]]],
    );
    paged("fields");

    const range = {
      start: new Date(Date.now() - 600_000),
      end: new Date(Date.now() + 60_000),
      query: "a:1 OR b:1",
      calculations: [{ op: "count" }],
    } as const;
    let total = 0;
    let cursor: string | undefined;
    let asked = 0;
    do {
      const counts = await sandbox.countLogs({ ...range, cursor });
      assert.equal(counts.complete, counts.cursor === undefined);
      total += counts.series.reduce((sum, s) => sum + (s.total ?? 0), 0);
      cursor = counts.cursor;
      asked++;
    } while (cursor !== undefined);
    assert.equal(total, 2 * half);
    assert.equal(paged("aggregations"), asked);
  },
);

e2e("a follow with nothing to say goes on, and shows a gap", async (t) => {
  const sandbox = await t.sandbox();
  await ran(sandbox, "echo old");
  const read = sandbox.logs();
  await all(read);
  assert.ok(read.cursor !== undefined);
  const seen: string[] = [];
  const stop = new AbortController();
  const reason = new Error("seen enough");
  const following = assert.rejects(async () => {
    for await (
      const entry of sandbox.logs({
        follow: true,
        cursor: read.cursor ?? "",
        signal: stop.signal,
      })
    ) {
      seen.push(entry.type === "line" ? entry.line : entry.type);
      if (seen.includes("after-quiet")) stop.abort(reason);
    }
  }, (e) => e === reason);
  // Nothing to give for a while.
  await sleep(5000);
  assert.equal(seen.length, 0);
  await ran(sandbox, "echo after-quiet");
  await following;
  assert.ok(!seen.includes("old"));

  // From the same place, after more than a job keeps: what is gone is said.
  await ran(sandbox, "yes 0123456789012345678901234567890 | head -c 10485760");
  let gap = false;
  for await (
    const entry of sandbox.logs({ follow: true, cursor: read.cursor })
  ) {
    if (entry.type !== "gap") continue;
    gap = true;
    break;
  }
  assert.ok(gap);
});

const written = (entries: readonly LogEntry[]) =>
  entries.flatMap((e) => e.type === "line" ? [e] : []);

e2e("context gives the lines around a match, and marks it", async (t) => {
  const sandbox = await withApp(t);
  const read = async (context?: number) =>
    written(
      await all(sandbox.logs({
        query: "\"disk full\"",
        ...(context === undefined ? {} : { context }),
      })),
    )
      .map((e) => [e.line.replace(/^.*"msg":"([^"]+)".*$/, "$1"), e.match]);
  assert.deepEqual(await read(), [["disk full now", undefined]]);
  assert.deepEqual(await read(1), [
    ["started", undefined],
    ["disk full now", true],
    ["plain disk text", undefined],
  ]);
});

e2e("a limit stops the read, and its cursor gives the rest", async (t) => {
  const sandbox = await t.sandbox();
  await ran(sandbox, "seq 1 5");
  const first = sandbox.logs({ since: "10m", limit: 2 });
  assert.deepEqual(lines(await all(first)), ["1", "2"]);
  assert.ok(first.cursor !== undefined);
  const rest = sandbox.logs({ since: "10m", cursor: first.cursor });
  assert.deepEqual(lines(await all(rest)), ["3", "4", "5"]);
});

e2e(
  "a line goes by its job's name or ID, with its scope; fields and counts take every scope",
  async (t) => {
    const sandbox = await t.sandbox();
    await (await sandbox.jobs.start("echo", [`{"mine":1}`], {
      id: "web-1",
      name: "web",
    })).wait();
    const ci = sandbox.jobs.scope("ci");
    await (await ci.start("echo", [`{"theirs":2}`], { id: "unnamed" })).wait();
    await ran(sandbox, "echo other", "third");
    const of = async (options: Parameters<Sandbox["logs"]>[0]) =>
      written(await all(sandbox.logs(options)))
        .map((e) => `${e.scope ?? "-"} ${e.job} ${e.line}`).toSorted();
    assert.deepEqual(await of({}), [
      "ci unnamed {\"theirs\":2}",
      "default third other",
      "default web {\"mine\":1}",
    ]);
    assert.deepEqual(await of({ job: ["web", "unnamed"] }), [
      "ci unnamed {\"theirs\":2}",
      "default web {\"mine\":1}",
    ]);
    assert.deepEqual(await of({ allScopes: false }), [
      "- third other",
      "- web {\"mine\":1}",
    ]);
    const fields = (await sandbox.logFields()).map((f) => f.name);
    assert.deepEqual(fields.toSorted(), ["mine", "theirs"]);
    const range = {
      start: new Date(Date.now() - 600_000),
      end: new Date(Date.now() + 60_000),
      calculations: [{ op: "count" }],
    } as const;
    const counts = await sandbox.countLogs(range);
    assert.deepEqual(counts.series.map((s) => s.total), [3]);
    // The cursor goes to the sandbox, which reads it.
    await assert.rejects(
      sandbox.countLogs({ ...range, cursor: "not-a-cursor" }),
      (e) => isBeyondError(e, "cursor_query_mismatch"),
    );
  },
);
