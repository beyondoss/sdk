// One whole job, as a user would do it, for every runtime. It imports only the
// public API and needs nothing but `fetch` and what the SDK itself needs, so
// each runner can bundle or load it. `ts/tools/runtimes/run.mts` runs it.
import type { Beyond, OwnedSandbox } from "@beyond.dev/sdk";

export interface Step {
  readonly step: string;
  readonly ok: boolean;
  /** Why it failed. */
  readonly detail?: string;
}

/** The names of the steps, in order. A runner reports every one. */
export const STEPS = [
  "create",
  "command",
  "stream",
  "file",
  "errors",
  "logs",
  "secret",
  "wait",
  "delete",
] as const;

type Name = (typeof STEPS)[number];

function check(held: boolean, what: string): void {
  if (!held) throw new Error(what);
}

function said(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = error.cause instanceof Error
    ? ` (cause: ${error.cause.message})`
    : "";
  return `${error.name}: ${error.message}${cause}`;
}

export async function scenario(
  beyond: Beyond,
  isBeyondError: typeof import("@beyond.dev/sdk").isBeyondError,
  labels: Readonly<Record<string, string>>,
): Promise<Step[]> {
  const steps: Step[] = [];
  let sandbox: OwnedSandbox | undefined;

  async function step(
    name: Name,
    work: (made: OwnedSandbox) => Promise<void>,
  ): Promise<void> {
    if (sandbox === undefined) {
      steps.push({ step: name, ok: false, detail: "not run: no sandbox" });
      return;
    }
    try {
      await work(sandbox);
      steps.push({ step: name, ok: true });
    } catch (error) {
      steps.push({ step: name, ok: false, detail: said(error) });
    }
  }

  try {
    sandbox = await beyond.sandboxes.create({ ttlSeconds: 600, labels });
    steps.push({ step: "create", ok: true });
  } catch (error) {
    steps.push({ step: "create", ok: false, detail: said(error) });
  }

  await step("command", async (made) => {
    const { stdout, exitCode } = await made.exec("echo", ["hello"]);
    check(exitCode === 0 && stdout === "hello\n", `echo printed ${stdout}`);
  });

  await step("stream", async (made) => {
    const decoder = new TextDecoder();
    let out = "";
    for await (
      const frame of made.stream("sh", [
        "-c",
        "echo one; sleep 1; echo two",
      ])
    ) {
      if (frame.type === "stdout") {
        out += decoder.decode(frame.data, { stream: true });
      }
    }
    check(out === "one\ntwo\n", `the stream gave ${JSON.stringify(out)}`);
  });

  await step("file", async (made) => {
    const text = "written from outside\n";
    await made.files.write("/tmp/runtime.txt", text);
    check(await made.files.read("/tmp/runtime.txt") === text, "read differs");
    const { stdout } = await made.exec("cat", ["/tmp/runtime.txt"]);
    check(stdout === text, "the sandbox sees another file");
  });

  await step("errors", async (made) => {
    try {
      await made.files.read("/tmp/no-such-file");
    } catch (error) {
      check(isBeyondError(error, "not_found"), said(error));
      return;
    }
    throw new Error("reading a missing file did not fail");
  });

  // Answers only: what a sandbox logs is what its jobs print.
  await step("logs", async (made) => {
    for await (const entry of made.logs({ since: "15m" })) {
      check(typeof entry.type === "string", "not a log entry");
      break;
    }
  });

  // Encrypted here; after a restart the program holds a placeholder for it.
  await step("secret", async (made) => {
    const value = `not-a-real-key-${crypto.randomUUID()}`;
    const change = await made.env.set("RUNTIME_TOKEN", {
      value,
      allowedHosts: ["api.example.com"],
    });
    check(change.appliesAtRestart.includes("RUNTIME_TOKEN"), "not accepted");
    await made.restart();
    const { stdout } = await made.exec("printenv", ["RUNTIME_TOKEN"]);
    const seen = stdout.trim();
    check(seen !== "" && seen !== value, "the program has no placeholder");
  });

  // A job, and waiting for what it prints while it runs.
  await step("wait", async (made) => {
    const job = await made.jobs.start("sh", [
      "-c",
      "sleep 2; echo ready; sleep 60",
    ]);
    await job.waitForOutput("ready", { timeoutMs: 30_000 });
    await job.kill();
  });

  await step("delete", async (made) => {
    await made.delete();
  });

  return steps;
}
