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
  readonly error: unknown;
}

export class Cancel {
  /** What the API answered with. */
  made: readonly OwnedSandbox[] = [];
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
   * Whether this call made it. The caller's own key also answers with what an
   * earlier call made, which may hold their work: that one is older than this
   * call, by the API's clock.
   */
  #isOurs(sandbox: OwnedSandbox): boolean {
    if (!this.#keyed.given) return true;
    const started = this.#http.serverTime(this.#started);
    if (started === undefined) {
      throw new BeyondError(
        "protocol",
        "The API's answer has no Date, so it is not known whether this call made the sandbox.",
      );
    }
    return sandbox.state.createdAt.getTime() >= started;
  }

  /**
   * Deletes what the call made. It never throws, so the abort's reason stands:
   * what could not be done is a process warning.
   */
  async cleanUp(known: Known): Promise<void> {
    if (this.made.length === 0) {
      if (known.lost !== undefined) warnUnknown(this.#keyed.call, known);
      return;
    }
    const signal = this.#limit.signal;
    const results = await Promise.all(
      this.made.map(async (sandbox): Promise<Left | undefined> => {
        try {
          if (this.#isOurs(sandbox)) await sandbox.delete({ signal });
          return undefined;
        } catch (error) {
          return { id: sandbox.id, error };
        }
      }),
    );
    const left = results.filter((one) => one !== undefined);
    if (left.length > 0) warnLeft(this.#keyed.call, left);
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
