// Variables and secrets in tests. Every value here is made up.
import type { Beyond, EnvVars, Sandbox } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { output } from "./inside.ts";
import { skip } from "./skip.ts";
import type { TestContext } from "./test.ts";

/** A public site that answers with what it was sent, over HTTPS. */
export const ECHO = "httpbin.org";
/** Another one, which no test allows. */
export const OTHER = "httpbingo.org";

export const made = (): string => `made-up-${randomBytes(12).toString("hex")}`;

/** A secret that may go to the echo site. */
export function secret(value = made()) {
  return { value, allowedHosts: [ECHO] } as const;
}

/**
 * The status the echo site gives a request from inside the sandbox whose
 * password is the variable `name`: 200 only when `expected` arrived there.
 */
export function received(
  sandbox: Sandbox,
  name: string,
  expected: string,
  host = ECHO,
): Promise<string> {
  return output(
    sandbox,
    `curl -s -m 20 -o /dev/null -w '%{http_code}' -u "u:$${name}" https://${host}/basic-auth/u/${expected}`,
  );
}

/** The app a sandbox lands in when a create names none. */
export async function defaultApp(beyond: Beyond): Promise<string> {
  const { data } = await beyond.api.GET("/v1/apps");
  const app = data.find((each) => each.name === "default");
  assert.ok(app, "the workspace has no default app");
  return app.id;
}

/** A `fetch` that keeps every request body it sends, and sends it for real. */
export function recorder(): {
  fetch: typeof fetch;
  sent: { method: string; path: string; body: string }[];
} {
  const sent: { method: string; path: string; body: string }[] = [];
  return {
    sent,
    fetch: (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      sent.push({
        method: init?.method ?? "GET",
        path: url.pathname,
        body: typeof init?.body === "string" ? init.body : "",
      });
      return fetch(input, init);
    },
  };
}

/** What a JavaScript caller, without the types, might pass. */
export function untyped(json: string): EnvVars {
  const vars: EnvVars = {};
  // `Object.assign` takes any object, which is what JavaScript would pass.
  Object.assign(vars, JSON.parse(json));
  return vars;
}

/**
 * A home directory of its own, so that nothing remembered before counts. It
 * changes this process: only for a test that runs alone.
 */
export async function freshHome(t: TestContext): Promise<string> {
  const home = process.env["HOME"];
  const path = await mkdtemp(join(tmpdir(), "beyond-e2e-"));
  process.env["HOME"] = path;
  t.defer(async () => {
    process.env["HOME"] = home;
    await rm(path, { recursive: true, force: true });
  });
  // Bun reads HOME once, when it starts: the test would use the real one.
  if (homedir() !== path) skip("This runtime cannot change its home folder");
  return path;
}
