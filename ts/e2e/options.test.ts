// Options the SDK does not know are refused before anything is sent, and
// BEYOND_BASE_URL is read like the key.
import { Beyond, isBeyondError } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { e2e, proxy, setting, type TestContext } from "./kit/index.ts";
import { PYTHON } from "./kit/mode.ts";

const none = { sandboxes: 0 };
const missing = "zzzzzzzzzzzz";

/** Calls as JavaScript would, past what the types allow. */
function call(owner: object, name: string, ...args: unknown[]): unknown {
  const method: unknown = Reflect.get(owner, name);
  assert.ok(typeof method === "function", `no method ${name}`);
  return Reflect.apply(method, owner, args);
}

async function refused(
  t: TestContext,
  names: string,
  work: () => unknown,
): Promise<void> {
  const before = t.requests.length;
  await assert.rejects(async () => await work(), (error) => {
    assert.ok(isBeyondError(error, "bad_input"), String(error));
    assert.ok(error.message.includes(names), error.message);
    return true;
  });
  assert.equal(t.requests.length, before, "something was sent");
}

const client: readonly (readonly [
  string,
  string,
  (beyond: Beyond) => unknown,
])[] = [
  [
    "create with a string",
    "object",
    (b) => call(b.sandboxes, "create", "my-template"),
  ],
  [
    "create with null",
    "object",
    (b) => call(b.sandboxes, "create", null),
  ],
  [
    "create",
    "timeoutMs",
    (b) => call(b.sandboxes, "create", { timeoutMs: 5 }),
  ],
  [
    "a repo",
    "branch",
    (b) =>
      call(b.sandboxes, "create", {
        repo: { url: "https://github.com/a/b", branch: "x" },
      }),
  ],
  [
    "outbound",
    "allowed",
    (b) =>
      call(b.sandboxes, "create", {
        outbound: { mode: "deny_all", allowed: [] },
      }),
  ],
  [
    "connect",
    "timeout",
    (b) => call(b.sandboxes, "connect", missing, { timeout: 1 }),
  ],
  [
    "list",
    "metadata",
    (b) => call(b.sandboxes, "list", { metadata: { a: "1" } }),
  ],
  [
    "a page",
    "cursor",
    (b) => {
      const listed = b.sandboxes.list();
      return call(listed, "page", { cursor: "x" });
    },
  ],
  [
    "a signal where options go",
    "aborted",
    (b) => call(b.limits, "list", AbortSignal.timeout(1000)),
  ],
  [
    "limits.get",
    "cache",
    (b) => call(b.limits, "get", "max_volumes", { cache: true }),
  ],
  [
    "snapshots.get",
    "wait",
    (b) => call(b.snapshots, "get", missing, { wait: true }),
  ],
  [
    "snapshots.list",
    "sandbox_id",
    (b) => call(b.snapshots, "list", { sandbox_id: missing }),
  ],
  [
    "envEvents.list",
    "kind",
    (b) => call(b.envEvents, "list", { groupId: "g" }, { kind: "set" }),
  ],
  [
    "supportRequests.create",
    "urgent",
    (b) => call(b.supportRequests, "create", "m", { urgent: true }),
  ],
  [
    "envGroups.list",
    "x",
    (b) => call(b.envGroups, "list", { x: 1 }),
  ],
  [
    "envGroups.get",
    "x",
    (b) => call(b.envGroups, "get", "g", { x: 1 }),
  ],
  [
    "envGroups.replace",
    "x",
    (b) => call(b.envGroups, "replace", "g", {}, { x: 1 }),
  ],
  [
    "envGroups.setAll",
    "x",
    (b) => call(b.envGroups, "setAll", "g", {}, { x: 1 }),
  ],
  [
    "envGroups.set",
    "x",
    (b) =>
      call(
        b.envGroups,
        "set",
        "g",
        "A",
        { value: "1", secret: false },
        { x: 1 },
      ),
  ],
  [
    "envGroups.unset",
    "x",
    (b) => call(b.envGroups, "unset", "g", "A", { x: 1 }),
  ],
  [
    "envGroups.delete",
    "x",
    (b) => call(b.envGroups, "delete", "g", { x: 1 }),
  ],
];

for (const [what, names, work] of client) {
  e2e(`${what}: what is not known is refused`, none, async (t) => {
    await refused(t, names, () => work(t.beyond));
  });
}

e2e("a client option that is not known is refused", none, async (t) => {
  await refused(t, "baseURL", () => t.client(Object.fromEntries([
    ["baseURL", "https://example.com"],
  ])));
});

e2e("a sandbox refuses options it does not know", async (t) => {
  const s = await t.sandbox();
  const at = new Date();
  const range = { start: at, end: at };
  const plain = { value: "1", secret: false };
  const calls: readonly (readonly [string, () => unknown])[] = [
    ["force", () => call(s, "refresh", { force: true })],
    ["timeout", () => call(s, "pause", { timeout: 1 })],
    ["timeout", () => call(s, "resume", { timeout: 1 })],
    ["hard", () => call(s, "restart", { hard: true })],
    ["memory", () => call(s, "update", { memory: 1024 })],
    ["version", () => call(s, "update", {}, { version: 1 })],
    ["force", () => call(s, "delete", { force: true })],
    ["x", () => call(s, "activity", { x: 1 })],
    ["ttl", () => call(s, "previewUrl", { ttl: 1 })],
    ["ttl", () => call(s, "execToken", { ttl: 1 })],
    ["x", () => call(s, "revokeExecTokens", { x: 1 })],
    ["key", () => call(s, "sshCertificate", { key: "k" })],
    ["n", () => call(s, "fork", { n: 2 })],
    ["name", () => call(s, "snapshot", { name: "x" })],
    [
      "cmd",
      () =>
        call(s, "snapshot", {
          startup: { command: "a", readyCommand: "b", cmd: "c" },
        }),
    ],
    ["metric", () => call(s, "metrics", { ...range, metric: "x" })],
    ["type", () => call(s, "events", { ...range, type: "x" })],
    ["x", () => call(s.env, "list", { x: 1 })],
    ["secret", () => call(s.env, "set", "A", plain, { secret: false })],
    ["replace", () => call(s.env, "setAll", {}, { replace: true })],
    ["x", () => call(s.env, "delete", "A", { x: 1 })],
  ];
  for (const [names, work] of calls) await refused(t, names, work);
});

/** `make` with `BEYOND_BASE_URL` set to `value`, then put back. */
function withBaseUrl<T>(value: string, make: () => T): T {
  const before = setting("BEYOND_BASE_URL");
  process.env["BEYOND_BASE_URL"] = value;
  try {
    return make();
  } finally {
    process.env["BEYOND_BASE_URL"] = before;
  }
}

e2e("BEYOND_BASE_URL is where requests go", none, async (t) => {
  await using through = await proxy(() => "pass");
  const pointed = withBaseUrl(through.url, () => t.client());
  await pointed.limits.list();
  assert.deepEqual(through.seen.map((r) => r.path), ["/v1/flags"]);
});

e2e("an idempotencyKey a header cannot hold is bad_input", async (t) => {
  for (const idempotencyKey of ["a\nb", " a", "", "naïve ✓"]) {
    await assert.rejects(
      t.beyond.sandboxes.create({ ...t.owned, idempotencyKey }),
      (e) =>
        isBeyondError(e, "bad_input") && e.message.includes("idempotencyKey"),
      JSON.stringify(idempotencyKey),
    );
  }
  const idempotencyKey = `${t.name("import")} run 5`;
  const made = await t.sandbox({ idempotencyKey });
  const again = await t.beyond.sandboxes.create({
    ...t.owned,
    idempotencyKey,
  });
  assert.equal(again.id, made.id);
});

e2e("BEYOND_BASE_URL is checked like baseUrl", none, async () => {
  for (const value of ["", "http://api.example.com", "https://u:p@a.example"]) {
    assert.throws(
      () => withBaseUrl(value, () => new Beyond()),
      (e) => isBeyondError(e, "bad_input"),
      value,
    );
  }
  assert.doesNotThrow(() =>
    withBaseUrl("ftp://a", () => new Beyond({ baseUrl: "http://localhost:1" }))
  );
});

e2e("a cwd or env of the wrong type is refused", async (t) => {
  const s = await t.sandbox();
  const before = t.requests.length;
  for (
    const [name, work] of [
      ["cwd", () => call(s, "exec", "true", [], { cwd: 5 })],
      ["env", () => call(s, "exec", "true", [], { env: { A: 1 } })],
      // `None` is how Python leaves an argument out.
      ...(PYTHON
        ? []
        : [["env", () => call(s, "exec", "true", [], { env: null })] as const]),
    ] as const
  ) {
    await assert.rejects(
      async () => await work(),
      (e) => isBeyondError(e, "bad_input") && e.message.startsWith(name),
    );
  }
  assert.equal(t.requests.length, before);
});
