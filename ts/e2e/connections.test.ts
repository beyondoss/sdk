// Linked accounts. A tenant static connector needs no interactive sign-in.
import { Beyond, isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { inspect } from "node:util";
import { installConnection } from "./kit/connection.ts";
import { e2e, inside, proxy, slowReply } from "./kit/index.ts";
import { PYTHON } from "./kit/mode.ts";
import { skip } from "./kit/skip.ts";

/** A well-formed ID that names nothing. */
const UNKNOWN = "0000000000001";

const notFound = (error: unknown) => isBeyondError(error, "not_found");

e2e("a sandbox with nothing linked lists nothing", async (t) => {
  const sandbox = await t.sandbox();
  for await (const c of sandbox.connections.list()) {
    assert.fail(`linked: ${c.id}`);
  }
  assert.deepEqual(await sandbox.connections.list().page(), {
    items: [],
    next: undefined,
  });
});

e2e(
  "every connection of the account can be listed",
  { sandboxes: 0 },
  async (t) => {
    for await (const c of t.beyond.connections.list()) {
      assert.ok(c.id && c.connector && c.createdAt.getTime() > 0);
    }
  },
);

e2e(
  "a list by sandbox asks for that sandbox only",
  { sandboxes: 0 },
  async () => {
    const urls: string[] = [];
    const beyond = new Beyond({ onRequest: ({ url }) => urls.push(url) });
    const page = await beyond.connections.list({ sandboxId: UNKNOWN })
      .page({ limit: 1 });
    assert.deepEqual(page.items, []);
    const [asked = ""] = urls;
    const query = Object.fromEntries(new URL(asked).searchParams);
    assert.deepEqual(query, { sandbox_id: UNKNOWN, limit: "1" });
  },
);

e2e(
  "an empty sandboxId is refused, never read as no filter",
  { sandboxes: 0 },
  async (t) => {
    // Refused as `list` is called, before there is anything to read. Wrapped, so
    // that a bridge to another SDK can say so too.
    await assert.rejects(
      async () => t.beyond.connections.list({ sandboxId: "" }),
      (error) => isBeyondError(error, "bad_input"),
    );
    assert.deepEqual(t.requests, []);
  },
);

e2e("a connection that does not exist is not_found", async (t) => {
  const sandbox = await t.sandbox();
  await assert.rejects(t.beyond.connections.get(UNKNOWN), notFound);
  await assert.rejects(sandbox.connections.link(UNKNOWN), notFound);
  await assert.rejects(sandbox.connections.unlink(UNKNOWN), notFound);
});

e2e("a missing required connection stops creation", async (t) => {
  await assert.rejects(t.sandbox({ connectionIds: [UNKNOWN] }), notFound);
  assert.ok(t.requests.includes("POST /v1/sandboxes"));
});

e2e("a link whose request is cut is sent again", async (t) => {
  const sandbox = await t.sandbox();
  const path = `/v1/connections/${UNKNOWN}/sandboxes/${sandbox.id}`;
  let cut = false;
  await using lossy = await proxy((request) => {
    if (cut || request.method !== "POST" || request.path !== path) {
      return "pass";
    }
    cut = true;
    return "cut";
  });
  const through = t.client({ baseUrl: lossy.url });
  const here = await through.sandboxes.connect(sandbox.id);
  // The second try reaches the API, whose answer is the one reported.
  await assert.rejects(here.connections.link(UNKNOWN), notFound);
  assert.equal(lossy.seen.filter((r) => r.path === path).length, 2);
});

e2e("a deleted sandbox has no connections and takes none", async (t) => {
  const sandbox = await t.sandbox();
  await sandbox.delete();
  assert.deepEqual((await sandbox.connections.list().page()).items, []);
  await assert.rejects(sandbox.connections.link(UNKNOWN), notFound);
  await assert.rejects(sandbox.connections.unlink(UNKNOWN), notFound);
});

e2e(
  "a webhook secret for no connection is refused, and no error shows it",
  { sandboxes: 0 },
  async (t) => {
    for (
      const [secret, code] of [
        [`whsec-${randomUUID()}`, "not_found"],
        [`whsec-${randomUUID().repeat(40)}`, "bad_input"],
      ] as const
    ) {
      await assert.rejects(
        t.beyond.connections.setWebhookSecret(UNKNOWN, { secret }),
        (error) => {
          assert.ok(isBeyondError(error, code), String(error));
          const printed = inspect(error, { depth: 10, showHidden: true })
            + JSON.stringify(error);
          // A fixed message: a failure must not print what it found.
          assert.ok(!printed.includes(secret.slice(0, 40)), "secret shown");
          return true;
        },
      );
    }
    assert.deepEqual(
      t.requests,
      Array(2).fill(`PUT /v1/connections/${UNKNOWN}/webhook-secret`),
    );
  },
);

e2e(
  "a linked connection is active, and a fork does not keep it",
  { sandboxes: 2 },
  async (t) => {
    const { api, connections } = t.beyond;
    const connection = await installConnection(t);
    const { id } = connection;
    t.defer(() =>
      api.DELETE("/v1/connections/{connection_id}", {
        params: { path: { connection_id: id } },
      })
    );
    const sandbox = await t.sandbox();
    await sandbox.connections.link(id);
    assert.equal((await connections.get(id)).status, "active");
    const linked = await sandbox.connections.list().page();
    assert.deepEqual(linked.items.map((c) => [c.id, c.status]), [
      [id, "active"],
    ]);

    await using forks = await sandbox.fork({ ...t.owned, count: 1 });
    const [fork] = forks;
    assert.ok(fork !== undefined);
    assert.deepEqual((await fork.connections.list().page()).items, []);
    assert.deepEqual((await connections.get(id)).sandboxIds, [sandbox.id]);
  },
);

e2e("a required AWS connection is ready on first use", async (t) => {
  const id = process.env["BEYOND_E2E_AWS_CONNECTION_ID"];
  if (!id) {
    skip("set BEYOND_E2E_AWS_CONNECTION_ID to a test role for this tenant");
  }
  // The API accepts uppercase and leading zeroes, but always reports the canonical ID.
  const alias = id.toUpperCase().padStart(13, "0");
  const urls: URL[] = [];
  const watched = t.client({
    onRequest: ({ url }) => urls.push(new URL(url)),
  });
  const sandbox = await watched.sandboxes.create({
    ...t.owned,
    connectionIds: [alias],
    waitTimeoutMs: 15000,
  });
  const reads = urls.filter((url) =>
    url.pathname === `/v1/sandboxes/${sandbox.id}`
  );
  assert.ok(reads.length > 0);
  for (const read of reads) {
    assert.equal(read.searchParams.get("wait"), "ready");
  }
  assert.ok(!urls.some((url) => url.pathname.startsWith("/v1/connections")));
  const installed = sandbox.state.outbound?.brokered.find((item) =>
    item.source === "connection" && item.connectionId === id
  );
  assert.equal(installed?.status, "ready");
  assert.equal(
    (await inside(sandbox, "test -s ~/.aws/credentials")).exitCode,
    0,
  );
});

e2e("a denied role names the required connection", async (t) => {
  const id = process.env["BEYOND_E2E_DENIED_AWS_CONNECTION_ID"];
  if (!id) {
    skip(
      "set BEYOND_E2E_DENIED_AWS_CONNECTION_ID to a role that denies this tenant",
    );
  }
  await assert.rejects(t.sandbox({ connectionIds: [id] }), (error) => {
    assert.ok(isBeyondError(error, "conflict"), String(error));
    assert.equal(error.connectionId, id);
    return true;
  });
});

function checkRequiredCreate(
  seen: readonly { method: string; path: string }[],
  id: string,
  minimumReads = 1,
): void {
  const detail = `/v1/sandboxes/${id}`;
  const posts = seen.filter(({ method, path }) =>
    method === "POST" && path === "/v1/sandboxes"
  );
  assert.equal(posts.length, 1);
  const reads = seen.filter(({ method, path }) =>
    method === "GET" && path.split("?")[0] === detail
  );
  assert.ok(reads.length >= minimumReads);
  for (const read of reads) assert.equal(read.path, `${detail}?wait=ready`);
  for (const { method, path } of seen) {
    assert.notEqual(method, "DELETE");
    assert.doesNotMatch(path, /^\/v1\/(connections|integrations)\b/);
  }
}

e2e(
  "a replay after unlink names the missing installation and keeps the original sandbox",
  async (t) => {
    const id = process.env["BEYOND_E2E_AWS_CONNECTION_ID"];
    if (!id) {
      skip("set BEYOND_E2E_AWS_CONNECTION_ID to a test role for this tenant");
    }
    const request = {
      ...t.owned,
      name: t.name("replay"),
      idempotencyKey: randomUUID(),
      connectionIds: [id],
    };
    const sandbox = await t.beyond.sandboxes.create(request);
    await sandbox.connections.unlink(id);
    await using watch = await proxy(() => "pass");
    const replay = t.client({ baseUrl: watch.url });
    await assert.rejects(
      replay.sandboxes.create({ ...request, waitTimeoutMs: 4000 }),
      (error) => {
        assert.ok(isBeyondError(error, "start_failed"), String(error));
        assert.equal(error.connectionId, id);
        assert.equal(error.sandboxId, sandbox.id);
        return true;
      },
    );
    checkRequiredCreate(watch.seen, sandbox.id);
    // A custom TypeScript fetch can finish reading the answer, then return
    // it after the deadline. An answered failure must keep both IDs.
    if (!PYTHON) {
      const late = t.client({
        fetch: slowReply(new RegExp(`^/v1/sandboxes/${sandbox.id}$`), 3100),
      });
      const start = performance.now();
      await assert.rejects(
        late.sandboxes.create({ ...request, waitTimeoutMs: 3000 }),
        (error) => {
          assert.ok(performance.now() - start >= 3000);
          assert.ok(isBeyondError(error, "start_failed"), String(error));
          assert.equal(error.connectionId, id);
          assert.equal(error.sandboxId, sandbox.id);
          return true;
        },
      );
    }
    await sandbox.refresh();
    assert.equal(sandbox.state.status, "active");
    assert.deepEqual((await sandbox.connections.list().page()).items, []);
  },
);

e2e(
  "both clouds are installed before use and losing one stops a keyed replay",
  async (t) => {
    const aws = process.env["BEYOND_E2E_AWS_CONNECTION_ID"];
    const google = process.env["BEYOND_E2E_GCP_CONNECTION_ID"];
    if (!aws || !google) {
      skip("set BEYOND_E2E_AWS_CONNECTION_ID and BEYOND_E2E_GCP_CONNECTION_ID");
    }
    const trust = (id: string) =>
      t.beyond.api.GET("/v1/connections/{connection_id}/trust", {
        params: { path: { connection_id: id } },
      });
    const role = await trust(aws);
    const provider = await trust(google);
    assert.ok(role.issuer.length > 0);
    assert.equal(provider.issuer, role.issuer);
    assert.match(role.principal, /^arn:[^:]+:iam::/);
    assert.ok(
      provider.audience.startsWith("https://iam.googleapis.com/projects/"),
    );
    const request = {
      ...t.owned,
      name: t.name("clouds"),
      idempotencyKey: randomUUID(),
      connectionIds: [google, aws],
    };
    const sandbox = await t.beyond.sandboxes.create(request);
    for (const id of request.connectionIds) {
      const route = sandbox.state.outbound?.brokered.find((item) =>
        item.source === "connection" && item.connectionId === id
      );
      assert.equal(route?.status, "ready");
    }
    const files = await inside(
      sandbox,
      "test -s ~/.aws/credentials && test -s ~/.config/beyond/gcp-access-token",
    );
    assert.equal(files.exitCode, 0);
    await sandbox.connections.unlink(google);
    await using watch = await proxy(() => "pass");
    const replay = t.client({ baseUrl: watch.url });
    await assert.rejects(
      replay.sandboxes.create({ ...request, waitTimeoutMs: 4000 }),
      (error) => {
        assert.ok(isBeyondError(error, "start_failed"), String(error));
        assert.equal(error.connectionId, google);
        assert.equal(error.sandboxId, sandbox.id);
        return true;
      },
    );
    checkRequiredCreate(watch.seen, sandbox.id);
    const linked = await sandbox.connections.list().page();
    assert.deepEqual(linked.items.map((entry) => entry.id), [aws]);
  },
);

e2e("an unknown cloud name cannot start a sandbox", async (t) => {
  const request = { ...t.owned, connections: [`missing-${randomUUID()}`] };
  await using watch = await proxy(() => "pass");
  const client = t.client({ baseUrl: watch.url });
  await assert.rejects(client.sandboxes.create(request), notFound);
  assert.deepEqual(
    watch.seen.filter(({ path }) =>
      /^\/v1\/(sandboxes|connections|integrations)\b/.test(path)
    )
      .map(({ method, path }) => `${method} ${path}`),
    ["POST /v1/sandboxes"],
  );
});

e2e(
  "a mixed cloud selector is refused before a request",
  { sandboxes: 0 },
  async (t) => {
    const before = t.requests.length;
    for (const ids of [[], [UNKNOWN]]) {
      // Dynamic input exercises the runtime check as well as typed callers.
      const selectors: Record<string, readonly string[]> = {
        connectionIds: ids,
        connections: ["staging"],
      };
      await assert.rejects(
        async () =>
          await t.beyond.sandboxes.create({ ...t.owned, ...selectors }),
        (error) => isBeyondError(error, "bad_input"),
      );
    }
    assert.equal(t.requests.length, before);
  },
);

e2e(
  "named cloud connections wait for both pinned IDs without a lookup",
  async (t) => {
    const aws = process.env["BEYOND_E2E_AWS_CONNECTION_ID"];
    const google = process.env["BEYOND_E2E_GCP_CONNECTION_ID"];
    if (!aws || !google) {
      skip(
        "set BEYOND_E2E_AWS_CONNECTION_ID and BEYOND_E2E_GCP_CONNECTION_ID to named connections",
      );
    }
    const names: string[] = [];
    const listing = await Array.fromAsync(t.beyond.connections.list());
    for (const id of [aws, google]) {
      const connection = await t.beyond.connections.get(id);
      assert.ok("name" in connection && typeof connection.name === "string");
      names.push(connection.name);
      const item = listing.find((entry) => entry.id === id);
      assert.ok(item && "name" in item);
      assert.equal(item.name, connection.name);
    }
    const request = {
      ...t.owned,
      name: t.name("named"),
      idempotencyKey: randomUUID(),
      connections: names,
    };
    await using watch = await proxy(() => "pass");
    const sandbox = await t.client({ baseUrl: watch.url }).sandboxes.create(
      request,
    );
    checkRequiredCreate(watch.seen, sandbox.id);
    for (const id of [aws, google]) {
      assert.equal(
        sandbox.state.outbound?.brokered.find((entry) =>
          entry.source === "connection" && entry.connectionId === id
        )?.status,
        "ready",
      );
    }
    assert.equal(
      (await inside(
        sandbox,
        "test -s ~/.aws/credentials && test -s ~/.config/beyond/gcp-access-token",
      )).exitCode,
      0,
    );
    await sandbox.connections.unlink(aws);
    await using replay = await proxy(() => "pass");
    await assert.rejects(
      t.client({ baseUrl: replay.url }).sandboxes.create({
        ...request,
        connections: names.toReversed(),
      }),
      (error) => {
        assert.ok(isBeyondError(error, "start_failed"));
        assert.equal(error.sandboxId, sandbox.id);
        assert.equal(error.connectionId, aws);
        return true;
      },
    );
    checkRequiredCreate(replay.seen, sandbox.id);
    await sandbox.refresh();
    assert.equal(sandbox.state.status, "active");
    const linked = await sandbox.connections.list().page();
    assert.deepEqual(linked.items.map((entry) => entry.id), [google]);
  },
);

e2e(
  "losing a readiness reply retries the read without creating again",
  async (t) => {
    const id = process.env["BEYOND_E2E_AWS_CONNECTION_ID"];
    if (!id) skip("set BEYOND_E2E_AWS_CONNECTION_ID to a trusted role");
    let reads = 0;
    await using lossy = await proxy(({ method, path }) => {
      if (method === "GET" && path.endsWith("?wait=ready") && ++reads === 1) {
        return "lose-reply";
      }
      return "pass";
    });
    const client = t.client({ baseUrl: lossy.url, maxRetries: 0 });
    const sandbox = await client.sandboxes.create({
      ...t.owned,
      connectionIds: [id],
    });
    checkRequiredCreate(lossy.seen, sandbox.id, 2);
    assert.equal(
      (await inside(sandbox, "test -s ~/.aws/credentials")).exitCode,
      0,
    );
  },
);

e2e(
  "a readiness timeout names the connection and preserves an earlier create",
  async (t) => {
    const id = process.env["BEYOND_E2E_AWS_CONNECTION_ID"];
    if (!id) skip("set BEYOND_E2E_AWS_CONNECTION_ID to a trusted role");
    const request = {
      ...t.owned,
      name: t.name("deadline"),
      idempotencyKey: randomUUID(),
      connectionIds: [id],
    };
    const sandbox = await t.beyond.sandboxes.create(request);
    const target = `/v1/sandboxes/${sandbox.id}?wait=ready`;
    await using down = await proxy(({ path }) =>
      path === target ? "cut" : "pass"
    );
    const client = t.client({ baseUrl: down.url, maxRetries: 0 });
    const start = performance.now();
    await assert.rejects(
      client.sandboxes.create({ ...request, waitTimeoutMs: 3000 }),
      (error) => {
        assert.ok(isBeyondError(error, "wait_timeout"), String(error));
        assert.equal(error.connectionId, id);
        assert.deepEqual(error.sandboxIds, [sandbox.id]);
        return true;
      },
    );
    const elapsed = performance.now() - start;
    assert.ok(elapsed >= 2900 && elapsed < 10000, `elapsed ${elapsed}ms`);
    checkRequiredCreate(down.seen, sandbox.id, 2);
    await sandbox.refresh();
    assert.equal(sandbox.state.status, "active");
  },
);

e2e(
  "a timed out required create with an automatic key keeps the sandbox",
  async (t) => {
    const id = process.env["BEYOND_E2E_AWS_CONNECTION_ID"];
    if (!id) skip("set BEYOND_E2E_AWS_CONNECTION_ID to a trusted role");
    await using down = await proxy(({ path }) =>
      path.endsWith("?wait=ready") ? "cut" : "pass"
    );
    const client = t.client({ baseUrl: down.url, maxRetries: 0 });
    let kept: string | undefined;
    const start = performance.now();
    await assert.rejects(
      client.sandboxes.create({
        ...t.owned,
        connectionIds: [id],
        waitTimeoutMs: 6000,
      }),
      (error) => {
        assert.ok(isBeyondError(error, "wait_timeout"), String(error));
        assert.equal(error.connectionId, id);
        assert.equal(error.sandboxIds.length, 1);
        [kept] = error.sandboxIds;
        return true;
      },
    );
    const elapsed = performance.now() - start;
    assert.ok(elapsed >= 5900 && elapsed < 13000, `elapsed ${elapsed}ms`);
    assert.ok(kept);
    checkRequiredCreate(down.seen, kept, 2);
    const found = await t.beyond.sandboxes.connect(kept);
    assert.equal(found.state.status, "active");
  },
);

e2e(
  "a paused replay is a lifecycle failure and names no cloud connection",
  async (t) => {
    const id = process.env["BEYOND_E2E_AWS_CONNECTION_ID"];
    if (!id) skip("set BEYOND_E2E_AWS_CONNECTION_ID to a trusted role");
    const request = {
      ...t.owned,
      name: t.name("paused"),
      idempotencyKey: randomUUID(),
      connectionIds: [id],
    };
    const sandbox = await t.beyond.sandboxes.create(request);
    await sandbox.pause();
    await assert.rejects(t.beyond.sandboxes.create(request), (error) => {
      assert.ok(isBeyondError(error, "start_failed"), String(error));
      assert.equal(error.sandboxId, sandbox.id);
      assert.equal(error.connectionId, undefined);
      assert.match(error.message, /paused/i);
      return true;
    });
    await sandbox.refresh();
    assert.equal(sandbox.state.status, "paused");
  },
);
