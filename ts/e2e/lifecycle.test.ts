import {
  type ClientOptions,
  isBeyondError,
  type Sandbox,
} from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import {
  all,
  changed,
  e2e,
  eventually,
  gone,
  inside,
  output,
  ready,
  type TestContext,
} from "./kit/index.ts";
import { fits } from "./kit/memory.ts";

const outdated = (e: unknown) => isBeyondError(e, "version_conflict");

const boot = async (sandbox: Sandbox) =>
  (await inside(sandbox, "cat /proc/sys/kernel/random/boot_id")).stdout;

e2e("pause and resume keep the files, and are not repeated", async (t) => {
  const sandbox = await t.sandbox();
  await inside(sandbox, "echo kept > /root/state");
  await sandbox.pause();
  assert.equal(sandbox.state.status, "paused");
  assert.equal(sandbox.state.pendingAction, undefined);
  await sandbox.pause(); // already there
  await sandbox.resume();
  assert.equal(sandbox.state.status, "active");
  assert.equal((await inside(sandbox, "cat /root/state")).stdout, "kept\n");
});

e2e(
  "nothing wakes a paused sandbox by surprise",
  { sandboxes: 2 },
  async (t) => {
    const sandbox = await t.sandbox();
    await sandbox.pause();
    const seen = await t.beyond.sandboxes.connect(sandbox.id);
    assert.equal(seen.state.status, "paused");
    for (
      const refused of [
        () => sandbox.exec("true"),
        () => sandbox.restart(),
        () => sandbox.snapshot({ template: t.name("paused") }),
        () => sandbox.fork({ ttlSeconds: 600 }),
      ]
    ) {
      await assert.rejects(refused(), (e) => {
        assert.ok(isBeyondError(e, "paused"), String(e));
        assert.match(`${e.message} ${e.hint}`, /resume/i);
        return true;
      });
    }
    assert.equal((await seen.refresh()).status, "paused");
  },
);

// A sandbox that an abuse case holds cannot be made on purpose, so what shows
// here is that the case's ID reaches the API, which checks it.
e2e("resume sends the abuse case you name", async (t) => {
  const sandbox = await t.sandbox();
  assert.equal(sandbox.state.abuseCase, undefined);
  await sandbox.pause();
  await assert.rejects(
    sandbox.resume({ acknowledgeCase: "not a case" }),
    (e) => isBeyondError(e, "bad_input") && /acknowledge_case/.test(e.message),
  );
  assert.equal((await sandbox.refresh()).status, "paused");
});

e2e("restart boots again and keeps the files", async (t) => {
  const sandbox = await t.sandbox();
  await inside(sandbox, "echo kept > /root/state");
  const before = await boot(sandbox);
  await sandbox.restart();
  assert.equal(sandbox.state.pendingAction, undefined);
  await ready(sandbox);
  assert.notEqual(await boot(sandbox), before);
  assert.equal((await inside(sandbox, "cat /root/state")).stdout, "kept\n");
});

/** The answers a client hears to its `restart` requests. */
function restartsOf(answers: number[]): ClientOptions {
  return {
    onResponse: ({ method, url, status }) => {
      if (method === "POST" && url.endsWith("/restart")) answers.push(status);
    },
  };
}

/** A restart of the sandbox that the API has accepted and not yet finished. */
async function restarting(t: TestContext, id: string) {
  const answers: number[] = [];
  const sandbox = await t.client(restartsOf(answers)).sandboxes.connect(id);
  const done = sandbox.restart();
  await eventually(() => assert.equal(answers[0], 202), { every: 5 });
  return { done };
}

e2e("a restart during another one sends its own after it", async (t) => {
  const sandbox = await t.sandbox();
  const answers: number[] = [];
  const second = await t.client(restartsOf(answers)).sandboxes.connect(
    sandbox.id,
  );
  // The first one can end before the second is sent. Then the two did not meet,
  // and the next round tries again.
  for (let round = 0; answers[0] !== 409 && round < 5; round++) {
    answers.length = 0;
    const first = await restarting(t, sandbox.id);
    const controller = new AbortController();
    const enough = new Error("accepted");
    const own = second.restart({ signal: controller.signal }).catch((error) => {
      if (error !== enough) throw error;
    });
    // Only that it is sent and accepted: the API can be slow to confirm a
    // restart sent right behind another.
    await eventually(() =>
      assert.equal(answers.at(-1), 202, "its own restart was never accepted")
    );
    controller.abort(enough);
    await own;
    await first.done;
  }
  assert.equal(answers[0], 409, "the two restarts never met");
});

e2e("a restart the API is still sending is not called refused", async (t) => {
  const sandbox = await t.sandbox();
  await sandbox.restart();
  // Right behind the first, the API can take long over it, and says so in
  // `lastFailure` while it is still pending.
  try {
    await sandbox.restart({ waitTimeoutMs: 30_000 });
  } catch (error) {
    assert.ok(isBeyondError(error, "wait_timeout"), String(error));
  }
});

e2e("a restart out of time behind another says it was not sent", async (t) => {
  const sandbox = await t.sandbox();
  let refused = false;
  let reads = 0;
  const second = await t.client({
    fetch: async (input, init) => {
      // The read that finds the first one pending goes through. The next is
      // held, so that the time runs out however soon the first one ends.
      if (refused && init?.method === "GET" && ++reads > 1) {
        await sleep(60_000, undefined, { signal: init.signal ?? undefined });
      }
      const response = await fetch(input, init);
      refused ||= response.status === 409;
      return response;
    },
  }).sandboxes.connect(sandbox.id);
  const first = await restarting(t, sandbox.id);
  await assert.rejects(
    second.restart({ waitTimeoutMs: 2000 }),
    (error) =>
      isBeyondError(error, "wait_timeout")
      && error.message.includes("was not sent"),
  );
  await first.done;
});

e2e("a wait that runs out says so and the work carries on", async (t) => {
  const sandbox = await t.sandbox();
  await assert.rejects(
    sandbox.pause({ waitTimeoutMs: 1 }),
    (e) => isBeyondError(e, "wait_timeout") && e.waitedMs >= 1,
  );
});

e2e("update applies changes, and a stale version is refused", async (t) => {
  const sandbox = await t.sandbox();
  const reach = () =>
    inside(sandbox, "curl -s -o /dev/null --max-time 5 https://1.1.1.1");
  assert.equal((await reach()).exitCode, 0);
  await sandbox.refresh();
  const { version, expiresAt } = sandbox.state;

  const state = await sandbox.update({
    labels: { stage: "two" },
    ttlSeconds: 900,
    outbound: { mode: "deny_all" },
  });
  assert.equal(state.labels["stage"], "two");
  assert.ok(state.expiresAt && expiresAt && state.expiresAt > expiresAt);
  assert.equal(state.outbound?.mode, "deny_all");
  assert.equal(state.outbound?.pending, false);
  assert.notEqual((await reach()).exitCode, 0);

  await assert.rejects(
    sandbox.update({ labels: { stage: "three" } }, { ifVersion: version }),
    (e) => isBeyondError(e, "version_conflict"),
  );
  assert.equal((await sandbox.refresh()).labels["stage"], "two");
});

e2e("a smaller memory size applies at the restart", async (t) => {
  const sandbox = await t.sandbox();
  const smaller = await sandbox.update({ memoryMb: 1024 });
  assert.equal(smaller.needsRestart, true);
  // Stored, not applied: the old size still holds.
  assert.ok(await fits(sandbox, 1500));
  await sandbox.restart();
  assert.equal(sandbox.state.needsRestart, false);
  assert.equal(sandbox.state.memoryMb, 1024);
  await ready(sandbox);
  assert.ok(await fits(sandbox, 300));
  assert.ok(!await fits(sandbox, 1500));
});

e2e("pausing does not stop the clock, and there can be none", async (t) => {
  const sandbox = await t.sandbox();
  const deadline = sandbox.expiresAt;
  assert.ok(deadline);
  await sandbox.pause();
  assert.deepEqual(sandbox.expiresAt, deadline);
  assert.deepEqual((await sandbox.refresh()).expiresAt, deadline);
  await sandbox.resume();
  assert.deepEqual(sandbox.expiresAt, deadline);
  assert.equal((await sandbox.update({ ttlSeconds: null })).expiresAt, null);
  assert.equal((await sandbox.refresh()).expiresAt, null);
  assert.ok((await sandbox.update(t.owned)).expiresAt);
});

e2e("a change made since you read is refused, and does nothing", async (t) => {
  const sandbox = await t.sandbox();
  await ready(sandbox);
  const booted = await boot(sandbox);
  const stale = (await sandbox.refresh()).version;
  await sandbox.update({ labels: { stage: "changed" } });
  const now = async () => {
    const { version, status } = await sandbox.refresh();
    return { ifVersion: version, status };
  };

  await assert.rejects(sandbox.pause({ ifVersion: stale }), outdated);
  await assert.rejects(sandbox.restart({ ifVersion: stale }), outdated);
  await assert.rejects(sandbox.delete({ ifVersion: stale }), outdated);
  assert.equal((await now()).status, "active");
  assert.equal(await boot(sandbox), booted);

  await sandbox.restart({ ifVersion: (await now()).ifVersion });
  await ready(sandbox);
  assert.notEqual(await boot(sandbox), booted);
  await sandbox.pause({ ifVersion: (await now()).ifVersion });
  assert.equal(sandbox.state.status, "paused");
  await assert.rejects(sandbox.resume({ ifVersion: stale }), outdated);
  assert.equal((await now()).status, "paused");
  await sandbox.resume({ ifVersion: (await now()).ifVersion });
  assert.equal(sandbox.state.status, "active");
  await sandbox.delete({ ifVersion: (await now()).ifVersion });
  await gone(t.beyond, sandbox.id);
});

e2e("cpu, ports and the idle limit can be changed", async (t) => {
  const sandbox = await t.sandbox({ publicTraffic: true, httpPorts: [3000] });
  const updated = await sandbox.update({
    vcpus: 1,
    httpPorts: [3001],
    idleTtlSeconds: 7200,
  });
  assert.deepEqual(updated.httpPorts, [3001]);
  assert.equal(updated.idleTtlSeconds, 7200);
  // Never used, so idle deletion counts from its start.
  const { eligibleAt } = await sandbox.activity();
  assert.ok(eligibleAt);
  const idle = eligibleAt.getTime() - updated.createdAt.getTime();
  assert.ok(Math.abs(idle - 7_200_000) < 60_000, `${idle} ms`);
  assert.equal(updated.needsRestart, true);
  assert.equal(sandbox.url(3000), null);
  await sandbox.restart();
  await ready(sandbox);
  assert.equal(sandbox.state.vcpus, 1);
  assert.equal(await output(sandbox, "nproc"), "1");
  await sandbox.jobs.start("sh", [
    "-c",
    "cd /tmp && echo moved > at && exec python3 -m http.server 3001",
  ]);
  const url = sandbox.url(3001);
  assert.ok(url);
  await eventually(async () =>
    assert.equal(await (await fetch(`${url}at`)).text(), "moved\n")
  );
  const off = await sandbox.update({ idleTtlSeconds: null });
  assert.equal(off.idleTtlSeconds, null);
  assert.equal((await sandbox.activity()).eligibleAt, null);
});

/** Read to the end, which here is an error. */
async function drain(source: AsyncIterable<unknown>): Promise<void> {
  for await (const item of source) assert.ok(item);
}

const cut = async (call: () => Promise<unknown>) => {
  await assert.rejects(call(), (error) => {
    assert.ok(isBeyondError(error, "not_found"), String(error));
    return true;
  });
};

e2e("a call cut by a delete says not_found, as the next does", async (t) => {
  const sandbox = await t.sandbox();
  await ready(sandbox);
  const job = await sandbox.jobs.start("sh", [
    "-c",
    "while true; do date; sleep 1; done",
  ]);
  const printing = job.waitForOutput(/\n/);
  await printing;
  const following = [
    cut(async () => {
      await drain(job.output());
    }),
    cut(() => job.wait()),
    cut(async () => {
      await drain(sandbox.logs({ follow: true }));
    }),
  ];
  // Each is in flight before the delete.
  await job.info();
  await sandbox.delete();
  await Promise.all(following);
  await cut(() => sandbox.exec("true"));
});

e2e("a sandbox from a list runs commands", async (t) => {
  await t.sandbox();
  const [listed] = await all(
    t.beyond.sandboxes.list({ labels: t.owned.labels }),
  );
  assert.ok(listed);
  assert.equal((await listed.exec("echo", ["ok"])).stdout, "ok\n");
});

e2e("two pauses at once both succeed", async (t) => {
  const sandbox = await t.sandbox();
  const other = await t.client().sandboxes.connect(sandbox.id);
  await Promise.all([sandbox.pause(), other.pause()]);
  assert.equal((await sandbox.refresh()).status, "paused");
});

/** A connected handle whose reads of the sandbox `change` rewrites once on. */
async function misread(
  t: TestContext,
  id: string,
  change: () => object,
): Promise<Sandbox> {
  let asked = false;
  return await t.client({
    fetch: async (input, init) => {
      const response = await fetch(input, init);
      if (init?.method === "POST") asked = true;
      return asked && init?.method === "GET" && response.ok
        ? await changed(response, change)
        : response;
    },
  }).sandboxes.connect(id);
}

e2e(
  "an action that did not happen, or failed, is action_refused",
  async (t) => {
    const sandbox = await t.sandbox();
    // The API says it is done with the pause, and the sandbox still runs.
    const unmoved = await misread(t, sandbox.id, () => ({
      status: "active",
      pending_action: undefined,
    }));
    await assert.rejects(
      unmoved.pause(),
      (e) =>
        isBeyondError(e, "action_refused") && e.operation === "pause"
        && e.message.includes("active"),
    );
    // The pause was real: it is waited out before the resume.
    await eventually(async () => {
      await sandbox.refresh();
      assert.equal(sandbox.state.status, "paused");
      assert.equal(sandbox.state.pendingAction, undefined);
    });
    await sandbox.resume();
    const failed = await misread(t, sandbox.id, () => ({
      last_failure: {
        operation: "pause",
        message: "the node said no",
        at: new Date().toISOString(),
      },
    }));
    await assert.rejects(
      failed.pause(),
      (e) =>
        isBeyondError(e, "action_refused")
        && e.message.includes("the node said no"),
    );
    assert.equal(failed.state.lastFailure?.operation, "pause");
    assert.equal(failed.state.lastFailure?.message, "the node said no");
    // You paused it, so there is no reason; Beyond's own pause has one.
    assert.equal(failed.state.pauseReason, undefined);
    for (const [sent, code] of [
      ["spending_limit", "spending_limit"],
      ["a_newer_reason", "unknown"],
    ]) {
      const held = await misread(t, sandbox.id, () => ({
        pause_reason: { code: sent, message: "what to do" },
      }));
      await held.pause();
      await held.refresh();
      assert.deepEqual(held.state.pauseReason, { code, message: "what to do" });
    }
    await sandbox.refresh();
    if (sandbox.state.status === "paused") await sandbox.resume();
    // No answer in time is neither done nor refused.
    const silent = await misread(t, sandbox.id, () => ({
      pending_action: "pause",
      action_timed_out: true,
    }));
    await assert.rejects(
      silent.pause(),
      (e) => isBeyondError(e, "action_timed_out") && e.operation === "pause",
    );
    assert.equal(silent.state.actionTimedOut, true);
  },
);

e2e("a change that was saved and not applied says what", async (t) => {
  const made = await t.sandbox();
  const sandbox = await t.client({
    fetch: async (input, init) => {
      const response = await fetch(input, init);
      return init?.method === "PATCH"
        ? Response.json(
          {
            error: { code: "node_unavailable", message: "no node" },
            code: "node_unavailable",
          },
          { status: 503 },
        )
        : response;
    },
  }).sandboxes.connect(made.id);
  await assert.rejects(
    sandbox.update({ memoryMb: 1024 }),
    (e) =>
      isBeyondError(e, "change_not_applied") && e.saved.join() === "memoryMb",
  );
});

e2e(
  "a command sent while a sandbox resumes waits for it, and runs once",
  async (t) => {
    const statuses: number[] = [];
    const sandbox = await t.client({
      fetch: async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input);
        const response = await fetch(input, init);
        if (url.pathname === "/v1/exec") statuses.push(response.status);
        return response;
      },
    }).sandboxes.create(t.owned);
    const rounds = 3;
    for (let round = 0; round < rounds; round++) {
      statuses.length = 0;
      await sandbox.pause();
      // Accepted and not waited for, so the sandbox is still changing state.
      await t.beyond.api.POST("/v1/sandboxes/{sandbox_id}/resume", {
        params: { path: { sandbox_id: sandbox.id } },
      });
      const { stdout } = await sandbox.shell(
        "echo ran >> /tmp/runs; echo done",
      );
      assert.equal(stdout, "done\n");
      // Until it is back the platform holds the request, or refuses it: 409
      // while it is still paused, then 503. The SDK waits both out.
      assert.deepEqual(statuses.filter((s) => s !== 503 && s !== 409), [200]);
      // The command can be answered before the API has heard of the resume.
      await eventually(async () =>
        assert.equal((await sandbox.refresh()).status, "active")
      );
    }
    assert.equal(
      await output(sandbox, "cat /tmp/runs"),
      Array.from({ length: rounds }, () => "ran").join("\n"),
    );
  },
);

e2e("a sandbox status newer than this SDK is unknown, and said", async (t) => {
  const made = await t.sandbox();
  const newer = await t.client({
    fetch: async (input, init) =>
      await changed(await fetch(input, init), () => ({ status: "sprouting" })),
  }).sandboxes.connect(made.id);
  assert.ok(newer.state.status === "unknown");
  assert.equal(newer.state.apiStatus, "sprouting");
});
