// What the variable tests share. Every value here is made up.
import type { Sandbox } from "@beyond.dev/sdk";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { inside } from "./support.ts";

export const made = (): string => `made-up-${randomBytes(12).toString("hex")}`;

/** A `fetch` that keeps every request it sends, and sends it for real. */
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

export async function output(
  sandbox: Sandbox,
  script: string,
): Promise<string> {
  return (await inside(sandbox, script)).stdout.trim();
}

/**
 * The status httpbin gives a request from inside the sandbox whose password is
 * the variable `name`: 200 only when the host received `expected` there.
 */
export function received(
  sandbox: Sandbox,
  name: string,
  expected: string,
): Promise<string> {
  return output(
    sandbox,
    `curl -s -m 20 -o /dev/null -w '%{http_code}' -u "u:$${name}" https://httpbin.org/basic-auth/u/${expected}`,
  );
}

/** A change reaches a running sandbox within 10 seconds. */
export async function eventually(
  read: () => Promise<string>,
  wanted: string,
): Promise<string> {
  let seen = await read();
  for (const deadline = Date.now() + 20_000; seen !== wanted;) {
    if (Date.now() > deadline) break;
    await sleep(500);
    seen = await read();
  }
  return seen;
}

/** After a restart the address can answer 502 for a moment. */
export async function ready(sandbox: Sandbox): Promise<void> {
  for (const deadline = Date.now() + 60_000;;) {
    try {
      await inside(sandbox, "true");
      return;
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await sleep(500);
    }
  }
}
