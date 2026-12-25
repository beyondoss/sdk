import {
  Beyond,
  beyond as shared,
  isBeyondError,
  Sandbox,
} from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { inspect } from "node:util";
import { changed, e2e, setting } from "./kit/index.ts";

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

e2e(
  "errors of the API and of a sandbox have one shape: a code, a hint and whether to retry",
  async (t) => {
    const sandbox = await t.sandbox();
    const window = { start: new Date(Date.now() - 60_000), end: new Date() };
    const failures = [
      ["not_found", () => t.beyond.sandboxes.connect(missing)],
      ["not_found", () => sandbox.files.read("/nowhere")],
      ["job_not_found", () => sandbox.jobs.get("nothing")],
      ["spawn_failed", () => sandbox.jobs.start("no-such-program")],
      ["invalid_query", () =>
        sandbox.countLogs({
          ...window,
          query: "level:error AND (",
          calculations: [{ op: "count" }],
        })],
    ] as const;
    for (const [code, call] of failures) {
      await assert.rejects(call(), (error) => {
        assert.ok(isBeyondError(error, code), `${code}: ${String(error)}`);
        assert.equal(error.name, "BeyondError", code);
        assert.ok(error.hint.length > 0, code);
        assert.equal(error.retryable, false, code);
        return true;
      }, code);
    }
    // One that can simply be made again says so: the request is sent on to a
    // port nothing listens on, a real refusal to connect.
    const cut = await t.client({
      maxRetries: 0,
      fetch: async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input);
        if (url.hostname.startsWith(`${sandbox.id}-`)) {
          return await fetch("http://127.0.0.1:1/", init);
        }
        return await fetch(input, init);
      },
    }).sandboxes.connect(sandbox.id);
    await assert.rejects(
      cut.files.read("/etc/hostname", { signal: AbortSignal.timeout(30_000) }),
      (error) => {
        assert.ok(isBeyondError(error, "transport"), String(error));
        assert.ok(error.hint.length > 0);
        assert.equal(error.retryable, true);
        return true;
      },
    );
  },
);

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

/** A `fetch` that asks for real and answers with what `change` makes of it. */
const answering =
  (
    change: (response: Response) => Response | Promise<Response>,
  ): typeof fetch =>
  async (input, init) => await change(await fetch(input, init));

for (
  const [status, code] of [
    [401, "unauthenticated"],
    [403, "forbidden"],
    [404, "not_found"],
    [429, "rate"],
    [503, "unavailable"],
    [504, "timeout"],
  ] as const
) {
  e2e(`a ${status} that says nothing else is ${code}`, none, async (t) => {
    const client = t.client({
      maxRetries: 0,
      fetch: answering(() => new Response("<html>", { status })),
    });
    await assert.rejects(
      client.limits.list(),
      (e) => isBeyondError(e, code) && e.status === status,
    );
  });
}

e2e("an answer that is not as expected is protocol", none, async (t) => {
  const wrong = t.client({
    fetch: answering((response) => changed(response, () => ({ name: 5 }))),
  });
  await assert.rejects(
    wrong.limits.get("max_snapshots"),
    (e) => isBeyondError(e, "protocol") && e.message.includes("name"),
  );
  const notJson = t.client({
    fetch: answering(() => new Response("<html>")),
  });
  await assert.rejects(
    notJson.limits.list(),
    (e) => isBeyondError(e, "protocol") && e.message.includes("not JSON"),
  );
});

e2e("a request that takes too long is given up", none, async (t) => {
  const slow = t.client({
    maxRetries: 0,
    requestTimeoutMs: 1000,
    fetch: async (input, init) => {
      await fetch(input, init);
      await sleep(30_000, undefined, { signal: init?.signal ?? undefined });
      throw new Error("not given up");
    },
  });
  const began = Date.now();
  await assert.rejects(
    slow.limits.list(),
    (e) => isBeyondError(e, "timeout"),
  );
  assert.ok(Date.now() - began < 10_000);
});

for (
  const [what, after] of [
    ["in seconds", () => "2"],
    ["as a date", () => new Date(Date.now() + 3000).toUTCString()],
  ] as const
) {
  e2e(`a Retry-After ${what} is waited out`, none, async (t) => {
    let asked = 0;
    const client = t.client({
      fetch: answering((response) =>
        ++asked === 1
          ? new Response("{}", {
            status: 429,
            headers: { "retry-after": after() },
          })
          : response
      ),
    });
    const began = Date.now();
    assert.ok((await client.limits.list()).length > 0);
    assert.equal(asked, 2);
    assert.ok(Date.now() - began >= 1900);
  });
}

e2e("a sandbox's 429 is rate", async (t) => {
  const sandbox = await t.client({
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const response = await fetch(input, init);
      return url.pathname === "/v1/exec"
        ? new Response("", { status: 429 })
        : response;
    },
  }).sandboxes.create(t.owned);
  await assert.rejects(sandbox.exec("true"), (e) => isBeyondError(e, "rate"));
});
