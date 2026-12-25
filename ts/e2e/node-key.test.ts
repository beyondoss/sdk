// The check on the encryption key. These change the process's environment, so
// each runs alone.
import { type Beyond, isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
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
import { changed, e2e, gate, setting, type TestContext } from "./kit/index.ts";
import { freshHome, recorder, secret } from "./kit/variables.ts";

const alone = { sandboxes: 0, exclusive: true };

/** Writes one secret to a group, which needs the key and starts nothing. */
async function sealSomething(using: Beyond, group: string): Promise<void> {
  await using.envGroups.replace(group, { K: secret() });
  await using.envGroups.delete(group);
}

/**
 * Writes one secret to a sandbox: the API refuses a value sealed to a key that
 * is not its own there, which it does not for a group.
 */
async function sealToSandbox(using: Beyond, id: string): Promise<void> {
  const sandbox = await using.sandboxes.connect(id);
  await sandbox.env.set("K", secret());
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

e2e(
  "an address with slashes at its end has the same remembered key",
  alone,
  async (t) => {
    const group = t.name("pin");
    const { folder } = await firstPin(t, group);
    const baseUrl = `${
      new URL(setting("BEYOND_BASE_URL")).href.replace(/\/+$/, "")
    }//`;
    await sealSomething(t.client({ baseUrl }), group);
    assert.equal((await readdir(folder)).length, 1);
  },
);

const unlookable: readonly (readonly [
  string,
  (folder: string, path: string) => Promise<void>,
])[] = [
  ["a link that leads nowhere", async (folder, path) => {
    await rm(path);
    await symlink(join(folder, "none", "none"), path);
  }],
  ["a link to a good file", async (folder, path) => {
    const aside = join(folder, "aside");
    await writeFile(aside, await readFile(path), { mode: 0o600 });
    await rm(path);
    await symlink(aside, path);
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

/** A `GET /v1/node-key` answer that names `publicKey` instead. */
function naming(response: Response, publicKey: string): Promise<Response> {
  const bytes = Buffer.from(publicKey, "base64");
  const id = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  return changed(response, () => ({ public_key: publicKey, key_id: id }));
}

/** A `fetch` whose first answer about the node key names `publicKey`. */
function firstKey(publicKey: string): typeof fetch {
  let asked = 0;
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const response = await fetch(input, init);
    return url.pathname === "/v1/node-key" && ++asked === 1
      ? await naming(response, publicKey)
      : response;
  };
}

const withSandbox = { sandboxes: 1, exclusive: true };

e2e(
  "a key replaced since it was fetched is fetched and checked again",
  withSandbox,
  async (t) => {
    const { id } = await t.beyond.sandboxes.create(t.owned);
    await freshHome(t);
    const stale = await anotherKey();
    await sealToSandbox(
      t.client({ fetch: firstKey(stale), acceptNewNodeKey: true }),
      id,
    );
    assert.equal(
      t.requests.filter((r) => r === "GET /v1/node-key").length,
      2,
    );
  },
);

const unwritable: readonly (readonly [
  string,
  (home: string) => Promise<string>,
])[] = [
  ["cannot be written", async (home) => {
    await chmod(home, 0o500);
    return home;
  }],
  ["is not there and cannot be made", async () => "/proc/no-home"],
  ["is not a full path", async () => "not/absolute"],
];

for (const [what, spoil] of unwritable) {
  e2e(
    `with a home that ${what}, the client remembers while it lives`,
    withSandbox,
    async (t) => {
      const { id } = await t.beyond.sandboxes.create(t.owned);
      const home = await freshHome(t);
      // Deferred after the home's removal, so it runs before it.
      t.defer(() => chmod(home, 0o700));
      process.env["HOME"] = await spoil(home);
      const { served } = await offered(t);
      const first = await anotherKey();
      // It remembers the first key; the API refuses it; the real one differs.
      await assert.rejects(
        sealToSandbox(t.client({ fetch: firstKey(first) }), id),
        (e) =>
          isBeyondError(e, "node_key_changed") && e.expectedKey === first
          && e.offeredKey === served,
      );
      await assert.rejects(stat(join(home, ".beyond")), { code: "ENOENT" });
    },
  );
}

e2e(
  "two clients saving a key at once remember one, and refuse the other",
  alone,
  async (t) => {
    const home = await freshHome(t);
    const group = t.name("pin");
    const { served, tenant } = await offered(t);
    const other = await anotherKey();
    let waiting = 0;
    const together = gate();
    // Both hear of their key in the same moment, so both find no file.
    const client = (publicKey: string) =>
      t.client({
        fetch: async (input, init) => {
          const url = new URL(input instanceof Request ? input.url : input);
          const response = await fetch(input, init);
          if (url.pathname !== "/v1/node-key") return response;
          if (++waiting === 2) together.open();
          await together.opened;
          return await naming(response, publicKey);
        },
      });
    const results = await Promise.allSettled([
      sealSomething(client(served), `${group}-a`),
      sealSomething(client(other), `${group}-b`),
    ]);
    const folder = join(home, ".beyond", "node-keys");
    const [file = "", ...more] = await readdir(folder);
    assert.deepEqual(more, []);
    const saved = await readFile(join(folder, file), "utf8");
    assert.ok([pin(served, tenant), pin(other, tenant)].includes(saved));
    const [real, fake] = results;
    // Whoever lost the race is told what the winner saved.
    const lost = saved === pin(served, tenant) ? fake : real;
    assert.ok(lost.status === "rejected");
    assert.ok(isBeyondError(lost.reason, "node_key_changed"));
  },
);

e2e("a key nothing can be encrypted to is protocol", alone, async (t) => {
  await freshHome(t);
  const zero = Buffer.alloc(32).toString("base64");
  await assert.rejects(
    sealSomething(t.client({ fetch: firstKey(zero) }), t.name("pin")),
    (e) => isBeyondError(e, "protocol") && e.message.includes("encrypted"),
  );
});

e2e(
  "the key asked for a new session is the one secrets are sealed to",
  { sandboxes: 0 },
  async (t) => {
    const traffic = recorder();
    await sealSomething(t.client({ fetch: traffic.fetch }), t.name("kid"));
    const get = (query: { session?: string; for_new_session?: boolean }) =>
      t.beyond.api.GET("/v1/node-key", { params: { query } });
    const next = await get({ for_new_session: true });
    const sealed = traffic.sent.find((request) => request.method === "PUT");
    assert.ok(sealed?.body.includes(`"kid":"${next.key_id}"`), sealed?.body);
    await assert.rejects(
      get({ session: "zzzzzzzzzzzz" }),
      (e) => isBeyondError(e, "not_found") && /session/i.test(e.message),
    );
    await assert.rejects(
      get({ session: "zzzzzzzzzzzz", for_new_session: true }),
      (e) => isBeyondError(e, "bad_input"),
    );
  },
);
