import { type Beyond, type Build, isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { inspect } from "node:util";
import {
  all,
  changed,
  e2e,
  eventually,
  gate,
  inside,
  loseFirstReply,
  proxy,
  recording,
  severable,
  type TestContext,
} from "./kit/index.ts";

/** A builder counts as a sandbox of its test: declare one per running build. */
const ticks = (n: number) =>
  `i=0; while [ $i -lt ${n} ]; do i=$((i+1)); echo tick-$i; sleep 2; done`;

/** The ticks that were printed by themselves, not the traced commands. */
const ticked = (output: string) =>
  output.split("\n").filter((line) => /^tick-\d+$/.test(line));

const count = (n: number) =>
  Array.from({ length: n }, (_, i) => `tick-${i + 1}`);

async function textOf(output: AsyncIterable<string>): Promise<string> {
  let text = "";
  for await (const chunk of output) text += chunk;
  return text;
}

/** Setup that writes its own name after `wait` seconds. */
const version = (text: string, wait: number) => ({
  setup: `sleep ${wait}; echo ${text} > /root/version`,
});

const failed = (beyond: Beyond, build: Build) =>
  eventually(async () => {
    await build.refresh();
    assert.equal(build.state.status, "failed");
    return await beyond.builds.get(build.id);
  }, { within: 180_000, every: 2000 });

e2e(
  "a build of setup commands starts with what they left",
  { sandboxes: 1 },
  async (t) => {
    const name = t.name("commands");
    const build = await t.beyond.templates.build(name, {
      setup:
        "apt-get update -qq && apt-get install -y -qq jq && echo done > /root/built",
      note: "jq",
    });
    assert.equal(build.state.status, "ready");
    assert.equal(build.source, "setup");
    assert.equal(build.number, 1);
    assert.equal(build.note, "jq");
    assert.ok(build.output.visible);
    assert.match(build.output.setup ?? "", /apt-get install/);
    assert.match(build.output.text, /jq/);

    await using sandbox = await t.sandbox({ template: name });
    const found = await inside(sandbox, "cat /root/built; jq -n 1+1");
    assert.equal(found.stdout, "done\n2\n");

    const listed = await all(
      t.beyond.builds.list(build.templateId, { search: "#1" }),
    );
    assert.deepEqual(listed.map((b) => b.id), [build.id]);
    const [first] = listed;
    assert.ok(first !== undefined);
    assert.equal(first.output.visible, false); // A list carries none.
    await first.refresh();
    assert.ok(first.output.visible);

    assert.ok(build.completedAt);
    assert.ok(build.createdAt < build.completedAt);
    assert.ok(Date.now() - build.createdAt.getTime() < 600_000);
    // Printed: the facts, and neither the setup commands nor the output.
    for (const printed of [inspect(build), JSON.stringify(build)]) {
      assert.ok(printed.includes(build.id) && printed.includes(name), printed);
      assert.ok(!printed.includes("apt-get"), printed);
    }

    // A status newer than this SDK.
    const newer = await t.client({
      fetch: async (input, init) =>
        await changed(await fetch(input, init), () => ({ status: "queued" })),
    }).builds.get(build.id);
    assert.deepEqual(newer.state, { status: "unknown", apiStatus: "queued" });
    await assert.rejects(
      newer.wait(),
      (e) => isBeyondError(e, "protocol") && e.message.includes("queued"),
    );
  },
);

e2e(
  "waiting goes past 25 seconds, stops at your limit and says where it is",
  { sandboxes: 1 },
  async (t) => {
    const began = Date.now();
    /** How long each read that asked the API to wait was held. */
    const held: number[] = [];
    const beyond = t.client({
      fetch: async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input);
        const sent = Date.now();
        const response = await fetch(input, init);
        if (url.searchParams.get("wait") === "ready") {
          held.push(Date.now() - sent);
        }
        return response;
      },
    });
    const build = await beyond.builds.start(t.name("slow"), {
      setup: "sleep 40",
    });
    assert.equal(build.state.status, "building");
    await assert.rejects(
      build.wait({ waitTimeoutMs: 3000 }),
      (e) =>
        isBeyondError(e, "wait_timeout") && e.buildId === build.id
        && e.waitedMs >= 3000 && e.waitedMs < 10_000,
    );
    const ready = await build.wait();
    assert.ok(Date.now() - began > 40_000);
    assert.equal(ready.state.status, "ready");
    assert.equal(ready.snapshotId, ready.state.snapshotId);
    // The API held the request, rather than answering at once to be asked again.
    assert.ok(Math.max(...held) > 5000, `held ${held.join(", ")} ms`);
  },
);

e2e(
  "output appears while the build runs, and a dropped connection loses nothing",
  { sandboxes: 1 },
  async (t) => {
    let sever: (() => void) | undefined;
    let streams = 0;
    let away = 0;
    const traffic = recording((sent, response) => {
      if (!sent.url.pathname.endsWith("/v1/jobs/setup/output")) {
        return response;
      }
      if (streams++ > 0) return response;
      const one = severable(response);
      sever = one.sever;
      return one.response;
    });
    const beyond = t.client({
      fetch: async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input);
        // The API is away for a while, as in a restart.
        return /^\/v1\/builds\/[^/]+$/.test(url.pathname) && ++away <= 6
          ? new Response("bad gateway", { status: 502 })
          : await traffic.fetch(input, init);
      },
    });
    const build = await beyond.builds.start(t.name("followed"), {
      setup: ticks(15),
    });
    let text = "";
    let early: string | undefined;
    for await (const chunk of build.follow()) {
      text += chunk;
      if (early === undefined && text.includes("tick-2\n")) {
        early = (await t.beyond.builds.get(build.id)).state.status;
        sever?.();
      }
    }
    assert.equal(early, "building");
    assert.ok(streams > 1, `${streams} streams`);
    assert.deepEqual(ticked(text), count(15));
    assert.ok(!text.includes("[beyond:"));

    // The builder is gone by now: the same output, from the stored copy.
    const ready = await build.wait();
    assert.ok(ready.output.visible);
    await eventually(() =>
      assert.rejects(t.beyond.sandboxes.connect(build.id))
    );
    assert.deepEqual(ticked(await textOf(ready.follow())), count(15));
  },
);

e2e(
  "a failed build throws with the exit code and the end of its output",
  { sandboxes: 1 },
  async (t) => {
    let heard = "";
    const name = t.name("failing");
    await assert.rejects(
      t.beyond.templates.build(name, {
        setup: "echo before-it-broke; exit 3",
        onOutput: (text) => heard += text,
      }),
      (e) =>
        isBeyondError(e, "build_failed") && e.reason === "setup_failed"
        && e.exitCode === 3
        && (e.outputTail ?? "").includes("before-it-broke")
        && e.message.includes("3"),
    );
    assert.equal(ticked(heard).length, 0);
    assert.match(heard, /^before-it-broke$/m);
  },
);

e2e(
  "only the newest ready build is the default, however builds end",
  { sandboxes: 3 },
  async (t) => {
    const name = t.name("default");
    const slow = await t.beyond.builds.start(name, version("older", 45));
    const fast = await t.beyond.builds.start(name, version("newer", 0));
    const ready = await fast.wait();
    await slow.refresh();
    assert.equal(slow.state.status, "building");
    const older = await slow.wait();
    await assert.rejects(
      t.beyond.templates.build(name, { setup: "exit 1" }),
      (e) => isBeyondError(e, "build_failed"),
    );
    const template = await t.beyond.templates.get(ready.templateId);
    assert.equal(template.defaultBuild?.id, ready.id);
    assert.equal(template.latestBuild?.number, 3);
    assert.equal(template.buildCount, 3);
    {
      await using sandbox = await t.sandbox({ template: name });
      assert.equal(
        (await inside(sandbox, "cat /root/version")).stdout,
        "newer\n",
      );
    }
    await using exact = await t.sandbox({ snapshotId: older.snapshotId });
    assert.equal((await inside(exact, "cat /root/version")).stdout, "older\n");
  },
);

e2e(
  "a lost reply starts one build, and a retry runs the same commands again",
  { sandboxes: 2 },
  async (t) => {
    await using cutting = await proxy(loseFirstReply(/\/v1\/builds$/));
    const beyond = t.client({ baseUrl: cutting.url });
    const name = t.name("retried");
    const options = { setup: "exit 7", idempotencyKey: t.name("key") };
    const build = await beyond.builds.start(name, options);
    const sent = cutting.seen.filter((r) =>
      r.method === "POST" && r.path === "/v1/builds"
    );
    assert.equal(sent.length, 2);
    assert.equal(sent[0]?.key, sent[1]?.key);
    assert.equal((await t.beyond.builds.start(name, options)).id, build.id);
    await assert.rejects(
      t.beyond.builds.start(name, { ...options, setup: "exit 8" }),
      (e) => isBeyondError(e, "idempotency_conflict"),
    );
    await failed(t.beyond, build);
    // The key keeps its failed build.
    const same = await t.beyond.builds.start(name, options);
    assert.equal(same.id, build.id);
    assert.equal(same.state.status, "failed");

    const again = await build.retry();
    assert.notEqual(again.id, build.id);
    assert.equal(again.number, 2);
    await again.refresh();
    assert.ok(again.output.visible);
    assert.equal(again.output.setup, "exit 7");
    await failed(t.beyond, again);
    const both = await all(t.beyond.builds.list(build.templateId));
    assert.deepEqual(both.map((b) => b.number), [2, 1]);
  },
);

e2e(
  "a cut log says so, and a key without the right is told it may not see it",
  { sandboxes: 1 },
  async (t) => {
    const build = await t.beyond.templates.build(t.name("long"), {
      setup:
        "head -c 150000 /dev/zero | tr '\\0' x | fold -w 99; echo; echo the-end",
    });
    assert.ok(build.output.visible);
    assert.equal(build.output.truncated, true);
    assert.ok(build.output.text.length <= 65_536);
    assert.match(build.output.text, /^the-end$/m);
    assert.equal(await textOf(build.follow()), build.output.text);

    const made = await t.beyond.api.POST("/v1/api-keys", {
      body: {
        name: t.name("reader"),
        expires_at: new Date(Date.now() + 600_000).toISOString(),
        permissions: ["snapshot.list"],
      },
    });
    t.defer(() =>
      t.beyond.api.DELETE("/v1/api-keys/{api_key_id}", {
        params: { path: { api_key_id: made.id } },
      })
    );
    const reader = t.client({ apiKey: made.key });
    const seen = await reader.builds.get(build.id);
    assert.equal(seen.state.status, "ready");
    assert.deepEqual(seen.output, { visible: false });
    await assert.rejects(
      textOf(seen.follow()),
      (e) => isBeyondError(e, "forbidden"),
    );
    await assert.rejects(seen.retry(), (e) => isBeyondError(e, "forbidden"));
  },
);

e2e(
  "a running build is stopped, and losing its builder fails it",
  { sandboxes: 2 },
  async (t) => {
    const stopped = await t.beyond.builds.start(t.name("stopped"), {
      setup: "sleep 300",
    });
    await assert.rejects(
      t.beyond.templates.delete(stopped.templateId),
      (e) => isBeyondError(e, "build_in_progress") && e.builds === 1,
    );
    await stopped.delete();
    await assert.rejects(
      t.beyond.builds.get(stopped.id),
      (e) => isBeyondError(e, "not_found"),
    );

    const orphaned = await t.beyond.builds.start(t.name("orphaned"), {
      setup: "sleep 300",
    });
    await eventually(async () => {
      const builder = await t.beyond.sandboxes.connect(orphaned.id);
      assert.equal(builder.state.status, "active");
      await builder.delete();
    }, { within: 60_000 });
    await assert.rejects(
      orphaned.wait(),
      (e) => isBeyondError(e, "build_failed") && e.reason === "builder_failed",
    );
    const templates = await all(
      t.beyond.templates.list({ search: t.name("") }),
    );
    assert.equal(templates.length, 2);
  },
);

e2e(
  "a repository no connection can read is refused before a build exists",
  { sandboxes: 0 },
  async (t) => {
    const name = t.name("repo");
    await assert.rejects(
      t.beyond.builds.start(name, {
        repo: { url: "https://github.com/beyondoss/usid", ref: "main" },
      }),
      (e) => isBeyondError(e, "repo_not_found"),
    );
    await assert.rejects(
      t.beyond.builds.start(name, { setup: "a\0b" }),
      (e) => isBeyondError(e, "setup_invalid"),
    );
    // Auto-rebuild goes with the build, so an unreadable repository still says so.
    await assert.rejects(
      t.beyond.builds.start(name, {
        repo: { url: "https://github.com/beyondoss/usid", ref: "main" },
        autoRebuild: true,
      }),
      (e) => isBeyondError(e, "repo_not_found"),
    );
    // Without a repository there is no branch to follow: nothing is sent.
    const sent = t.requests.length;
    const options = { setup: "true" };
    Object.assign(options, { autoRebuild: true });
    await assert.rejects(
      t.beyond.builds.start(name, options),
      (e) => isBeyondError(e, "bad_input") && e.message.includes("repo"),
    );
    assert.equal(t.requests.length, sent);
    assert.deepEqual(
      await all(t.beyond.templates.list({ search: name })),
      [],
    );
  },
);

/**
 * A client that follows a build until `leave` takes its stream away, and then
 * cannot reach the builder until that is gone, so what is left comes from the
 * stored copy.
 */
function leaving(
  t: TestContext,
  first: (response: Response) => Response,
): { beyond: Beyond; gone: () => void } {
  const away = gate();
  let streams = 0;
  const beyond = t.client({
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (!url.pathname.endsWith("/v1/jobs/setup/output")) {
        return await fetch(input, init);
      }
      if (streams++ > 0) await away.opened;
      const response = await fetch(input, init);
      return streams === 1 ? first(response) : response;
    },
  });
  return { beyond, gone: away.open };
}

/**
 * Resolves once `build` is over and its builder gone. A builder that is still
 * booting cannot be reached either, so the build's end comes first.
 */
const builderGone = (t: TestContext, build: Build) =>
  eventually(async () => {
    const { state } = await t.beyond.builds.get(build.id);
    assert.notEqual(state.status, "building");
    await assert.rejects(t.beyond.sandboxes.connect(build.id));
  }, { within: 180_000, every: 1000 });

const numbers = (output: string) =>
  output.split("\n").filter((line) => /^\d+$/.test(line));

/** The output of `following`, severing its stream once `text` holds `mark`. */
async function followed(
  following: AsyncIterable<string>,
  mark: string,
  sever: () => void,
): Promise<string> {
  let text = "";
  let severed = false;
  for await (const chunk of following) {
    text += chunk;
    if (!severed && text.includes(mark)) {
      severed = true;
      sever();
    }
  }
  return text;
}

e2e(
  "output cut at its end joins the stored copy, and says when it cannot",
  { sandboxes: 1 },
  async (t) => {
    let sever: (() => void) | undefined;
    const near = leaving(t, (response) => {
      const one = severable(response);
      sever = one.sever;
      return one.response;
    });
    // Gone before the stored 64 KiB begin, so nothing is in common.
    let leave: (() => void) | undefined;
    const far = leaving(t, (response) => {
      const one = severable(response);
      leave = one.sever;
      return one.response;
    });
    // Over 64 KiB in all: the stored copy starts partway through.
    const started = await t.beyond.builds.start(t.name("joined"), {
      setup: "seq 1 100; sleep 20; seq 101 12000; sleep 15; seq 12001 15000",
    });
    const [one, two] = await Promise.all([
      near.beyond.builds.get(started.id),
      far.beyond.builds.get(started.id),
    ]);
    const joined = followed(one.follow(), "\n12000\n", () => sever?.());
    const apart = followed(two.follow(), "\n100\n", () => leave?.());
    await builderGone(t, started);
    near.gone();
    far.gone();

    const whole = await joined;
    assert.ok(!whole.includes("[beyond:"));
    assert.deepEqual(numbers(whole), count(15_000).map((l) => l.slice(5)));

    const seamed = await apart;
    assert.ok(seamed.includes("[beyond:"), "no seam");
    const { output } = await t.beyond.builds.get(started.id);
    assert.ok(output.visible && output.truncated);
    assert.ok(seamed.endsWith(output.text));
  },
);

e2e(
  "a short output cut mid-line goes on from the stored copy, exactly",
  { sandboxes: 1 },
  async (t) => {
    let sever: (() => void) | undefined;
    const gone = leaving(t, (response) => {
      const one = severable(response);
      sever = one.sever;
      return one.response;
    });
    const started = await t.beyond.builds.start(t.name("midline"), {
      // Tracing is off, so that nothing comes between the two halves.
      setup:
        "{ set +x; } 2>/dev/null; printf 'one\\nha'; sleep 12; printf 'lf\\ntwo\\n'",
    });
    const build = await gone.beyond.builds.get(started.id);
    const text = followed(build.follow(), "one\nha", () => sever?.());
    await builderGone(t, started);
    gone.gone();
    const followedText = await text;
    const { output } = await t.beyond.builds.get(started.id);
    assert.ok(output.visible);
    assert.equal(followedText, output.text);
    assert.match(output.text, /one\nhalf\ntwo\n/);
  },
);

e2e(
  "output that cannot be followed warns and the build goes on; aborting stops it",
  { sandboxes: 1 },
  async (t) => {
    const warnings: Error[] = [];
    const listen = (warning: Error) => warnings.push(warning);
    process.on("warning", listen);
    t.defer(() => process.off("warning", listen));
    const beyond = t.client({
      fetch: async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input);
        const response = await fetch(input, init);
        return /^\/v1\/sandboxes\/[^/]+$/.test(url.pathname)
          ? Response.json(
            { error: { code: "bad_input", message: "no" }, code: "bad_input" },
            { status: 400 },
          )
          : response;
      },
    });
    const build = await beyond.builds.start(t.name("unheard"), {
      setup: "echo unheard; sleep 8",
    });
    let heard = "";
    const ready = await build.wait({ onOutput: (text) => heard += text });
    assert.equal(ready.state.status, "ready");
    assert.equal(heard, "");
    await eventually(() =>
      assert.ok(
        warnings.some((w) =>
          w.name === "BeyondOutputWarning" && w.message.includes(build.id)
        ),
      )
    );

    const long = await t.beyond.builds.start(t.name("aborted"), {
      setup: "echo up; sleep 120",
    });
    const stop = new AbortController();
    const reason = new Error("enough");
    await assert.rejects(
      long.wait({ signal: stop.signal, onOutput: () => stop.abort(reason) }),
      (e) => e === reason,
    );
    await long.delete();
  },
);

e2e(
  "a build can be deleted right after the sandbox made from it",
  { sandboxes: 2 },
  async (t) => {
    const name = t.name("gone-build");
    const build = await t.beyond.templates.build(name, { setup: "true" });
    const made = await t.sandbox({ template: name });
    await assert.rejects(
      build.delete(),
      (e) => isBeyondError(e, "snapshot_in_use") && e.sandboxes === 1,
    );
    await made.delete();
    await build.delete();
    await assert.rejects(
      t.beyond.builds.get(build.id),
      (e) => isBeyondError(e, "not_found"),
    );
  },
);
