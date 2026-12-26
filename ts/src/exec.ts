import type { CallOptions } from "./common.js";

/** The engine's own types, for `stream` frames and helpers on `sandbox.engine`. */
export type { Frame, Sandbox as Engine, Transport } from "@beyond.dev/execd";

/**
 * Options of `exec` and `shell`.
 *
 * @example
 * await sandbox.exec("npm", ["test"], { cwd: "/workspace/app", check: true });
 */
export interface ExecOptions extends CallOptions {
  /** Working directory. */
  cwd?: string | undefined;
  /**
   * Plain variables for this command only, visible to it. Secrets belong in
   * the sandbox's `envVars`, which the command never sees in clear.
   */
  env?: Readonly<Record<string, string>> | undefined;
  /** Fed to stdin, then closed. */
  stdin?: string | Uint8Array | undefined;
  /**
   * Stop the command after this long and throw `command_timeout`.
   * No limit unless you set one.
   */
  timeoutMs?: number | undefined;
  /** Throw `command_failed` when the exit code is not 0. Default false. */
  check?: boolean | undefined;
}

/**
 * A process a command started and left running. It was killed when the command ended.
 *
 * @example
 * for (const p of result.killed) console.warn(`${p.argv0} was stopped`);
 */
export interface KilledProcess {
  readonly argv0: string;
  readonly pid: number;
}

/**
 * What a command did. A non-zero `exitCode` is a result, not an error: 127 is
 * a missing command or `cwd`, and signal N gives 128+N.
 *
 * A command is sent once. If the reply is lost the call throws
 * `outcome_unknown`; check for side effects before running it again. More
 * output than fits in one answer throws `output_too_large`: the command ran and its output
 * is gone, so use a job.
 *
 * @example
 * const result = await sandbox.exec("node", ["--version"]);
 * if (result.exitCode !== 0) console.error(result.stderr);
 */
export interface ExecResult {
  readonly exitCode: number;
  /** stdout as UTF-8. Invalid bytes become U+FFFD; use `stdoutBytes` when they matter. */
  readonly stdout: string;
  readonly stderr: string;
  readonly stdoutBytes: Uint8Array;
  readonly stderrBytes: Uint8Array;
  /**
   * Programs the command backgrounded, such as `server &`. They are no longer
   * running. To keep one, start it with `sandbox.jobs.start`.
   */
  readonly killed: readonly KilledProcess[];
  /**
   * `true`: the kernel stopped a program in this command for memory, whatever the
   * exit code says. `false`: it did not. Absent: this server can't tell.
   */
  readonly oomKilled?: boolean;
  /** Set when `killed` is not empty: what to do instead. */
  readonly hint?: string;
}
