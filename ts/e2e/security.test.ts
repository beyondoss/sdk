// What the SDK prints, exports and refuses, whatever it is asked to do.
import * as sdk from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { inspect } from "node:util";
import { e2e, recording } from "./kit/index.ts";
import { made, secret } from "./kit/variables.ts";

const { Beyond, isBeyondError } = sdk;

/** Everything a person could print of `value`. */
function printed(value: unknown): string {
  const text = [
    inspect(value, { depth: 20, showHidden: true, getters: true }),
    String(value),
    JSON.stringify(
      value,
      (_, v: unknown) => typeof v === "bigint" ? String(v) : v,
    ) ?? "",
  ];
  if (value instanceof Error) text.push(value.message, value.stack ?? "");
  return text.join("\n");
}

async function thrown(call: () => unknown): Promise<unknown> {
  try {
    await call();
  } catch (error) {
    return error;
  }
  return assert.fail(`${String(call)} did not throw`);
}

e2e("no client, handle, token or error prints a secret", async (t) => {
  const apiKey = process.env["BEYOND_API_KEY"] ?? "";
  const value = made();
  const beyond = t.client({ apiKey });
  const sandbox = await beyond.sandboxes.create({
    ...t.owned,
    envVars: { TOKEN: secret(value) },
  });
  await sandbox.exec("true", [], { check: true });
  const token = await sandbox.execToken();
  const traffic = sandbox.trafficAccessToken;
  assert.ok(traffic);
  const hidden = {
    "the API key": apiKey,
    "the command token": token.token.reveal(),
    "the traffic token": traffic.reveal(),
    "a secret's value": value,
  };
  for (const each of Object.values(hidden)) assert.ok(each.length > 8);

  const job = await sandbox.jobs.start("sleep", ["60"]);
  const elsewhere = recording((sent, response) => {
    if (sent.url.hostname.startsWith(`${sandbox.id}-`)) {
      throw new TypeError("fetch failed");
    }
    return response;
  });
  const unreachable = await t.client({ fetch: elsewhere.fetch }).sandboxes
    .connect(sandbox.id);
  const errors = {
    "a failed command": await thrown(() =>
      sandbox.shell("exit 1", { check: true })
    ),
    "a command whose connection failed": await thrown(() =>
      unreachable.exec("true")
    ),
    "a file whose connection failed": await thrown(() =>
      unreachable.files.write("/tmp/a", "a")
    ),
    "a missing file": await thrown(() => sandbox.files.read("/nope")),
    "a refused variable": await thrown(() =>
      sandbox.env.set("TOKEN", { value, secret: false })
    ),
    "a bad variable": await thrown(() =>
      sandbox.env.set("K", { value, allowedHosts: ["not a host"] })
    ),
    "a refused port": await thrown(() => sandbox.previewUrl({ port: 9999 })),
  };
  const things = {
    "the client": beyond,
    "the default client": sdk.beyond,
    "the sandbox": sandbox,
    "its variables": sandbox.env,
    "what is stored": await sandbox.env.list(),
    "its files": sandbox.files,
    "its jobs": sandbox.jobs,
    "a job": job,
    "a token": token,
    "the traffic token": traffic,
    "the raw client": beyond.api,
    ...errors,
  };
  for (const [what, thing] of Object.entries(things)) {
    const text = printed(thing);
    for (const [which, secretly] of Object.entries(hidden)) {
      // A fixed message: a failure must not print what it found.
      assert.ok(!text.includes(secretly), `${what} shows ${which}`);
    }
  }
  for (const [what, error] of Object.entries(errors)) {
    assert.ok(isBeyondError(error), what);
  }
});

e2e(
  "nothing that opens a sealed value can be imported",
  { sandboxes: 0 },
  async () => {
    const names = Object.keys(sdk).filter((n) =>
      /open|decrypt|unseal/i.test(n)
    );
    assert.deepEqual(names, []);
    for (const path of ["core/env-seal.mjs", "dist/index.mjs", "core/seal"]) {
      await assert.rejects(
        import(`@beyond.dev/sdk/${path}`),
        // Node's word for it, then Bun's.
        { code: /^ERR_(PACKAGE_PATH_NOT_EXPORTED|MODULE_NOT_FOUND)$/ },
      );
    }
  },
);

e2e(
  "in a web page no client is made, and nothing is sent",
  // The globals are this process's.
  { sandboxes: 0, exclusive: true },
  async (t) => {
    t.defer(() => {
      Reflect.deleteProperty(globalThis, "window");
      Reflect.deleteProperty(globalThis, "document");
    });
    Object.assign(globalThis, { window: {}, document: {} });
    let sent = 0;
    assert.throws(
      () =>
        new Beyond({
          fetch: async (input, init) => {
            sent++;
            return await fetch(input, init);
          },
        }),
      (e) => isBeyondError(e, "forbidden") && /server/.test(e.message),
    );
    assert.equal(sent, 0);
  },
);
