// The short-lived command token of one sandbox: minted once, kept in memory,
// renewed one at a time, and only ever for that sandbox's own address.
import type { ApiClient } from "../api.js";
import type { Redacted } from "../common.js";
import { BeyondError } from "../errors.js";
import { isTrustedScheme } from "./http.js";
import { redact } from "./redacted.js";
import { abortable } from "./time.js";

export const TOKEN_LIFETIME_MS = 10 * 60_000;
const RENEW_BEFORE_MS = 2 * 60_000;
const UNUSABLE_BEFORE_MS = 30_000;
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
  api: ApiClient,
  sandboxId: string,
  expiresAt: Date | undefined,
  signal: AbortSignal | undefined,
): Promise<Access> {
  const wire = await api.POST("/v1/sandboxes/{sandbox_id}/exec-token", {
    params: { path: { sandbox_id: sandboxId } },
    body: expiresAt === undefined
      ? {}
      : { expires_at: expiresAt.toISOString() },
    signal,
  });
  return {
    execUrl: checkExecUrl(sandboxId, wire.exec_url),
    token: redact(wire.token),
    expiresAt: new Date(wire.expires_at),
  };
}

export class ExecAccess {
  readonly #mint: () => Promise<Access>;
  #current: Access | undefined;
  #minting: Promise<Access> | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** Used since it was minted: an unused token is left to expire. */
  #used = false;
  /** Rises on `forget`, so a token minted before it is not kept. */
  #epoch = 0;

  constructor(api: ApiClient, sandboxId: string) {
    this.#mint = () =>
      mintToken(
        api,
        sandboxId,
        new Date(Date.now() + TOKEN_LIFETIME_MS),
        undefined,
      );
  }

  /** Start minting ahead of the first command. */
  prefetch(): void {
    // A failure here is not lost: the next `get` asks again and throws.
    this.#renew().catch(() => {});
  }

  async get(signal: AbortSignal | undefined): Promise<Access> {
    const current = this.#current;
    const left = current === undefined
      ? 0
      : current.expiresAt.getTime() - Date.now();
    if (current === undefined || left < UNUSABLE_BEFORE_MS) {
      const fresh = await abortable(this.#renew(), signal);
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
    this.#current = undefined;
    this.#minting = undefined;
    clearTimeout(this.#timer);
  }

  #renew(): Promise<Access> {
    if (this.#minting !== undefined) return this.#minting;
    const epoch = this.#epoch;
    const minting = this.#mint().then((access) => {
      if (epoch === this.#epoch) this.#keep(access);
      return access;
    }).finally(() => {
      if (epoch === this.#epoch) this.#minting = undefined;
    });
    this.#minting = minting;
    return minting;
  }

  #keep(access: Access): void {
    this.#current = access;
    this.#used = false;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      if (this.#used) this.prefetch();
    }, access.expiresAt.getTime() - Date.now() - RENEW_BEFORE_MS);
    // Renewing must never keep the program alive.
    this.#timer.unref();
  }
}
