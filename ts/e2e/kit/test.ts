// `e2e`: a test with its own client, its own marks and its own cleanup.
import {
  Beyond,
  type ClientOptions,
  type CreateSandboxOptions,
  type LimitName,
  type OwnedSandbox,
} from "@beyond.dev/sdk";
import { createHash } from "node:crypto";
import { relative } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { getCallSites, inspect } from "node:util";
import { Admission, PerMinute } from "./admission.ts";
import { Ledger, type Rates } from "./ledger.ts";
import { PYTHON } from "./mode.ts";
import { PREFIX, run, RUN_LABEL, TEST_LABEL, TTL_SECONDS } from "./names.ts";
import { close as closeDriver, throughPython } from "./python/bridge.ts";
import * as stand from "./python/sdk.ts";
import { NOT_FOR_PYTHON } from "./python/skipped.ts";
import { records } from "./report.ts";
import { type Skip, skip, skipping } from "./skip.ts";

export interface TestOptions {
  /** The most sandboxes it holds at once. Default 1; 0 makes none. */
  readonly sandboxes?: number;
  /** It changes the process itself (the environment), so it runs alone. */
  readonly exclusive?: boolean;
  /** Time for the body, once it has started. Default 5 minutes. */
  readonly timeoutMs?: number;
}

export interface TestContext {
  /** This test's own client. */
  readonly beyond: Beyond;
  /** Another client of this test, e.g. through a proxy. */
  readonly client: (options?: ClientOptions) => Beyond;
  /** Create a sandbox, short-lived and marked as this test's. */
  readonly sandbox: (options?: CreateSandboxOptions) => Promise<OwnedSandbox>;
  /** To spread into a create the test makes itself. */
  readonly owned: {
    readonly ttlSeconds: number;
    readonly labels: Readonly<Record<string, string>>;
  };
  /** A name for a template or a group that this run can find again. */
  readonly name: (word: string) => string;
  /** Every request this test's clients sent, as `METHOD /path`. */
  readonly requests: readonly string[];
  /** Undone after the test, last first, whether it passed or not. */
  readonly defer: (cleanup: () => unknown) => void;
}

interface Run {
  readonly admission: Admission;
  readonly rates: Rates;
}

// Runs after the last test. The driver ends when its input does, and until it
// has, the process cannot.
if (PYTHON) after(closeDriver);

let started: Promise<Run> | undefined;
let count = 0;

/** The run's limits: ours for the shared account, and never above the API's. */
async function start(): Promise<Run> {
  const limits = new Beyond().limits;
  const limit = async (name: LimitName) => {
    const { value } = await limits.get(name);
    if (typeof value !== "number") throw new Error(`${name} is not a number`);
    return value;
  };
  const cap = Number(process.env["BEYOND_E2E_SANDBOXES"] ?? "20");
  if (!Number.isInteger(cap) || cap < 1) {
    throw new Error("BEYOND_E2E_SANDBOXES must be a whole number from 1.");
  }
  return {
    admission: new Admission(
      Math.min(cap, await limit("max_live_sandboxes")),
    ),
    rates: {
      creates: new PerMinute(await limit("sandbox_creates_per_minute")),
      snapshots: new PerMinute(await limit("snapshot_creates_per_minute")),
    },
  };
}

async function within(ms: number, work: Promise<void>): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`The test took more than ${ms} ms.`)),
      ms,
    );
  });
  try {
    await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

async function perform(
  name: string,
  file: string,
  options: TestOptions,
  body: (context: TestContext) => Promise<void>,
  note: (message: string) => void,
): Promise<string | undefined> {
  const { admission, rates } = await (started ??= start());
  const id = `${PREFIX}${run}-${++count}`;
  const sandboxes = options.sandboxes ?? 1;
  const timeoutMs = options.timeoutMs ?? 300_000;
  // The longest and largest start first, so that none is left to run alone at
  // the end. With a seed the order is shuffled.
  const seed = process.env["BEYOND_E2E_SEED"];
  const rank = seed === undefined
    ? [1e9 - timeoutMs, 1000 - sandboxes, count]
      .map((each) => String(each).padStart(9, "0")).join()
    : createHash("sha256").update(`${seed} ${file} ${name}`).digest("hex");
  const stack = new AsyncDisposableStack();
  // Taken first, so given back last: after everything the test made is gone.
  stack.use(
    await admission.enter(sandboxes, options.exclusive ?? false, rank),
  );
  const since = performance.now();
  const ledger = new Ledger(
    id,
    sandboxes,
    stack,
    rates,
    // Cleanup is safe to repeat, so it is patient with a failing API.
    new Beyond({ maxRetries: 6 }),
  );
  // The client the test drives. With Python, a `fetch` of its own still sends
  // from here; without one, Python sends and the ledger only watches.
  const Client = PYTHON ? stand.Beyond : Beyond;
  const send = PYTHON ? throughPython : fetch;
  const client = (given: ClientOptions = {}) =>
    new Client({
      ...given,
      fetch: ledger.watch(given.fetch ?? send),
    });
  const beyond = client();
  const owned = {
    ttlSeconds: TTL_SECONDS,
    labels: { [RUN_LABEL]: run, [TEST_LABEL]: id },
  };
  let failure: { readonly error: unknown } | undefined;
  const skipped: Skip = {};
  try {
    const unfit = PYTHON ? NOT_FOR_PYTHON.get(name) : undefined;
    if (unfit !== undefined) {
      await skipping.run(skipped, async () => skip(unfit));
    }
    await skipping.run(skipped, () =>
      within(
        timeoutMs,
        body({
          beyond,
          client,
          owned,
          sandbox: (given = {}) =>
            beyond.sandboxes.create({
              ...owned,
              ...given,
              labels: { ...given.labels, ...owned.labels },
            }),
          name: (word) => `${id}-${word}`,
          requests: ledger.requests,
          defer: (cleanup) => ledger.defer(cleanup),
        }),
      ));
  } catch (error) {
    failure = { error };
  }
  await stack.disposeAsync();
  const broken = ledger.broken[0];
  if (broken !== undefined) failure = { error: new Error(broken) };
  const cleanups = ledger.failedCleanups;
  // Told apart from the test's own failure, which stays the one thrown.
  for (const error of cleanups) note(`cleanup failed: ${inspect(error)}`);
  if (failure === undefined && cleanups.length > 0) {
    failure = {
      error: new AggregateError(cleanups, "The test passed; cleanup failed."),
    };
  }
  // Whatever a skipped test did after being skipped says nothing.
  if (skipped.reason !== undefined && cleanups.length === 0 && !broken) {
    failure = undefined;
  }
  records.push({
    name,
    file,
    result: failure !== undefined
      ? "fail"
      : skipped.reason === undefined
      ? "pass"
      : "skip",
    ...(skipped.reason === undefined ? {} : { reason: skipped.reason }),
    ms: Math.round(performance.now() - since),
    calls: ledger.answered,
  });
  if (failure !== undefined) throw failure.error;
  return skipped.reason;
}

/**
 * A test, named by a sentence saying what is true.
 *
 * @example
 * e2e("a fork keeps files", { sandboxes: 2 }, async ({ sandbox }) => {
 *   const source = await sandbox();
 * });
 */
export function e2e(
  name: string,
  options: TestOptions,
  body: (context: TestContext) => Promise<void>,
): void;
export function e2e(
  name: string,
  body: (context: TestContext) => Promise<void>,
): void;
export function e2e(
  name: string,
  ...rest:
    | [TestOptions, (context: TestContext) => Promise<void>]
    | [(context: TestContext) => Promise<void>]
): void {
  const [options, body] = rest.length === 2 ? rest : [{}, rest[0]];
  // The runner sees this file for every test: keep the caller's.
  const caller = getCallSites()[1]?.scriptName ?? "";
  const file = relative(
    process.cwd(),
    caller.startsWith("file:") ? fileURLToPath(caller) : caller,
  );
  void test(
    name,
    async (t) => {
      const note = (m: string) => t.diagnostic(m);
      const reason = await perform(name, file, options, body, note);
      if (reason !== undefined) t.skip(reason);
    },
  );
}
