/**
 * Background jobs: the engine's names, plus `waitForOutput`. A job belongs to
 * the sandbox: it outlives your process, and breaking out of `output()` only
 * stops watching. Output is bytes unless you ask for `encoding: "utf8"`; lost
 * output is counted in `chunk.dropped`, never silent. Failures are
 * `BeyondError`, like everywhere.
 *
 * The newest output of a job is kept, for a while after it ends. A
 * restart of the sandbox stops running jobs and keeps the list. A job that is
 * running keeps the sandbox awake, and billed. A server can sleep while nobody
 * uses it, and the next request to its port wakes it. `stdin.write` takes
 * input of any size, and waits until the program has room for it, as a pipe
 * does: if the program never reads, stop the job. One `stdin.writeAt` is one
 * request, so its size is limited.
 *
 * `jobs.list()` shows one scope (`"default"`). Jobs started by another client
 * may be in another: `sandbox.jobs.scope(name)`. A scope keeps names apart and
 * protects nothing: whoever can run commands can use them all. The list holds
 * the running jobs and the newest ended ones; `jobs.get(id)` finds the rest.
 */
import type {
  Collected as EngineCollected,
  CollectOptions as EngineCollectOptions,
  Job as EngineJob,
  Jobs as EngineJobs,
  JobStartOptions,
  PtyJob as EnginePtyJob,
  PtyStartOptions,
  WaitOptions as EngineWaitOptions,
} from "@beyond.dev/execd";
import type { CallOptions } from "./common.js";

export type {
  Chunk,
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
 * Options of `wait`.
 *
 * @example
 * await job.wait({ check: true, timeoutMs: 600_000 });
 */
export interface JobWaitOptions extends EngineWaitOptions {
  /**
   * Throw `command_failed` when the job ends with a code other than 0 or by a
   * signal, with the end of its output if the sandbox still has it. Default false.
   */
  check?: boolean | undefined;
}

/**
 * Options of `collect`.
 *
 * @example
 * const { stdout } = await job.collect({ encoding: "utf8", check: true });
 */
export interface CollectOptions extends EngineCollectOptions {
  /** Give text, not bytes. A character split between two pieces stays whole. */
  encoding?: "utf8" | undefined;
  /** As in `wait`: throw `command_failed` when the job did not succeed. */
  check?: boolean | undefined;
}

/**
 * Everything a job wrote, and how it ended. `T` is `Uint8Array`, or `string`
 * with `encoding: "utf8"`. A terminal's output is all in `stdout`.
 *
 * @example
 * const { end, stdout }: Collected<string> = await job.collect({ encoding: "utf8" });
 */
export type Collected<T = Uint8Array> =
  & Pick<EngineCollected, "end" | "dropped">
  & {
    /** Both streams, in order. */
    output: T;
    stdout: T;
    stderr: T;
  };

/** What a piped job and a terminal job both have. */
interface AnyJob extends Omit<EngineJob, "collect" | "wait" | "position"> {
  /** The job's end. `check: true` makes a failure throw. */
  wait(options?: JobWaitOptions): ReturnType<EngineJob["wait"]>;
  /**
   * `output()` to the end plus `wait()`, in one result. More than `maxBytes`
   * (default 16 MiB) throws `output_too_large` and leaves the job as it is.
   */
  collect(
    options: CollectOptions & { encoding: "utf8" },
  ): Promise<Collected<string>>;
  collect(
    options?: CollectOptions & { encoding?: undefined },
  ): Promise<Collected>;
  /**
   * Resolve once the job has printed `text` (stdout or stderr). It reads from
   * the oldest output still kept, so a line printed before the call counts.
   * If the job ends first, throws `ended_before_output` with the exit code and
   * the end of the output. It never stops the job. A string is found whatever
   * its length; a `RegExp` match is found up to 16,384 UTF-16 units long. A
   * terminal's output is raw, escape codes and `\r` included, so don't match
   * from the start of a line.
   *
   * A pattern runs on what the program prints. When that output is not yours,
   * use a string, or a pattern without nested repeats: one can hang your program.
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
 * A job without a terminal: stdout and stderr are apart.
 *
 * @example
 * const server: PipedJob = await sandbox.jobs.start("npm", ["run", "start"]);
 * await server.waitForOutput("listening");
 */
export interface PipedJob extends AnyJob {
  readonly terminal: false;
}

/**
 * A job on a terminal.
 *
 * @example
 * const term: PtyJob = await sandbox.jobs.start("bash", [], { pty: { cols: 80, rows: 24 } });
 */
export interface PtyJob extends AnyJob {
  readonly terminal: true;
  resize: EnginePtyJob["resize"];
}

/**
 * One background job. `terminal` says which kind.
 *
 * @example
 * const job = await sandbox.jobs.get("shell");
 * if (job.terminal) await job.resize(120, 40);
 *
 * @example
 * // Why a job ended, and when.
 * const crashed = await sandbox.jobs.get("worker");
 * const { state, end, endedAt } = await crashed.info();
 * console.log(state, end, endedAt);
 * await crashed.remove(); // its record and output
 *
 * @example
 * // Held: killed if this program goes away, until `keep()`.
 * const server = await sandbox.jobs.start("npm", ["run", "dev"], { hold: true });
 * await server.keep();
 * await server.signal("SIGHUP"); // reload
 * await server.kill(); // stops it and what it started
 *
 * @example
 * // Read on from what was already shown, even from another program.
 * const build = await sandbox.jobs.get("build");
 * for await (const chunk of build.output({ from: "seen" })) {
 *   process.stdout.write(chunk.data);
 *   await build.markSeen(chunk.end);
 * }
 */
export type Job = PipedJob | PtyJob;

/**
 * The jobs of one scope.
 *
 * @example
 * for (const job of await sandbox.jobs.list()) console.log(job.id, job.state);
 */
export interface Jobs
  extends Omit<EngineJobs, "start" | "get" | "resume" | "scope" | "transport">
{
  /**
   * Start a job. Aborting `signal` leaves nothing running: a request already
   * sent is heard out, the job is stopped by its ID, and then the signal's
   * reason is thrown. If the stop cannot be confirmed within 10 s, this throws
   * `outcome_unknown` with `jobId`. With your own `idempotencyKey` nothing is
   * stopped, because an earlier call may have started the job: start again with
   * the same key to get it.
   */
  // Generic, so that TypeScript recovers from a wrong option with one of these
  // results, not with `never` (all of them at once). The `Record` still refuses
  // an option it does not know.
  start<Options extends PtyStartOptions>(
    command: string,
    args: readonly string[],
    options:
      & Options
      & Record<Exclude<keyof Options, keyof PtyStartOptions>, never>,
  ): Promise<PtyJob>;
  start(
    command: string,
    args?: readonly string[],
    options?: JobStartOptions & { pty?: never },
  ): Promise<PipedJob>;
  start(
    command: string,
    args?: readonly string[],
    options?: JobStartOptions | PtyStartOptions,
  ): Promise<Job>;
  get(id: string): Promise<Job>;
  /**
   * The job and position a `job.cursor` named.
   *
   * @example
   * const resumed = await sandbox.jobs.resume(job.cursor);
   * for await (const chunk of resumed.output()) process.stdout.write(chunk.data);
   */
  resume(cursor: string): Promise<Job>;
  /**
   * The jobs of another scope, apart from the default one.
   *
   * @example
   * await sandbox.jobs.scope("ci").start("make", ["test"]);
   */
  scope(name: string): Jobs;
}
