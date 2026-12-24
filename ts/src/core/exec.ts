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
import type { ExecOptions, ExecResult } from "../exec.js";
import { doorError, fromEngine } from "./engine-errors.js";
import { failWith, tailOf } from "./fail.js";
import type { Guest } from "./guest.js";
import { callKeys, checkCommand, checkOptions, type Keys } from "./options.js";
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
  let ran: EngineResult;
  try {
    ran = await new EngineSandbox(guest.transport).exec(command, [...args], {
      ...wireOptions(options),
      ...(stdin === undefined ? {} : { stdin }),
    });
  } catch (error) {
    signal?.throwIfAborted();
    throw commandError(error, guest);
  }
  const result: ExecResult = {
    exitCode: ran.exitCode,
    stdout: ran.stdoutText,
    stderr: ran.stderrText,
    stdoutBytes: ran.stdout,
    stderrBytes: ran.stderr,
    // An older sandbox reports none.
    killed: (ran.background ?? []).map(({ argv0, pid }) => ({ argv0, pid })),
  };
  if (ran.timedOut === true && timeoutMs !== undefined) {
    throw timedOut(command, timeoutMs, result);
  }
  if (check === true && result.exitCode !== 0) {
    throw failWith(
      "command_failed",
      `${command} exited with code ${result.exitCode}.`,
      {
        exitCode: result.exitCode,
        signal: null,
        outputTail: tailOf(
          result.stderrBytes.length > 0
            ? result.stderrBytes
            : result.stdoutBytes,
        ),
        result,
        jobId: undefined,
      },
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
