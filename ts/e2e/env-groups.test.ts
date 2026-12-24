// Variables shared across a project.
import { type EnvEvent, isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { e2e, output, ready } from "./kit/index.ts";
import { defaultApp, made, received, secret } from "./kit/variables.ts";

e2e("a sandbox takes a group's secrets and settings", async (t) => {
  const appId = await defaultApp(t.beyond);
  const group = t.name("env");
  const shared = made();
  await t.beyond.envGroups.replace(appId, group, {
    SHARED: secret(shared),
    REGION: { value: "west", secret: false },
  });
  const sandbox = await t.sandbox({
    appId,
    envVars: {
      TEAM: { from: `groups.${group}.SHARED` },
      FROM_GROUP: { value: `\${{ groups.${group}.REGION }}`, secret: false },
    },
  });
  assert.equal(await received(sandbox, "TEAM", shared), "200");
  assert.equal(await output(sandbox, "printf %s \"$FROM_GROUP\""), "west");
});

e2e("a shared group in use cannot be deleted", async (t) => {
  const appId = await defaultApp(t.beyond);
  const group = t.name("env");
  await t.beyond.envGroups.replace(appId, group, { SHARED: secret() });
  const sandbox = await t.sandbox({
    appId,
    envVars: { TEAM: { from: `groups.${group}.SHARED` } },
  });
  await assert.rejects(t.beyond.envGroups.delete(appId, group), (error) => {
    assert.ok(isBeyondError(error, "conflict"), String(error));
    assert.ok(error.message.includes(sandbox.name), error.message);
    return true;
  });
});

e2e(
  "a group can be read, changed and removed, never its values",
  { sandboxes: 0 },
  async ({ beyond, name }) => {
    const appId = await defaultApp(beyond);
    const group = name("edit");
    const key = made();
    await beyond.envGroups.replace(appId, group, { A: secret(key) });
    await beyond.envGroups.setAll(appId, group, {
      B: { value: "b", secret: false },
    });
    await beyond.envGroups.set(appId, group, "A", secret());
    const changed = await beyond.envGroups.get(appId, group);
    assert.equal(changed.vars["A"]?.generation, 2n);
    assert.equal(changed.vars["B"]?.secret, false);
    assert.ok(
      (await beyond.envGroups.list(appId)).some((g) => g.name === group),
    );
    assert.ok(!JSON.stringify(changed, (_, v) => String(v)).includes(key));
    await beyond.envGroups.unset(appId, group, "B");
    const left = await beyond.envGroups.get(appId, group);
    assert.deepEqual(Object.keys(left.vars), ["A"]);
    await assert.rejects(
      beyond.envGroups.set(appId, group, "C", {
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

    await beyond.envGroups.delete(appId, group);
    await assert.rejects(
      beyond.envGroups.get(appId, group),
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
    await t.beyond.envGroups.replace(appId, group, { SHARED: secret(shared) });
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
