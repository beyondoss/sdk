// What is refused before anything is sent, and what a repeated create sends.
import { isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { e2e, output } from "./kit/index.ts";
import { recorder, secret, untyped } from "./kit/variables.ts";

const value = "ZZ-never-repeated";
const host = `"allowedHosts":["api.example.com"]`;

for (
  const [what, reason, variable] of [
    ["a secret with no hosts", "no_allowed_hosts", `{"value":"${value}"}`],
    [
      "a secret with an empty host list",
      "no_allowed_hosts",
      `{"value":"${value}","allowedHosts":[]}`,
    ],
    [
      "a setting with hosts",
      "hosts_on_setting",
      `{"value":"${value}","secret":false,${host}}`,
    ],
    [
      "a setting with inUrl",
      "in_url_on_setting",
      `{"value":"${value}","secret":false,"inUrl":true}`,
    ],
    ["a bare string", "bare_string", `"${value}"`],
    [
      "a setting that looks like a key",
      "key_shaped_setting",
      `{"value":"sk_live_${value.replaceAll("-", "")}","secret":false}`,
    ],
    [
      "a setting that holds a secret",
      "secret_in_setting",
      `{"value":"\${{ self.OTHER }}","secret":false}`,
    ],
    [
      "a host that is no host",
      "invalid_host",
      `{"value":"${value}","allowedHosts":["${value}"]}`,
    ],
    [
      "a whole top-level domain",
      "invalid_host",
      `{"value":"${value}","allowedHosts":["*.com"]}`,
    ],
    [
      "an IP address as a host",
      "invalid_host",
      `{"value":"${value}","allowedHosts":["10.0.0.1"]}`,
    ],
    [
      "from with other fields",
      "from_with_fields",
      `{"from":"groups.a.B","value":"${value}"}`,
    ],
  ] as const
) {
  e2e(
    `${what} is refused before anything is sent`,
    { sandboxes: 0 },
    async (t) => {
      const vars = untyped(`{"K":${variable},"OTHER":{"value":"x",${host}}}`);
      await assert.rejects(
        t.beyond.sandboxes.create({ ...t.owned, envVars: vars }),
        (error) => {
          assert.ok(isBeyondError(error, "invalid_env_var"), String(error));
          assert.equal(error.key, "K");
          assert.equal(error.reason, reason);
          assert.ok(!error.message.includes(value), error.message);
          return true;
        },
      );
      assert.deepEqual(t.requests, []);
    },
  );
}

for (
  const [what, variable] of [
    ["a lone surrogate", `{"value":"${value}\\ud800","secret":false}`],
    ["a misspelled field", `{"value":"${value}","allowed_hosts":["a.com"]}`],
    ["secret as text", `{"value":"${value}","secret":"false",${host}}`],
    ["a number as a value", `{"value":8080,"secret":false}`],
  ] as const
) {
  e2e(
    `${what} is bad input, and nothing is sent`,
    { sandboxes: 0 },
    async (t) => {
      await assert.rejects(
        t.beyond.sandboxes.create({
          ...t.owned,
          envVars: untyped(`{"K":${variable}}`),
        }),
        (e) => isBeyondError(e, "bad_input") && !e.message.includes(value),
      );
      assert.deepEqual(t.requests, []);
    },
  );
}

for (
  const [what, name] of [
    ["a line break", "a\nb"],
    ["a tab", "a\tb"],
    ["the last control byte below a space", "a\x1fb"],
    ["a delete byte", "a\x7fb"],
  ] as const
) {
  e2e(
    `a name with ${what} is refused, and nothing is sent`,
    { sandboxes: 0 },
    async (t) => {
      await assert.rejects(
        t.beyond.sandboxes.create({
          ...t.owned,
          envVars: { [name]: secret() },
        }),
        (e) => isBeyondError(e, "bad_input"),
      );
      assert.deepEqual(t.requests, []);
    },
  );
}

e2e("known keys are caught in a setting", async (t) => {
  const sandbox = await t.sandbox();
  for (
    const caught of [
      `sk_live_${"a1".repeat(12)}`,
      `ghp_${"a1".repeat(18)}`,
      "AKIAIOSFODNN7EXAMPLE",
      "-----BEGIN OPENSSH PRIVATE KEY-----\nmadeup",
      "postgres://app:madeup@db.example.com:5432/app",
    ]
  ) {
    await assert.rejects(
      sandbox.env.set("K", { value: caught, secret: false }),
      (e) =>
        isBeyondError(e, "invalid_env_var")
        && e.reason === "key_shaped_setting" && !e.message.includes(caught),
    );
  }
});

e2e("other long values are kept as settings", async (t) => {
  const sandbox = await t.sandbox();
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

e2e("a repeated create sends the same bytes", async (t) => {
  const { fetch: recording, sent } = recorder();
  const watched = t.client({ fetch: recording });
  const options = {
    ...t.owned,
    idempotencyKey: randomUUID(),
    envVars: {
      TOKEN: secret(),
      PORT: { value: "8080", secret: false },
    },
  } as const;
  const first = await watched.sandboxes.create(options);
  const second = await watched.sandboxes.create(options);
  assert.equal(second.id, first.id);
  const creates = sent.filter((r) =>
    r.method === "POST" && r.path === "/v1/sandboxes"
  );
  assert.equal(creates.length, 2);
  assert.equal(creates[0]?.body, creates[1]?.body);
  assert.equal(await output(second, "printf %s \"$PORT\""), "8080");
});
