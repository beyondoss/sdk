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
const forbidden = (call: Promise<unknown>) => refused("forbidden", 403, call);
const notOffered = (call: Promise<unknown>) =>
  refused("not_implemented", 501, call);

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

/** A webhook connection: the one kind an API key can make by itself. */
async function webhook(t: TestContext, word: string) {
  const { api } = t.beyond;
  const installed = await api.POST("/v1/integrations/{connector}/install", {
    params: { path: { connector: "webhook" } },
    body: { display_name: t.name(word) },
  });
  const made = installed.connection;
  assert.ok(made !== undefined);
  const params = { path: { connection_id: made.id } };
  return {
    installed,
    made,
    params,
    remove: removal(
      t,
      () => api.DELETE("/v1/connections/{connection_id}", { params }),
    ),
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
  await api.PUT("/v1/apps/{app_id}", {
    params,
    body: { name: made.name, description: "changed" },
  });
  const changed = await api.GET("/v1/apps/{app_id}", { params });
  assert.equal(changed.description, "changed");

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

  // A deployment needs a service with changes, and this app has none.
  await refused(
    "conflict",
    409,
    api.POST("/v1/deployments", { body: { app_id: made.id } }),
  );
  const deployments = await api.GET("/v1/deployments", {
    params: { query: { app_id: made.id } },
  });
  assert.deepEqual(deployments.data, []);
  const deployment = { path: { deployment_id: none } };
  await notFound(
    api.GET("/v1/deployments/{deployment_id}", { params: deployment }),
  );
  await notFound(
    api.DELETE("/v1/deployments/{deployment_id}", { params: deployment }),
  );

  const hosted = await api.GET("/v1/services", {
    params: { query: { app_id: made.id } },
  });
  assert.deepEqual(hosted.data, []);
  // The test account's trust tier allows no services.
  await refused(
    "bad_input",
    400,
    api.POST("/v1/services", {
      body: { name: t.name("service"), app_id: made.id },
    }),
    /Trust tier/,
  );

  await remove();
  // Gone, and said to be forbidden rather than not found.
  await unauthorized(api.GET("/v1/apps/{app_id}", { params }));
}

async function services(t: TestContext): Promise<void> {
  const { api } = t.beyond;
  const params = { path: { service_id: none } };
  const keyed = { path: { service_id: none, key: "A" } };
  const value = { secret: false, refs: [] };
  // With no service to be had, each of these is asked of one that is not there.
  for (
    const call of [
      () => api.GET("/v1/services/{service_id}", { params }),
      () => api.DELETE("/v1/services/{service_id}", { params }),
      () => api.GET("/v1/services/{service_id}/discovery", { params }),
      () => api.GET("/v1/services/{service_id}/env", { params }),
      () =>
        api.PATCH("/v1/services/{service_id}/env", {
          params,
          body: { vars: {} },
        }),
      () =>
        api.PUT("/v1/services/{service_id}/env", {
          params,
          body: { vars: {} },
        }),
      () =>
        api.PUT("/v1/services/{service_id}/env/{key}", {
          params: keyed,
          body: { value },
        }),
      () =>
        api.DELETE("/v1/services/{service_id}/env/{key}", { params: keyed }),
      () => api.GET("/v1/services/{service_id}/lifecycle", { params }),
      () => api.POST("/v1/services/{service_id}/restart", { params }),
      () =>
        api.PATCH("/v1/services/{service_id}/revision", { params, body: {} }),
      () => api.GET("/v1/services/{service_id}/revisions", { params }),
      () =>
        api.POST("/v1/services/{service_id}/ssh-cert", {
          params,
          body: {
            public_key:
              "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl",
          },
        }),
      () => api.POST("/v1/services/{service_id}/start", { params }),
      () => api.POST("/v1/services/{service_id}/stop", { params }),
    ]
  ) await unauthorized(call());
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
  const connection = await webhook(t, "connection");
  const { installed, made, params } = connection;
  assert.ok(installed.endpoint_url?.endsWith(made.id));
  assert.ok((installed.secret?.length ?? 0) > 0);
  const listed = await api.GET("/v1/connections");
  assert.ok(listed.data.some((each) => each.id === made.id));

  const link = {
    path: { connection_id: made.id, app_id: project.made.id },
  };
  const read = () => api.GET("/v1/connections/{connection_id}", { params });
  await api.POST("/v1/connections/{connection_id}/apps/{app_id}", {
    params: link,
  });
  assert.deepEqual((await read()).app_ids, [project.made.id]);

  const automation = await api.POST("/v1/automations", {
    body: {
      app_id: project.made.id,
      connection_id: made.id,
      name: t.name("automation"),
      task: "Do nothing.",
      enabled: false,
      event_types: ["webhook.received"],
    },
  });
  const its = { path: { automation_id: automation.id } };
  const removeAutomation = removal(
    t,
    () => api.DELETE("/v1/automations/{automation_id}", { params: its }),
  );
  const get = () => api.GET("/v1/automations/{automation_id}", { params: its });
  assert.equal((await get()).enabled, false);
  const automations = await api.GET("/v1/automations", {
    params: { query: { sort_by: "-created_at" } },
  });
  assert.ok(automations.data.some((each) => each.id === automation.id));
  await api.PATCH("/v1/automations/{automation_id}", {
    params: its,
    body: { task: "Still nothing." },
  });
  assert.equal((await get()).task, "Still nothing.");
  const runs = await api.GET("/v1/automations/{automation_id}/runs", {
    params: its,
  });
  assert.deepEqual(runs.data, []);
  const tried = await api.POST("/v1/automations/{automation_id}/test", {
    params: its,
    body: { limit: 1 },
  });
  assert.equal(tried.evaluated, 0);
  await removeAutomation();
  await notFound(get());

  await api.DELETE("/v1/connections/{connection_id}/apps/{app_id}", {
    params: link,
  });
  assert.deepEqual((await read()).app_ids ?? [], []);
  await connection.remove();
  await notFound(read());
  await project.remove();
}

async function missing(t: TestContext): Promise<void> {
  const { api } = t.beyond;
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
  const automation = { path: { automation_id: none } };
  const one = "/v1/automations/{automation_id}";
  await notFound(api.GET(one, { params: automation }));
  await notFound(api.PATCH(one, { params: automation, body: {} }));
  await notFound(
    api.GET("/v1/automations/{automation_id}/runs", { params: automation }),
  );
  await notFound(
    api.POST("/v1/automations/{automation_id}/test", {
      params: automation,
      body: {},
    }),
  );

  const events = await api.GET("/v1/events", {
    params: { query: { sort_by: "-created_at" } },
  });
  assert.ok(Array.isArray(events.data));
  await notFound(
    api.GET("/v1/events/{event_id}", { params: { path: { event_id: none } } }),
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
  assert.ok(listed.data.some((each) => each.slug === "webhook"));
  await notFound(
    api.POST("/v1/integrations/{connector}/install", {
      params: { path: { connector: t.name("no-integration") } },
      body: {},
    }),
  );
  // What is done with a person signed in.
  await forbidden(api.GET("/v1/integrations/identities"));
  await forbidden(
    api.DELETE(
      "/v1/integrations/identities/{connection_id}/{external_user_id}",
      { params: { path: { connection_id: none, external_user_id: none } } },
    ),
  );
  await forbidden(
    api.POST("/v1/integrations/{connector}/identity", {
      params: { path: { connector: "slack" } },
      body: { connection_id: none },
    }),
  );
  await forbidden(
    api.GET("/v1/integrations/{connector}/identity/callback", {
      params: {
        path: { connector: "slack" },
        query: { code: "x", state: "x" },
      },
    }),
  );
  await refused(
    "bad_input",
    400,
    api.GET("/v1/integrations/{connector}/callback", {
      params: {
        path: { connector: "github" },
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

/** Hosted agents, which the test lab does not run, and their channels. */
async function agents(t: TestContext): Promise<void> {
  const { api } = t.beyond;
  const name = t.name("no-agent");
  assert.ok(Array.isArray((await api.GET("/v1/agents")).data));
  // The spec gives this operation no body, so the agent's archive cannot be
  // sent through `beyond.api`.
  await refused(
    "bad_input",
    400,
    api.PUT("/v1/agents/{name}", {
      params: {
        path: { name },
        header: { "Content-Type": "application/x-tar" },
      },
    }),
    /bundle refused/,
  );
  await notFound(
    api.POST("/v1/agents/{name}/rollback", {
      params: { path: { name } },
      body: {},
    }),
  );
  await notFound(
    api.GET("/v1/agents/{name}/versions", { params: { path: { name } } }),
  );

  const sessions = await api.GET("/v1/agent-sessions");
  assert.ok(Array.isArray(sessions.data));
  const found = await api.GET("/v1/agent-sessions/search", {
    params: { query: { q: name } },
  });
  assert.deepEqual(found.data, []);
  await notOffered(api.POST("/v1/agent-sessions", { body: { agent: name } }));
  await notOffered(
    api.POST("/v1/agent-sessions/tokens", {
      body: { end_user_id: name, ttl_seconds: 60 },
    }),
  );
  await unauthorized(
    api.POST("/v1/agent-sessions/connect", { body: { connector: name } }),
  );
  const connection = { path: { connection_id: none } };
  await unauthorized(
    api.GET("/v1/agent-sessions/connections/{connection_id}/tools", {
      params: connection,
    }),
  );
  await unauthorized(
    api.POST("/v1/agent-sessions/connections/{connection_id}/tools/accept", {
      params: connection,
      body: { offered_hash: none },
    }),
  );

  const params = { path: { session_id: none } };
  const keyed = { path: { session_id: none, key: "A" } };
  const one = "/v1/agent-sessions/{session_id}";
  await notFound(api.GET(one, { params }));
  await api.DELETE(one, { params });
  await notFound(
    api.POST("/v1/agent-sessions/{session_id}/abort", { params }),
  );
  await notFound(api.GET("/v1/agent-sessions/{session_id}/env", { params }));
  await notFound(
    api.PUT("/v1/agent-sessions/{session_id}/env/{key}", {
      params: keyed,
      body: { value: { secret: false, refs: [] } },
    }),
  );
  await notFound(
    api.DELETE("/v1/agent-sessions/{session_id}/env/{key}", {
      params: keyed,
    }),
  );
  await notOffered(
    api.GET("/v1/agent-sessions/{session_id}/events", { params }),
  );
  await notFound(
    api.POST("/v1/agent-sessions/{session_id}/grant", { params }),
  );
  await notOffered(
    api.GET("/v1/agent-sessions/{session_id}/messages", { params }),
  );
  await notFound(
    api.POST("/v1/agent-sessions/{session_id}/messages", {
      params,
      body: { prompt: { text: "Hello." } },
    }),
  );

  assert.ok(Array.isArray((await api.GET("/v1/channels")).data));
  const channel = { path: { channel_id: none } };
  const its = "/v1/channels/{channel_id}";
  await notFound(api.GET(its, { params: channel }));
  await notFound(api.PATCH(its, { params: channel, body: {} }));
  await notFound(api.DELETE(its, { params: channel }));
  await assert.rejects(
    api.POST("/v1/channels", {
      body: {
        agent: name,
        type: "slack",
        credentials: { bot_token: "xoxb-none", signing_secret: "none" },
      },
    }),
    (error) => {
      assert.ok(isBeyondError(error, "agent_not_deployed"), String(error));
      assert.equal(error.status, 404);
      assert.equal(error.retryable, false);
      return true;
    },
  );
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
      agents,
      apiKeys,
      apps,
      connections,
      connectors,
      domains,
      integrations,
      invites,
      mcp,
      missing,
      services,
      socket,
    ];
    const results = await Promise.allSettled(areas.map((area) => area(t)));
    const failures = results.flatMap((result, index) =>
      result.status === "rejected"
        ? [new Error(areas[index]?.name, { cause: result.reason })]
        : []
    );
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
