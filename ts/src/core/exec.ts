// `exec`, `shell` and `stream`: one request each, never sent twice.
import {
  ConnectError,
  type ExecResult as EngineResult,
  type Frame,
  Sandbox as EngineSandbox,
  SandboxError,
  TooLargeError,
} from "@beyond.dev/execd";
import { BeyondError } from "../errors.js";
import type { ExecOptions, ExecResult, KilledProcess } from "../exec.js";
import { doorError, fromEngine } from "./engine-errors.js";
import { failWith } from "./fail.js";
import type { Guest } from "./guest.js";
import { record } from "./json.js";
import { callKeys, checkOptions, type Keys } from "./options.js";
import { duration } from "./time.js";

type StreamOptions = Omit<ExecOptions, "check" | "stdin">;

const streamKeys: Keys<StreamOptions> = {
  ...callKeys,
  cwd: true,
  env: true,
  timeoutMs: true,
};

const execKeys: Keys<ExecOptions> = {
  ...streamKeys,
  stdin: true,
  check: true,
};

function bad(message: string): never {
  throw new BeyondError("bad_input", message);
}

/** A program and its arguments, as strings: none of them is parsed. */
function checkCommand(command: unknown, args: unknown): void {
  if (typeof command !== "string" || command === "") {
    bad("command must be the program to run, as a non-empty string.");
  }
  if (
    !Array.isArray(args) || !args.every((arg) => typeof arg === "string")
  ) bad("args must be a list of strings, one for each argument.");
}

function checkSettings(options: StreamOptions): void {
  const { cwd, env, timeoutMs } = options;
  if (cwd !== undefined && typeof cwd !== "string") {
    bad("cwd must be a path, as a string.");
  }
  if (
    env !== undefined
    && (typeof env !== "object" || env === null
      || !Object.values(env).every((value) => typeof value === "string"))
  ) bad("env must map each name to a string.");
  if (timeoutMs !== undefined) duration("timeoutMs", timeoutMs);
}

/** What the engine is asked. Its `env` and signal are sent only when given. */
function wireOptions(options: StreamOptions) {
  const { cwd, env, timeoutMs, signal } = options;
  return {
    ...(cwd === undefined ? {} : { cwd }),
    ...(env === undefined ? {} : { env: { ...env } }),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
    ...(signal === undefined ? {} : { signal }),
  };
}

/**
 * A command's failure. Whatever does not prove that it did not run is
 * `outcome_unknown`: a refusal (4xx, 429, 503) does, and so does a connection
 * that was never made, or an error from before anything was sent.
 */
function commandError(error: unknown, guest: Guest): unknown {
  if (error instanceof BeyondError || !(error instanceof SandboxError)) {
    return error;
  }
  if (error instanceof TooLargeError) {
    return new BeyondError(
      "output_too_large",
      "The command ran, and its output was too large to return. Use a job for it.",
      { status: error.status, cause: error },
    );
  }
  const status = error.wire?.status ?? error.status;
  const ranNothing = doorError(error) !== undefined
    || error instanceof ConnectError || error.kind === "invalid_request"
    || error.kind === "not_offered"
    || (status !== undefined
      && ((status >= 400 && status < 500) || status === 503));
  return ranNothing ? fromEngine(error, guest) : new BeyondError(
    "outcome_unknown",
    `The answer for a command on sandbox ${guest.id} never came: it may or may not have run. Check what it changed before running it again.`,
    { status, cause: error },
  );
}

/** The processes the reply says were left running, and were killed. */
async function killedIn(reply: Response): Promise<KilledProcess[]> {
  const raw = await reply.text();
  // Almost every reply has none, and then nothing is parsed twice.
  if (!raw.includes("\"background\"")) return [];
  const answer: unknown = JSON.parse(raw);
  const listed = record(answer)["background"];
  if (listed === undefined) return [];
  if (!Array.isArray(listed)) return malformed();
  return listed.map((entry: unknown) => {
    const { argv0, pid } = record(entry);
    return typeof argv0 === "string" && typeof pid === "number"
      ? { argv0, pid }
      : malformed();
  });
}

function malformed(): never {
  throw new BeyondError(
    "protocol",
    "The sandbox's answer is not as expected: background is not a list of processes.",
  );
}

export async function exec(
  guest: Guest,
  command: string,
  args: readonly string[] = [],
  options: ExecOptions = {},
): Promise<ExecResult> {
  checkOptions("exec()", options, execKeys);
  checkCommand(command, args);
  checkSettings(options);
  const { stdin, check, timeoutMs, signal } = options;
  if (
    stdin !== undefined && typeof stdin !== "string"
    && !(stdin instanceof Uint8Array)
  ) bad("stdin must be a string or a Uint8Array.");
  signal?.throwIfAborted();
  let reply: Response | undefined;
  const transport = guest.open((response) => {
    reply = response.clone();
  });
  // Whether this sandbox takes `env` is asked once, not once a command.
  transport.proveV1 = () => guest.transport.proveV1();
  let ran: EngineResult;
  try {
    ran = await new EngineSandbox(transport).exec(command, [...args], {
      ...wireOptions(options),
      ...(stdin === undefined ? {} : { stdin }),
    });
  } catch (error) {
    reply?.body?.cancel().catch(() => {});
    signal?.throwIfAborted();
    throw commandError(error, guest);
  }
  const result: ExecResult = {
    exitCode: ran.exitCode,
    stdout: ran.stdoutText,
    stderr: ran.stderrText,
    stdoutBytes: ran.stdout,
    stderrBytes: ran.stderr,
    killed: reply === undefined ? [] : await killedIn(reply),
  };
  if (ran.timedOut === true && timeoutMs !== undefined) {
    throw timedOut(command, timeoutMs, result);
  }
  if (check === true && result.exitCode !== 0) {
    throw failWith(
      "command_failed",
      `${command} exited with code ${result.exitCode}.`,
      { result },
    );
  }
  return result;
}

function timedOut(
  command: string,
  timeoutMs: number,
  output: { readonly stdout: string; readonly stderr: string },
): BeyondError {
  return failWith(
    "command_timeout",
    `${command} was stopped after ${timeoutMs} ms, its limit.`,
    { timeoutMs, stdout: output.stdout, stderr: output.stderr },
  );
}

export function shell(
  guest: Guest,
  script: string,
  options: ExecOptions = {},
): Promise<ExecResult> {
  return exec(guest, "sh", ["-c", script], options);
}

/** The frames as they come. A command over its limit ends in the error. */
export function stream(
  guest: Guest,
  command: string,
  args: readonly string[] = [],
  options: StreamOptions = {},
): AsyncIterable<Frame> {
  checkOptions("stream()", options, streamKeys);
  checkCommand(command, args);
  checkSettings(options);
  const { timeoutMs, signal } = options;
  async function* frames(): AsyncGenerator<Frame, void, void> {
    signal?.throwIfAborted();
    try {
      const source = guest.transport.stream(
        command,
        [...args],
        wireOptions(options),
      );
      for await (const frame of source) {
        yield frame;
        if (frame.type === "timed_out" && timeoutMs !== undefined) {
          throw timedOut(command, timeoutMs, { stdout: "", stderr: "" });
        }
      }
    } catch (error) {
      signal?.throwIfAborted();
      throw commandError(error, guest);
    }
  }
  return frames();
}
