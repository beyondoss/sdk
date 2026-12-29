import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { TestContext } from "./test.ts";

/** Install one disposable static connection. Each test owns its deletion. */
export async function installConnection(t: TestContext) {
  const { api } = t.beyond;
  // The current version cannot be deleted. Every run publishes the same
  // manifest, so only one version persists and each connection is disposable.
  const connector = "e2e-sandbox-link";
  await api.POST("/v1/connectors", {
    body: {
      schema: 1,
      slug: connector,
      name: "Sandbox link test",
      auth: "static",
      hosts: [{ host: "link.example.com", present: { scheme: "bearer" } }],
      scopes: [],
    },
  });
  const installed = await api.POST(
    "/v1/integrations/{connector}/install",
    {
      params: { path: { connector } },
      body: { display_name: t.name("linked"), secret_value: randomUUID() },
    },
  );
  assert.equal("secret" in installed, false);
  const { connection } = installed;
  assert.ok(connection !== undefined);
  return connection;
}
