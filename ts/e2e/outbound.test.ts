// The network rules, tried with real connections from inside a sandbox. The
// host is a public one with two addresses: a test Beyond can be on a private
// network, which a sandbox cannot reach and the rules refuse to list.
import { isBeyondError, type Outbound, type Sandbox } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { resolve4 } from "node:dns/promises";
import { e2e, output } from "./kit/index.ts";

const HOST = "one.one.one.one";
/** Another public host, which no rule or secret below names. */
const OTHER = "example.com";

/** Two addresses that serve the same host. */
async function addresses(): Promise<[string, string]> {
  const [a, b] = (await resolve4(HOST)).toSorted();
  assert.ok(a !== undefined && b !== undefined, `${HOST} has one address`);
  return [a, b];
}

/**
 * Whether a direct connection from inside to `address` gets an HTTPS answer.
 * No proxy and no name lookup, so only the address rules decide.
 */
async function connects(sandbox: Sandbox, address: string): Promise<boolean> {
  const status = await output(
    sandbox,
    `curl -s -o /dev/null -m 8 --noproxy '*' --resolve ${HOST}:443:${address} -w '%{http_code}' https://${HOST}/ || true`,
  );
  return status !== "000";
}

/** What each of the two addresses does under `outbound`. */
async function reached(
  sandbox: Sandbox,
  [a, b]: readonly [string, string],
): Promise<[boolean, boolean]> {
  return await Promise.all([
    connects(sandbox, a),
    connects(sandbox, b),
  ]);
}

interface Step {
  readonly outbound: (a: string, b: string) => Outbound;
  readonly reaches: readonly [boolean, boolean];
}

const all: Step = {
  outbound: () => ({ mode: "allow_all" }),
  reaches: [true, true],
};
const none: Step = {
  outbound: () => ({ mode: "deny_all" }),
  reaches: [false, false],
};
const first: Step = {
  outbound: (a) => ({ mode: "allow_list", allow: [a] }),
  reaches: [true, false],
};
const second: Step = {
  outbound: (_, b) => ({ mode: "allow_list", allow: [`${b}/32`] }),
  reaches: [false, true],
};

// Each row starts at create and is then changed. Every address that is refused
// in a row is also reached in it, so a dead address cannot pass.
const rows: readonly (readonly [string, Step, ...Step[]])[] = [
  ["allow_all", all, none],
  ["deny_all", none, all],
  ["allow_list", first, all, second, none],
];

for (const [mode, atCreate, ...changes] of rows) {
  e2e(`outbound ${mode} at create, then changed, holds`, async (t) => {
    const at = await addresses();
    const sandbox = await t.sandbox({ outbound: atCreate.outbound(...at) });
    assert.deepEqual(await reached(sandbox, at), atCreate.reaches);
    for (const step of changes) {
      const outbound = step.outbound(...at);
      const state = await sandbox.update({ outbound });
      assert.equal(state.outbound?.mode, outbound.mode);
      assert.deepEqual(await reached(sandbox, at), step.reaches, outbound.mode);
    }
  });
}

const refused = (error: unknown) =>
  isBeyondError(error, "outbound_entry_invalid")
  && /allowedHosts/.test(error.message);

e2e("a host name in the list is refused before create is sent", async (t) => {
  await assert.rejects(
    t.sandbox({ outbound: { mode: "allow_list", allow: [HOST] } }),
    refused,
  );
  assert.deepEqual(t.requests, []);
});

e2e("a host name in the list is refused before update is sent", async (t) => {
  const sandbox = await t.sandbox();
  const sent = t.requests.length;
  await assert.rejects(
    sandbox.update({
      outbound: { mode: "allow_list", allow: ["203.0.113.7", `*.${HOST}`] },
    }),
    refused,
  );
  assert.equal(t.requests.length, sent);
});

e2e("deny_all leaves a secret's allowed host working", async (t) => {
  const at = await addresses();
  const sandbox = await t.sandbox({
    outbound: { mode: "deny_all" },
    envVars: {
      TOKEN: { value: "made-up-token", allowedHosts: [HOST] },
    },
  });
  // As a program would call it: by name, with the secret. The answer's headers,
  // to tell the site's own answer from one made on the way.
  const answer = (host: string) =>
    output(
      sandbox,
      `curl -s -o /dev/null -D - -m 15 -H "authorization: Bearer $TOKEN" https://${host}/ || true`,
    );
  const fromSite = /^server: cloudflare\r?$/im;
  assert.match(await answer(HOST), fromSite);
  assert.doesNotMatch(await answer(OTHER), fromSite);
  assert.deepEqual(await reached(sandbox, at), [false, false]);
  await sandbox.update({ outbound: { mode: "allow_all" } });
  assert.match(await answer(OTHER), fromSite);
});

e2e(
  "a list built at run time is taken, and an empty one is refused",
  async (t) => {
    const [a, b] = await addresses();
    const built: string[] = [a, b].map((address) => `${address}/32`);
    const sandbox = await t.sandbox({
      outbound: { mode: "allow_list", allow: built },
    });
    assert.deepEqual(
      sandbox.state.outbound?.allow.toSorted(),
      built.toSorted(),
    );
    assert.deepEqual(await reached(sandbox, [a, b]), [true, true]);
    await assert.rejects(
      sandbox.update({ outbound: { mode: "allow_list", allow: [] } }),
      (error) => isBeyondError(error, "outbound_empty_allow_list"),
    );
  },
);
