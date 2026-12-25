import type { CallOptions, Page, Paginated } from "./common.js";

import type { LogEntry } from "@beyond.dev/execd";

export type {
  LogEntry,
  LogExited,
  LogGap,
  LogLine,
  LogsOptions,
  LogStarted,
  LogUnknown,
} from "@beyond.dev/execd";

/**
 * One read of the live logs, iterated once. Leaving the loop closes it. An
 * entry of a type this version does not know, from a newer sandbox, comes in
 * its place as `{ type: "unknown", kind, raw }`.
 *
 * @example
 * const logs = sandbox.logs({ since: "10m" });
 * for await (const entry of logs) if (entry.type === "line") console.log(entry.line);
 * await save(logs.cursor);
 */
export interface Logs extends AsyncIterable<LogEntry> {
  /** Pass back as `cursor`, with the same filters, to go on. */
  readonly cursor: string | undefined;
  /** Where the page before this one begins: pass back as `before`. */
  readonly before: string | undefined;
  /** A `tail` that holds fewer lines than asked, because of the size cap. */
  readonly truncated: boolean;
  /** Lines too long to search that a `query` left out, unsearched. */
  readonly skippedLongLines: number;
  /** Set once a read has ended without a single line: where else to look. */
  readonly hint: string | undefined;
}

/**
 * A calculation over matching lines. Every `op` but `count` needs a `field`.
 *
 * @example
 * const p95: LogCalculation = { op: "p95", field: "duration_ms" };
 */
export type LogCalculation =
  | { op: "count"; field?: never }
  | {
    op:
      | "count_distinct"
      | "sum"
      | "avg"
      | "min"
      | "max"
      | "p50"
      | "p75"
      | "p90"
      | "p95"
      | "p99"
      | "p999";
    field: string;
  };

/**
 * Counts over time.
 *
 * @example
 * await sandbox.countLogs({
 *   start: new Date(Date.now() - 3_600_000), end: new Date(), granularitySeconds: 60,
 *   query: "level:error", calculations: [{ op: "count" }],
 * });
 */
export interface LogCountOptions extends CallOptions {
  start: Date;
  end: Date;
  granularitySeconds?: number | undefined;
  query?: string | undefined;
  calculations: readonly LogCalculation[];
  breakdowns?: readonly string[] | undefined;
  /** Go on with a cut count, from `LogCounts.cursor`. */
  cursor?: string | undefined;
}

/**
 * One line of a chart: a calculation for one group.
 *
 * @example
 * for (const series of counts.series) console.log(series.group, series.values);
 */
export interface LogSeries {
  readonly calculation: LogCalculation;
  readonly group: Readonly<Record<string, string>>;
  readonly total?: number;
  readonly values: readonly number[];
}

/**
 * The answer to a count.
 *
 * @example
 * const counts = await sandbox.countLogs(options);
 */
export interface LogCounts {
  readonly timestamps: readonly Date[];
  readonly series: readonly LogSeries[];
  /**
   * False when the search was cut: counts and sums of the pages add up,
   * averages, distinct counts and percentiles do not.
   */
  readonly complete: boolean;
  readonly cursor?: string;
  /** Set when older output was already dropped: the answer starts here. */
  readonly reachesFrom?: Date;
}

/**
 * A field the program's JSON log lines carry. Not all are reported when there are very many.
 *
 * @example
 * const fields = await sandbox.logFields();
 */
export interface LogField {
  readonly name: string;
  readonly type: "string" | "number" | "boolean" | "mixed" | "unknown";
  readonly commonValues: readonly string[];
}

/**
 * A search of the logs Beyond keeps. Job output is only stored on
 * plans with log export, and without it the answer is just empty (the API does
 * not say why). Live output is `sandbox.logs()`.
 *
 * @example
 * for await (const row of sandbox.storedLogs({ query: "level:error" })) console.log(row.message);
 */
export interface StoredLogFilter extends CallOptions {
  start?: Date | undefined;
  /** Not included. */
  end?: Date | undefined;
  query?: string | undefined;
  /** Any of `app`, `lifecycle` and `platform`. Default: all of them. */
  sources?: readonly string[] | undefined;
  executionId?: string | undefined;
  /** Default `newest`. */
  order?: "newest" | "oldest" | undefined;
}

/**
 * One stored line.
 *
 * @example
 * if (row.level === "error") console.log(row.timestamp, row.message);
 */
export interface StoredLogRow {
  readonly timestamp: Date;
  readonly message: string;
  readonly level:
    | ""
    | "trace"
    | "debug"
    | "info"
    | "warn"
    | "error"
    | "fatal"
    | "unknown";
  readonly stream: "" | "stdout" | "stderr" | "unknown";
  readonly target: string;
  readonly serviceId: string;
  readonly executionId?: string;
  readonly fields?: string;
}

/**
 * One page of stored lines.
 *
 * @example
 * const { items, retention, clamped } = await sandbox.storedLogs().page();
 */
export interface StoredLogPage extends Page<StoredLogRow> {
  /** Nothing older than this is kept. */
  readonly retention: Date;
  /** The `start` you gave was older than `retention`, and was moved to it. */
  readonly clamped: boolean;
}

/**
 * Whose stored logs, for `beyond.logs`: exactly one.
 *
 * @example
 * const subject: LogSubject = { sandboxId: sandbox.id };
 */
export type LogSubject =
  | { sandboxId: string; appId?: never; serviceId?: never }
  | { appId: string; sandboxId?: never; serviceId?: never }
  | { serviceId: string; sandboxId?: never; appId?: never };

/**
 * Stored logs of a sandbox, an app or a service.
 *
 * @example
 * for await (const row of beyond.logs.search({ appId })) console.log(row.message);
 */
export interface StoredLogs {
  search(
    subject: LogSubject,
    filter?: StoredLogFilter,
  ): Paginated<StoredLogRow, StoredLogPage>;
  /**
   * Counts over the stored logs.
   *
   * @example
   * await beyond.logs.count({ sandboxId }, {
   *   start,
   *   end,
   *   calculations: [{ op: "count" }],
   * });
   */
  count(
    subject: LogSubject,
    options: LogCountOptions & { cursor?: never },
  ): Promise<LogCounts>;
}
