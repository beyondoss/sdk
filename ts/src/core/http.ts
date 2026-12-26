// The one door to the API: the key, the host, redirects, timeouts and retries.
import type { ClientOptions } from "../client.js";
import { BeyondError } from "../errors.js";
import { apiError } from "./api-error.js";
import { hinted } from "./fail.js";
import { missingHint } from "./hints.js";
import { parseExact } from "./json.js";
import { after, duration, sleep } from "./time.js";

export interface HttpRequest {
  readonly method: string;
  readonly path: string;
  readonly query?: URLSearchParams | undefined;
  readonly headers?: Readonly<Record<string, string>> | undefined;
  /** Already serialised, so that a retry sends the same bytes. */
  readonly body?: string | undefined;
  readonly signal?: AbortSignal | undefined;
  /** Keep every digit of a `generation` in the answer (see `parseExact`). */
  readonly exact?: boolean | undefined;
  /**
   * A repeat would be refused although the first try worked (a write guarded by
   * a generation), so a lost answer is reported, not retried.
   */
  readonly once?: boolean | undefined;
  /** One attempt, whatever the client's `maxRetries`. */
  readonly single?: boolean | undefined;
}

/** One attempt that failed, with what the retry rule needs to know. */
interface Failure {
  readonly error: BeyondError;
  readonly retryAfterMs: number | undefined;
}

type Attempt = { readonly body: unknown } | Failure;

const DEFAULT_BASE_URL = "https://api.beyond.dev";
/** How long the API holds a `wait=` request. */
const HOLD_MS = 25_000;
/** Backoff stops growing here, however many retries are allowed. */
const LONGEST_BACKOFF_MS = 30_000;
/** A longer `Retry-After` is the caller's to wait out. */
const LONGEST_RETRY_WAIT_MS = 60_000;

/** The API refused these before doing anything, so any request can be resent. */
const refusals: ReadonlySet<string> = new Set([
  "rate",
  "create_rate",
  "overloaded",
  "node_unavailable",
]);

/** A `PATCH` gets this one after a new size was saved. */
function refusedBefore(method: string, error: BeyondError): boolean {
  return error.status !== undefined && refusals.has(error.code)
    && !(method === "PATCH" && error.code === "node_unavailable");
}

const reached = new WeakSet<BeyondError>();

/** Whether a write that failed this way may have been carried out. */
export function mayHaveReached(error: unknown): boolean {
  return error instanceof BeyondError && reached.has(error);
}

/** Whether sending the request twice does no more than sending it once. */
function safeToRepeat(request: HttpRequest, keyed: boolean): boolean {
  if (request.method !== "POST") return request.method !== "PATCH";
  if (keyed) {
    return /^\/v1\/(sandboxes|snapshots|builds|sandboxes\/[^/]+\/(fork|restart))$/
      .test(request.path);
  }
  // Linking what is already linked changes nothing, a volume's name gives back
  // the volume that has it, and one support request a day is sent once.
  return request.path === "/v1/volumes"
    || request.path === "/v1/support-requests"
    || /\/(exec-token|preview-token|ssh-cert)$/.test(request.path)
    || /^\/v1\/connections\/[^/]+\/sandboxes\/[^/]+$/.test(request.path);
}

function isLoopback(hostname: string): boolean {
  return hostname === "localhost" || hostname === "[::1]"
    || /^127(\.\d{1,3}){3}$/.test(hostname);
}

/** Whether a secret may be sent to this address: HTTPS, or this machine. */
export function isTrustedScheme(url: URL): boolean {
  return url.protocol === "https:"
    || (url.protocol === "http:" && isLoopback(url.hostname));
}

function parseBase(baseUrl: string): URL {
  if (!URL.canParse(baseUrl)) {
    throw new BeyondError("bad_input", "baseUrl is not a URL.");
  }
  const url = new URL(baseUrl);
  if (!isTrustedScheme(url)) {
    throw new BeyondError(
      "bad_input",
      "baseUrl must use https. Plain http is only for localhost.",
    );
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new BeyondError(
      "bad_input",
      "baseUrl must be a scheme, a host and a path only.",
    );
  }
  return url;
}

/** A value that can go in a header. The message never repeats it. */
function headerValue(
  name: string,
  value: string,
  allowed = /^[\x21-\x7e]+$/,
): string {
  if (!allowed.test(value)) {
    throw new BeyondError(
      "bad_input",
      `${name} has spaces, line breaks or other characters it cannot have.`,
    );
  }
  return value;
}

/** The option that becomes this header, for what an error says. */
const optionOf: Readonly<Record<string, string>> = {
  "idempotency-key": "idempotencyKey",
  "x-tenant-id": "tenantId",
};

/** A call's own headers. Spaces may stand inside a value, not around it. */
function headersOf(own: HttpRequest["headers"]): Headers {
  for (const [name, value] of Object.entries(own ?? {})) {
    headerValue(
      optionOf[name.toLowerCase()] ?? name,
      value,
      /^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/,
    );
  }
  return new Headers(own);
}

function retries(count: number): number {
  if (
    count !== Number.POSITIVE_INFINITY
    && !(Number.isInteger(count) && count >= 0)
  ) {
    throw new BeyondError(
      "bad_input",
      `maxRetries must be a whole number from 0, or Infinity, not ${count}.`,
    );
  }
  return count;
}

function retryAfter(headers: Headers): number | undefined {
  const value = headers.get("retry-after");
  if (value === null) return undefined;
  const seconds = Number(value);
  const ms = Number.isFinite(seconds)
    ? seconds * 1000
    : Date.parse(value) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : undefined;
}

/**
 * What the other side can make the program hold in one value, once
 * decompressed: far above any answer the API gives, and what a whole read of a
 * file stops at unless told otherwise. The SDK's own number, not the API's.
 */
export const MOST_HELD_BYTES = 64 * 1024 * 1024;

/** The whole body as text, or `undefined` if it is over `MOST_HELD_BYTES`. */
async function wholeText(response: Response): Promise<string | undefined> {
  const body: ReadableStream<Uint8Array> | null = response.body;
  if (body === null) return "";
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for await (const chunk of body) {
    size += chunk.byteLength;
    // Leaving the loop cancels the body, and so closes the connection.
    if (size > MOST_HELD_BYTES) return undefined;
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

export class Http {
  readonly #apiKey: string;
  readonly #base: URL;
  readonly #tenantId: string | undefined;
  readonly #maxRetries: number;
  readonly #requestTimeoutMs: number;
  readonly #fetch: typeof fetch;
  readonly #onRequest: ClientOptions["onRequest"];
  readonly #onResponse: ClientOptions["onResponse"];
  /** How far the API's clock is ahead of this machine's, from its last answer. */
  #aheadMs: number | undefined;

  constructor(options: ClientOptions, apiKey: string) {
    this.#apiKey = headerValue("apiKey", apiKey);
    this.#base = parseBase(options.baseUrl ?? DEFAULT_BASE_URL);
    this.#tenantId = options.tenantId === undefined
      ? undefined
      : headerValue("tenantId", options.tenantId);
    this.#maxRetries = retries(options.maxRetries ?? 2);
    this.#requestTimeoutMs = duration(
      "requestTimeoutMs",
      options.requestTimeoutMs ?? 60_000,
    );
    const given = options.fetch ?? globalThis.fetch;
    // Called on nothing: Workers refuses `fetch` as another object's method.
    this.#fetch = (input, init) => given(input, init);
    this.#onRequest = options.onRequest;
    this.#onResponse = options.onResponse;
  }

  /** The API's address, without trailing slashes. */
  get address(): string {
    return this.#base.href.replace(/\/+$/, "");
  }

  /**
   * What the API's clock said at `ms` of this machine's, or up to a second and
   * the answer's travel time less. `undefined` until it has answered.
   */
  serverTime(ms: number): number | undefined {
    return this.#aheadMs === undefined ? undefined : ms + this.#aheadMs;
  }

  /** The workspace the caller chose, if any. */
  get tenantId(): string | undefined {
    return this.#tenantId;
  }

  /**
   * One request to a sandbox's own address. It carries no API key: only what
   * `init` says. A redirect is the answer, never followed.
   */
  async direct(url: URL, init: RequestInit): Promise<Response> {
    const method = init.method ?? "GET";
    this.#onRequest?.({ method, url: url.href });
    const response = await this.#fetch(url, { ...init, redirect: "manual" });
    this.#onResponse?.({
      method,
      url: url.href,
      status: response.status,
      requestId: response.headers.get("x-request-id") ?? undefined,
    });
    return response;
  }

  /** The parsed body of a 2xx answer, or a thrown BeyondError. */
  async send(request: HttpRequest): Promise<unknown> {
    const url = this.#url(request);
    const headers = headersOf(request.headers);
    headers.set("x-api-key", this.#apiKey);
    // A call may name its own workspace.
    if (this.#tenantId !== undefined && !headers.has("x-tenant-id")) {
      headers.set("x-tenant-id", this.#tenantId);
    }
    if (request.body !== undefined) {
      headers.set("content-type", "application/json");
    }
    const keyed = headers.has("idempotency-key");
    const safe = request.once !== true && safeToRepeat(request, keyed);
    /** An earlier attempt may have reached the API. */
    let unanswered = false;

    for (let attempt = 0;; attempt++) {
      const result = await this.#attempt(url, headers, request);
      if (!("error" in result)) return result.body;
      const { error, retryAfterMs } = result;
      const status = error.status;
      // An earlier attempt deleted it, and its answer was lost.
      if (request.method === "DELETE" && unanswered && status === 404) {
        return undefined;
      }
      const refused = refusedBefore(request.method, error);
      const lost = status === undefined || status === 429
        || (status >= 500 && status !== 501);
      // A keyed request whose first attempt is still being carried out.
      const pending = unanswered && keyed && error.code === "conflict";
      const retry = request.single !== true && attempt < this.#maxRetries
        && (refused || (safe && (lost || pending)))
        && (retryAfterMs ?? 0) <= LONGEST_RETRY_WAIT_MS;
      if (!retry) {
        // A 4xx says nothing was done, unless an earlier attempt got no answer.
        const answeredNo = status !== undefined && status >= 400
          && (status < 500 || status === 501 || refused);
        if (request.method !== "GET" && (unanswered || !answeredNo)) {
          reached.add(error);
        }
        throw error;
      }
      unanswered ||= !refused;
      await sleep(
        retryAfterMs
          ?? Math.min(250 * 2 ** attempt, LONGEST_BACKOFF_MS)
            * (1 + Math.random()),
        request.signal,
      );
    }
  }

  #url(request: HttpRequest): URL {
    const base = this.address;
    // Without the slash, a path could name another host: `@example.com`.
    const url = request.path.startsWith("/")
      ? new URL(base + request.path)
      : undefined;
    if (url?.origin !== this.#base.origin) {
      throw new BeyondError("bad_input", "That path leaves the API's host.");
    }
    if (request.query !== undefined) url.search = request.query.toString();
    return url;
  }

  async #attempt(
    url: URL,
    headers: Headers,
    request: HttpRequest,
  ): Promise<Attempt> {
    const { method, signal } = request;
    signal?.throwIfAborted();
    const limit = new AbortController();
    const timeout = limit.signal;
    this.#onRequest?.({ method, url: url.href });
    let response: Response;
    let body: string | undefined;
    const cancel = after(
      this.#requestTimeoutMs + (url.searchParams.has("wait") ? HOLD_MS : 0),
      () => limit.abort(),
      { keepAlive: false },
    );
    try {
      response = await this.#fetch(url, {
        method,
        headers,
        body: request.body ?? null,
        redirect: "manual",
        signal: signal === undefined
          ? timeout
          : AbortSignal.any([signal, timeout]),
      });
      body = await wholeText(response);
    } catch (cause) {
      signal?.throwIfAborted();
      const error = timeout.aborted
        ? new BeyondError(
          "timeout",
          `No answer to ${method} ${url.pathname}.`,
          {
            cause,
          },
        )
        : new BeyondError(
          "transport",
          `The connection failed during ${method} ${url.pathname}.`,
          { cause },
        );
      return { error, retryAfterMs: undefined };
    } finally {
      cancel();
    }
    const { status } = response;
    const requestId = response.headers.get("x-request-id") ?? undefined;
    const date = Date.parse(response.headers.get("date") ?? "");
    if (!Number.isNaN(date)) this.#aheadMs = date - Date.now();
    this.#onResponse?.({ method, url: url.href, status, requestId });
    if (
      response.type === "opaqueredirect" || (status >= 300 && status < 400)
    ) {
      // Following it could hand the API key to another host.
      const error = new BeyondError(
        "protocol",
        `${method} ${url.pathname} was answered with a redirect, which is refused.`,
        { status, requestId },
      );
      return { error, retryAfterMs: undefined };
    }
    if (body === undefined) {
      const error = new BeyondError(
        "protocol",
        `The answer to ${method} ${url.pathname} is over 64 MiB and was refused.`,
        { status, requestId },
      );
      return { error, retryAfterMs: undefined };
    }
    let parsed: unknown;
    try {
      const parse = request.exact === true ? parseExact : JSON.parse;
      parsed = body === "" ? undefined : parse(body);
    } catch (cause) {
      if (response.ok) {
        const error = new BeyondError(
          "protocol",
          `${method} ${url.pathname} was answered with something that is not JSON.`,
          { status, requestId, cause },
        );
        return { error, retryAfterMs: undefined };
      }
      parsed = undefined;
    }
    if (response.ok) return { body: parsed };
    const error = apiError(status, parsed, requestId);
    const hint = error.code === "not_found"
      ? missingHint(url.pathname)
      : undefined;
    return {
      error: hint === undefined ? error : hinted(error, hint),
      retryAfterMs: retryAfter(response.headers),
    };
  }
}
