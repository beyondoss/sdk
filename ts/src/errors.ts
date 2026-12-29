import type { BuildErrorCode } from "./builds.js";
import { hints, retryableCodes } from "./core/hints.js";
import type { ExecResult } from "./exec.js";
import type { LifecycleOperation } from "./sandbox.js";
import type { CountedLimit } from "./support.js";

/** Codes that carry nothing beyond the common fields. */
type PlainCode =
  // Any call
  | "bad_input"
  | "unauthenticated"
  | "forbidden"
  | "unauthorized"
  | "not_found"
  | "rate"
  | "unavailable"
  | "overloaded"
  | "timeout"
  | "internal"
  | "not_implemented"
  | "idempotency_conflict"
  // Sandboxes
  | "paused"
  | "not_ready"
  | "not_supported"
  | "node_unavailable"
  | "version_conflict"
  | "create_rate"
  | "card_required"
  | "already_public"
  | "agent_not_deployed"
  | "repo_connection_ambiguous"
  | "repo_not_with_snapshot"
  | "shape_fixed_by_snapshot"
  | "region_unknown"
  | "region_mismatch"
  | "ports_invalid"
  | "ports_not_applied"
  | "public_traffic_not_applied"
  | "outbound_mode_conflict"
  | "outbound_mode_invalid"
  | "outbound_empty_allow_list"
  | "outbound_entry_invalid"
  | "outbound_private_range"
  | "outbound_too_many"
  | "outbound_needs_isolated"
  | "outbound_unsupported"
  | "outbound_not_applied"
  // Snapshots and templates
  | "resources_pending"
  | "snapshot_not_ready"
  | "snapshot_failed"
  | "template_required"
  | "template_fixed"
  // Builds
  | "repo_not_found"
  | "repo_connection_inactive"
  | "setup_invalid"
  | "no_repository_build"
  // Variables and secrets
  | "env_name_reserved"
  | "env_too_large"
  | "refs_invalid"
  | "from_with_fields"
  | "secret_in_setting"
  | "value_not_sealed"
  | "allowed_hosts_invalid"
  | "allowed_hosts_required"
  | "in_url_invalid"
  | "generation_invalid"
  | "generation_required"
  | "would_expose"
  | "host_conflict"
  | "host_has_credential"
  | "session_sandbox_env"
  | "key_changed"
  | "outside_retention"
  | "cursor_query_mismatch"
  // Commands and files (`precondition_failed` is a guarded write that lost)
  | "output_too_large"
  | "precondition_failed"
  | "is_directory"
  | "not_a_directory"
  | "permission_denied"
  | "directory_not_empty"
  | "disk_full"
  | "invalid_archive"
  | "archive_conflict"
  | "read_failed"
  | "io"
  | "too_large"
  // Jobs, terminals and logs (from the engine)
  | "transport"
  | "protocol"
  | "endpoint"
  | "not_offered"
  | "sandbox_gone"
  | "session_ended"
  | "name_taken"
  | "retain_over_budget"
  | "job_ended"
  | "job_starting"
  | "no_stdin"
  | "stdin_taken"
  | "mark_mismatch"
  | "no_terminal"
  | "no_terminal_free"
  | "terminal_stalled"
  | "terminal_hung_up"
  | "terminal_has_no_eof"
  | "unsupported_signal"
  | "invalid_job_id"
  | "invalid_job_name"
  | "invalid_retain_bytes"
  | "invalid_idempotency_key"
  | "invalid_pty"
  | "invalid_notify"
  | "spawn_failed"
  | "too_many_writes"
  | "search_busy"
  | "retiring";

/** Codes that carry more. */
interface RichDetails {
  /**
   * All are absent when nothing is counted, as for a size over your plan.
   * `payCents` and `nextMax` are there only when paying would help.
   */
  plan_limit: {
    /** Which of your numbers it is. `supportRequests.create` takes it as it is. */
    readonly limit: CountedLimit | undefined;
    /** How many you may have. */
    readonly max: number | undefined;
    /** How many you have, without this request. */
    readonly used: number | undefined;
    /** This much more paid, in US cents, raises `max` to `nextMax`. */
    readonly payCents: number | undefined;
    readonly nextMax: number | undefined;
  };
  /** A create, credential installation or restart failed. A new sandbox may have been removed. */
  start_failed: { readonly sandboxId: string; readonly connectionId?: string };
  fork_failed: { readonly sandboxId: string };
  action_refused: { readonly operation: LifecycleOperation };
  action_timed_out: { readonly operation: LifecycleOperation };
  /** Part of an `update` was saved and the rest was not applied. */
  change_not_applied: { readonly saved: readonly string[] };
  /** IDs known when the wait ended. A canceled installation may leave none. */
  wait_timeout: {
    readonly connectionId?: string;
    readonly waitedMs: number;
    readonly sandboxIds: readonly string[];
    readonly snapshotId: string | undefined;
    readonly buildId?: string | undefined;
  };
  /** `volumeId` is the volume that has the name a rename asked for. */
  conflict: { readonly volumeId?: string; readonly connectionId?: string };
  /** A sandbox has the volume, so it can't be mounted or deleted. */
  volume_in_use: { readonly volumeId: string; readonly sandboxId: string };
  snapshot_in_use: { readonly sandboxes: number };
  snapshot_tagged: { readonly tags: readonly string[] };
  build_in_progress: { readonly builds: number };
  build_failed: {
    readonly reason: BuildErrorCode;
    readonly buildId: string;
    readonly exitCode: number | undefined;
    readonly outputTail: string | undefined;
  };
  /** Refused before anything was sent. */
  invalid_env_var: {
    readonly key: string;
    readonly reason:
      | "no_allowed_hosts"
      | "hosts_on_setting"
      | "in_url_on_setting"
      | "bare_string"
      | "key_shaped_setting"
      | "secret_in_setting"
      | "invalid_host"
      | "from_with_fields";
  };
  /** Both are absent when several were written at once; the message has the name. */
  generation_conflict: {
    readonly key: string | undefined;
    readonly nextGeneration: bigint | undefined;
  };
  /**
   * The key or the workspace is not the expected one. Keys are whole public
   * keys, base64. `expectedTenantId` is absent when `nodeKey` alone was
   * expected, which names no workspace.
   */
  node_key_changed: {
    readonly expectedKey: string;
    readonly offeredKey: string;
    readonly expectedTenantId: string | undefined;
    readonly offeredTenantId: string;
  };
  /** `jobId` is set by a job's `collect`. The command ran, or still runs. */
  output_too_large: { readonly jobId?: string };
  job_not_found: { readonly jobId: string };
  job_exists: { readonly jobId: string };
  job_running: { readonly jobId: string };
  key_conflict: { readonly jobId: string };
  stdin_closed: {
    readonly reason: "closed" | "never_opened" | "hung_up";
    readonly written: number | undefined;
  };
  /** A write at a position whose earlier bytes never came. */
  gap: { readonly written: number | undefined };
  output_lost: { readonly bytes: number; readonly offset: number };
  /** `waitForOutput`: the job ended without printing it. */
  ended_before_output: {
    readonly jobId: string;
    readonly exitCode: number | null;
    readonly signal: string | null;
    readonly outputTail: string;
  };
  /**
   * `exec` with `check` gives `result` (narrow on `jobId`); a job's `wait` or `collect` with
   * `check` gives `jobId`.
   */
  command_failed:
    & {
      /** `null` when a signal ended the job. */
      readonly exitCode: number | null;
      /** The signal that ended a job. `exec` reports a signal as 128+N. */
      readonly signal: string | null;
      /** The end of the output, at most 4 KiB; a job's may be gone. */
      readonly outputTail: string | undefined;
      /** As `ExecResult.oomKilled`. */
      readonly oomKilled: boolean | undefined;
    }
    & (
      | { readonly result: ExecResult; readonly jobId: undefined }
      | { readonly jobId: string; readonly result: undefined }
    );
  /**
   * The request may or may not have been carried out. `jobId` is set by
   * `jobs.start` and by a job's `kill`, `signal` and stdin writes.
   */
  outcome_unknown: { readonly jobId?: string };
  command_timeout: {
    readonly timeoutMs: number;
    readonly stdout: string;
    /** Ends with a line the sandbox adds: `command exceeded its timeout`. */
    readonly stderr: string;
    /** As `ExecResult.oomKilled`. */
    readonly oomKilled: boolean | undefined;
  };
  invalid_query: { readonly at: number | undefined };
  /** A code newer than this SDK. */
  unknown: { readonly apiCode: string };
}

/**
 * The fields each error code carries. Codes are the API's and the sandbox's
 * own, plus those the SDK makes for waits, commands and checks it runs before
 * sending.
 *
 * @example
 * type Limit = ErrorDetails["plan_limit"];
 */
export type ErrorDetails =
  & RichDetails
  & Record<PlainCode, object>;

/**
 * Every code an error can carry.
 *
 * @example
 * const code: ErrorCode = "paused";
 */
export type ErrorCode = keyof ErrorDetails;

/** A sandbox may have written part of a message, and a terminal obeys some bytes. */
function printable(text: string): string {
  // Everything but a tab and a line break, shown as `\x1b`.
  return text.replace(
    /[^\P{Cc}\t\n]/gu,
    (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`,
  );
}

/**
 * Every failure the SDK throws, from the API, jobs, terminals, logs and files
 * alike. A failing command is not one, unless you asked with `check: true`.
 * Aborting your own `signal` throws the signal's reason, as `fetch` does.
 *
 * @example
 * try {
 *   await sandbox.exec("true");
 * } catch (error) {
 *   if (isBeyondError(error, "paused")) await sandbox.resume();
 *   else throw error;
 * }
 */
export class BeyondError extends Error {
  readonly code: ErrorCode;
  /** What to do next. */
  readonly hint: string;
  /** Whether the same call can simply be made again. */
  readonly retryable: boolean;
  /** The HTTP status, when an answer caused it. */
  readonly status: number | undefined;
  /** The API's ID of the request, to quote to support. */
  readonly requestId: string | undefined;
  /**
   * On a create, fork, snapshot or restart whose answer never came: call again
   * on the same client with the same options and this key, and you get what was
   * made instead of a second one. `retryable` is true only if you chose the key.
   */
  declare readonly idempotencyKey?: string;
  /** The name of the sandbox such a `create` asked for. */
  declare readonly sandboxName?: string;
  /**
   * The sandboxes a create, fork or snapshot had made before the connection or
   * the API failed it. A timed-out installation can leave this list empty.
   */
  declare readonly sandboxIds?: readonly string[];
  /** The snapshot it had made, likewise. */
  declare readonly snapshotId?: string | undefined;
  /** The build it had started, likewise. */
  declare readonly buildId?: string | undefined;

  constructor(
    code: ErrorCode,
    message: string,
    options: {
      status?: number | undefined;
      requestId?: string | undefined;
      cause?: unknown;
    } = {},
  ) {
    super(
      printable(message),
      options.cause === undefined ? undefined : { cause: options.cause },
    );
    this.name = "BeyondError";
    this.code = code;
    this.hint = hints[code];
    this.retryable = retryableCodes.has(code);
    this.status = options.status;
    this.requestId = options.requestId;
  }
}

/**
 * The error with this code, and its fields.
 *
 * @example
 * const report = (error: ErrorOf<"command_failed">) => error.outputTail;
 */
export type ErrorOf<C extends ErrorCode> =
  & BeyondError
  & { readonly code: C }
  & ErrorDetails[C];

/**
 * Any SDK error. Switching on `code` narrows it.
 *
 * @example
 * if (isBeyondError(error) && error.code === "plan_limit") console.log(error.max);
 */
export type AnyBeyondError = { [C in ErrorCode]: ErrorOf<C> }[ErrorCode];

/**
 * @example
 * if (isBeyondError(error)) console.error(error.code, error.hint);
 */
export function isBeyondError(error: unknown): error is AnyBeyondError;
export function isBeyondError<C extends ErrorCode>(
  error: unknown,
  code: C,
): error is ErrorOf<C>;
export function isBeyondError(error: unknown, code?: ErrorCode): boolean {
  return error instanceof BeyondError
    && (code === undefined || error.code === code);
}
