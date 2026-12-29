// Linked accounts. A tenant static connector needs no interactive sign-in.
import { Beyond, isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { inspect } from "node:util";
import { e2e, proxy } from "./kit/index.ts";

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
    // The current version cannot be deleted. Every run publishes the same
    // manifest, so only one version persists and each connection is disposable.
    const connector = "e2e-sandbox-link";
    await api.POST("/v1/connectors", {
      body: {
        schema: 1,
        slug: connector,
        name: "Sandbox link test",
        auth: "static",
        hosts: [{ host: "link.example.com", present: { scheme: "bearer" } }],
        scopes: [],
      },
    });
    const { connection } = await api.POST(
      "/v1/integrations/{connector}/install",
      {
        params: { path: { connector } },
        body: { display_name: t.name("linked"), secret_value: randomUUID() },
      },
    );
    assert.ok(connection !== undefined);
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
