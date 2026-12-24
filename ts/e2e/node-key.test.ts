// The check on the encryption key. These change the process's environment, so
// each runs alone.
import { type Beyond, isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { e2e } from "./kit/index.ts";
import { defaultApp, freshHome, recorder, secret } from "./kit/variables.ts";

const alone = { sandboxes: 0, exclusive: true };

/** Writes one secret to a group, which needs the key and starts nothing. */
async function sealSomething(using: Beyond, group: string): Promise<void> {
  const appId = await defaultApp(using);
  await using.envGroups.replace(appId, group, { K: secret() });
  await using.envGroups.delete(appId, group);
}

async function anotherKey(): Promise<string> {
  const pair = await webcrypto.subtle.generateKey("X25519", true, [
    "deriveBits",
  ]);
  assert.ok("publicKey" in pair);
  const raw = await webcrypto.subtle.exportKey("raw", pair.publicKey);
  return Buffer.from(raw).toString("base64");
}

e2e(
  "the whole key seen first is remembered, and another is refused",
  alone,
  async (t) => {
    const home = await freshHome(t);
    const group = t.name("pin");
    const served = (await t.beyond.api.GET("/v1/node-key")).public_key;
    await sealSomething(t.client(), group);
    const folder = join(home, ".beyond", "node-keys");
    const [file = "", ...others] = await readdir(folder);
    assert.deepEqual(others, []);
    const path = join(folder, file);
    assert.equal((await readFile(path, "utf8")).trim(), served);
    assert.equal((await stat(path)).mode & 0o777, 0o600);

    // A later run with the file saying something else: the API's key is not it.
    const remembered = await anotherKey();
    await writeFile(path, `${remembered}\n`);
    const { fetch: recording, sent } = recorder();
    await assert.rejects(
      sealSomething(t.client({ fetch: recording }), group),
      (error) => {
        assert.ok(isBeyondError(error, "node_key_changed"), String(error));
        assert.equal(error.expectedKey, remembered);
        assert.equal(error.offeredKey, served);
        return true;
      },
    );
    assert.ok(sent.every((r) => r.method === "GET"), "nothing was written");

    await sealSomething(t.client({ acceptNewNodeKey: true }), group);
    assert.equal((await readFile(path, "utf8")).trim(), served);

    // A file that cannot be trusted is an error, never "nothing remembered".
    await writeFile(path, "damaged\n");
    await assert.rejects(
      sealSomething(t.client(), group),
      (e) => isBeyondError(e, "bad_input"),
    );
  },
);

e2e("where nothing can be saved, a named key is checked", alone, async (t) => {
  await freshHome(t);
  process.env["HOME"] = "/dev/null";
  const group = t.name("pin");
  const served = (await t.beyond.api.GET("/v1/node-key")).public_key;
  // Nothing to compare with: it works, and protects nothing.
  await sealSomething(t.client(), group);
  await sealSomething(t.client({ nodeKey: served }), group);

  const { fetch: recording, sent } = recorder();
  const expected = await anotherKey();
  await assert.rejects(
    sealSomething(t.client({ nodeKey: expected, fetch: recording }), group),
    (e) => isBeyondError(e, "node_key_changed") && e.expectedKey === expected,
  );
  assert.ok(sent.every((r) => r.method === "GET"), "nothing was written");

  t.defer(() => delete process.env["BEYOND_NODE_KEY"]);
  process.env["BEYOND_NODE_KEY"] = expected;
  await assert.rejects(
    sealSomething(t.client(), group),
    (e) => isBeyondError(e, "node_key_changed"),
  );
  // Set but empty, as from an unset CI secret, is not "no key".
  process.env["BEYOND_NODE_KEY"] = "";
  await assert.rejects(
    sealSomething(t.client(), group),
    (e) => isBeyondError(e, "bad_input"),
  );
});
