import { isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { e2e, eventually, inside } from "./kit/index.ts";

e2e("a snapshot can be named, tagged, found and listed", async (t) => {
  const source = await t.sandbox();
  const template = t.name("template");
  const saved = await source.snapshot({
    mode: "filesystem",
    template,
    tags: ["first"],
  });
  assert.equal(saved.state.status, "ready");
  assert.equal(saved.mode, "filesystem");
  assert.equal(saved.restores, "filesystem");
  assert.equal(saved.sandboxId, source.id);

  await saved.addTag("second");
  assert.deepEqual(saved.tags.toSorted(), ["first", "second"]);
  await saved.removeTag("first");
  assert.deepEqual(saved.tags, ["second"]);

  const found = await t.beyond.snapshots.get(saved.id);
  assert.equal(found.template, template);
  const listed: string[] = [];
  for await (
    const each of t.beyond.snapshots.list({ template, tag: "second" })
  ) listed.push(each.id);
  assert.deepEqual(listed, [saved.id]);
});

e2e(
  "a snapshot in use or tagged is not deleted",
  { sandboxes: 2 },
  async (t) => {
    const source = await t.sandbox();
    await inside(source, "echo disk > /root/disk");
    const template = t.name("template");
    const saved = await source.snapshot({
      mode: "filesystem",
      template,
      tags: ["kept"],
    });
    {
      await using copy = await t.sandbox({ template: `${template}:kept` });
      assert.equal((await inside(copy, "cat /root/disk")).stdout, "disk\n");
      await saved.setTags([]);
      await assert.rejects(
        saved.delete(),
        (e) => isBeyondError(e, "snapshot_in_use") && e.sandboxes === 1,
      );
      await saved.setTags(["kept"]);
    }
    // The copy is deleted in the background: then only the tag holds it.
    await eventually(() =>
      assert.rejects(
        saved.delete(),
        (e) => isBeyondError(e, "snapshot_tagged") && e.tags.includes("kept"),
      )
    );
    await saved.setTags([]);
    await saved.delete();
    await assert.rejects(
      t.beyond.snapshots.get(saved.id),
      (e) => isBeyondError(e, "not_found"),
    );
  },
);
