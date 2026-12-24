// What every test shares: a client for the account under test, a label for this
// run, and a way to look inside a sandbox with a command token of its own.
import {
  Beyond,
  type ClientOptions,
  type CreateSandboxOptions,
  isBeyondError,
  type Sandbox,
} from "@beyond.dev/sdk";
import { randomUUID } from "node:crypto";

export const run = `sdk-${randomUUID().slice(0, 8)}`;

export function setting(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") {
    throw new Error(`${name} is not set`);
  }
  return value;
}

export function client(options: ClientOptions = {}): Beyond {
  return new Beyond({ baseUrl: setting("BEYOND_BASE_URL"), ...options });
}

/** Every sandbox is short-lived and carries the label of this run. */
export const owned = {
  ttlSeconds: 600,
  labels: { run },
} satisfies CreateSandboxOptions;

/** Delete what this run made, and nothing else. */
export async function removeLeftovers(beyond: Beyond): Promise<void> {
  for await (const sandbox of beyond.sandboxes.list({ labels: { run } })) {
    await sandbox.delete();
  }
}

/** Run a shell line with a token from the SDK, over the sandbox's own HTTP. */
export async function inside(
  sandbox: Sandbox,
  script: string,
): Promise<{ exitCode: number; stdout: string }> {
  const { token, execUrl } = await sandbox.execToken();
  await sandbox.refresh();
  const traffic = sandbox.trafficAccessToken?.reveal();
  const send = () =>
    fetch(new URL("v1/exec", execUrl), {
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
  // Just after `active` the sandbox's address can still answer 503 for a
  // moment. That reply means the command did not run.
  let response = await send();
  for (const deadline = Date.now() + 30_000; response.status === 503;) {
    if (Date.now() > deadline) break;
    await response.body?.cancel();
    await new Promise((resolve) => setTimeout(resolve, 250));
    response = await send();
  }
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`exec answered ${response.status}: ${text}`);
  }
  const body: unknown = JSON.parse(text);
  if (
    typeof body !== "object" || body === null
    || !("exit_code" in body) || !("stdout" in body)
    || typeof body.exit_code !== "number" || typeof body.stdout !== "string"
  ) {
    throw new Error("exec answered something else");
  }
  // The server sends output as base64.
  const stdout = Buffer.from(body.stdout, "base64").toString("utf8");
  return { exitCode: body.exit_code, stdout };
}

/** Deletion is accepted at once and finishes a moment later. */
export async function isGone(beyond: Beyond, id: string): Promise<boolean> {
  for (const deadline = Date.now() + 30_000; Date.now() < deadline;) {
    try {
      const sandbox = await beyond.sandboxes.connect(id);
      const { status } = sandbox.state;
      if (status === "deleting" || status === "deleted") return true;
    } catch (error) {
      if (isBeyondError(error, "not_found")) return true;
      throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}
