// Waiting for the API to reach a state, without hammering it.
import type { WaitingOptions } from "../common.js";
import { BeyondError, isBeyondError } from "../errors.js";
import type { Cancel } from "./cancel.js";
import { failWith } from "./fail.js";
import { mayHaveReached } from "./http.js";
import { after, duration, sleep } from "./time.js";

/** So that a change which never settles fails instead of hanging. */
const DEFAULT_WAIT_TIMEOUT_MS = 10 * 60_000;

/** What is known to exist, so that giving up does not lose it. */
export interface Known {
  /** Set only while waiting for installation after a required create. */
  connectionId?: string;
  sandboxIds: readonly string[];
  snapshotId?: string | undefined;
  buildId?: string | undefined;
  /** The call made it, so the caller may have no other way to learn of it. */
  made?: boolean | undefined;
  /** A request that may have made something, and whose answer never came. */
  lost?: Keyed | undefined;
  /** A change to what already exists, as far as it got. */
  change?: "waiting_to_send" | "accepted" | undefined;
}

/** How to repeat a request that makes something. */
export interface Keyed {
  /** The method to call again, such as `create`. */
  readonly call: string;
  readonly idempotencyKey: string;
  readonly sandboxName?: string | undefined;
  /** The caller chose the key, so their same call repeats the request. */
  readonly given: boolean;
}

/**
 * Sends a request that carries an idempotency key, and reads its answer. When
 * it fails without saying that nothing was done, `known` keeps how to repeat it.
 * With `cancel`, a cancelled call keeps asking for a lost answer.
 */
export async function sendKeyed<T>(
  known: Known,
  keyed: Keyed,
  signal: AbortSignal,
  send: () => Promise<unknown>,
  read: (answer: unknown) => T,
  cancel?: Cancel,
): Promise<T> {
  let answered = false;
  try {
    const answer = await (cancel === undefined ? send() : cancel.answer(send));
    answered = true;
    return read(answer);
  } catch (error) {
    if (answered || signal.aborted || mayHaveReached(error)) known.lost = keyed;
    throw error;
  }
}

function repeat(lost: Keyed | undefined): string {
  if (lost === undefined) return "";
  const named = lost.sandboxName === undefined
    ? ""
    : ` (sandbox ${lost.sandboxName})`;
  return ` It may have been made all the same${named}: call ${lost.call}() again on this client, with the same options and idempotencyKey "${lost.idempotencyKey}", to get that one and not a second.`;
}

/** What an error carries so that the caller can repeat the request. */
function repeating(lost: Keyed) {
  return {
    idempotencyKey: lost.idempotencyKey,
    ...(lost.sandboxName === undefined
      ? {}
      : { sandboxName: lost.sandboxName }),
    retryable: lost.given,
  };
}

/** How to reach what a wait that gave up leaves behind. */
function left({ sandboxIds, snapshotId, buildId, change }: Known): string {
  if (change === "accepted") {
    return ` The change was accepted and carries on: see it with connect("${
      sandboxIds[0]
    }") and state.`;
  }
  if (change === "waiting_to_send") {
    return " This call's restart was not sent, as an earlier one was still going on: call restart() again.";
  }
  if (buildId !== undefined) {
    return ` Build ${buildId} still exists and the work carries on: reach it with builds.get("${buildId}").`;
  }
  if (snapshotId !== undefined && sandboxIds.length <= 1) {
    return ` Snapshot ${snapshotId} still exists and the work carries on: reach it with snapshots.get("${snapshotId}"), then delete() it.`;
  }
  if (sandboxIds.length === 0) return "";
  const calls = sandboxIds.map((id) => `connect("${id}")`).join(", ");
  return ` It still exists and the work carries on: reach it with ${calls}, and delete() what you no longer need.`;
}

/** Whether the API gave no answer about what was asked. */
export function unanswered(error: unknown): error is BeyondError {
  if (!(error instanceof BeyondError)) return false;
  const { code, status } = error;
  return code === "transport" || code === "timeout" || code === "protocol"
    || status === 429
    || (status !== undefined && status >= 500);
}

/** The same failure, saying what the call had already made. */
function naming(error: BeyondError, known: Known): BeyondError {
  return saying(error, left(known), {
    sandboxIds: known.sandboxIds,
    snapshotId: known.snapshotId,
    buildId: known.buildId,
  });
}

/** The same failure, with more to say and more fields. */
function saying(
  error: BeyondError,
  more: string,
  fields: object,
): BeyondError {
  return Object.assign(
    new BeyondError(error.code, error.message + more, {
      status: error.status,
      cause: error.cause,
    }),
    error, // The fields of its code, such as a limit's.
    fields,
  );
}

/**
 * Runs `work` under the caller's signal and `waitTimeoutMs`. Running out throws
 * `wait_timeout`; the work on the server carries on. `work` adds to `known`
 * whatever it learns of.
 *
 * With `cancel`, for a call that makes something, the caller's abort deletes
 * what it made before the signal's reason is thrown. `request` is then the
 * signal for the request that makes it, which the abort does not cut off.
 */
export async function withDeadline<T>(
  options: WaitingOptions,
  what: string,
  known: Known,
  work: (signal: AbortSignal, request: AbortSignal) => Promise<T>,
  cancel?: Cancel,
): Promise<T> {
  const limit = duration(
    "waitTimeoutMs",
    options.waitTimeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS,
  );
  const deadline = new AbortController();
  const started = Date.now();
  const stopClock = after(limit, () => deadline.abort());
  try {
    // Cancelled before anything began: nothing is sent.
    if (cancel !== undefined) options.signal?.throwIfAborted();
    const signal = options.signal === undefined
      ? deadline.signal
      : AbortSignal.any([options.signal, deadline.signal]);
    const result = await work(
      signal,
      cancel?.request(deadline.signal) ?? signal,
    );
    // Cancelled too late to stop the work, but not too late to undo it.
    if (cancel !== undefined) options.signal?.throwIfAborted();
    return result;
  } catch (error) {
    // It already says what is left, and neither a late deadline nor an abort
    // may take that from the caller.
    if (isBeyondError(error, "fork_failed")) throw error;
    if (options.signal?.aborted === true) {
      await cancel?.cleanUp(known);
      options.signal.throwIfAborted();
    }
    // A confirmed installation failure can finish cleanup after the deadline.
    // Keep the answer, including which sandbox and connection failed.
    if (
      isBeyondError(error, "start_failed") && error.connectionId !== undefined
    ) {
      throw error;
    }
    const { lost } = known;
    if (!deadline.signal.aborted) {
      if (lost !== undefined && error instanceof BeyondError) {
        throw saying(error, repeat(lost), repeating(lost));
      }
      const exists = known.made === true || known.change === "accepted";
      throw exists && unanswered(error)
        ? naming(error, known)
        : error;
    }
    const connection = known.connectionId === undefined
      ? ""
      : ` Still waiting for connection ${known.connectionId}.`;
    const gaveUp = failWith(
      "wait_timeout",
      `Gave up waiting for the ${what}.${connection}${left(known)}${
        repeat(lost)
      }`,
      {
        ...(known.connectionId === undefined
          ? {}
          : { connectionId: known.connectionId }),
        waitedMs: Date.now() - started,
        sandboxIds: known.sandboxIds,
        snapshotId: known.snapshotId,
        buildId: known.buildId,
      },
      { cause: error },
    );
    throw lost === undefined
      ? gaveUp
      : Object.assign(gaveUp, repeating(lost));
  } finally {
    stopClock();
    cancel?.close();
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

/** How long a wait goes on while no read is answered: longer than an API restart. */
const OUTAGE_MS = 60_000;

/**
 * Repeats a read until it is answered. No answer says nothing about what is
 * waited for, so it ends a wait only when there is none for `OUTAGE_MS`.
 */
export async function outlast<T>(
  signal: AbortSignal | undefined,
  read: () => Promise<T>,
): Promise<T> {
  const began = performance.now();
  for (let delay = 200;; delay = Math.min(delay * 1.5, 2000)) {
    try {
      return await read();
    } catch (error) {
      signal?.throwIfAborted();
      if (
        !unanswered(error) || error.code === "protocol"
        || performance.now() - began > OUTAGE_MS
      ) throw error;
    }
    await sleep(delay, signal);
  }
}

/**
 * Reads until `pending` is false. The server holds each read while it can; once
 * one was not answered, perhaps for too many waits open, they go without that.
 */
export async function settle(
  signal: AbortSignal,
  pending: () => boolean,
  read: (hold: boolean) => Promise<unknown>,
): Promise<void> {
  let hold = true;
  await poll(signal, async () => {
    if (pending()) {
      await outlast(signal, async () => {
        try {
          await read(hold);
        } catch (error) {
          hold = false;
          throw error;
        }
      });
    }
    return pending() ? undefined : { value: undefined };
  });
}
