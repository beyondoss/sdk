/**
 * Background jobs: the engine's names, plus `waitForOutput`. A job belongs to
 * the sandbox: it outlives your process, and breaking out of `output()` only
 * stops watching. Output is bytes unless you ask for `encoding: "utf8"`; lost
 * output is counted in `chunk.dropped`, never silent. Failures are
 * `BeyondError`, like everywhere.
 *
 * Limits: 8 MiB of output per job, ended output kept up to 24 hours, and the
 * job list is lost when the sandbox restarts. A job that is running or
 * listening keeps the sandbox awake, and billed. `stdin.write` takes input of
 * any size; one `stdin.writeAt` takes at most 128 KiB.
 *
 * `jobs.list()` shows one scope (`"default"`). Jobs started by another client
 * may be in another: `sandbox.jobs.scope(name)`.
 */
import type {
  Job as EngineJob,
  Jobs as EngineJobs,
  JobStartOptions,
  PtyJob as EnginePtyJob,
  PtyStartOptions,
} from "@beyond.dev/execd";
import type { CallOptions } from "./common.js";

export type {
  Chunk,
  Collected,
  CollectOptions,
  Hold,
  JobEnd,
  JobInfo,
  JobStartOptions,
  JobStdin,
  KeepOptions,
  KillOptions,
  Notify,
  OutputOptions,
  SignalName,
  Survivor,
  WaitOptions as JobWaitOptions,
} from "@beyond.dev/execd";

/**
 * Options of `waitForOutput`.
 *
 * @example
 * await server.waitForOutput("listening", { timeoutMs: 30_000 });
 */
export interface WaitForOutputOptions extends CallOptions {
  /** Give up after this long and throw `wait_timeout`. No limit unless set. */
  timeoutMs?: number | undefined;
}

/**
 * One background job.
 *
 * @example
 * const server = await sandbox.jobs.start("npm", ["run", "start"]);
 * await server.waitForOutput("listening");
 */
export interface Job extends Omit<EngineJob, never> {
  /**
   * Resolve once the job has printed `text` (stdout or stderr). It reads from
   * the oldest output still kept, so a line printed before the call counts.
   * If the job ends first, throws `ended_before_output` with the exit code and
   * the end of the output. It never stops the job. A string is found whatever
   * its length; a `RegExp` match is found up to 16,384 UTF-16 units long.
   *
   * @example
   * await server.waitForOutput(/ready in \d+ ms/);
   */
  waitForOutput(
    text: string | RegExp,
    options?: WaitForOutputOptions,
  ): Promise<void>;
}

/**
 * A job on a terminal.
 *
 * @example
 * const term: PtyJob = await sandbox.jobs.start("bash", [], { pty: { cols: 80, rows: 24 } });
 */
export interface PtyJob extends Job {
  resize: EnginePtyJob["resize"];
}

/**
 * The jobs of one scope.
 *
 * @example
 * for (const job of await sandbox.jobs.list()) console.log(job.id, job.state);
 */
export interface Jobs
  extends Omit<EngineJobs, "start" | "get" | "resume" | "scope">
{
  start(
    command: string,
    args: readonly string[],
    options: PtyStartOptions,
  ): Promise<PtyJob>;
  start(
    command: string,
    args?: readonly string[],
    options?: JobStartOptions,
  ): Promise<Job>;
  get(id: string): Promise<Job>;
  /** The job and position a `job.cursor` named. */
  resume(cursor: string): Promise<Job>;
  scope(name: string): Jobs;
}
