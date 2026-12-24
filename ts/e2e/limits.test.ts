import { isBeyondError, type LimitName } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { e2e } from "./kit/index.ts";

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
  const known: { name: LimitName } = { name: "max_apps" };
  const { name } = Object.assign(known, { name: "e2e-no-such-limit" });
  await assert.rejects(
    t.beyond.limits.increase(name, { idempotencyKey: t.name("increase") }),
    (e) => isBeyondError(e, "bad_input"),
  );
});
