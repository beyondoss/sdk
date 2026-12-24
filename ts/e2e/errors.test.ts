import {
  Beyond,
  beyond as shared,
  isBeyondError,
  Sandbox,
} from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { inspect } from "node:util";
import { e2e, setting } from "./kit/index.ts";

const none = { sandboxes: 0 };
const missing = "zzzzzzzzzzzz";

e2e("an invalid key is refused and never printed", none, async (t) => {
  const key = "not-a-real-key-4f9c1e";
  const wrong = t.client({ apiKey: key });
  await assert.rejects(wrong.limits.list(), (error) => {
    assert.ok(isBeyondError(error, "unauthenticated"));
    assert.equal(error.status, 401);
    assert.ok(error.hint);
    for (
      const printed of [
        inspect(error, { depth: 10, showHidden: true }),
        inspect(wrong, { depth: 10, showHidden: true }),
        JSON.stringify(error),
        String(error),
      ]
    ) assert.ok(!printed.includes(key), "key shown");
    return true;
  });
});

e2e("the API's errors arrive as BeyondError", none, async ({ beyond }) => {
  await assert.rejects(
    beyond.sandboxes.connect(missing),
    (e) => isBeyondError(e, "not_found") && e.status === 404,
  );
  await assert.rejects(
    beyond.api.GET("/v1/sandboxes/{sandbox_id}", {
      params: { path: { sandbox_id: missing } },
    }),
    (e) => isBeyondError(e, "not_found"),
  );
});

e2e("a create the API refuses is an error with its status", async (t) => {
  await assert.rejects(
    t.sandbox({ memoryMb: 500 }),
    (e) => isBeyondError(e) && e.status === 400,
  );
});

for (
  const [what, options] of [
    ["plain HTTP to another host", { baseUrl: "http://api.example.com" }],
    ["another scheme", { baseUrl: "ftp://localhost" }],
    ["a password in the address", { baseUrl: "https://u:p@example.com" }],
    ["a key with a line break", { apiKey: "two\nlines" }],
  ] as const
) {
  e2e(`${what} is refused before anything is sent`, none, async () => {
    assert.throws(
      () => new Beyond(options),
      (e) => isBeyondError(e, "bad_input"),
    );
  });
}

e2e("plain HTTP to this machine is allowed", none, async () => {
  assert.doesNotThrow(() => new Beyond({ baseUrl: "http://127.0.0.1:1" }));
  assert.throws(
    () => new Beyond({ apiKey: "" }),
    (e) => isBeyondError(e, "unauthenticated"),
  );
});

e2e("an ID cannot lead a path somewhere else", none, async (t) => {
  await assert.rejects(
    t.beyond.sandboxes.connect(".."),
    (e) => isBeyondError(e, "bad_input"),
  );
  assert.deepEqual(t.requests, []);
});

e2e("what is not built says so and sends nothing", none, async (t) => {
  assert.throws(
    () => t.beyond.repos.branches("any"),
    (e) => isBeyondError(e, "not_implemented") && /not built/.test(e.message),
  );
  assert.deepEqual(t.requests, []);
});

e2e("printing the default client shows no key", none, async () => {
  for (const value of [shared, Sandbox]) {
    const printed = inspect(value, { depth: 10 }) + JSON.stringify(value);
    assert.ok(!printed.includes(setting("BEYOND_API_KEY")), "key shown");
  }
});

e2e(
  "an error carries the request's ID, as onResponse does",
  none,
  async (t) => {
    const seen: (string | undefined)[] = [];
    const client = t.client({
      onResponse: ({ requestId }) => seen.push(requestId),
    });
    await assert.rejects(client.sandboxes.connect(missing), (error) => {
      assert.ok(isBeyondError(error, "not_found"), String(error));
      assert.ok(error.requestId, "no request ID");
      assert.deepEqual(seen, [error.requestId]);
      return true;
    });
  },
);
