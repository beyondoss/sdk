import { isBeyondError, type ListSandboxesFilter } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { inspect } from "node:util";
import {
  changed,
  e2e,
  eventually,
  gone,
  inside,
  output,
  setting,
} from "./kit/index.ts";
import { fits } from "./kit/memory.ts";
import { defaultApp } from "./kit/variables.ts";

const REPO = "https://github.com/octocat/Hello-World";
const serve = (port: number) =>
  `cd /tmp && echo served-${port} > at && exec python3 -m http.server ${port}`;

e2e("create returns a running sandbox and fetches one token", async (t) => {
  const sandbox = await t.sandbox();
  assert.equal(sandbox.state.status, "active");
  assert.match(sandbox.name, /^[a-z]+-[a-z]+-[0-9a-f]{8}$/);
  assert.deepEqual(sandbox.state.labels, t.owned.labels);
  assert.ok(sandbox.expiresAt);
  const tokens = t.requests.filter((r) =>
    r.endsWith(`${sandbox.id}/exec-token`)
  );
  assert.equal(tokens.length, 1);
  assert.equal((await inside(sandbox, "echo hello")).stdout, "hello\n");
  assert.ok(sandbox.url());
  assert.equal(sandbox.url(9999), null);
});

e2e("await using deletes, and deleting twice is not an error", async (t) => {
  let id: string;
  {
    await using sandbox = await t.sandbox();
    id = sandbox.id;
  }
  await gone(t.beyond, id);
  const again = await t.sandbox();
  await again.delete();
  await again.delete();
});

e2e("printing a sandbox or a client shows no token or key", async (t) => {
  const sandbox = await t.sandbox();
  const traffic = sandbox.trafficAccessToken;
  assert.ok(traffic);
  const token = await sandbox.execToken();
  const anything: unknown = traffic;
  for (
    const printed of [
      inspect(sandbox, { depth: 10, showHidden: true }),
      JSON.stringify(sandbox),
      // What `String()` and template strings call.
      String(anything),
      inspect(traffic),
      JSON.stringify({ traffic, token }),
      inspect(token, { depth: 5 }),
      inspect(t.beyond, { depth: 10, showHidden: true }),
      JSON.stringify(t.beyond),
    ]
  ) {
    // Fixed messages: a failure must not print the value it found.
    assert.ok(!printed.includes(traffic.reveal()), "traffic token shown");
    assert.ok(!printed.includes(token.token.reveal()), "exec token shown");
    assert.ok(!printed.includes(setting("BEYOND_API_KEY")), "key shown");
  }
});

e2e(
  "a key whose sandbox was deleted says so",
  { sandboxes: 2 },
  async (t) => {
    const idempotencyKey = t.name("deleted");
    const first = await t.sandbox({ idempotencyKey });
    await first.delete();
    await assert.rejects(
      t.sandbox({ idempotencyKey }),
      (error) =>
        isBeyondError(error, "start_failed") && error.sandboxId === first.id
        && error.message.includes("has since been deleted"),
    );
  },
);

e2e("a create aborted before it starts sends nothing", async (t) => {
  const reason = new Error("stop");
  await assert.rejects(
    t.beyond.sandboxes.create({
      ...t.owned,
      signal: AbortSignal.abort(reason),
    }),
    (e) => e === reason,
  );
  assert.deepEqual(t.requests, []);
});

e2e(
  "list pages through sandboxes, and a listed handle says it has no URL",
  { sandboxes: 2 },
  async (t) => {
    const first = await t.sandbox();
    const second = await t.sandbox();
    const filter = {
      labels: t.owned.labels,
      order: "oldest",
      limit: 1,
    } as const;
    const page = await t.beyond.sandboxes.list(filter).page();
    assert.equal(page.items.length, 1);
    assert.ok(page.next);
    const ids: string[] = [];
    for await (
      const sandbox of t.beyond.sandboxes.list({
        ...filter,
        status: ["active"],
      })
    ) ids.push(sandbox.id);
    assert.deepEqual(ids, [first.id, second.id]);
    const [listed] = page.items;
    assert.ok(listed);
    assert.throws(() => listed.url(), { code: "bad_input" });
    await listed.refresh();
    assert.ok(listed.url());
  },
);

e2e("create takes a name, a size, ports and public traffic", async (t) => {
  const name = t.name("box");
  const sandbox = await t.sandbox({
    name,
    vcpus: 1,
    memoryMb: 1024,
    httpPorts: [3000, 3001],
    publicTraffic: true,
    ttlSeconds: 600,
  });
  assert.equal(sandbox.name, name);
  assert.ok(sandbox.expiresAt);
  const life = sandbox.expiresAt.getTime() - sandbox.state.createdAt.getTime();
  assert.ok(Math.abs(life - 600_000) < 30_000, `${life} ms`);
  assert.ok(await fits(sandbox, 300));
  assert.ok(!await fits(sandbox, 1500));
  assert.equal(sandbox.state.vcpus, 1);
  assert.equal(sandbox.state.memoryMb, 1024);
  assert.deepEqual(sandbox.state.httpPorts, [3000, 3001]);
  assert.equal(sandbox.state.publicTraffic, true);
  assert.equal(await output(sandbox, "nproc"), "1");
  await sandbox.jobs.start("sh", ["-c", serve(3001)]);
  const url = sandbox.url(3001);
  assert.ok(url && sandbox.url(3000));
  assert.equal(sandbox.url(8080), null);
  await eventually(async () =>
    assert.equal(await (await fetch(`${url}at`)).text(), "served-3001\n")
  );
});

e2e(
  "only sandboxes with private networking reach each other",
  { sandboxes: 3 },
  async (t) => {
    const server = await t.sandbox({ privateNetworking: true });
    const peer = await t.sandbox({ privateNetworking: true });
    const outsider = await t.sandbox();
    assert.equal(server.state.privateNetworking, true);
    assert.equal(outsider.state.privateNetworking, false);
    await server.jobs.start("sh", ["-c", serve(3000)]);
    const address = await output(
      server,
      "ip -4 -o addr show eth0 | awk '{print $4}' | cut -d/ -f1",
    );
    assert.match(address, /^10\./);
    const ask = `curl -s -m 5 http://${address}:3000/at || true`;
    await eventually(async () =>
      assert.equal(await output(peer, ask), "served-3000")
    );
    assert.equal(await output(outsider, ask), "");
  },
);

e2e("a size the plan or the API refuses is named", async (t) => {
  for (
    const [options, code, says] of [
      [{ memoryMb: 32_768 }, "plan_limit", /memory_mb 32768 .*16384/],
      [{ vcpus: 16 }, "plan_limit", /vcpus 16 .* 8 /],
      [{ memoryMb: 1500 }, "bad_input", /multiple of 512/],
    ] as const
  ) {
    await assert.rejects(t.sandbox(options), (error) => {
      assert.ok(isBeyondError(error, code), String(error));
      assert.match(error.message, says);
      return true;
    });
  }
  // Raising a limit costs money, so hitting one never does it.
  assert.ok(!t.requests.some((each) => each.includes("/increase")));
});

e2e("a repository needs a linked account that can read it", async (t) => {
  await assert.rejects(
    t.sandbox({ repo: { url: REPO, ref: "master", path: "/workspace/hi" } }),
    (e) => isBeyondError(e, "not_found") && /connection/.test(e.message),
  );
});

e2e("a repository with a snapshot is refused", async (t) => {
  const options = { snapshotId: "zzzzzzzzzzzz" };
  // What the types refuse, as JavaScript would send it.
  Object.assign(options, { repo: { url: REPO } });
  await assert.rejects(
    t.sandbox(options),
    (e) => isBeyondError(e, "repo_not_with_snapshot"),
  );
});

e2e(
  "list filters by name, app, snapshot and status, and orders",
  { sandboxes: 2 },
  async (t) => {
    const source = await t.sandbox();
    const template = t.name("listed");
    const snapshot = await source.snapshot({ mode: "filesystem", template });
    const name = t.name("copy");
    const copy = await t.sandbox({ snapshotId: snapshot.id, name });
    const listed = async (filter: ListSandboxesFilter) => {
      const ids: string[] = [];
      for await (
        const each of t.beyond.sandboxes.list({
          labels: t.owned.labels,
          ...filter,
        })
      ) ids.push(each.id);
      return ids;
    };
    assert.deepEqual(await listed({}), [copy.id, source.id]);
    assert.deepEqual(await listed({ order: "newest" }), [copy.id, source.id]);
    assert.deepEqual(await listed({ order: "oldest" }), [source.id, copy.id]);
    assert.deepEqual(await listed({ name }), [copy.id]);
    assert.deepEqual(await listed({ snapshotId: snapshot.id }), [copy.id]);
    const appId = await defaultApp(t.beyond);
    assert.deepEqual(await listed({ appId }), [copy.id, source.id]);
    assert.deepEqual(await listed({ appId: "zzzzzzzzzzzz" }), []);

    const first = await t.beyond.sandboxes.list({
      labels: t.owned.labels,
      limit: 1,
    }).page();
    assert.ok(first.next);
    const rest = await t.beyond.sandboxes.list({
      labels: t.owned.labels,
      after: first.next,
    }).page();
    assert.deepEqual(rest.items.map((s) => s.id), [source.id]);

    // The same list over `beyond.api`, in each spelling of the order.
    const label = Object.entries(t.owned.labels).map(([k, v]) => `${k}:${v}`);
    const asked = async (
      query: NonNullable<
        NonNullable<
          Parameters<typeof t.beyond.api.GET<"/v1/sandboxes">>[1]
        >["params"]
      >["query"],
    ) => {
      const { data } = await t.beyond.api.GET("/v1/sandboxes", {
        params: { query: { label, ...query } },
      });
      return data.map((each) => each.id);
    };
    assert.deepEqual(await asked({ sort_by: "created_at" }), [
      copy.id,
      source.id,
    ]);
    assert.deepEqual(await asked({ sort_by: "-created_at" }), [
      copy.id,
      source.id,
    ]);
    assert.deepEqual(await asked({ sort_by: "+created_at" }), [
      source.id,
      copy.id,
    ]);

    await copy.pause();
    assert.deepEqual(await asked({ status: ["active"] }), [source.id]);
    assert.deepEqual(await asked({ status: ["paused"] }), [copy.id]);
    for (
      const status of [
        "created",
        "degraded",
        "inactive",
        "failed",
        "stopping",
        "draining",
        "deleting",
        "deleted",
      ] as const
    ) assert.deepEqual(await asked({ status: [status] }), [], status);
    assert.deepEqual(await listed({ status: ["paused"] }), [copy.id]);
    assert.deepEqual(await listed({ status: ["active"] }), [source.id]);
    assert.deepEqual(
      await listed({ status: ["active", "paused"] }),
      [copy.id, source.id],
    );
    // States none of ours is in: the API takes each and lists nothing.
    assert.deepEqual(
      await listed({
        status: [
          "starting",
          "inactive",
          "degraded",
          "failed",
          "stopping",
          "draining",
          "deleting",
          "deleted",
        ],
      }),
      [],
    );
  },
);

e2e(
  "each status a sandbox passes through lists it, and no other does",
  async (t) => {
    const listed = async (status: ListSandboxesFilter["status"]) => {
      const ids: string[] = [];
      for await (
        const each of t.beyond.sandboxes.list({
          labels: t.owned.labels,
          status,
        })
      ) ids.push(each.id);
      return ids;
    };
    // The call that waits for no start, so that it is seen starting.
    const { id } = await t.beyond.api.POST("/v1/sandboxes", {
      body: {
        name: t.name("states"),
        ttl_seconds: t.owned.ttlSeconds,
        labels: { ...t.owned.labels },
      },
    });
    t.defer(async () => {
      await (await t.beyond.sandboxes.connect(id).catch(() => undefined))
        ?.delete();
    });
    // It can be active before the first look, but is never in neither list.
    if ((await listed(["starting"])).length === 0) {
      assert.deepEqual(await listed(["active"]), [id]);
    }
    await eventually(async () =>
      assert.deepEqual(await listed(["active"]), [id])
    );
    assert.deepEqual(await listed(["starting"]), []);
    const sandbox = await t.beyond.sandboxes.connect(id);
    await sandbox.pause();
    assert.deepEqual(await listed(["paused"]), [id]);
    assert.deepEqual(await listed(["active"]), []);
    await sandbox.delete();
    // It can be gone before this look.
    const draining = await listed(["draining"]);
    assert.ok(draining.length === 0 || draining[0] === id);
    assert.deepEqual(await listed(["paused"]), []);
    // Once gone, no status lists it, `deleted` neither.
    await eventually(async () =>
      assert.deepEqual(await listed(["draining"]), [])
    );
    assert.deepEqual(await listed(["deleted"]), []);
  },
);

e2e("a start that fails throws the reason", async (t) => {
  const failing = t.client({
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const response = await fetch(input, init);
      return /^\/v1\/sandboxes(\/[^/]+)?$/.test(url.pathname) && response.ok
        ? await changed(response, () => ({
          status: "failed",
          error_message: "no room on any node",
        }))
        : response;
    },
  });
  await assert.rejects(
    failing.sandboxes.create(t.owned),
    (e) =>
      isBeyondError(e, "start_failed")
      && e.message.includes("no room on any node"),
  );
});

e2e(
  "a sandbox says its region, and is made in the one asked for",
  { sandboxes: 3 },
  async (t) => {
    const first = await t.sandbox();
    const { region } = first.state;
    assert.notEqual(region, "");
    const second = await t.sandbox({ region });
    assert.equal(second.state.region, region);

    await assert.rejects(
      t.beyond.sandboxes.create({ ...t.owned, region: "nowhere" }),
      (e) => isBeyondError(e, "region_unknown") && e.message.includes(region),
    );
  },
);
