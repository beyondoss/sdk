import {
  type Beyond,
  isBeyondError,
  type ListBuildsFilter,
  type ListTemplatesFilter,
  type OwnedSandbox,
  type ReadySnapshot,
} from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import {
  all,
  changed,
  e2e,
  eventually,
  inside,
  type TestContext,
} from "./kit/index.ts";

/** A sandbox whose `/root/version` says `text`, saved under `template`. */
async function save(
  sandbox: OwnedSandbox,
  template: string,
  text: string,
  tags: readonly string[] = [],
): Promise<ReadySnapshot> {
  await inside(sandbox, `echo ${text} > /root/version`);
  return await sandbox.snapshot({ mode: "filesystem", template, tags });
}

/** What a start from `from` finds in `/root/version`. */
async function started(
  t: TestContext,
  from: { template: string; appId?: string } | { snapshotId: string },
): Promise<string> {
  await using sandbox = await t.sandbox(from);
  return (await inside(sandbox, "cat /root/version")).stdout.trim();
}

async function templateNamed(beyond: Beyond, name: string) {
  const found = await all(beyond.templates.list({ search: name }));
  const [only] = found;
  assert.ok(only !== undefined && found.length === 1, `${found.length} found`);
  return only;
}

const code = (wanted: Parameters<typeof isBeyondError>[1]) => (e: unknown) =>
  isBeyondError(e, wanted);

e2e(
  "a saved sandbox is a numbered build that starts with its files",
  { sandboxes: 2 },
  async (t) => {
    const source = await t.sandbox();
    const name = t.name("saved");
    await inside(source, "echo first > /root/version");
    const saved = await source.snapshot({
      mode: "filesystem",
      template: name,
      note: "from a test",
    });
    assert.ok(saved.buildId !== undefined && saved.templateId !== undefined);
    assert.equal(saved.buildNumber, 1);

    const build = await t.beyond.builds.get(saved.buildId);
    assert.equal(build.state.status, "ready");
    assert.equal(build.source, "sandbox");
    assert.equal(build.note, "from a test");
    assert.equal(build.sandboxId, source.id);
    assert.equal(build.snapshotId, saved.id);
    assert.ok(build.output.visible);
    assert.equal(build.automatic, false);
    await assert.rejects(build.retry(), code("bad_input"));

    const template = await t.beyond.templates.get(build.templateId);
    assert.equal(template.autoRebuild, undefined);
    await template.update({ autoRebuild: false });
    assert.equal(template.autoRebuild, undefined);
    await assert.rejects(
      template.update({ autoRebuild: true }),
      (e) =>
        isBeyondError(e, "no_repository_build")
        && e.hint.includes("repository"),
    );
    // What a template that follows a branch reads as. None can be made here:
    // it takes a connected repository.
    const following = await t.client({
      fetch: async (input, init) =>
        await changed(await fetch(input, init), () => ({
          auto_rebuild: {
            url: "https://github.com/acme/app",
            branch: "main",
            commit: "abc",
            checked_at: "2026-01-02T03:04:05Z",
            error_code: "a_newer_reason",
            error_message: "it says why",
          },
        })),
    }).templates.get(build.templateId);
    assert.deepEqual(following.autoRebuild, {
      url: "https://github.com/acme/app",
      branch: "main",
      commit: "abc",
      checkedAt: new Date("2026-01-02T03:04:05Z"),
      error: { code: "unknown", message: "it says why" },
    });
    assert.equal(await started(t, { snapshotId: saved.id }), "first");
  },
);

e2e(
  "a start by name takes the newest build, and name:tag follows the tag",
  { sandboxes: 2 },
  async (t) => {
    const source = await t.sandbox();
    const name = t.name("tagged");
    const one = await save(source, name, "one", ["prod"]);
    const two = await save(source, name, "two");
    assert.equal(await started(t, { template: name }), "two");
    assert.equal(await started(t, { template: `${name}:prod` }), "one");
    await two.addTag("prod");
    await one.refresh();
    assert.deepEqual(one.tags, []);
    assert.equal(await started(t, { template: `${name}:prod` }), "two");

    const template = await templateNamed(t.beyond, name);
    assert.equal(template.buildCount, 2);
    assert.equal(template.defaultBuild?.snapshotId, two.id);
    assert.equal(template.latestBuild?.number, 2);
    const got = await t.beyond.templates.get(template.id);
    assert.equal(got.name, name);

    const builds = (filter: ListBuildsFilter) =>
      t.beyond.builds.list(template.id, filter).page();
    const numbers = async (filter: ListBuildsFilter) =>
      (await builds(filter)).items.map((b) => b.number);
    const first = await builds({ limit: 1 });
    assert.deepEqual(first.items.map((b) => b.number), [2]);
    assert.ok(first.next);
    assert.deepEqual(await numbers({ after: first.next }), [1]);
    assert.deepEqual(await numbers({ search: "#1" }), [1]);
    assert.deepEqual(await numbers({ search: "prod" }), [2]);
  },
);

e2e(
  "a name in two apps, an all-digit tag and the tag latest are refused",
  { sandboxes: 3 },
  async (t) => {
    const { id: appId } = await t.beyond.api.POST("/v1/apps", {
      body: { name: t.name("app") },
    });
    // Registered first, so it runs last: after its templates and sandboxes.
    t.defer(() =>
      t.beyond.api.DELETE("/v1/apps/{app_id}", {
        params: { path: { app_id: appId } },
      })
    );
    const source = await t.sandbox();
    const other = await t.sandbox({ appId });
    const name = t.name("twice");
    await save(source, name, "default", ["mine"]);
    await save(other, name, "other");

    await assert.rejects(
      t.sandbox({ template: name }),
      (e) => isBeyondError(e, "bad_input") && e.message.includes("app_id"),
    );
    const listed = async (
      filter: ListTemplatesFilter,
    ) => (await t.beyond.templates.list({ search: name, ...filter }).page());
    const both = await listed({});
    assert.equal(both.items.length, 2);
    assert.deepEqual(
      (await listed({ appId })).items.map((each) => each.appId),
      [appId],
    );
    const page = await listed({ limit: 1 });
    assert.equal(page.items.length, 1);
    assert.ok(page.next);
    const rest = await listed({ after: page.next });
    assert.deepEqual(
      [...page.items, ...rest.items].map((each) => each.id),
      both.items.map((each) => each.id),
    );
    // The two sources hold the budget: each start needs one of them gone.
    await source.delete();
    await other.delete();
    assert.equal(await started(t, { template: name, appId }), "other");
    assert.equal(await started(t, { template: `${name}:mine` }), "default");

    const third = await t.sandbox();
    for (const tag of ["123", "latest"]) {
      await assert.rejects(
        third.snapshot({ mode: "filesystem", template: name, tags: [tag] }),
        code("bad_input"),
      );
    }
    await assert.rejects(t.sandbox({ template: `${name}:latest` }));
  },
);

e2e("two people adding tags at once keep both", async (t) => {
  const source = await t.sandbox();
  const saved = await save(source, t.name("race"), "one", ["first"]);
  const theirs = await t.client().snapshots.get(saved.id);
  await Promise.all([saved.addTag("mine"), theirs.addTag("yours")]);
  await saved.refresh();
  assert.deepEqual(saved.tags.toSorted(), ["first", "mine", "yours"]);
  await Promise.all([saved.removeTag("mine"), theirs.removeTag("yours")]);
  await saved.refresh();
  assert.deepEqual(saved.tags, ["first"]);
});

e2e(
  "a build in use or tagged is not deleted, and then it is",
  { sandboxes: 2 },
  async (t) => {
    const source = await t.sandbox();
    const name = t.name("held");
    const saved = await save(source, name, "one");
    assert.ok(saved.buildId !== undefined);
    const build = await t.beyond.builds.get(saved.buildId);
    {
      await using copy = await t.sandbox({ template: name });
      assert.ok(copy.id);
      await assert.rejects(
        build.delete(),
        (e) => isBeyondError(e, "snapshot_in_use") && e.sandboxes === 1,
      );
      await assert.rejects(
        t.beyond.templates.delete(build.templateId),
        (e) => isBeyondError(e, "snapshot_in_use") && e.sandboxes === 1,
      );
    }
    await saved.addTag("keep");
    await eventually(() =>
      assert.rejects(
        build.delete(),
        (e) => isBeyondError(e, "snapshot_tagged") && e.tags.includes("keep"),
      )
    );
    await saved.setTags([]);
    await build.delete();
    await build.delete(); // Already gone is fine.
    await assert.rejects(t.beyond.builds.get(build.id), code("not_found"));
    await assert.rejects(t.beyond.snapshots.get(saved.id), code("not_found"));
    // The template keeps its ID and its numbering.
    const next = await save(source, name, "two");
    assert.equal(next.buildNumber, 2);
    assert.equal(next.templateId, build.templateId);
    await eventually(async () => {
      await t.beyond.templates.delete(build.templateId);
    });
    await t.beyond.templates.delete(build.templateId); // Already gone is fine.
    await assert.rejects(
      t.beyond.templates.get(build.templateId),
      code("not_found"),
    );
  },
);

e2e(
  "a save being captured cannot be deleted, and a failed one says why",
  async (t) => {
    const source = await t.sandbox();
    const name = t.name("capture");
    // Returns at once, unlike snapshot(): the capture is still running.
    const capture = async (ready: string) =>
      await t.beyond.api.POST("/v1/snapshots", {
        body: {
          sandbox_id: source.id,
          template: name,
          mode: "memory",
          startup: {
            command: "sleep 600",
            ready_command: ready,
            timeout_seconds: 30,
          },
        },
      });

    const good = await capture("sleep 8");
    assert.ok(good.build_id !== undefined);
    const build = await t.beyond.builds.get(good.build_id);
    assert.equal(build.state.status, "capturing");
    await assert.rejects(build.delete(), code("snapshot_not_ready"));
    await assert.rejects(
      t.beyond.templates.delete(build.templateId),
      (e) => isBeyondError(e, "build_in_progress") && e.builds === 1,
    );
    const ready = await build.wait();
    assert.equal(ready.state.status, "ready");

    const bad = await capture("false");
    assert.ok(bad.build_id !== undefined);
    const failing = await t.beyond.builds.get(bad.build_id);
    await assert.rejects(
      failing.wait(),
      (e) =>
        isBeyondError(e, "build_failed") && e.reason === "capture_failed"
        && e.buildId === bad.build_id,
    );
    assert.equal(failing.state.status, "failed");
    // A failed build leaves the default alone.
    const template = await templateNamed(t.beyond, name);
    assert.equal(template.defaultBuild?.number, 1);
    assert.equal(template.latestBuild?.status, "failed");
  },
);

e2e("a build goes in the app you name", async (t) => {
  const { id: appId } = await t.beyond.api.POST("/v1/apps", {
    body: { name: t.name("into") },
  });
  // Registered first, so it runs last: after its template.
  t.defer(() =>
    t.beyond.api.DELETE("/v1/apps/{app_id}", {
      params: { path: { app_id: appId } },
    })
  );
  const name = t.name("elsewhere");
  const build = await t.beyond.templates.build(name, {
    appId,
    setup: "true",
  });
  assert.equal(build.appId, appId);
  const [template, ...more] = await all(t.beyond.templates.list({ appId }));
  assert.ok(template !== undefined && more.length === 0);
  assert.deepEqual(
    [template.id, template.name, template.appId],
    [build.templateId, name, appId],
  );
});

e2e(
  "a template can be deleted right after the sandbox made from it",
  { sandboxes: 2 },
  async (t) => {
    const name = t.name("gone-with");
    const source = await t.sandbox();
    await save(source, name, "one");
    const template = await templateNamed(t.beyond, name);
    const made = await t.sandbox({ template: name });
    await assert.rejects(
      t.beyond.templates.delete(template.id),
      code("snapshot_in_use"),
    );
    await made.delete();
    await t.beyond.templates.delete(template.id);
    assert.deepEqual(await all(t.beyond.templates.list({ search: name })), []);
  },
);
