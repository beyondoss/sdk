// Waiting for the API to reach a state, without hammering it.
import type { WaitingOptions } from "../common.js";
import { BeyondError } from "../errors.js";
import { failWith } from "./fail.js";
import { after, duration, sleep } from "./time.js";

/** So that a change which never settles fails instead of hanging. */
const DEFAULT_WAIT_TIMEOUT_MS = 10 * 60_000;

/** What is known to exist, so that giving up does not lose it. */
export interface Known {
  sandboxIds: readonly string[];
  snapshotId?: string | undefined;
  /** The call made it, so the caller may have no other way to learn of it. */
  made?: boolean | undefined;
}

/** How to reach what a wait that gave up leaves behind. */
function left({ sandboxIds, snapshotId }: Known): string {
  if (snapshotId !== undefined && sandboxIds.length <= 1) {
    return ` Snapshot ${snapshotId} still exists and the work carries on: reach it with snapshots.get("${snapshotId}"), then delete() it.`;
  }
  if (sandboxIds.length === 0) return "";
  const calls = sandboxIds.map((id) => `connect("${id}")`).join(", ");
  return ` It still exists and the work carries on: reach it with ${calls}, and delete() what you no longer need.`;
}

/** Whether the API gave no answer about what was asked. */
function unanswered(error: unknown): error is BeyondError {
  if (!(error instanceof BeyondError)) return false;
  const { code, status } = error;
  return code === "transport" || code === "timeout" || status === 429
    || (status !== undefined && status >= 500);
}

/** The same failure, saying what the call had already made. */
function naming(error: BeyondError, known: Known): BeyondError {
  return Object.assign(
    new BeyondError(error.code, error.message + left(known), {
      status: error.status,
      cause: error.cause,
    }),
    error, // The fields of its code, such as a limit's.
    { sandboxIds: known.sandboxIds, snapshotId: known.snapshotId },
  );
}

/**
 * Runs `work` under the caller's signal and `waitTimeoutMs`. Running out throws
 * `wait_timeout`; the work on the server carries on. `work` adds to `known`
 * whatever it learns of.
 */
export async function withDeadline<T>(
  options: WaitingOptions,
  what: string,
  known: Known,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const limit = duration(
    "waitTimeoutMs",
    options.waitTimeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS,
  );
  const deadline = new AbortController();
  const started = Date.now();
  const cancel = after(limit, () => deadline.abort());
  try {
    return await work(
      options.signal === undefined
        ? deadline.signal
        : AbortSignal.any([options.signal, deadline.signal]),
    );
  } catch (error) {
    options.signal?.throwIfAborted();
    if (!deadline.signal.aborted) {
      throw known.made === true && unanswered(error)
        ? naming(error, known)
        : error;
    }
    throw failWith(
      "wait_timeout",
      `Gave up waiting for the ${what}.${left(known)}`,
      {
        waitedMs: Date.now() - started,
        sandboxIds: known.sandboxIds,
        snapshotId: known.snapshotId,
      },
      { cause: error },
    );
  } finally {
    cancel();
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
