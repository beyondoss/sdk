import { BeyondError } from "../errors.js";

/** The longest delay a timer can hold. A longer one fires at once. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

/** A time limit the caller gave: more than zero, `Infinity` for none. */
export function duration(name: string, ms: number): number {
  if (typeof ms !== "number" || !(ms > 0)) {
    throw new BeyondError(
      "bad_input",
      `${name} must be a number of milliseconds above 0, or Infinity, not ${ms}.`,
    );
  }
  return ms;
}

/**
 * Calls `run` after `ms`, however long that is, and never for `Infinity`.
 * Returns the cancel.
 */
export function after(
  ms: number,
  run: () => void,
  { keepAlive = true }: { keepAlive?: boolean } = {},
): () => void {
  if (ms === Number.POSITIVE_INFINITY) return () => {};
  let timer: ReturnType<typeof setTimeout>;
  const arm = (left: number) => {
    timer = setTimeout(
      () => left > LONGEST_TIMER_MS ? arm(left - LONGEST_TIMER_MS) : run(),
      Math.min(left, LONGEST_TIMER_MS),
    );
    if (!keepAlive) timer.unref();
  };
  arm(ms);
  return () => clearTimeout(timer);
}

/** Resolves after `ms`. Rejects with the signal's reason, leaving nothing behind. */
export function sleep(
  ms: number,
  signal: AbortSignal | undefined,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** `promise`, unless `signal` aborts first. The work itself carries on. */
export async function abortable<T>(
  promise: Promise<T>,
  signal: AbortSignal | undefined,
): Promise<T> {
  // Nobody else may be waiting for it, and its failure must not stop the process.
  promise.catch(() => {});
  if (signal === undefined) return await promise;
  signal.throwIfAborted();
  const settled = new AbortController();
  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
      signal: settled.signal,
    });
  });
  try {
    return await Promise.race([promise, aborted]);
  } finally {
    settled.abort();
  }
}
