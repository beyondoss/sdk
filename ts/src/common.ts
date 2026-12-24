/**
 * A value that prints as `[redacted]`, so logging a client, a result or an
 * error never leaks it.
 *
 * @example
 * const { token } = await sandbox.execToken();
 * const header = `Bearer ${token.reveal()}`;
 */
export interface Redacted {
  /** The plain value. Don't log it. */
  reveal(): string;
}

/**
 * Options of every call. Aborting stops waiting; it does not undo work the
 * server already accepted, except in `create` and `fork`, which delete what
 * they made.
 *
 * @example
 * await sandbox.refresh({ signal: AbortSignal.timeout(5_000) });
 */
export interface CallOptions {
  signal?: AbortSignal | undefined;
}

/**
 * Options of a call that waits for work to finish. Running out of
 * `waitTimeoutMs` throws `wait_timeout`; the work carries on. It is not the
 * sandbox's lifetime (that is `ttlSeconds`) or a command's limit (`timeoutMs`).
 *
 * @example
 * await sandbox.resume({ waitTimeoutMs: 60_000 });
 */
export interface WaitingOptions extends CallOptions {
  waitTimeoutMs?: number | undefined;
}

/**
 * Where a page of a list starts and how long it may be.
 *
 * @example
 * await Sandbox.list().page({ limit: 20 });
 */
export interface PageOptions extends CallOptions {
  after?: string | undefined;
  limit?: number | undefined;
}

/**
 * One page of a list. Pass `next` as `after`, with the same filter.
 *
 * @example
 * const { items, next } = await Sandbox.list().page();
 */
export interface Page<T> {
  readonly items: readonly T[];
  readonly next: string | undefined;
}

/**
 * A list. Iterating it walks every page; `page()` reads one. Each page reads
 * current data, so a long walk can see something change.
 *
 * @example
 * for await (const sandbox of Sandbox.list()) console.log(sandbox.name);
 */
export interface Paginated<T, P extends Page<T> = Page<T>>
  extends AsyncIterable<T>
{
  page(options?: PageOptions): Promise<P>;
}

/**
 * Up to 10 pairs used to find and group things.
 *
 * @example
 * const labels: Labels = { run: "nightly" };
 */
export type Labels = Readonly<Record<string, string>>;
