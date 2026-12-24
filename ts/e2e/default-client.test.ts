// The collections of the default client, configured from the environment.
import {
  beyond,
  Build,
  isBeyondError,
  type OwnedSandbox,
  Sandbox,
  Snapshot,
  Template,
} from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { all, e2e, eventually } from "./kit/index.ts";

// The default client is not watched by the kit, so each of these removes what
// it makes itself.
e2e("Sandbox creates and lists on the default client", async (t) => {
  let made: OwnedSandbox | undefined;
  t.defer(() => made?.delete());
  made = await Sandbox.create(t.owned);
  const listed = await all(Sandbox.list({ labels: t.owned.labels }));
  assert.deepEqual(listed.map((s) => s.id), [made.id]);
  assert.equal((await Sandbox.connect(made.id)).name, made.name);
});

e2e(
  "Template, Build and Snapshot work on the default client",
  { sandboxes: 1 },
  async (t) => {
    const name = t.name("default-client");
    let templateId: string | undefined;
    t.defer(async () => {
      for await (const template of Template.list({ search: name })) {
        await Template.delete(template.id);
      }
    });
    const build = await Template.build(name, { setup: "true" });
    templateId = build.templateId;
    assert.equal((await Template.get(templateId)).name, name);
    assert.equal((await Build.get(build.id)).number, 1);
    const second = await Build.start(name, { setup: "true" });
    await second.wait();
    const builds = await all(Build.list(templateId));
    assert.deepEqual(builds.map((b) => b.number), [2, 1]);
    assert.equal((await Snapshot.get(build.snapshotId)).buildId, build.id);
    const [newest] = await all(Snapshot.list({ template: name }));
    assert.equal(newest?.template, name);
    await Template.delete(templateId);
    await eventually(() =>
      assert.rejects(
        Template.get(build.templateId),
        (e) => isBeyondError(e, "not_found"),
      )
    );
  },
);

e2e("beyond reaches every collection", { sandboxes: 0 }, async () => {
  assert.ok((await beyond.limits.list()).length > 0);
  await beyond.sandboxes.list({ limit: 1 }).page();
  await beyond.snapshots.list({ limit: 1 }).page();
  await beyond.templates.list({ limit: 1 }).page();
  await beyond.envGroups.list();
  await beyond.connections.list().page();
  await assert.rejects(
    beyond.builds.get("zzzzzzzzzzzz"),
    (e) => isBeyondError(e, "not_found"),
  );
  await beyond.envEvents.list({ groupId: "zzzzzzzzzzzz" }).page()
    .catch((e: unknown) => assert.ok(isBeyondError(e, "not_found")));
  await beyond.logs.search({ sandboxId: "zzzzzzzzzzzz" }).page()
    .catch((e: unknown) => assert.ok(isBeyondError(e, "not_found")));
  assert.throws(
    () => beyond.repos.branches("any"),
    (e) => isBeyondError(e, "not_implemented"),
  );
  assert.ok((await beyond.api.GET("/v1/apps")).data.length > 0);
});
