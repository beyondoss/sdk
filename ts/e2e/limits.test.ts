import { type BuyableLimit, isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { e2e } from "./kit/index.ts";

const notYours = (e: unknown) => isBeyondError(e, "unauthorized");

e2e("limits can be read", { sandboxes: 0 }, async ({ beyond }) => {
  const all = await beyond.limits.list();
  assert.ok(all.some((l) => l.name === "max_live_sandboxes"));
  const one = await beyond.limits.get("max_live_sandboxes");
  assert.equal(one.name, "max_live_sandboxes");
  assert.equal(typeof one.value, "number");
  assert.equal(typeof one.used, "number");
});

// Raising a real limit costs money. A name that does not exist costs nothing.
e2e("raising an unknown limit is refused", { sandboxes: 0 }, async (t) => {
  // What a JavaScript caller, without the types, might pass.
  const known: { name: BuyableLimit } = { name: "max_apps" };
  const { name } = Object.assign(known, { name: "e2e-no-such-limit" });
  await assert.rejects(
    t.beyond.limits.increase(name, { idempotencyKey: t.name("increase") }),
    (e) => isBeyondError(e, "bad_input"),
  );
});

e2e("a live sandbox is counted against its limit", async (t) => {
  await t.sandbox();
  const one = await t.beyond.limits.get("max_live_sandboxes");
  assert.ok(typeof one.value === "number" && one.used !== undefined);
  assert.ok(one.used >= 1 && one.used <= one.value);
  const listed = (await t.beyond.limits.list())
    .find((each) => each.name === "max_live_sandboxes");
  assert.ok(listed?.used !== undefined && listed.used >= 1);
});

e2e("every limit listed can be read", { sandboxes: 0 }, async (t) => {
  for (const { name, value } of await t.beyond.limits.list()) {
    if (name === "unknown") continue;
    const one = await t.beyond.limits.get(name);
    assert.equal(one.value, value, name);
  }
});

e2e("tenantId picks the workspace, and only one of yours", async (t) => {
  const sandbox = await t.sandbox();
  const { tenantId } = sandbox.state;
  const mine = t.client({ tenantId });
  assert.equal((await mine.sandboxes.connect(sandbox.id)).id, sandbox.id);
  // A well-formed ID, one character off.
  const other = tenantId.slice(0, -1) + (tenantId.endsWith("0") ? "1" : "0");
  const theirs = t.client({ tenantId: other });
  await assert.rejects(
    theirs.sandboxes.connect(sandbox.id),
    (e) => isBeyondError(e, "not_found"),
  );
  await assert.rejects(theirs.limits.list(), notYours);
});
