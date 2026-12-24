// One answer to "may it have run?", whatever the operation.
import { isBeyondError, type Sandbox } from "@beyond.dev/sdk";
import assert from "node:assert/strict";
import { e2e, lost, recording, type Sent } from "./kit/index.ts";

/** The answer is real; this is what the SDK is handed in its place. */
const faults = {
  "a 500": () =>
    Response.json(
      { error: { code: "internal_error", message: "injected" } },
      { status: 500 },
    ),
  "a 502": () => new Response("", { status: 502 }),
  "a garbled 200": () => new Response("<html>", { status: 200 }),
  "a cut connection": lost,
  "a 400": () =>
    Response.json(
      { error: { code: "invalid_request", message: "injected" } },
      { status: 400 },
    ),
} satisfies Record<string, (response: Response) => Response | Promise<never>>;

type Fault = keyof typeof faults;

/** The faults that leave it open whether the change was made. */
const open = new Set<Fault>([
  "a 500",
  "a 502",
  "a garbled 200",
  "a cut connection",
]);

interface Operation {
  readonly method: string;
  readonly path: RegExp;
  /** The faults the engine does not wait out by sending again itself. */
  readonly faults: readonly Fault[];
  /** Does what must be there first, then returns the call under test. */
  readonly arrange: (sandbox: Sandbox) => Promise<() => Promise<unknown>>;
}

const all: readonly Fault[] = [
  "a 500",
  "a 502",
  "a garbled 200",
  "a cut connection",
  "a 400",
];
/** A job's start and input are sent again after a 502 or a cut. */
const notResent: readonly Fault[] = ["a 500", "a garbled 200", "a 400"];

const running = (sandbox: Sandbox) => sandbox.jobs.start("sleep", ["300"]);
const reading = (sandbox: Sandbox) =>
  sandbox.jobs.start("cat", [], { stdin: true });
const write = { method: "PUT", path: /\/v1\/files$/, faults: all };
const stdin = { method: "POST", path: /\/stdin$/, faults: notResent };

const operations: Readonly<Record<string, Operation>> = {
  "exec": {
    method: "POST",
    path: /\/v1\/exec$/,
    faults: all,
    arrange: async (sandbox) => () => sandbox.exec("true"),
  },
  "jobs.start": {
    method: "POST",
    path: /\/v1\/jobs$/,
    faults: notResent,
    arrange: async (sandbox) => () => running(sandbox),
  },
  "jobs.start with a signal": {
    method: "POST",
    path: /\/v1\/jobs$/,
    faults: notResent,
    arrange: async (sandbox) => () =>
      sandbox.jobs.start("sleep", ["300"], {
        signal: new AbortController().signal,
      }),
  },
  "job.kill": {
    method: "POST",
    path: /\/stop$/,
    faults: all,
    arrange: async (sandbox) => {
      const job = await running(sandbox);
      return () => job.kill();
    },
  },
  "job.signal": {
    method: "POST",
    path: /\/signal$/,
    faults: all,
    arrange: async (sandbox) => {
      const job = await running(sandbox);
      return () => job.signal("SIGUSR1");
    },
  },
  "stdin.write": {
    ...stdin,
    arrange: async (sandbox) => {
      const job = await reading(sandbox);
      return () => job.stdin.write("x");
    },
  },
  "stdin.end": {
    ...stdin,
    arrange: async (sandbox) => {
      const job = await reading(sandbox);
      return () => job.stdin.end();
    },
  },
  "stdin.writeAt": {
    ...stdin,
    arrange: async (sandbox) => {
      const job = await reading(sandbox);
      return () => job.stdin.writeAt(0, "x");
    },
  },
  "files.write": {
    ...write,
    arrange: async (sandbox) => () => sandbox.files.write("/tmp/o", "x"),
  },
  "files.write guarded": {
    ...write,
    arrange: async (sandbox) => {
      await sandbox.files.delete("/tmp/once");
      return () => sandbox.files.write("/tmp/once", "x", { createOnly: true });
    },
  },
  "files.write of a stream": {
    ...write,
    arrange: async (sandbox) => () =>
      sandbox.files.write("/tmp/s", new Blob(["x"]).stream()),
  },
  "files.delete": {
    method: "DELETE",
    path: /\/v1\/files$/,
    faults: all,
    arrange: async (sandbox) => {
      await sandbox.files.write("/tmp/d", "x");
      return () => sandbox.files.delete("/tmp/d");
    },
  },
};

async function outcome(call: () => Promise<unknown>): Promise<string> {
  try {
    await call();
    return "no error";
  } catch (error) {
    return isBeyondError(error) ? error.code : String(error);
  }
}

e2e(
  "the same fault says the same about whether it happened, on every operation",
  { timeoutMs: 600_000 },
  async (t) => {
    const made = await t.sandbox();
    let armed: { operation: Operation; fault: Fault } | undefined;
    const traffic = recording((sent: Sent, response) => {
      const now = armed;
      if (
        now === undefined || sent.method !== now.operation.method
        || !now.operation.path.test(sent.url.pathname)
      ) return response;
      armed = undefined;
      return faults[now.fault](response);
    });
    const sandbox = await t.client({ fetch: traffic.fetch }).sandboxes.connect(
      made.id,
    );
    await sandbox.exec("true");

    const seen: Record<string, string> = {};
    const wanted: Record<string, string> = {};
    for (const [name, operation] of Object.entries(operations)) {
      for (const fault of operation.faults) {
        const call = await operation.arrange(sandbox);
        armed = { operation, fault };
        const row = `${name}, ${fault}`;
        seen[row] = await outcome(call);
        wanted[row] = open.has(fault) ? "outcome_unknown" : "bad_input";
        assert.equal(armed, undefined, `${row}: the request was not seen`);
      }
      await sandbox.jobs.wipe();
    }
    assert.deepEqual(seen, wanted);
  },
);
