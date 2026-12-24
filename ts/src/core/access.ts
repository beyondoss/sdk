// The short-lived command token of one sandbox: minted once, kept in memory,
// renewed one at a time, and only ever for that sandbox's own address.
import type { Redacted } from "../common.js";
import { BeyondError } from "../errors.js";
import { fillPath } from "./api-client.js";
import { type Http, isTrustedScheme } from "./http.js";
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
/** The port of the server that runs commands inside every sandbox. */
const EXEC_PORT = 8788;

export interface Access {
  readonly execUrl: string;
  readonly token: Redacted;
  readonly expiresAt: Date;
}

/** Refuses an address that is not this sandbox's own, before any token goes there. */
export function checkExecUrl(sandboxId: string, execUrl: string): string {
  const url = URL.canParse(execUrl) ? new URL(execUrl) : undefined;
  if (
    url === undefined || !isTrustedScheme(url) || url.username !== ""
    || url.password !== "" || url.search !== "" || url.hash !== ""
    || url.pathname !== "/"
    || url.hostname.split(".")[0] !== `${sandboxId}-${EXEC_PORT}`
  ) {
    throw new BeyondError(
      "protocol",
      `The command address for sandbox ${sandboxId} is not its own, so no token is sent there.`,
    );
  }
  return execUrl;
}

/** Ask the API for a token. `expiresAt` is at most 24 hours ahead. */
export async function mintToken(
  http: Http,
  sandboxId: string,
  options: {
    expiresAt?: Date | undefined;
    signal?: AbortSignal | undefined;
    single?: boolean;
  },
): Promise<Access> {
  const { expiresAt, signal, single } = options;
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
    execUrl: checkExecUrl(sandboxId, wire.exec_url),
    token: redact(wire.token),
    expiresAt: new Date(wire.expires_at),
  };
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

  constructor(http: Http, sandboxId: string) {
    this.#mint = (ahead) =>
      mintToken(http, sandboxId, {
        expiresAt: new Date(Date.now() + TOKEN_LIFETIME_MS),
        signal: ahead,
        single: ahead !== undefined,
      });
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
      : current.expiresAt.getTime() - Date.now();
    if (current === undefined || left < UNUSABLE_BEFORE_MS) {
      const fresh = await abortable(this.#needed(), signal);
      this.#used = true;
      return fresh;
    }
    this.#used = true;
    if (left < RENEW_BEFORE_MS) this.prefetch();
    return current;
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
      Math.max(0, access.expiresAt.getTime() - Date.now() - RENEW_BEFORE_MS),
      () => {
        if (this.#used) this.prefetch();
      },
      // Renewing must never keep the program alive.
      { keepAlive: false },
    );
  }
}
