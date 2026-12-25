// The short-lived command token of one sandbox: minted once, kept in memory,
// renewed one at a time, and only ever for that sandbox's own address.
import type { Redacted } from "../common.js";
import { BeyondError } from "../errors.js";
import { fillPath } from "./api-client.js";
import type { Http } from "./http.js";
import { redact } from "./redacted.js";
import { abortable, after } from "./time.js";
import * as answers from "./wire.js";

export const TOKEN_LIFETIME_MS = 10 * 60_000;
const RENEW_BEFORE_MS = 2 * 60_000;
const UNUSABLE_BEFORE_MS = 30_000;
/**
 * A mint nobody is waiting for is given up after this: `fetch` has no way to
 * let a program exit while a request is in flight.
 */
const AHEAD_LIMIT_MS = 5_000;

export interface Access {
  readonly execUrl: string;
  readonly token: Redacted;
  readonly expiresAt: Date;
}

/** What the API says about where a sandbox is, and what else may go there. */
export interface Reach {
  /** `exec_url` of the sandbox itself, which a token's must repeat. */
  readonly execUrl: string | undefined;
  readonly previewUrl: string | undefined;
  readonly httpPorts: readonly number[];
  /** For a private sandbox. It goes to the same address as the token. */
  readonly traffic: Redacted | null;
}

export type ReachOf = (signal: AbortSignal | undefined) => Promise<Reach>;

/** `https://{id}-{port}.{edge domain}/`, and nothing else. */
const EXEC_URL =
  /^https:\/\/([a-z0-9]+)-([1-9][0-9]{0,4})\.([a-z0-9-]+(?:\.[a-z0-9-]+)*)\/$/;

/**
 * Refuses an address that is not this sandbox's own, before any token goes
 * there. The edge domain is the API's: the token's address has to be the one
 * the sandbox itself reports, in the domain its preview URL is in.
 */
export function checkExecUrl(
  sandboxId: string,
  execUrl: string,
  reach: Reach,
): string {
  const [, id, port, domain] = EXEC_URL.exec(execUrl) ?? [];
  const preview = reach.previewUrl === undefined
      || !URL.canParse(reach.previewUrl)
    ? undefined
    : new URL(reach.previewUrl).hostname;
  if (
    execUrl !== reach.execUrl || id !== sandboxId || port === undefined
    || domain === undefined || Number(port) > 65_535
    || reach.httpPorts.includes(Number(port))
    || (preview !== undefined
      && preview.slice(preview.indexOf(".") + 1) !== domain)
  ) {
    throw new BeyondError(
      "protocol",
      `The command address for sandbox ${sandboxId} is not its own, so no token is sent there.`,
    );
  }
  return execUrl;
}

/** Ask the API for a token. The API limits how far ahead `expiresAt` is. */
export async function mintToken(
  http: Http,
  sandboxId: string,
  reachOf: ReachOf,
  options: {
    expiresAt?: Date | undefined;
    signal?: AbortSignal | undefined;
    single?: boolean;
  },
): Promise<Access> {
  const { expiresAt, signal, single } = options;
  const reach = await reachOf(signal);
  const wire = answers.execToken(
    await http.send({
      method: "POST",
      path: fillPath("/v1/sandboxes/{sandbox_id}/exec-token", {
        sandbox_id: sandboxId,
      }),
      body: JSON.stringify(
        expiresAt === undefined ? {} : { expires_at: expiresAt.toISOString() },
      ),
      signal,
      single,
    }),
  );
  return {
    execUrl: checkExecUrl(sandboxId, wire.exec_url, reach),
    token: redact(wire.token),
    expiresAt: new Date(wire.expires_at),
  };
}

function expiryPassed(error: unknown): boolean {
  return error instanceof BeyondError && error.code === "bad_input"
    && error.message.includes("expires_at must be in the future");
}

export class ExecAccess {
  readonly #mint: (ahead: AbortSignal | undefined) => Promise<Access>;
  #current: Access | undefined;
  #minting: Promise<Access> | undefined;
  /** Gives up the mint in flight, when it was started ahead of need. */
  #ahead: AbortController | undefined;
  #cancel = () => {};
  /** Used since it was minted: an unused token is left to expire. */
  #used = false;
  /** Rises on `forget`, so a token minted before it is not kept. */
  #epoch = 0;
  readonly #now: () => number;

  constructor(http: Http, sandboxId: string, reachOf: ReachOf) {
    // Expiry is the server's to judge, so it is counted on its clock.
    this.#now = () => http.serverTime(Date.now()) ?? Date.now();
    const mint = (ahead: AbortSignal | undefined) =>
      mintToken(http, sandboxId, reachOf, {
        expiresAt: new Date(this.#now() + TOKEN_LIFETIME_MS),
        signal: ahead,
        single: ahead !== undefined,
      });
    this.#mint = async (ahead) => {
      try {
        return await mint(ahead);
      } catch (error) {
        // This clock was set back since the API was last heard. The refusal
        // carries the server's time, so once more, by that.
        if (!expiryPassed(error)) throw error;
        return await mint(ahead);
      }
    };
  }

  /**
   * Start minting ahead of the first command: one attempt, and nothing that
   * keeps the program running for long.
   */
  prefetch(): void {
    if (this.#minting !== undefined) return;
    const ahead = new AbortController();
    const cancel = after(AHEAD_LIMIT_MS, () => ahead.abort(), {
      keepAlive: false,
    });
    this.#ahead = ahead;
    // A failure here is not lost: the next `get` asks again and throws.
    this.#renew(ahead.signal).catch(() => {}).finally(cancel);
  }

  async get(signal: AbortSignal | undefined): Promise<Access> {
    const current = this.#current;
    const left = current === undefined
      ? 0
      : current.expiresAt.getTime() - this.#now();
    if (current === undefined || left < UNUSABLE_BEFORE_MS) {
      const fresh = await abortable(this.#needed(), signal);
      this.#used = true;
      return fresh;
    }
    this.#used = true;
    if (left < RENEW_BEFORE_MS) this.prefetch();
    return current;
  }

  /** The sandbox refused this token: the next `get` mints another. */
  refused(access: Access): void {
    if (this.#current === access) this.#current = undefined;
  }

  /** Drop the token, as after a revoke or a delete. */
  forget(): void {
    this.#epoch++;
    this.#ahead?.abort();
    this.#current = undefined;
    this.#minting = undefined;
    this.#cancel();
  }

  /** A token someone waits for: one started ahead may fail, this one retries. */
  #needed(): Promise<Access> {
    const early = this.#minting;
    if (early === undefined) return this.#renew(undefined);
    return early.catch(() => this.#renew(undefined));
  }

  #renew(ahead: AbortSignal | undefined): Promise<Access> {
    if (this.#minting !== undefined) return this.#minting;
    const epoch = this.#epoch;
    const minting = this.#mint(ahead).then((access) => {
      if (epoch === this.#epoch) this.#keep(access);
      return access;
    }).finally(() => {
      // Its own slot only: a failed one is replaced by the retry behind it.
      if (this.#minting === minting) this.#minting = undefined;
    });
    this.#minting = minting;
    return minting;
  }

  #keep(access: Access): void {
    this.#current = access;
    this.#used = false;
    this.#cancel();
    this.#cancel = after(
      Math.max(0, access.expiresAt.getTime() - this.#now() - RENEW_BEFORE_MS),
      () => {
        if (this.#used) this.prefetch();
      },
      // Renewing must never keep the program alive.
      { keepAlive: false },
    );
  }
}
