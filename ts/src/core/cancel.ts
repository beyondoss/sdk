// What a caller's abort does to a call that makes something: delete it.
import { BeyondError, isBeyondError } from "../errors.js";
import type { OwnedSandbox } from "../sandbox.js";
import { type Http, mayHaveReached } from "./http.js";
import { after, sleep } from "./time.js";
import type { Keyed, Known } from "./wait.js";

/** How long an abort may spend deleting, from the moment of the abort. */
const CANCEL_LIMIT_MS = 10_000;

/** Whether asking again may still get the answer. */
function again(error: unknown): boolean {
  return mayHaveReached(error) || isBeyondError(error, "conflict")
    || (error instanceof BeyondError && error.retryable);
}

interface Left {
  readonly id: string;
  /** `undefined`: it is not known whether this call made it. */
  readonly error?: unknown;
}

/** One sandbox the API answered with. */
interface Made {
  readonly sandbox: OwnedSandbox;
  /** It had not started when the API answered, so it can hold no work. */
  readonly neverRan: boolean;
}

export class Cancel {
  #made: readonly Made[] = [];
  readonly #caller: AbortSignal | undefined;
  /** Aborts when the time to clean up is over. */
  readonly #limit = new AbortController();
  readonly #request = new AbortController();
  readonly #closed = new AbortController();
  #stop = () => {};
  readonly #http: Http;
  readonly #keyed: Keyed;
  readonly #started = Date.now();

  constructor(http: Http, keyed: Keyed, caller: AbortSignal | undefined) {
    this.#http = http;
    this.#keyed = keyed;
    this.#caller = caller;
  }

  /** Takes what the API answered with, before anything reads it again. */
  answered(sandboxes: readonly OwnedSandbox[]): void {
    this.#made = sandboxes.map((sandbox) => ({
      sandbox,
      neverRan: sandbox.state.status === "starting",
    }));
  }

  /**
   * The signal for the request that makes something. The caller's abort does
   * not cut it off, or what it made would have no known ID.
   */
  request(deadline: AbortSignal): AbortSignal {
    const options = { once: true, signal: this.#closed.signal };
    this.#caller?.addEventListener("abort", () => {
      this.#stop = after(CANCEL_LIMIT_MS, () => {
        const over = new BeyondError(
          "timeout",
          "Gave up cleaning up after the abort.",
        );
        this.#limit.abort(over);
        this.#request.abort(over);
      });
    }, options);
    deadline.addEventListener("abort", () => {
      if (this.#caller?.aborted !== true) {
        this.#request.abort(deadline.reason);
      }
    }, options);
    return this.#request.signal;
  }

  /**
   * The answer to the request that makes something. Once the call is cancelled
   * and the answer is lost, it asks again with the same key and bytes, so that
   * there is an ID to delete.
   */
  async answer(send: () => Promise<unknown>): Promise<unknown> {
    let lost: { readonly error: unknown } | undefined;
    for (let delay = 200;; delay = Math.min(delay * 2, 2000)) {
      try {
        return await send();
      } catch (error) {
        if (this.#caller?.aborted !== true) throw error;
        if (lost === undefined) {
          if (!mayHaveReached(error)) throw error;
          lost = { error };
        } else if (!again(error)) throw lost.error;
        try {
          await sleep(delay, this.#limit.signal);
        } catch {
          throw lost.error;
        }
      }
    }
  }

  /**
   * Whether to delete it. The caller's own key also answers with what an
   * earlier call made, which may hold their work. One made before this call, by
   * the API's clock, is left without a word. The API's clock is read to the
   * second, so one of this call's second may be either's: it is deleted only if
   * it had never run, and is otherwise `unknown`.
   */
  #verdict({ sandbox, neverRan }: Made): "delete" | "keep" | "unknown" {
    if (!this.#keyed.given) return "delete";
    const started = this.#http.serverTime(this.#started);
    if (started === undefined) {
      throw new BeyondError(
        "protocol",
        "The API's answer has no Date, so it is not known whether this call made the sandbox.",
      );
    }
    const second = Math.floor(started / 1000) * 1000;
    if (sandbox.state.createdAt.getTime() < second) return "keep";
    return neverRan ? "delete" : "unknown";
  }

  /**
   * Deletes what the call made. It never throws, so the abort's reason stands:
   * what could not be done is a process warning.
   */
  async cleanUp(known: Known): Promise<void> {
    if (this.#made.length === 0) {
      if (known.lost !== undefined) warnUnknown(this.#keyed.call, known);
      return;
    }
    const signal = this.#limit.signal;
    const results = await Promise.all(
      this.#made.map(async (one): Promise<Left | undefined> => {
        const { id } = one.sandbox;
        try {
          const verdict = this.#verdict(one);
          if (verdict === "delete") await one.sandbox.delete({ signal });
          return verdict === "unknown" ? { id } : undefined;
        } catch (error) {
          return { id, error };
        }
      }),
    );
    const left = results.filter((one) => one !== undefined);
    const failed = left.filter((one) => one.error !== undefined);
    const unknown = left.filter((one) => one.error === undefined);
    if (failed.length > 0) warnLeft(this.#keyed.call, failed);
    if (unknown.length > 0) warnEither(this.#keyed.call, unknown);
  }

  /** A caller-supplied key may identify earlier work. Leave that to its owner. */
  async discardNew(sandbox: OwnedSandbox): Promise<boolean> {
    if (this.#keyed.given) return false;
    const limit = new AbortController();
    const stop = after(CANCEL_LIMIT_MS, () => limit.abort());
    try {
      await sandbox.delete({ signal: limit.signal });
      this.#made = [];
      return true;
    } catch (error) {
      warnLeft(this.#keyed.call, [{ id: sandbox.id, error }]);
      return false;
    } finally {
      stop();
    }
  }

  /** Lets go of the caller's signal and the timer. */
  close(): void {
    this.#closed.abort();
    this.#stop();
  }
}

/** A warning is heard without new API: `process.on("warning", …)`. */
function warn(message: string, fields: object, cause: unknown): void {
  process.emitWarning(
    Object.assign(new Error(message, { cause }), {
      name: "BeyondCleanupWarning",
      ...fields,
    }),
  );
}

function warnLeft(call: string, left: readonly Left[]): void {
  const sandboxIds = left.map((one) => one.id);
  warn(
    `${call}() was cancelled, and these could not be deleted: ${
      sandboxIds.join(", ")
    }. connect() to each and delete() it.`,
    { sandboxIds },
    left[0]?.error,
  );
}

function warnEither(call: string, left: readonly Left[]): void {
  const sandboxIds = left.map((one) => one.id);
  warn(
    `${call}() was cancelled, and these were left, as it is not known whether this call or an earlier one with the same idempotencyKey made them: ${
      sandboxIds.join(", ")
    }. connect() to each, and delete() it if you don't need it.`,
    { sandboxIds },
    undefined,
  );
}

function warnUnknown(call: string, { lost }: Known): void {
  if (lost === undefined) return;
  const { idempotencyKey, sandboxName } = lost;
  const named = sandboxName === undefined ? "" : ` (sandbox ${sandboxName})`;
  warn(
    `${call}() was cancelled, and it is not known whether anything was made${named}. To find it, call ${call}() again on this client with the same options and idempotencyKey "${idempotencyKey}", then delete() it.`,
    { idempotencyKey, sandboxName },
    undefined,
  );
}
