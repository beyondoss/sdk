// Look inside a sandbox with a command, over the sandbox's own HTTP.
import { type Beyond, isBeyondError, type Sandbox } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { eventually } from "./eventually.ts";
import { field } from "./ledger.ts";
import { real } from "./real.ts";

export interface Ran {
  readonly exitCode: number;
  readonly stdout: string;
}

export async function inside(given: Sandbox, script: string): Promise<Ran> {
  const sandbox = await real(given);
  const { token, execUrl } = await sandbox.execToken();
  await sandbox.refresh();
  const traffic = sandbox.trafficAccessToken?.reveal();
  // Just after `active` the sandbox's address can still answer 503 for a
  // moment. That reply means the command did not run; no other one is repeated.
  const answer = await eventually(async () => {
    const response = await fetch(new URL("v1/exec", execUrl), {
      method: "POST",
      redirect: "error",
      headers: {
        authorization: `Bearer ${token.reveal()}`,
        "content-type": "application/json",
        ...(traffic === undefined
          ? {}
          : { "beyond-traffic-access-token": traffic }),
      },
      body: JSON.stringify({ command: "sh", args: ["-c", script] }),
    });
    const text = await response.text();
    assert.notEqual(response.status, 503, `exec answered 503: ${text}`);
    return { response, text };
  });
  const { response, text } = answer;
  assert.ok(response.ok, `exec answered ${response.status}: ${text}`);
  const body: unknown = JSON.parse(text);
  const exitCode = field(body, "exit_code");
  const stdout = field(body, "stdout");
  assert.ok(typeof exitCode === "number" && typeof stdout === "string");
  // The server sends output as base64.
  return { exitCode, stdout: Buffer.from(stdout, "base64").toString("utf8") };
}

/** What a shell line prints, without the last newline. */
export async function output(
  sandbox: Sandbox,
  script: string,
): Promise<string> {
  return (await inside(sandbox, script)).stdout.trim();
}

/** After a restart or resume the address can answer 502 for a moment. */
export async function ready(sandbox: Sandbox): Promise<void> {
  await eventually(() => inside(sandbox, "true"), {
    within: 60_000,
    every: 500,
  });
}

/** Deletion is accepted at once and finishes a moment later. */
export async function gone(beyond: Beyond, id: string): Promise<void> {
  await eventually(async () => {
    try {
      const { state } = await beyond.sandboxes.connect(id);
      assert.match(state.status, /^delet(ing|ed)$/);
    } catch (error) {
      if (!isBeyondError(error, "not_found")) throw error;
    }
  });
}
