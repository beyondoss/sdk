import {
  Beyond,
  beyond as shared,
  isBeyondError,
  Sandbox,
} from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { test } from "node:test";
import { inspect } from "node:util";
import { client, owned, run } from "./support.ts";

const requests: string[] = [];
const beyond = client({ onRequest: ({ url }) => requests.push(url) });

function refused(options: ConstructorParameters<typeof Beyond>[0]): void {
  assert.throws(
    () => new Beyond(options),
    (e) => isBeyondError(e, "bad_input"),
  );
}

function unbuilt(error: unknown): boolean {
  return isBeyondError(error, "not_implemented")
    && /not built/.test(error.message);
}

void test("an invalid key is refused and never printed", async () => {
  const key = "not-a-real-key-4f9c1e";
  const wrong = client({ apiKey: key });
  await assert.rejects(wrong.limits.list(), (error) => {
    assert.ok(isBeyondError(error, "unauthenticated"));
    assert.equal(error.status, 401);
    assert.ok(error.hint);
    for (const printed of [
      inspect(error, { depth: 10, showHidden: true }),
      inspect(wrong, { depth: 10, showHidden: true }),
      JSON.stringify(error),
      String(error),
    ]) assert.ok(!printed.includes(key), "key shown");
    return true;
  });
});

void test("the API's errors arrive as BeyondError, beyond.api included", async () => {
  const missing = "zzzzzzzzzzzz";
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
  await assert.rejects(
    beyond.sandboxes.create({ ...owned, memoryMb: 500 }),
    (e) => isBeyondError(e) && e.status === 400,
  );
  const { data } = await beyond.api.GET("/v1/sandboxes", {
    params: { query: { label: [`run:${run}`] } },
  });
  assert.deepEqual(data, []);
});

void test("unsafe addresses and keys are refused before anything is sent", () => {
  refused({ baseUrl: "http://api.example.com" });
  refused({ baseUrl: "ftp://localhost" });
  refused({ baseUrl: "https://user:pass@example.com" });
  refused({ apiKey: "two\nlines" });
  assert.doesNotThrow(() => new Beyond({ baseUrl: "http://127.0.0.1:1" }));
  assert.throws(
    () => new Beyond({ apiKey: "" }),
    (e) => isBeyondError(e, "unauthenticated"),
  );
});

void test("an ID cannot lead a path somewhere else", async () => {
  const count = requests.length;
  await assert.rejects(
    beyond.sandboxes.connect(".."),
    (e) => isBeyondError(e, "bad_input"),
  );
  assert.equal(requests.length, count);
});

void test("what is not built says so and sends nothing", async () => {
  const count = requests.length;
  await assert.rejects(
    beyond.sandboxes.create({
      ...owned,
      envVars: { PORT: { value: "1", secret: false } },
    }),
    unbuilt,
  );
  assert.throws(() => beyond.envGroups.list("app"), unbuilt);
  assert.throws(() => beyond.templates.list(), unbuilt);
  assert.equal(requests.length, count);
});

void test("printing the default client does not configure it or show a key", () => {
  for (const value of [shared, Sandbox]) {
    const printed = inspect(value, { depth: 10 }) + JSON.stringify(value);
    assert.ok(!printed.includes(process.env["BEYOND_API_KEY"] ?? "?"));
  }
});
