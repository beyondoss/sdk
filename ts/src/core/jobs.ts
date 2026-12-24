// Background jobs and terminals: the engine's, which alone retries and
// reconnects, with the SDK's errors and checks around it.
import {
  type Chunk,
  ConnectError,
  Job as EngineJob,
  type JobEnd,
  Jobs as EngineJobs,
  type JobStartOptions,
  type KeepOptions,
  type KillOptions,
  type OutputOptions,
  PtyJob as EnginePtyJob,
  type PtyStartOptions,
  type SignalName,
  TimeoutError,
  TransportError,
} from "@beyond.dev/execd";
import { BeyondError } from "../errors.js";
import type {
  Collected,
  CollectOptions,
  Job,
  Jobs,
  JobWaitOptions,
  PipedJob,
  PtyJob,
  WaitForOutputOptions,
} from "../jobs.js";
import { engine, fromEngine, translated } from "./engine-errors.js";
import { failWith, TAIL_BYTES, tailOf } from "./fail.js";
import type { Guest } from "./guest.js";
import { checkCommand, checkOptions, type Keys } from "./options.js";

const startKeys: Keys<JobStartOptions | PtyStartOptions> = {
  id: true,
  idempotencyKey: true,
  cwd: true,
  env: true,
  label: true,
  name: true,
  retainBytes: true,
  stdin: true,
  hold: true,
  heartbeatSeconds: true,
  signal: true,
  pty: true,
};

const outputKeys: Keys<OutputOptions> = {
  from: true,
  encoding: true,
  gaps: true,
  heartbeatSeconds: true,
  onReconnecting: true,
  signal: true,
};

const waitKeys: Keys<JobWaitOptions> = {
  check: true,
  timeoutMs: true,
  remove: true,
  heartbeatSeconds: true,
  onReconnecting: true,
  signal: true,
};

const waitForOutputKeys: Keys<WaitForOutputOptions> = {
  timeoutMs: true,
  signal: true,
};

const collectKeys: Keys<CollectOptions> = {
  encoding: true,
  check: true,
  from: true,
  remove: true,
  heartbeatSeconds: true,
  onReconnecting: true,
  signal: true,
};

const killKeys: Keys<KillOptions> = { graceMs: true, remove: true };

const keepKeys: Keys<KeepOptions> = {
  num: true,
  kind: true,
  seen: true,
  notify: true,
};

const wipeKeys: Keys<{ graceMs?: number }> = { graceMs: true };

/** A request that acts and is never sent again: was it carried out? */
async function once<T>(
  guest: Guest,
  what: string,
  call: () => Promise<T>,
): Promise<T> {
  try {
    return await call();
  } catch (error) {
    const unknown = error instanceof TimeoutError
      || (error instanceof TransportError && !(error instanceof ConnectError));
    const made = fromEngine(error, guest);
    // What the door threw, before sending, keeps its own code.
    if (!unknown || !isWrapped(made, error)) throw made;
    throw new BeyondError(
      "outcome_unknown",
      `The answer to ${what} never came: it may or may not have been done. Read the job before sending it again.`,
      { cause: error },
    );
  }
}

/** Whether `made` is the translation of `error`, not an error of its own. */
function isWrapped(made: unknown, error: unknown): boolean {
  return made instanceof BeyondError && made.cause === error;
}

/** As `engine`, where running out of `timeoutMs` is `wait_timeout`. */
async function waiting<T>(
  guest: Guest,
  options: { timeoutMs?: number | undefined; signal?: AbortSignal | undefined },
  what: string,
  call: () => Promise<T>,
): Promise<T> {
  const started = Date.now();
  try {
    return await call();
  } catch (error) {
    options.signal?.throwIfAborted();
    if (error instanceof TimeoutError && options.timeoutMs !== undefined) {
      throw failWith(
        "wait_timeout",
        `Gave up waiting for ${what}. The job carries on.`,
        {
          waitedMs: Date.now() - started,
          sandboxIds: [guest.id],
          snapshotId: undefined,
        },
        { cause: error },
      );
    }
    throw fromEngine(error, guest);
  }
}

/** The most one stdin request takes; the engine refuses more. */
const STDIN_WRITE_BYTES = 131_072;

/** Sends input of any size in order. Retrying each request is the engine's. */
async function written(job: EngineJob, data: Uint8Array | string) {
  const bytes = typeof data === "string"
    ? new TextEncoder().encode(data)
    : data;
  let sent = 0;
  do {
    await job.stdin.write(bytes.subarray(sent, sent + STDIN_WRITE_BYTES));
    sent += STDIN_WRITE_BYTES;
  } while (sent < bytes.length);
}

/** Whether the job did not succeed. */
function failed(end: JobEnd): boolean {
  return end.exitCode !== 0 || end.signal !== null;
}

function jobFailure(
  id: string,
  end: JobEnd,
  outputTail: string | undefined,
): BeyondError {
  const how = end.signal === null
    ? `exited with code ${end.exitCode}`
    : `was ended by ${end.signal}`;
  return failWith("command_failed", `Job ${id} ${how}.`, {
    exitCode: end.exitCode,
    signal: end.signal,
    outputTail,
    jobId: id,
    result: undefined,
  });
}

function checkFlag(name: string, value: unknown): void {
  if (value !== undefined && typeof value !== "boolean") {
    throw new BeyondError("bad_input", `${name} must be true or false.`);
  }
}

abstract class JobHandle implements Omit<PipedJob, "terminal"> {
  abstract readonly terminal: boolean;
  readonly #guest: Guest;
  readonly #job: EngineJob;
  readonly stdin: Job["stdin"];

  constructor(guest: Guest, job: EngineJob) {
    this.#guest = guest;
    this.#job = job;
    const call = <T>(work: () => Promise<T>) => engine(guest, undefined, work);
    this.stdin = {
      write: (data) => call(() => written(job, data)),
      end: () => call(() => job.stdin.end()),
      position: () => call(() => job.stdin.position()),
      writeAt: (at, data, options) =>
        call(() => job.stdin.writeAt(at, data, options)),
    };
  }

  get id(): string {
    return this.#job.id;
  }

  get scope(): string {
    return this.#job.scope;
  }

  get pid(): number {
    return this.#job.pid;
  }

  get mark(): string {
    return this.#job.mark;
  }

  get cursor(): string {
    return this.#job.cursor;
  }

  get position(): number {
    return this.#job.position;
  }

  toJSON(): { id: string; scope: string } {
    return { id: this.id, scope: this.scope };
  }

  output(
    options: OutputOptions & { encoding: "utf8" },
  ): AsyncGenerator<Chunk<string>, void, void>;
  output(options?: OutputOptions): AsyncGenerator<Chunk, void, void>;
  output(
    options: OutputOptions = {},
  ): AsyncGenerator<Chunk | Chunk<string>, void, void> {
    checkOptions("output()", options, outputKeys);
    const { encoding, ...rest } = options;
    return translated<Chunk | Chunk<string>>(
      encoding === undefined
        ? this.#job.output(rest)
        : this.#job.output({ ...rest, encoding }),
      this.#guest,
      options.signal,
    );
  }

  collect(
    options: CollectOptions & { encoding: "utf8" },
  ): Promise<Collected<string>>;
  collect(
    options?: CollectOptions & { encoding?: undefined },
  ): Promise<Collected>;
  async collect(
    options: CollectOptions = {},
  ): Promise<Collected | Collected<string>> {
    checkOptions("collect()", options, collectKeys);
    const { encoding, check, ...rest } = options;
    checkFlag("check", check);
    if (encoding !== undefined && encoding !== "utf8") {
      throw new BeyondError("bad_input", `encoding must be "utf8".`);
    }
    if (encoding === "utf8") {
      const text = await this.#collectText(rest);
      if (check === true && failed(text.end)) {
        const bytes = new TextEncoder().encode(text.output.slice(-TAIL_BYTES));
        throw jobFailure(this.id, text.end, tailOf(bytes));
      }
      return text;
    }
    const bytes = await engine(
      this.#guest,
      rest.signal,
      () => this.#job.collect(rest),
    );
    if (check === true && failed(bytes.end)) {
      throw jobFailure(this.id, bytes.end, tailOf(bytes.output));
    }
    return bytes;
  }

  /**
   * From the text reader, which decodes each stream by itself: a character
   * split in two, with the other stream's output between, stays whole.
   */
  async #collectText(
    options: Omit<CollectOptions, "encoding" | "check">,
  ): Promise<Collected<string>> {
    const { remove, from, ...ending } = options;
    const reading = from === undefined ? ending : { ...ending, from };
    let output = "";
    let stdout = "";
    let stderr = "";
    let dropped = 0;
    for await (const chunk of this.output({ ...reading, encoding: "utf8" })) {
      output += chunk.data;
      if (chunk.stream === "stderr") stderr += chunk.data;
      else stdout += chunk.data;
      dropped += chunk.dropped;
    }
    const end = await engine(
      this.#guest,
      ending.signal,
      () => this.#job.wait({ ...ending, ...(remove ? { remove } : {}) }),
    );
    return { end, output, stdout, stderr, dropped };
  }

  async wait(options: JobWaitOptions = {}) {
    checkOptions("wait()", options, waitKeys);
    const { check, remove, ...rest } = options;
    checkFlag("check", check);
    // Checking reads the output afterwards, so the job is removed after that.
    const asked = check === true || remove === undefined
      ? rest
      : { ...rest, remove };
    const end = await waiting(
      this.#guest,
      options,
      `job ${this.id} to end`,
      () => this.#job.wait(asked),
    );
    if (check !== true) return end;
    const failure = failed(end)
      ? jobFailure(this.id, end, await this.#tail(options.signal))
      : undefined;
    if (remove === true) await this.remove();
    if (failure !== undefined) throw failure;
    return end;
  }

  /**
   * The end of an ended job's output, or nothing when it cannot be read: the
   * job's failure is what matters then. It moves no handle of the caller's.
   */
  async #tail(signal: AbortSignal | undefined): Promise<string | undefined> {
    try {
      const { outputStart, outputEnd } = await this.#job.info();
      const reader = await new EngineJobs(this.#guest.transport, this.scope)
        .resume(this.#job.cursor);
      const bytes: number[] = [];
      const from = Math.max(outputStart, outputEnd - TAIL_BYTES);
      for await (
        const chunk of reader.output({
          from,
          ...(signal === undefined ? {} : { signal }),
        })
      ) bytes.push(...chunk.data);
      return tailOf(Uint8Array.from(bytes));
    } catch {
      signal?.throwIfAborted();
      return undefined;
    }
  }

  async waitForOutput(
    text: string | RegExp,
    options: WaitForOutputOptions = {},
  ): Promise<void> {
    checkOptions("waitForOutput()", options, waitForOutputKeys);
    if (typeof text !== "string" && !(text instanceof RegExp)) {
      throw new BeyondError(
        "bad_input",
        "waitForOutput() takes a string or a RegExp.",
      );
    }
    const { timeoutMs, signal } = options;
    await waiting(
      this.#guest,
      options,
      `job ${this.id} to print ${String(text).slice(0, 200)}`,
      () =>
        this.#job.waitForOutput(text, {
          ...(timeoutMs === undefined ? {} : { timeoutMs }),
          ...(signal === undefined ? {} : { signal }),
        }),
    );
  }

  info() {
    return engine(this.#guest, undefined, () => this.#job.info());
  }

  async kill(options: KillOptions = {}) {
    checkOptions("kill()", options, killKeys);
    return await once(
      this.#guest,
      `the stop of job ${this.id}`,
      () => this.#job.kill(options),
    );
  }

  signal(name: SignalName) {
    return once(
      this.#guest,
      `the ${name} sent to job ${this.id}`,
      () => this.#job.signal(name),
    );
  }

  remove() {
    return engine(this.#guest, undefined, () => this.#job.remove());
  }

  async keep(options: KeepOptions = {}) {
    checkOptions("keep()", options, keepKeys);
    await engine(this.#guest, undefined, () => this.#job.keep(options));
  }

  markSeen(offset: number) {
    return engine(this.#guest, undefined, () => this.#job.markSeen(offset));
  }
}

class PipedJobHandle extends JobHandle implements PipedJob {
  readonly terminal = false;
}

class PtyJobHandle extends JobHandle implements PtyJob {
  readonly terminal = true;
  readonly resize: PtyJob["resize"];

  constructor(guest: Guest, job: EnginePtyJob) {
    super(guest, job);
    this.resize = (cols, rows) =>
      engine(guest, undefined, () => job.resize(cols, rows));
  }
}

function handleFor(guest: Guest, job: EngineJob): Job {
  return job instanceof EnginePtyJob
    ? new PtyJobHandle(guest, job)
    : new PipedJobHandle(guest, job);
}

/** The jobs of one scope of one sandbox. */
export function jobsOf(guest: Guest, scope?: string): Jobs {
  const jobs = new EngineJobs(guest.transport, scope);
  const call = <T>(work: () => Promise<T>) => engine(guest, undefined, work);

  function start(
    command: string,
    args: readonly string[],
    options: PtyStartOptions,
  ): Promise<PtyJob>;
  function start(
    command: string,
    args?: readonly string[],
    options?: JobStartOptions & { pty?: never },
  ): Promise<PipedJob>;
  function start(
    command: string,
    args?: readonly string[],
    options?: JobStartOptions | PtyStartOptions,
  ): Promise<Job>;
  async function start(
    command: string,
    args: readonly string[] = [],
    options: JobStartOptions | PtyStartOptions = {},
  ): Promise<Job | PtyJob> {
    checkOptions("jobs.start()", options, startKeys);
    checkCommand(command, args);
    const started = await engine(
      guest,
      options.signal,
      () => jobs.start(command, [...args], options),
    );
    return handleFor(guest, started);
  }

  return Object.freeze({
    name: jobs.name,
    transport: jobs.transport,
    start,
    get: async (id: string) => handleFor(guest, await call(() => jobs.get(id))),
    resume: async (cursor: string) =>
      handleFor(guest, await call(() => jobs.resume(cursor))),
    list: () => call(() => jobs.list()),
    removeEnded: () => call(() => jobs.removeEnded()),
    wipe: async (options: { graceMs?: number } = {}) => {
      checkOptions("jobs.wipe()", options, wipeKeys);
      return await call(() => jobs.wipe(options));
    },
    scope: (name: string) => jobsOf(guest, name),
  });
}
