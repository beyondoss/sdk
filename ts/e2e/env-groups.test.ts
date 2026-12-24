// Variables shared across a project.
import { type EnvEvent, isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { changed, e2e, lost, output, ready } from "./kit/index.ts";
import { defaultApp, made, received, secret } from "./kit/variables.ts";

e2e("a sandbox takes a group's secrets and settings", async (t) => {
  const appId = await defaultApp(t.beyond);
  const group = t.name("env");
  const shared = made();
  await t.beyond.envGroups.replace(group, {
    SHARED: secret(shared),
    REGION: { value: "west", secret: false },
  });
  // The group went to the project that a create without `appId` lands in.
  const groups = await t.beyond.envGroups.list({ appId });
  assert.ok(groups.some((g) => g.name === group));
  // Looked up once, however many calls need it; `appId` needs no lookup.
  await t.beyond.envGroups.get(group);
  assert.equal(
    t.requests.filter((r) => r === "GET /v1/apps/default").length,
    1,
  );
  const sandbox = await t.sandbox({
    envVars: {
      TEAM: { from: `groups.${group}.SHARED` },
      FROM_GROUP: { value: `\${{ groups.${group}.REGION }}`, secret: false },
    },
  });
  assert.equal(sandbox.state.appId, appId);
  assert.equal(await received(sandbox, "TEAM", shared), "200");
  assert.equal(await output(sandbox, "printf %s \"$FROM_GROUP\""), "west");
  await assert.rejects(
    t.client().sandboxes.create({
      ...t.owned,
      envVars: {
        LEAK: { value: `\${{ groups.${group}.SHARED }}`, secret: false },
      },
    }),
    (e) =>
      isBeyondError(e, "invalid_env_var") && e.reason === "secret_in_setting",
  );
});

e2e("a shared group in use cannot be deleted", async (t) => {
  const group = t.name("env");
  await t.beyond.envGroups.replace(group, { SHARED: secret() });
  const sandbox = await t.sandbox({
    envVars: { TEAM: { from: `groups.${group}.SHARED` } },
  });
  await assert.rejects(t.beyond.envGroups.delete(group), (error) => {
    assert.ok(isBeyondError(error, "conflict"), String(error));
    assert.ok(error.message.includes(sandbox.name), error.message);
    return true;
  });
});

e2e(
  "a delete whose answer is lost still says it worked",
  { sandboxes: 0 },
  async (t) => {
    const group = t.name("env");
    let tries = 0;
    const beyond = t.client({
      fetch: async (input, init) => {
        const response = await fetch(input, init);
        if (init?.method !== "DELETE") return response;
        tries++;
        return tries === 1 ? await lost(response) : response;
      },
    });
    await beyond.envGroups.replace(group, { A: secret() });
    await beyond.envGroups.delete(group);
    assert.equal(tries, 2);
    await assert.rejects(
      beyond.envGroups.delete(group),
      (e) => isBeyondError(e, "not_found"),
    );
  },
);

e2e(
  "a group can be read, changed and removed, never its values",
  { sandboxes: 0 },
  async ({ beyond, name }) => {
    const group = name("edit");
    const key = made();
    await beyond.envGroups.replace(group, { A: secret(key) });
    await beyond.envGroups.setAll(group, {
      B: { value: "b", secret: false },
    });
    await beyond.envGroups.set(group, "A", secret());
    const read = await beyond.envGroups.get(group);
    assert.equal(read.vars["A"]?.generation, 2n);
    assert.equal(read.vars["B"]?.secret, false);
    assert.ok(
      (await beyond.envGroups.list()).some((g) => g.name === group),
    );
    assert.ok(!JSON.stringify(read, (_, v) => String(v)).includes(key));
    // Each write route takes a URL secret and a reference between settings,
    // and counts its own version.
    await beyond.envGroups.setAll(group, {
      U: { ...secret(), inUrl: true },
      R: { value: "r-${{ self.B }}", secret: false },
    });
    await beyond.envGroups.setAll(group, {
      U: { ...secret(), inUrl: true },
    });
    await beyond.envGroups.set(group, "V", { ...secret(), inUrl: true });
    await beyond.envGroups.set(group, "S", {
      value: "s-${{ self.B }}",
      secret: false,
    });
    const more = (await beyond.envGroups.get(group)).vars;
    for (const each of ["U", "V"]) {
      const url = more[each];
      assert.ok(url?.secret === true && url.inUrl, each);
    }
    assert.deepEqual(
      [more["U"]?.generation, more["R"]?.refs, more["S"]?.refs],
      [2n, ["self.B"], ["self.B"]],
    );
    const other = name("whole");
    const made2 = await beyond.envGroups.replace(other, {
      U: { ...secret(), inUrl: true },
      B: { value: "b", secret: false },
      R: { value: "r-${{ self.B }}", secret: false },
    });
    const url = made2.vars["U"];
    assert.ok(url?.secret === true && url.inUrl);
    assert.deepEqual(made2.vars["R"]?.refs, ["self.B"]);
    await beyond.envGroups.delete(other);
    for (const extra of ["U", "R", "V", "S"]) {
      await beyond.envGroups.unset(group, extra);
    }

    await beyond.envGroups.unset(group, "B");
    const left = await beyond.envGroups.get(group);
    // A secret that was removed stays listed, as deleted.
    assert.deepEqual(
      Object.entries(left.vars).filter(([, v]) => !v.revoked).map(([k]) => k),
      ["A"],
    );
    await assert.rejects(
      beyond.envGroups.set(group, "C", {
        value: "${{ self.A }}",
        secret: false,
      }),
      (e) =>
        isBeyondError(e, "invalid_env_var")
        && e.reason === "secret_in_setting",
    );

    const events: EnvEvent[] = [];
    for await (
      const event of beyond.envEvents.list({ groupId: left.id })
    ) events.push(event);
    assert.ok(events.some((e) => e.action === "set" && e.key === "A"));
    assert.ok(events.some((e) => e.action === "delete" && e.key === "B"));

    await beyond.envGroups.delete(group);
    await assert.rejects(
      beyond.envGroups.get(group),
      (e) => isBeyondError(e, "not_found"),
    );
  },
);

e2e(
  "a fork takes a group value, a reference and a URL secret",
  { sandboxes: 2 },
  async (t) => {
    const appId = await defaultApp(t.beyond);
    const group = t.name("env");
    const shared = made();
    await t.beyond.envGroups.replace(
      group,
      { SHARED: secret(shared) },
      { appId },
    );
    const source = await t.sandbox({
      appId,
      envVars: { PORT: { value: "8080", secret: false } },
    });
    await using forks = await source.fork({
      ttlSeconds: 600,
      envVars: {
        TEAM: { from: `groups.${group}.SHARED` },
        SELF: { value: "port-${{ self.PORT }}", secret: false },
        IN_URL: { ...secret(), inUrl: true },
      },
    });
    const [child] = forks;
    await ready(child);
    assert.equal(await received(child, "TEAM", shared), "200");
    assert.equal(await output(child, "printf %s \"$SELF\""), "port-8080");
    const { vars } = await child.env.list();
    // The API names the group by its ID.
    assert.match(vars["TEAM"]?.from ?? "", /^groups\.[a-z0-9]+\.SHARED$/);
    const url = vars["IN_URL"];
    assert.ok(url?.secret === true && url.inUrl);
    assert.deepEqual(vars["SELF"]?.refs, ["self.PORT"]);
  },
);

e2e(
  "a default project that cannot be found is said, and looked up again",
  { sandboxes: 0 },
  async (t) => {
    let asked = 0;
    const stop = new AbortController();
    const reason = new Error("enough");
    const client = t.client({
      fetch: async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input);
        const response = await fetch(input, init);
        if (url.pathname !== "/v1/apps/default") return response;
        asked++;
        // What the API says of a key with no access to the project.
        if (asked === 1) {
          return Response.json(
            {
              error: { code: "unauthorized", message: "no" },
              code: "unauthorized",
            },
            { status: 403 },
          );
        }
        if (asked === 2) return await changed(response, () => ({ id: 5 }));
        stop.abort(reason);
        return response;
      },
    });
    await assert.rejects(
      client.envGroups.list(),
      (e) => isBeyondError(e, "not_found") && e.message.includes("appId"),
    );
    await assert.rejects(
      client.envGroups.list(),
      (e) => isBeyondError(e, "protocol"),
    );
    await assert.rejects(
      client.envGroups.list({ signal: stop.signal }),
      (e) => e === reason,
    );
    // Giving up did not end the lookup.
    await client.envGroups.list();
    assert.equal(asked, 3);
  },
);
