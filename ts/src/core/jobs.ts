// Background jobs and terminals: the engine's, which alone retries and
// reconnects, with the SDK's errors and checks around it.
import {
  type Chunk,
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
} from "@beyond.dev/execd";
import { BeyondError, isBeyondError } from "../errors.js";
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
import {
  changeError,
  engine,
  fromEngine,
  mayHaveRun,
  shellHint,
  translated,
} from "./engine-errors.js";
import { failWith, hinted, memoryHint, TAIL_BYTES, tailOf } from "./fail.js";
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
  maxBytes: true,
  remove: true,
  heartbeatSeconds: true,
  onReconnecting: true,
  signal: true,
};

/** The engine's own default, for text too. */
const COLLECT_BYTES = 16 * 1024 * 1024;

function tooMuchOutput(jobId: string, maxBytes: number, cause?: unknown) {
  return hinted(
    failWith(
      "output_too_large",
      `Job ${jobId} wrote more than the ${maxBytes} bytes collect() holds. The job is untouched.`,
      { jobId },
      { cause },
    ),
    "Raise maxBytes, or read it in pieces with output({ from: 0 }).",
  );
}

const killKeys: Keys<KillOptions> = { graceMs: true, remove: true };

const keepKeys: Keys<KeepOptions> = {
  num: true,
  kind: true,
  seen: true,
  notify: true,
};

const wipeKeys: Keys<{ graceMs?: number }> = { graceMs: true };

/** A request that changes a job and is not sent again by the SDK. */
async function once<T>(
  guest: Guest,
  jobId: string,
  what: string,
  hint: string,
  call: () => Promise<T>,
): Promise<T> {
  try {
    return await call();
  } catch (error) {
    throw changeError(guest, error, what, hint, { jobId });
  }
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
      throw hinted(
        failWith(
          "wait_timeout",
          `Gave up waiting for ${what}.`,
          {
            waitedMs: Date.now() - started,
            sandboxIds: [guest.id],
            snapshotId: undefined,
          },
          { cause: error },
        ),
        "The job carries on: wait again with a longer timeoutMs, or read info().",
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
  const failure = failWith("command_failed", `Job ${id} ${how}.`, {
    exitCode: end.exitCode,
    signal: end.signal,
    outputTail,
    oomKilled: end.oomKilled,
    jobId: id,
    result: undefined,
  });
  return memoryHint(failure, end.oomKilled);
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
    const change = <T>(work: () => Promise<T>) =>
      once(
        guest,
        job.id,
        `the input for job ${job.id}`,
        "Ask stdin.position() how much arrived before writing again.",
        work,
      );
    this.stdin = {
      write: (data) => change(() => written(job, data)),
      end: () => change(() => job.stdin.end()),
      position: () => engine(guest, undefined, () => job.stdin.position()),
      writeAt: (at, data, options) =>
        change(() => job.stdin.writeAt(at, data, options)),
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
    const { maxBytes } = options;
    if (
      maxBytes !== undefined
      && !(Number.isSafeInteger(maxBytes) && maxBytes > 0)
    ) {
      throw new BeyondError(
        "bad_input",
        "maxBytes must be a whole number above 0.",
      );
    }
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
    ).catch((error: unknown) => {
      throw isBeyondError(error, "too_large")
        ? tooMuchOutput(this.id, maxBytes ?? COLLECT_BYTES, error.cause)
        : error;
    });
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
    const { remove, from, maxBytes = COLLECT_BYTES, ...ending } = options;
    const reading = from === undefined ? ending : { ...ending, from };
    let output = "";
    let stdout = "";
    let stderr = "";
    let dropped = 0;
    let bytes = 0;
    for await (const chunk of this.output({ ...reading, encoding: "utf8" })) {
      bytes += Buffer.byteLength(chunk.data);
      if (bytes > maxBytes) throw tooMuchOutput(this.id, maxBytes);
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
    if (failure !== undefined) {
      // Why the job failed matters more than that it could not be removed.
      if (remove === true) await this.remove().catch(() => {});
      throw failure;
    }
    if (remove === true) await this.remove();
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
      this.id,
      `the stop of job ${this.id}`,
      "Read the job with info() before stopping it again.",
      () => this.#job.kill(options),
    );
  }

  signal(name: SignalName) {
    return once(
      this.#guest,
      this.id,
      `the ${name} sent to job ${this.id}`,
      "Check what the signal does in that job before sending it again.",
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

/** How long an aborted start is heard out, to stop what it began. */
const STOP_WITHIN_MS = 10_000;

function newJobId(): string {
  return crypto.randomUUID().replaceAll("-", "").slice(0, 16);
}

/** A failed start: `outcome_unknown` with the job's ID if it may have begun. */
function startError(guest: Guest, error: unknown, id: string): unknown {
  return changeError(
    guest,
    error,
    `the start of job ${id}`,
    `Look for it with jobs.get("${id}") before starting it again.`,
    { jobId: id },
  );
}

/**
 * `jobs.start` with a signal. Cancelling a request that left proves nothing, so
 * it is heard out instead and the job is stopped by its ID; only then is the
 * abort thrown.
 */
async function startOrStop(
  guest: Guest,
  signal: AbortSignal,
  options: (JobStartOptions | PtyStartOptions) & { readonly id: string },
  send: (options: JobStartOptions | PtyStartOptions) => Promise<EngineJob>,
): Promise<EngineJob> {
  signal.throwIfAborted();
  const { id } = options;
  const idempotencyKey = crypto.randomUUID();
  const give = new AbortController();
  const watch = guest.watch(idempotencyKey, give.signal);
  const unknown = (cause: unknown) =>
    hinted(
      failWith(
        "outcome_unknown",
        `The start of job ${id} was aborted, and it could not be confirmed that the job is stopped.`,
        { jobId: id },
        { cause },
      ),
      `Look for it with jobs.get("${id}"), and kill() it if it is there.`,
    );
  const outcome = send({
    ...options,
    idempotencyKey,
    signal: give.signal,
  }).then(
    (job) => ({ job, error: undefined }),
    (error: unknown) => ({ job: undefined, error }),
  );
  // Watched for as long as the engine may still send it.
  void outcome.then(() => watch.done());
  const listening = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const aborted = new Promise<undefined>((resolve) => {
      signal.addEventListener("abort", () => resolve(undefined), {
        once: true,
        signal: listening.signal,
      });
    });
    let settled = await Promise.race([outcome, aborted]);
    if (!signal.aborted) {
      if (settled?.job !== undefined) return settled.job;
      throw startError(guest, settled?.error, id);
    }
    if (settled === undefined && !watch.sent()) {
      give.abort();
      throw signal.reason;
    }
    settled ??= await Promise.race([
      outcome,
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), STOP_WITHIN_MS);
      }),
    ]);
    if (settled === undefined) {
      give.abort();
      throw unknown(signal.reason);
    }
    const { job, error } = settled;
    if (job === undefined) {
      throw mayHaveRun(error) ? unknown(error) : signal.reason;
    }
    let survivors;
    try {
      survivors = await job.kill({ graceMs: 0 });
    } catch (cause) {
      throw unknown(cause);
    }
    if (survivors.length > 0) throw unknown(signal.reason);
    throw signal.reason;
  } finally {
    clearTimeout(timer);
    listening.abort();
  }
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
    const { signal } = options;
    const send = (given: JobStartOptions | PtyStartOptions) =>
      jobs.start(command, [...args], given);
    // Chosen here, so that a start with no answer can name its job.
    const id = options.id ?? newJobId();
    const plain = async () => {
      try {
        return await send({ ...options, id });
      } catch (error) {
        signal?.throwIfAborted();
        throw startError(guest, error, id);
      }
    };
    try {
      // The job of a caller's own key may be one an earlier call started.
      const started =
        signal === undefined || options.idempotencyKey !== undefined
          ? await plain()
          : await startOrStop(guest, signal, { ...options, id }, send);
      return handleFor(guest, started);
    } catch (error) {
      throw isBeyondError(error, "spawn_failed")
        ? shellHint(error, command)
        : error;
    }
  }

  return Object.freeze({
    name: jobs.name,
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
