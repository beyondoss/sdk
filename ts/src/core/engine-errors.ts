// The one place an engine error becomes a `BeyondError`.
import {
  EndedBeforeOutputError,
  InvalidQueryError,
  JobExistsError,
  JobGoneError,
  JobRunningError,
  KeyConflictError,
  OutputLostError,
  SandboxError,
  SandboxGoneError,
  SessionEndedError,
  StdinClosedError,
  StdinGapError,
  TooLargeError,
} from "@beyond.dev/execd";
import { BeyondError, type ErrorCode } from "../errors.js";
import type { GuestErrorCode } from "../generated/guest-errors.js";
import { failWith } from "./fail.js";
import { type Guest, PLACEHOLDER } from "./guest.js";
import { hints } from "./hints.js";

/** The BeyondError the engine wrapped, thrown by the door before it sent. */
export function doorError(error: unknown): BeyondError | undefined {
  for (let at = error; at instanceof Error; at = at.cause) {
    if (at instanceof BeyondError) return at;
  }
  return undefined;
}

function isCode(value: string): value is ErrorCode {
  return Object.hasOwn(hints, value);
}

/** The engine's and the sandbox's words for what has a name of ours. */
const renamed = {
  auth: "unauthorized",
  internal_error: "internal",
  invalid_request: "bad_input",
  invalid_framing: "bad_input",
  missing_path: "bad_input",
  missing_scope: "bad_input",
  unknown_field: "bad_input",
  range_not_satisfiable: "bad_input",
  request_timeout: "timeout",
  path_stuck: "unavailable",
  survivors: "conflict",
  io_error: "io",
  method_not_allowed: "not_offered",
  // The gateway in front of the sandbox.
  bad_request: "bad_input",
  bad_gateway: "unavailable",
} as const satisfies Readonly<Record<string, ErrorCode>>;

/** What a sandbox answers that its spec does not list. */
type UnlistedCode = "io_error" | "method_not_allowed" | "not_implemented";

/** What the gateway in front of a sandbox answers itself. */
type GatewayCode =
  | "bad_gateway"
  | "bad_request"
  | "conflict"
  | "forbidden"
  | "internal"
  | "unavailable";

/**
 * Does not compile while a code that can be answered has no name of ours: add it
 * to `renamed`, or to `ErrorDetails` and `hints`.
 */
type AllNamed<Left extends never> = Left;
export type Unnamed = AllNamed<
  Exclude<
    GuestErrorCode | UnlistedCode | GatewayCode,
    ErrorCode | keyof typeof renamed
  >
>;

function isRenamed(code: string): code is keyof typeof renamed {
  return Object.hasOwn(renamed, code);
}

/** The gateway lost the answer: unlike a 503, the request may have run. */
const ANSWER_LOST_HINT =
  "It may have run: check the effect before repeating a change.";

function codeOfStatus(status: number | undefined): ErrorCode {
  if (status === undefined) return "endpoint";
  if (status >= 300 && status < 400) return "protocol";
  if (status === 404) return "not_found";
  if (status === 429) return "rate";
  if (status === 502 || status === 503 || status === 504) return "unavailable";
  return status === 500 ? "internal" : "endpoint";
}

function converted(
  error: SandboxError,
  message: string,
  options: ConstructorParameters<typeof BeyondError>[2],
): BeyondError {
  if (error instanceof EndedBeforeOutputError) {
    return failWith("ended_before_output", message, {
      jobId: error.id,
      exitCode: error.end.exitCode,
      signal: error.end.signal,
      outputTail: error.output,
    }, options);
  }
  if (error instanceof JobGoneError) {
    return failWith("job_not_found", message, { jobId: error.id }, options);
  }
  if (error instanceof JobExistsError) {
    return failWith("job_exists", message, { jobId: error.id }, options);
  }
  if (error instanceof JobRunningError) {
    return failWith("job_running", message, { jobId: error.id }, options);
  }
  if (error instanceof KeyConflictError) {
    return failWith("key_conflict", message, { jobId: error.id }, options);
  }
  if (error instanceof StdinClosedError) {
    return failWith("stdin_closed", message, {
      reason: error.reason,
      written: error.written,
    }, options);
  }
  if (error instanceof StdinGapError) {
    return failWith("gap", message, { written: error.written }, options);
  }
  if (error instanceof OutputLostError) {
    return failWith("output_lost", message, {
      bytes: error.bytes,
      offset: error.offset,
    }, options);
  }
  if (error instanceof InvalidQueryError) {
    return failWith("invalid_query", message, { at: error.at }, options);
  }
  if (error instanceof SandboxGoneError) {
    return new BeyondError("sandbox_gone", message, options);
  }
  if (error instanceof SessionEndedError) {
    return new BeyondError("session_ended", message, options);
  }
  if (error instanceof TooLargeError) {
    return new BeyondError("too_large", message, options);
  }
  const code = isRenamed(error.code)
    ? renamed[error.code]
    : error.code === "endpoint"
    ? codeOfStatus(error.status)
    : error.code;
  return isCode(code)
    ? new BeyondError(code, message, options)
    : failWith("unknown", message, { apiCode: code }, options);
}

/**
 * What to throw for `error`. An engine error keeps its code, hint, whether it
 * is retryable and itself as `cause`; anything else is returned as it is.
 */
export function fromEngine(error: unknown, guest: Guest): unknown {
  if (error instanceof BeyondError) return error;
  if (!(error instanceof SandboxError)) return error;
  const wrapped = doorError(error);
  if (wrapped !== undefined) return wrapped;
  const status = error.wire?.status ?? error.status;
  const refused = status === 403 ? guest.refused(error.code) : undefined;
  if (refused !== undefined) return refused;
  const said = error.detail.replaceAll(
    `exec endpoint ${PLACEHOLDER}`,
    `sandbox ${guest.id}`,
  );
  // Only a write from a stream says this.
  const message = error.nothingWritten
    ? `${said.replace(/\.$/, "")}. Nothing was written.`
    : said;
  const made = converted(error, message, { status, cause: error });
  const hint = error.hint
    ?? (status === 502 || status === 504 ? ANSWER_LOST_HINT : undefined);
  return Object.assign(made, {
    retryable: error.retryable,
    ...(hint === undefined ? {} : { hint }),
  });
}

/** An iterator whose errors are translated. Leaving the loop leaves it too. */
export async function* translated<T>(
  source: AsyncIterable<T>,
  guest: Guest,
  signal: AbortSignal | undefined,
): AsyncGenerator<T, void, void> {
  try {
    yield* source;
    // Some readers only end when stopped, which would look like the end.
    signal?.throwIfAborted();
  } catch (error) {
    signal?.throwIfAborted();
    throw fromEngine(error, guest);
  }
}

/** The answer of `call`, or its error translated. */
export async function engine<T>(
  guest: Guest,
  signal: AbortSignal | undefined,
  call: () => Promise<T>,
): Promise<T> {
  try {
    return await call();
  } catch (error) {
    signal?.throwIfAborted();
    throw fromEngine(error, guest);
  }
}
