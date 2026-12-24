// What is refused before anything is sent, what a repeated create sends, and
// the check on the encryption key.
import {
  type Beyond,
  type EnvVars,
  isBeyondError,
  type OwnedSandbox,
} from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { randomUUID, webcrypto } from "node:crypto";
import {
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { made, output, recorder } from "./env-support.ts";
import { client, owned, removeLeftovers, run } from "./support.ts";

const beyond = client();
const home = process.env["HOME"];
let appId: string;
let sandbox: OwnedSandbox;
const temporary: string[] = [];

/** A home directory of its own, so nothing remembered before counts. */
async function freshHome(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "beyond-e2e-"));
  temporary.push(directory);
  process.env["HOME"] = directory;
  return directory;
}

before(async () => {
  await freshHome();
  sandbox = await beyond.sandboxes.create({ ...owned });
  appId = sandbox.state.appId;
});

after(async () => {
  process.env["HOME"] = home;
  await removeLeftovers(beyond);
  for (const directory of temporary) {
    await rm(directory, { recursive: true, force: true });
  }
});

/** What a JavaScript caller, without the types, might pass. */
function untyped(json: string): EnvVars {
  const vars: EnvVars = {};
  // `Object.assign` takes any object, which is what JavaScript would pass.
  Object.assign(vars, JSON.parse(json));
  return vars;
}

void test("each mistake is refused before anything is sent", async () => {
  const { fetch: recording, sent } = recorder();
  const watched = client({ fetch: recording });
  const value = "ZZ-never-repeated";
  const host = `"allowedHosts":["api.example.com"]`;
  const mistakes: readonly (readonly [string, string])[] = [
    ["no_allowed_hosts", `{"value":"${value}"}`],
    ["no_allowed_hosts", `{"value":"${value}","allowedHosts":[]}`],
    ["hosts_on_setting", `{"value":"${value}","secret":false,${host}}`],
    ["in_url_on_setting", `{"value":"${value}","secret":false,"inUrl":true}`],
    ["bare_string", `"${value}"`],
    [
      "key_shaped_setting",
      `{"value":"sk_live_${value.replaceAll("-", "")}","secret":false}`,
    ],
    ["secret_in_setting", `{"value":"\${{ self.OTHER }}","secret":false}`],
    ["invalid_host", `{"value":"${value}","allowedHosts":["${value}"]}`],
    ["invalid_host", `{"value":"${value}","allowedHosts":["*.com"]}`],
    ["invalid_host", `{"value":"${value}","allowedHosts":["10.0.0.1"]}`],
    ["from_with_fields", `{"from":"groups.a.B","value":"${value}"}`],
  ];
  for (const [reason, variable] of mistakes) {
    const vars = untyped(
      `{"K":${variable},"OTHER":{"value":"x",${host}}}`,
    );
    await assert.rejects(
      watched.sandboxes.create({ ...owned, envVars: vars }),
      (error) => {
        assert.ok(isBeyondError(error, "invalid_env_var"), String(error));
        assert.equal(error.key, "K");
        assert.equal(error.reason, reason);
        assert.ok(!error.message.includes(value), error.message);
        return true;
      },
    );
  }
  for (
    const variable of [
      `{"value":"${value}\\ud800","secret":false}`,
      `{"value":"${value}","allowed_hosts":["api.example.com"]}`,
      `{"value":"${value}","secret":"false",${host}}`,
      `{"value":8080,"secret":false}`,
    ]
  ) {
    await assert.rejects(
      watched.sandboxes.create({
        ...owned,
        envVars: untyped(`{"K":${variable}}`),
      }),
      (e) => isBeyondError(e, "bad_input") && !e.message.includes(value),
    );
  }
  assert.deepEqual(sent, []);
});

void test("known keys are caught in a setting, and other long values are not", async () => {
  const caught = [
    `sk_live_${"a1".repeat(12)}`,
    `ghp_${"a1".repeat(18)}`,
    "AKIAIOSFODNN7EXAMPLE",
    "-----BEGIN OPENSSH PRIVATE KEY-----\nmadeup",
    "postgres://app:madeup@db.example.com:5432/app",
  ];
  for (const value of caught) {
    await assert.rejects(
      sandbox.env.set("K", { value, secret: false }),
      (e) =>
        isBeyondError(e, "invalid_env_var")
        && e.reason === "key_shaped_setting" && !e.message.includes(value),
    );
  }
  await sandbox.env.setAll({
    COMMIT: {
      value: "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b",
      secret: false,
    },
    ID: { value: randomUUID(), secret: false },
    ON_PURPOSE: {
      value: "sk_test_madeupmadeupmadeup",
      secret: false,
      allowKeyShaped: true,
    },
  });
  assert.deepEqual(
    Object.keys((await sandbox.env.list()).vars).toSorted(),
    ["COMMIT", "ID", "ON_PURPOSE"],
  );
});

void test("a repeated create sends the same bytes and gets the same sandbox", async () => {
  const { fetch: recording, sent } = recorder();
  const watched = client({ fetch: recording });
  const options = {
    ...owned,
    idempotencyKey: randomUUID(),
    envVars: {
      TOKEN: { value: made(), allowedHosts: ["httpbin.org"] },
      PORT: { value: "8080", secret: false },
    },
  } as const;
  const first = await watched.sandboxes.create(options);
  await using second = await watched.sandboxes.create(options);
  assert.equal(second.id, first.id);
  const creates = sent.filter((r) =>
    r.method === "POST" && r.path === "/v1/sandboxes"
  );
  assert.equal(creates.length, 2);
  assert.equal(creates[0]?.body, creates[1]?.body);
  assert.equal(await output(second, "printf %s \"$PORT\""), "8080");
});

/** Writes one secret to a group, which needs the key and starts nothing. */
async function sealSomething(using: Beyond): Promise<void> {
  const name = `${run}-pin`;
  await using.envGroups.replace(appId, name, {
    K: { value: made(), allowedHosts: ["api.example.com"] },
  });
  await using.envGroups.delete(appId, name);
}

async function anotherKey(): Promise<string> {
  const pair = await webcrypto.subtle.generateKey("X25519", true, [
    "deriveBits",
  ]);
  assert.ok("publicKey" in pair);
  const raw = await webcrypto.subtle.exportKey("raw", pair.publicKey);
  return Buffer.from(raw).toString("base64");
}

void test("the whole key seen first is remembered, and another is refused", async () => {
  const directory = await freshHome();
  const served = (await beyond.api.GET("/v1/node-key")).public_key;
  await sealSomething(client());
  const folder = join(directory, ".beyond", "node-keys");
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
    sealSomething(client({ fetch: recording })),
    (error) => {
      assert.ok(isBeyondError(error, "node_key_changed"), String(error));
      assert.equal(error.expectedKey, remembered);
      assert.equal(error.offeredKey, served);
      return true;
    },
  );
  assert.ok(sent.every((r) => r.method === "GET"), "nothing was written");

  await sealSomething(client({ acceptNewNodeKey: true }));
  assert.equal((await readFile(path, "utf8")).trim(), served);

  // A file that cannot be trusted is an error, never "nothing remembered".
  await writeFile(path, "damaged\n");
  await assert.rejects(
    sealSomething(client()),
    (e) => isBeyondError(e, "bad_input"),
  );
});

void test("where nothing can be saved, only a named key is checked", async () => {
  process.env["HOME"] = "/dev/null";
  const served = (await beyond.api.GET("/v1/node-key")).public_key;
  // Nothing to compare with: it works, and protects nothing.
  await sealSomething(client());
  await sealSomething(client({ nodeKey: served }));

  const { fetch: recording, sent } = recorder();
  const expected = await anotherKey();
  await assert.rejects(
    sealSomething(client({ nodeKey: expected, fetch: recording })),
    (e) => isBeyondError(e, "node_key_changed") && e.expectedKey === expected,
  );
  assert.ok(sent.every((r) => r.method === "GET"), "nothing was written");

  process.env["BEYOND_NODE_KEY"] = expected;
  try {
    await assert.rejects(
      sealSomething(client()),
      (e) => isBeyondError(e, "node_key_changed"),
    );
    // Set but empty, as from an unset CI secret, is not "no key".
    process.env["BEYOND_NODE_KEY"] = "";
    await assert.rejects(
      sealSomething(client()),
      (e) => isBeyondError(e, "bad_input"),
    );
  } finally {
    delete process.env["BEYOND_NODE_KEY"];
  }
});
