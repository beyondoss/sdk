// Waiting for the API to reach a state, without hammering it.
import type { WaitingOptions } from "../common.js";
import { failWith } from "./fail.js";
import { sleep } from "./time.js";

/** So that a change which never settles fails instead of hanging. */
const DEFAULT_WAIT_TIMEOUT_MS = 10 * 60_000;

/**
 * Runs `work` under the caller's signal and `waitTimeoutMs`. Running out throws
 * `wait_timeout`; the work on the server carries on.
 */
export async function withDeadline<T>(
  options: WaitingOptions,
  what: string,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const limit = options.waitTimeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS;
  const deadline = new AbortController();
  const started = Date.now();
  const timer = setTimeout(() => deadline.abort(), limit);
  try {
    return await work(
      options.signal === undefined
        ? deadline.signal
        : AbortSignal.any([options.signal, deadline.signal]),
    );
  } catch (error) {
    options.signal?.throwIfAborted();
    if (!deadline.signal.aborted) throw error;
    throw failWith(
      "wait_timeout",
      `Gave up waiting for the ${what}.`,
      { waitedMs: Date.now() - started },
      { cause: error },
    );
  } finally {
    clearTimeout(timer);
  }
}

/** Calls `check` until it gives a value, pausing longer each time. */
export async function poll<T>(
  signal: AbortSignal,
  check: () => Promise<{ readonly value: T } | undefined>,
): Promise<T> {
  for (let delay = 200;; delay = Math.min(delay * 1.5, 2000)) {
    const done = await check();
    if (done !== undefined) return done.value;
    await sleep(delay, signal);
  }
}
