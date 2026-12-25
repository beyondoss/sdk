// The one door to a sandbox's own HTTP. The engine speaks its protocol through
// it; the address, the tokens and what is safe to send again are decided here.
import { HttpTransport } from "@beyond.dev/execd";
import { BeyondError } from "../errors.js";
import type { SandboxState } from "../sandbox.js";
import type { ExecAccess, Reach, ReachOf } from "./access.js";
import { failWith, hinted } from "./fail.js";
import type { Http } from "./http.js";
import { record, text } from "./json.js";
import { sleep } from "./time.js";

/** What the engine is told, so that no address of a sandbox is in its hands. */
export const PLACEHOLDER = "https://sandbox.invalid/";
/** How long a 503, which ran nothing, is asked again. */
const RETRY_FOR_MS = 30_000;
/** The first command waits for this, so it bounds what waiting adds to it. */
const LONGEST_PAUSE_MS = 250;
/** While it keeps answering 503, how often to ask the API why. */
const ASK_EVERY_MS = 5000;
/** Marks the code of an answer the door made up. */
const MADE_HERE = "door:";
/** A cheap request that changes nothing: a folder is not hashed. */
const PROBE = "v1/files/stat?path=%2F";

export interface Owner {
  readonly reach: ReachOf;
  /** Reads the sandbox again. */
  readonly read: (signal: AbortSignal | undefined) => Promise<SandboxState>;
}

interface Watched {
  readonly givenUp: AbortSignal;
  sent: boolean;
}

export class Guest {
  readonly id: string;
  readonly #http: Http;
  readonly #access: ExecAccess;
  readonly #owner: Owner;
  #transport: HttpTransport | undefined;
  #refused: BeyondError | undefined;
  /** By idempotency key: what is known of a request that may be given up. */
  readonly #watched = new Map<string, Watched>();

  constructor(http: Http, id: string, access: ExecAccess, owner: Owner) {
    this.id = id;
    this.#http = http;
    this.#access = access;
    this.#owner = owner;
  }

  /** The engine's transport to this sandbox, made on first use. */
  get transport(): HttpTransport {
    return this.#transport ??= this.open();
  }

  /**
   * A transport of its own, whose requests `signal` also aborts: the engine's
   * file calls take no signal.
   */
  open(signal?: AbortSignal): HttpTransport {
    return new HttpTransport({
      url: PLACEHOLDER,
      fetch: (input, init) => this.#send(input, aborting(init, signal)),
    });
  }

  /**
   * Watch the request with this idempotency key until `done`. `sent` says
   * whether it may have run, which a request refused or never made did not.
   * Once `givenUp` aborts, it is not sent: the engine waits for a token or a
   * sandbox without a signal, and would send it after its caller was told no.
   */
  watch(
    key: string,
    givenUp: AbortSignal,
  ): { sent: () => boolean; done: () => void } {
    const watched: Watched = { givenUp, sent: false };
    this.#watched.set(key, watched);
    return {
      sent: () => watched.sent,
      done: () => {
        this.#watched.delete(key);
      },
    };
  }

  /** The error behind the last answer this door made up, by its code. */
  refused(code: string): BeyondError | undefined {
    const error = this.#refused;
    return error !== undefined && code === MADE_HERE + error.code
      ? error
      : undefined;
  }

  /**
   * An answer for a request that must not be tried again. The engine reads a
   * thrown error as a cut connection and asks again for ever; a 403 ends it.
   * The code is marked: the engine reads a bare `not_found` as a missing file.
   */
  #refuse(error: BeyondError): Response {
    this.#refused = error;
    return new Response(
      JSON.stringify({
        error: { code: MADE_HERE + error.code, message: error.message },
      }),
      { status: 403, headers: { "content-type": "application/json" } },
    );
  }

  /**
   * The edge's page for an address it does not know, as the 503 it amounts to:
   * nothing ran, and the API knows whether the sandbox is gone.
   */
  #notReachable(): Response {
    return Response.json(
      {
        error: {
          code: "unavailable",
          message: `Sandbox ${this.id} cannot be reached.`,
        },
      },
      { status: 503 },
    );
  }

  /**
   * Why the sandbox cannot answer, when waiting will not help. `resuming` when
   * it will: it is still paused, and on its way back.
   */
  async #blocked(
    signal: AbortSignal | undefined,
  ): Promise<BeyondError | "resuming" | undefined> {
    let state: SandboxState;
    try {
      state = await this.#owner.read(signal);
    } catch (error) {
      return error instanceof BeyondError && error.code === "not_found"
        ? error
        : undefined;
    }
    if (state.status === "paused") {
      return state.pendingAction === "resume" ? "resuming" : new BeyondError(
        "paused",
        `Sandbox ${this.id} is paused.`,
      );
    }
    // Only a delete drains a sandbox: it is on its way out.
    if (
      state.status === "draining" || state.status === "deleting"
      || state.status === "deleted"
    ) {
      return hinted(
        new BeyondError("not_found", `Sandbox ${this.id} is deleted.`),
        "Create another sandbox: this one stays gone.",
      );
    }
    if (state.status === "failed") {
      return failWith(
        "start_failed",
        `Sandbox ${this.id} failed: ${state.errorMessage}`,
        { sandboxId: this.id },
      );
    }
    return undefined;
  }

  /**
   * One request. It is sent again only when the answer proves that nothing
   * ran: a token refused (401, or a traffic token that changed) or a 503.
   */
  async #send(
    input: string | URL | Request,
    init: RequestInit = {},
  ): Promise<Response> {
    const asked = new URL(input instanceof Request ? input.url : input);
    const signal = init.signal ?? undefined;
    const { body } = init;
    const key = new Headers(init.headers).get("idempotency-key");
    const replayable = body === undefined || body === null
      || typeof body === "string" || body instanceof Uint8Array;
    if (!replayable) {
      // It can be sent once, so what can be waited out is waited out first,
      // with a request that can be repeated. It also says if this is paused.
      const probe = await this.#send(new URL(PROBE, PLACEHOLDER), {
        method: "GET",
        ...(signal === undefined ? {} : { signal }),
      });
      if ([401, 403, 503].includes(probe.status)) {
        if (body instanceof ReadableStream) await body.cancel();
        return probe;
      }
      await probe.body?.cancel();
    }
    const started = Date.now();
    let reminted = false;
    let retoken = false;
    let askAt = started;
    for (let pause = 100;; pause = Math.min(pause * 2, LONGEST_PAUSE_MS)) {
      let reach: Reach;
      let response: Response;
      let access;
      try {
        access = await this.#access.get(signal);
        reach = await this.#owner.reach(signal);
      } catch (error) {
        // Nothing was sent. A failure that passes is the engine's to wait out.
        if (
          error instanceof BeyondError && !error.retryable
          && signal?.aborted !== true
        ) {
          // A token is refused with `conflict` to a sandbox on its way out.
          const why = error.code === "conflict"
            ? await this.#blocked(signal)
            : undefined;
          return this.#refuse(why instanceof BeyondError ? why : error);
        }
        throw error;
      }
      const headers = new Headers(init.headers);
      headers.set("authorization", `Bearer ${access.token.reveal()}`);
      if (reach.traffic !== null) {
        headers.set("beyond-traffic-access-token", reach.traffic.reveal());
      }
      const url = new URL(access.execUrl);
      url.pathname = asked.pathname;
      url.search = asked.search;
      const watched = key === null ? undefined : this.#watched.get(key);
      const sentBefore = watched?.sent === true;
      if (watched !== undefined) {
        if (watched.givenUp.aborted) {
          return this.#refuse(new BeyondError("conflict", "Given up."));
        }
        signal?.throwIfAborted();
        watched.sent = true;
      }
      response = await this.#http.direct(url, { ...init, headers });
      if (hasNoRoute(response)) {
        await response.body?.cancel();
        response = this.#notReachable();
      }
      const { status } = response;
      // Refused before it could run: it is as sent as it was before.
      if (watched !== undefined && [401, 403, 503].includes(status)) {
        watched.sent = sentBefore;
      }
      if (!replayable) return response;
      if (status === 401 && !reminted) {
        reminted = true;
        this.#access.refused(access);
      } else if (status === 403 && !retoken) {
        // The edge's: the sandbox may have been made private since it was read.
        retoken = true;
        await this.#owner.read(signal);
        const now = await this.#owner.reach(signal);
        if (now.traffic?.reveal() === reach.traffic?.reveal()) return response;
      } else if (status === 503 && Date.now() - started < RETRY_FOR_MS) {
        if (Date.now() >= askAt) {
          askAt = Date.now() + ASK_EVERY_MS;
          const why = await this.#blocked(signal);
          if (why instanceof BeyondError) return this.#refuse(why);
        }
        await sleep(pause, signal);
      } else if (status === 409 && await isConflict(response)) {
        // A paused sandbox answers so; so does a job that has ended.
        const why = await this.#blocked(signal);
        if (why instanceof BeyondError) return this.#refuse(why);
        if (why === undefined || Date.now() - started >= RETRY_FOR_MS) {
          return response;
        }
        // Nothing ran: the resume has not reached it yet.
        if (watched !== undefined) watched.sent = sentBefore;
        await sleep(pause, signal);
      } else return response;
      await response.body?.cancel();
    }
  }
}

function aborting(
  init: RequestInit | undefined,
  signal: AbortSignal | undefined,
): RequestInit | undefined {
  if (signal === undefined) return init;
  const own = init?.signal;
  return {
    ...init,
    signal: own ? AbortSignal.any([own, signal]) : signal,
  };
}

/** A sandbox says why in JSON. A 404 that is a web page never reached one. */
function hasNoRoute(response: Response): boolean {
  return response.status === 404
    && response.headers.get("content-type")?.startsWith("text/html") === true;
}

async function isConflict(response: Response): Promise<boolean> {
  try {
    const answer: unknown = await response.clone().json();
    return text(record(record(answer)["error"])["code"]) === "conflict";
  } catch {
    return false;
  }
}
