// Every operation that has no method of its own, through `beyond.api`: its
// effect where the key can make and remove the thing, else its refusal. The
// list of operations comes from specs/coverage.json, which
// scripts/coverage.mts holds to the spec, so a new one fails here until it is
// called. Deletes and changes of what this test did not make use an ID that
// does not exist.
import { type ErrorCode, isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { operationsCalled } from "../../scripts/e2e-coverage.mts";
import { installConnection } from "./kit/connection.ts";
import { e2e, type TestContext } from "./kit/index.ts";
import { PYTHON, SDK } from "./kit/mode.ts";

/** An ID that nothing has. */
const none = "zzzzzzzzzzzz";

/** Lines of specs/coverage.json that say `beyond.api` is the way. */
function operationsWithoutAMethod(): string[] {
  const coverage: unknown = JSON.parse(
    readFileSync("specs/coverage.json", "utf8"),
  );
  assert.ok(
    typeof coverage === "object" && coverage !== null && "platform" in coverage
      && typeof coverage.platform === "object" && coverage.platform !== null,
  );
  return Object.entries(coverage.platform)
    .filter(([, entry]) => entry === "api")
    .map(([name]) => name);
}

/** `call` is refused with this code and status, and says what to do. */
async function refused(
  code: ErrorCode,
  status: number,
  call: Promise<unknown>,
  says?: RegExp,
): Promise<void> {
  await assert.rejects(call, (error) => {
    assert.ok(isBeyondError(error, code), `${code}: ${String(error)}`);
    assert.equal(error.name, "BeyondError");
    assert.equal(error.status, status, String(error));
    assert.equal(error.retryable, false, String(error));
    assert.ok(error.hint.length > 0);
    if (says !== undefined) assert.match(error.message, says);
    return true;
  });
}

const notFound = (call: Promise<unknown>) => refused("not_found", 404, call);
const unauthorized = (call: Promise<unknown>) =>
  refused("unauthorized", 403, call);

/** Removes once: when the test says so, or after it if it never got there. */
function removal(
  t: TestContext,
  remove: () => Promise<unknown>,
): () => Promise<void> {
  let removed = false;
  const once = async () => {
    if (removed) return;
    await remove();
    removed = true;
  };
  t.defer(once);
  return once;
}

async function app(t: TestContext, word: string) {
  const { api } = t.beyond;
  const made = await api.POST("/v1/apps", { body: { name: t.name(word) } });
  const params = { path: { app_id: made.id } };
  return {
    made,
    params,
    remove: removal(t, () => api.DELETE("/v1/apps/{app_id}", { params })),
  };
}

async function apps(t: TestContext): Promise<void> {
  const { api } = t.beyond;
  const { made, params, remove } = await app(t, "app");
  assert.deepEqual(await api.GET("/v1/apps/{app_id}", { params }), made);
  const listed = await api.GET("/v1/apps", {
    params: { query: { sort_by: "-created_at" } },
  });
  assert.ok(listed.data.some((each) => each.id === made.id));
  await api.PATCH("/v1/apps/{app_id}", {
    params,
    body: { name: made.name, description: "changed" },
  });
  const changed = await api.GET("/v1/apps/{app_id}", { params });
  assert.equal(changed.description, "changed");

  await api.GET("/v1/apps/{app_id}/env-names", { params });
  const members = () => api.GET("/v1/apps/{app_id}/members", { params });
  assert.deepEqual((await members()).data, []);
  // Accounts that do not exist are dropped with no error.
  assert.deepEqual(
    await api.POST("/v1/apps/{app_id}/members", {
      params,
      body: { account_ids: [none] },
    }),
    [],
  );
  assert.deepEqual((await members()).data, []);
  const member = { path: { app_id: made.id, member_id: none } };
  const one = "/v1/apps/{app_id}/members/{member_id}";
  await notFound(api.GET(one, { params: member }));
  await notFound(api.PUT(one, { params: member, body: { role: "viewer" } }));
  await notFound(api.DELETE(one, { params: member }));

  await remove();
  // Gone, and said to be forbidden rather than not found.
  await unauthorized(api.GET("/v1/apps/{app_id}", { params }));
}

async function apiKeys(t: TestContext): Promise<void> {
  const { api } = t.beyond;
  const permissions = await api.GET("/v1/permissions");
  assert.ok(permissions.data.some((each) => each.name === "member.list"));
  const own = await api.GET("/v1/api-keys/current");

  const made = await api.POST("/v1/api-keys", {
    body: {
      name: t.name("key"),
      role: "member",
      expires_at: new Date(Date.now() + 600_000).toISOString(),
    },
  });
  const params = { path: { api_key_id: made.id } };
  const remove = removal(
    t,
    () => api.DELETE("/v1/api-keys/{api_key_id}", { params }),
  );
  // Not printed by a failed assertion: only its owner's name is compared.
  const theirs = t.client({ apiKey: made.key, maxRetries: 0 });
  assert.equal(
    (await theirs.api.GET("/v1/api-keys/current")).id,
    made.id,
  );
  assert.notEqual(made.id, own.id);
  const read = await api.GET("/v1/api-keys/{api_key_id}", { params });
  assert.equal(read.name, made.name);
  assert.ok(!("key" in read), "the key is shown again");
  const listed = await api.GET("/v1/api-keys", {
    params: { query: { sort_by: "-created_at" } },
  });
  assert.ok(listed.data.some((each) => each.id === made.id));
  await editedKey(t);
  await spending(t);
  await remove();
  // A revoked key is told it is not found, as the spec says it may be.
  await notFound(theirs.api.GET("/v1/api-keys/current"));
  await unauthorized(api.GET("/v1/api-keys/{api_key_id}", { params }));
}

/** Spending is not in a role: a key has it only when it is named. */
async function spending(t: TestContext): Promise<void> {
  const { api } = t.beyond;
  const made = await api.POST("/v1/api-keys", {
    body: {
      name: t.name("no-spend"),
      permissions: ["api_key.create"],
      expires_at: new Date(Date.now() + 600_000).toISOString(),
    },
  });
  const params = { path: { api_key_id: made.id } };
  const remove = removal(
    t,
    () => api.DELETE("/v1/api-keys/{api_key_id}", { params }),
  );
  const theirs = t.client({ apiKey: made.key, maxRetries: 0 }).api;
  await refused(
    "unauthorized",
    403,
    theirs.POST("/v1/api-keys", {
      body: {
        name: t.name("spender"),
        permissions: ["billing.spend"],
        expires_at: new Date(Date.now() + 600_000).toISOString(),
      },
    }),
    /billing\.spend/,
  );
  await remove();
}

/** A key's new name and permissions hold for the next call made with it. */
async function editedKey(t: TestContext): Promise<void> {
  const { api } = t.beyond;
  const made = await api.POST("/v1/api-keys", {
    body: {
      name: t.name("narrow"),
      permissions: ["app.list"],
      expires_at: new Date(Date.now() + 600_000).toISOString(),
    },
  });
  const params = { path: { api_key_id: made.id } };
  const remove = removal(
    t,
    () => api.DELETE("/v1/api-keys/{api_key_id}", { params }),
  );
  const theirs = t.client({ apiKey: made.key, maxRetries: 0 }).api;
  await theirs.GET("/v1/apps");
  await unauthorized(theirs.GET("/v1/domains"));

  const name = t.name("renamed");
  const changed = await api.PATCH("/v1/api-keys/{api_key_id}", {
    params,
    body: { name, permissions: ["domain.list"] },
  });
  assert.equal(changed.name, name);
  assert.ok(changed.permissions?.includes("domain.list"));
  assert.ok(!changed.permissions?.includes("app.list"));
  assert.ok(!("key" in changed), "the key is shown again");
  const read = await api.GET("/v1/api-keys/{api_key_id}", { params });
  assert.equal(read.name, name);
  assert.deepEqual(read.permissions, changed.permissions);
  await theirs.GET("/v1/domains");
  await unauthorized(theirs.GET("/v1/apps"));
  await remove();
}

async function domains(t: TestContext): Promise<void> {
  const { api } = t.beyond;
  const hostname = `${t.name("domain")}.example.com`;
  const made = await api.POST("/v1/domains", { body: { hostname } });
  const params = { path: { domain_id: made.id } };
  const remove = removal(
    t,
    () => api.DELETE("/v1/domains/{domain_id}", { params }),
  );
  assert.equal(made.hostname, hostname);
  const read = await api.GET("/v1/domains/{domain_id}", { params });
  assert.equal(read.status, "pending_verification");
  assert.ok(read.dns_records.length > 0);
  const listed = await api.GET("/v1/domains", {
    params: { query: { sort_by: "-created_at" } },
  });
  assert.ok(listed.data.some((each) => each.id === made.id));
  // Nobody can set the record of an example.com name.
  const verified = await api.POST("/v1/domains/{domain_id}/verify", {
    params,
  });
  assert.equal(verified.status, "pending_verification");
  await unauthorized(
    api.POST("/v1/domains/{domain_id}/attach", {
      params,
      body: { service_id: none },
    }),
  );
  const detached = await api.DELETE("/v1/domains/{domain_id}/attach", {
    params,
  });
  assert.ok(!detached.service_id);
  await remove();
  await notFound(api.GET("/v1/domains/{domain_id}", { params }));
}

async function connections(t: TestContext): Promise<void> {
  const { api } = t.beyond;
  const project = await app(t, "linked");
  const made = await installConnection(t);
  const params = { path: { connection_id: made.id } };
  const remove = removal(
    t,
    () => api.DELETE("/v1/connections/{connection_id}", { params }),
  );
  const listed = await api.GET("/v1/connections");
  assert.ok(listed.data.some((each) => each.id === made.id));

  const link = {
    path: { connection_id: made.id, app_id: project.made.id },
  };
  // A static connector has no cloud trust document.
  await notFound(api.GET("/v1/connections/{connection_id}/trust", { params }));
  const read = () => api.GET("/v1/connections/{connection_id}", { params });
  await api.POST("/v1/connections/{connection_id}/apps/{app_id}", {
    params: link,
  });
  assert.deepEqual((await read()).app_ids, [project.made.id]);

  await api.DELETE("/v1/connections/{connection_id}/apps/{app_id}", {
    params: link,
  });
  assert.deepEqual((await read()).app_ids ?? [], []);
  await remove();
  await notFound(read());
  await project.remove();
}

async function missing(t: TestContext): Promise<void> {
  // Check the first refusal. A 404 after a lost DELETE answer counts as
  // success, since the previous attempt may have removed the link.
  const { api } = t.client({ maxRetries: 0 });
  const connection = { path: { connection_id: none, app_id: none } };
  await notFound(
    api.POST("/v1/connections/{connection_id}/apps/{app_id}", {
      params: connection,
    }),
  );
  await notFound(
    api.DELETE("/v1/connections/{connection_id}/apps/{app_id}", {
      params: connection,
    }),
  );
}

async function workspace(t: TestContext): Promise<void> {
  const { api } = t.beyond;
  await api.GET("/v1/env-groups");
  await notFound(api.GET("/v1/env-groups/{group_id}/users", {
    params: { path: { group_id: none } },
  }));
  await api.GET("/v1/notification-channels");
  // No recipient or webhook. Every operation must stop before sending.
  await refused(
    "bad_input",
    400,
    api.POST("/v1/notification-channels", {
      body: { name: t.name("missing"), type: "webhook" },
    }),
  );
  const one = "/v1/notification-channels/{channel_id}";
  const params = { path: { channel_id: none } };
  await notFound(api.GET(one, { params }));
  await notFound(api.PATCH(one, { params, body: { name: t.name("missing") } }));
  await notFound(api.DELETE(one, { params }));
  await notFound(
    api.POST("/v1/notification-channels/{channel_id}/test", { params }),
  );
}

async function connectors(t: TestContext): Promise<void> {
  const { api } = t.beyond;
  // The current version of a connector cannot be deleted, and a connector
  // cannot be either. So the slug is fixed, one version of it stays for good
  // and is made current again, and each run's own version is deleted. Runs of
  // two clients at once must not share it, or one makes the other's current.
  const slug = SDK === "ts" ? "e2e-probe-allops" : `e2e-probe-allops-${SDK}`;
  const manifest = (name: string) => ({
    body: {
      schema: 1,
      slug,
      name,
      auth: "static",
      hosts: [{ host: "api.example.com", present: { scheme: "bearer" } }],
      scopes: [],
    },
  });
  const rest = () => api.POST("/v1/connectors", manifest(slug));
  await rest();
  const made = await api.POST("/v1/connectors", manifest(t.name("connector")));
  const params = { path: { slug, hash: made.hash } };
  const remove = removal(t, async () => {
    await rest();
    await api.DELETE("/v1/connectors/{slug}/versions/{hash}", { params });
  });
  const versions = async () =>
    (await api.GET("/v1/connectors/{slug}/versions", {
      params: { path: { slug } },
    })).data.map((each) => each.hash);
  assert.ok((await versions()).includes(made.hash));
  const listed = await api.GET("/v1/connectors");
  assert.ok(listed.data.some((each) => each.slug === slug && !each.platform));
  await refused(
    "conflict",
    409,
    api.DELETE("/v1/connectors/{slug}/versions/{hash}", { params }),
  );
  await remove();
  assert.ok(!(await versions()).includes(made.hash));
  await notFound(
    api.GET("/v1/connectors/{slug}/versions", {
      params: { path: { slug: t.name("no-connector") } },
    }),
  );
  await notFound(
    api.DELETE("/v1/connectors/{slug}/versions/{hash}", {
      params: { path: { slug, hash: "a".repeat(64) } },
    }),
  );
}

async function integrations(t: TestContext): Promise<void> {
  const { api } = t.beyond;
  const listed = await api.GET("/v1/integrations");
  assert.ok(listed.data.some((each) => each.slug === "sentry"));
  await notFound(
    api.POST("/v1/integrations/{connector}/install", {
      params: { path: { connector: t.name("no-integration") } },
      body: {},
    }),
  );
  await refused(
    "bad_input",
    400,
    api.GET("/v1/integrations/{connector}/callback", {
      params: {
        path: { connector: "sentry" },
        query: { code: "x", state: "x" },
      },
    }),
  );
}

async function mcp(t: TestContext): Promise<void> {
  const { api } = t.beyond;
  const servers = await api.GET("/v1/mcp/servers", {
    params: { query: { limit: 2 } },
  });
  assert.equal(servers.data.length, 2);
  const selector = `ac.e2e/${t.name("rule")}`;
  const query = { kind: "name", selector } as const;
  await api.PUT("/v1/mcp/rules", { body: { effect: "deny", ...query } });
  const remove = removal(
    t,
    () => api.DELETE("/v1/mcp/rules", { params: { query } }),
  );
  const rule = async () =>
    (await api.GET("/v1/mcp/rules")).data.find((each) =>
      each.selector === selector
    );
  assert.equal((await rule())?.effect, "deny");
  await remove();
  assert.equal(await rule(), undefined);
  await notFound(api.DELETE("/v1/mcp/rules", { params: { query } }));
}

async function invites(t: TestContext): Promise<void> {
  const { api } = t.beyond;
  // An invite by link: no address, so no mail is sent. It is never accepted.
  const [made, ...more] = await api.POST("/v1/member-invites", { body: {} });
  assert.ok(made !== undefined && more.length === 0);
  const one = "/v1/member-invites/{member_invite_id}";
  const first = { path: { member_invite_id: made.id } };
  const removeFirst = removal(t, () => api.DELETE(one, { params: first }));
  assert.ok(!made.email);

  // Sending it again replaces it: the old link stops working.
  const again = "/v1/member-invites/{member_invite_id}/resend";
  const sent = await api.POST(again, { params: first });
  const params = { path: { member_invite_id: sent.id } };
  const remove = removal(t, () => api.DELETE(one, { params }));
  assert.notEqual(sent.id, made.id);
  await notFound(api.GET(one, { params: first }));
  await removeFirst();
  assert.equal((await api.GET(one, { params })).role, "member");
  const listed = await api.GET("/v1/member-invites", {
    params: { query: { sort_by: "-created_at" } },
  });
  assert.ok(listed.data.some((each) => each.id === sent.id));
  await api.PUT(one, { params, body: { role: "admin" } });
  assert.equal((await api.GET(one, { params })).role, "admin");
  await remove();
  await notFound(api.GET(one, { params }));

  await notFound(
    api.POST(again, { params: { path: { member_invite_id: none } } }),
  );
  await refused(
    "bad_input",
    400,
    api.POST("/v1/member-invites", {
      body: { invitees: [{ email: "not an address", role: "member" }] },
    }),
  );
  const nobody = { path: { member_invite_id: none } };
  await notFound(api.PUT(one, { params: nobody, body: { role: "member" } }));
  // Deleting what is not there succeeds.
  await api.DELETE(one, { params: nobody });
}

/** The account itself: read, and never changed. */
async function account(t: TestContext): Promise<void> {
  const { api } = t.beyond;
  const { tenant } = await api.GET("/v1/api-keys/current");
  const tenants = await api.GET("/v1/tenants");
  assert.ok(tenants.data.some((each) => each.id === tenant.id));
  const own = { path: { tenant_id: tenant.id } };
  assert.equal(
    (await api.GET("/v1/tenants/{tenant_id}", { params: own })).name,
    tenant.name,
  );
  const other = { path: { tenant_id: none } };
  await unauthorized(api.GET("/v1/tenants/{tenant_id}", { params: other }));
  await unauthorized(
    api.PUT("/v1/tenants/{tenant_id}", {
      params: other,
      body: { name: t.name("t"), display_name: t.name("t"), profile: {} },
    }),
  );

  const members = await api.GET("/v1/members", {
    params: { query: { role: ["owner"] } },
  });
  const [owner] = members.data;
  assert.ok(owner !== undefined);
  const theirs = await api.GET("/v1/tenants/{tenant_id}/members", {
    params: own,
  });
  assert.ok(theirs.data.some((each) => each.id === owner.id));
  const read = await api.GET("/v1/members/{member_id}", {
    params: { path: { member_id: owner.id } },
  });
  assert.equal(read.account_id, owner.account_id);
  const nobody = { path: { member_id: none } };
  const one = "/v1/members/{member_id}";
  await notFound(api.GET(one, { params: nobody }));
  await notFound(api.PUT(one, { params: nobody, body: { role: "member" } }));
  await notFound(api.DELETE(one, { params: nobody }));
}

/**
 * `beyond.api` sends an ordinary GET, with no WebSocket upgrade, so this one
 * operation can only be refused: the realtime socket needs a WebSocket client.
 */
async function socket(t: TestContext): Promise<void> {
  // Python's `beyond.api` has a method for each operation, and none for this.
  if (PYTHON) return;
  await refused("protocol", 400, t.beyond.api.GET("/v1/ws"));
}

e2e(
  "every operation with no method of its own works or is refused through beyond.api",
  { sandboxes: 0 },
  async (t) => {
    const areas = [
      account,
      apiKeys,
      apps,
      connections,
      connectors,
      domains,
      integrations,
      invites,
      mcp,
      missing,
      socket,
      workspace,
    ];
    const results = await Promise.allSettled(areas.map((area) => area(t)));
    const failures = results.flatMap((result, index) => {
      if (result.status === "fulfilled") return [];
      const cause: unknown = result.reason;
      const detail = isBeyondError(cause)
        ? ` (${cause.code}, ${cause.status ?? "no response"})`
        : "";
      return [new Error(`${areas[index]?.name}${detail}`, { cause })];
    });
    if (failures.length > 0) throw new AggregateError(failures);
    const called = new Set(operationsCalled(t.requests));
    assert.deepEqual(
      operationsWithoutAMethod().filter((name) => !called.has(name)),
      // What Python's `beyond.api` cannot call: see `socket`.
      PYTHON ? ["GET /v1/ws"] : [],
      "operations with no method that this test does not call",
    );
  },
);
