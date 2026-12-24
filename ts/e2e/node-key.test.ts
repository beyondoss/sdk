// The check on the encryption key. These change the process's environment, so
// each runs alone.
import { type Beyond, isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  chmod,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { e2e, type TestContext } from "./kit/index.ts";
import { defaultApp, freshHome, recorder, secret } from "./kit/variables.ts";

const alone = { sandboxes: 0, exclusive: true };

/** Writes one secret to a group, which needs the key and starts nothing. */
async function sealSomething(using: Beyond, group: string): Promise<void> {
  const appId = await defaultApp(using);
  await using.envGroups.replace(appId, group, { K: secret() });
  await using.envGroups.delete(appId, group);
}

/** The key the API serves, and the workspace it names. */
async function offered(t: TestContext) {
  const answer = await t.beyond.api.GET("/v1/node-key");
  assert.ok(answer.tenant_id, "the API named no workspace");
  return { served: answer.public_key, tenant: answer.tenant_id };
}

/** The one file a first seal leaves in a new home. */
async function firstPin(t: TestContext, group: string) {
  const home = await freshHome(t);
  await sealSomething(t.client(), group);
  const folder = join(home, ".beyond", "node-keys");
  const [file = "", ...others] = await readdir(folder);
  assert.deepEqual(others, []);
  return { folder, path: join(folder, file) };
}

const pin = (publicKey: string, tenantId: string) =>
  `${JSON.stringify({ publicKey, tenantId })}\n`;

async function anotherKey(): Promise<string> {
  const pair = await webcrypto.subtle.generateKey("X25519", true, [
    "deriveBits",
  ]);
  assert.ok("publicKey" in pair);
  const raw = await webcrypto.subtle.exportKey("raw", pair.publicKey);
  return Buffer.from(raw).toString("base64");
}

e2e(
  "the key and workspace seen first are remembered, and another key is refused",
  alone,
  async (t) => {
    const group = t.name("pin");
    const { served, tenant } = await offered(t);
    const { path } = await firstPin(t, group);
    assert.equal(await readFile(path, "utf8"), pin(served, tenant));
    assert.equal((await stat(path)).mode & 0o777, 0o600);

    // A later run with the file saying something else: the API's key is not it.
    const remembered = await anotherKey();
    await writeFile(path, pin(remembered, tenant));
    const { fetch: recording, sent } = recorder();
    await assert.rejects(
      sealSomething(t.client({ fetch: recording }), group),
      (error) => {
        assert.ok(isBeyondError(error, "node_key_changed"), String(error));
        assert.equal(error.expectedKey, remembered);
        assert.equal(error.offeredKey, served);
        assert.equal(error.expectedTenantId, tenant);
        assert.equal(error.offeredTenantId, tenant);
        assert.match(error.message, /different encryption key/);
        assert.doesNotMatch(error.message, /workspace/);
        return true;
      },
    );
    assert.ok(sent.every((r) => r.method === "GET"), "nothing was written");

    await sealSomething(t.client({ acceptNewNodeKey: true }), group);
    assert.equal(await readFile(path, "utf8"), pin(served, tenant));

    // A file that cannot be trusted is an error, never "nothing remembered".
    await writeFile(path, "damaged\n");
    await assert.rejects(
      sealSomething(t.client(), group),
      (e) => isBeyondError(e, "bad_input") && e.message.includes(path),
    );
  },
);

e2e(
  "another workspace than the remembered one is refused",
  alone,
  async (t) => {
    const group = t.name("pin");
    const { served, tenant } = await offered(t);
    const { path } = await firstPin(t, group);
    const remembered = "ten_another";
    await writeFile(path, pin(served, remembered));
    const { fetch: recording, sent } = recorder();
    await assert.rejects(
      sealSomething(t.client({ fetch: recording }), group),
      (error) => {
        assert.ok(isBeyondError(error, "node_key_changed"), String(error));
        assert.equal(error.expectedTenantId, remembered);
        assert.equal(error.offeredTenantId, tenant);
        assert.equal(error.expectedKey, served);
        assert.match(error.message, /^If you use more than one workspace/);
        assert.match(error.message, /different workspace/);
        return true;
      },
    );
    assert.ok(sent.every((r) => r.method === "GET"), "nothing was written");
  },
);

e2e("each tenantId has its own remembered key", alone, async (t) => {
  const group = t.name("pin");
  const { tenant: tenantId } = await offered(t);
  const { folder, path } = await firstPin(t, group);
  // What is remembered without a tenantId does not count with one.
  await writeFile(path, pin(await anotherKey(), tenantId));
  await sealSomething(t.client({ tenantId }), group);
  assert.equal((await readdir(folder)).length, 2);
});

const unlookable: readonly (readonly [
  string,
  (folder: string, path: string) => Promise<void>,
])[] = [
  ["a link that leads nowhere", async (folder, path) => {
    await rm(path);
    await symlink(join(folder, "none", "none"), path);
  }],
  ["a link to itself", async (_, path) => {
    await rm(path);
    await symlink(path, path);
  }],
  ["in a folder that cannot be searched", async (folder) => {
    await chmod(folder, 0o000);
  }],
];

for (const [what, spoil] of unlookable) {
  e2e(`a remembered key that is ${what} is an error`, alone, async (t) => {
    const group = t.name("pin");
    const { folder, path } = await firstPin(t, group);
    // Deferred after the home's removal, so it runs before it.
    t.defer(() => chmod(folder, 0o700));
    await spoil(folder, path);
    const { fetch: recording, sent } = recorder();
    await assert.rejects(
      sealSomething(t.client({ fetch: recording }), group),
      (e) => isBeyondError(e, "bad_input") && e.message.includes(path),
    );
    assert.ok(sent.every((r) => r.method === "GET"), "nothing was written");
  });
}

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
