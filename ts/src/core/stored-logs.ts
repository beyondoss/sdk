// The logs Beyond keeps, from the API.
import { BeyondError } from "../errors.js";
import type * as api from "../generated/names.js";
import type {
  LogCalculation,
  LogCountOptions,
  LogCounts,
  LogSubject,
  StoredLogFilter,
  StoredLogPage,
  StoredLogRow,
  StoredLogs,
} from "../logs.js";
import type { Core } from "./core.js";
import { defined, oneOf, type Words } from "./json.js";
import { checkDate, checkRange, countKeys } from "./logs.js";
import { callKeys, checkFilter, checkOptions, type Keys } from "./options.js";
import { paginated } from "./pages.js";
import * as answers from "./wire.js";

type WireRow = api.SearchStoredLogsResponse["data"][number];

/** The empty word, for a line that has none, is read apart. */
const levels: Words<Exclude<WireRow["level"], "">> = {
  trace: true,
  debug: true,
  info: true,
  warn: true,
  error: true,
  fatal: true,
};

const streams: Words<Exclude<NonNullable<WireRow["stream"]>, "">> = {
  stdout: true,
  stderr: true,
};

const subjectKeys: Keys<LogSubject> = {
  sandboxId: true,
  appId: true,
  serviceId: true,
};

const filterKeys: Keys<StoredLogFilter> = {
  ...callKeys,
  start: true,
  end: true,
  query: true,
  sources: true,
  executionId: true,
  order: true,
};

function subjectOf(what: string, subject: LogSubject) {
  checkOptions(what, subject, subjectKeys);
  const named = defined({
    sandbox_id: subject.sandboxId,
    app_id: subject.appId,
    service_id: subject.serviceId,
  });
  const given = Object.values(named);
  if (given.length !== 1 || typeof given[0] !== "string" || given[0] === "") {
    throw new BeyondError(
      "bad_input",
      "Name exactly one of sandboxId, appId and serviceId.",
    );
  }
  return named;
}

export function storedLogs(core: Core): StoredLogs {
  return Object.freeze({
    search(subject: LogSubject, filter: StoredLogFilter = {}) {
      const named = subjectOf("logs.search()", subject);
      checkOptions("logs.search()", filter, filterKeys);
      const { start, end, order } = filter;
      if (start !== undefined) checkDate("start", start);
      if (end !== undefined) checkDate("end", end);
      checkFilter("sources", filter.sources);
      if (order !== undefined && order !== "newest" && order !== "oldest") {
        throw new BeyondError("bad_input", "order is newest or oldest.");
      }
      return paginated<StoredLogRow, StoredLogPage>(
        { signal: filter.signal },
        async ({ after, limit, signal }) => {
          const answer = await core.api.GET("/v1/logs", {
            params: {
              query: defined({
                ...named,
                start: start?.toISOString(),
                end: end?.toISOString(),
                query: filter.query,
                sources: filter.sources && [...filter.sources],
                execution_id: filter.executionId,
                sort_by: order === "oldest"
                  ? "+timestamp" as const
                  : "-timestamp" as const,
                after,
                limit,
              }),
            },
            signal,
          });
          const wire = answers.storedLogPage(answer);
          const items = wire.data.map(row);
          // Every page comes oldest first, and the pages newest first.
          if (order !== "oldest") items.reverse();
          return {
            items,
            next: wire.has_more ? wire.next_page : undefined,
            retention: new Date(wire.retention),
            clamped: wire.clamped,
          };
        },
      );
    },

    async count(
      subject: LogSubject,
      options: LogCountOptions & { cursor?: never },
    ): Promise<LogCounts> {
      const named = subjectOf("logs.count()", subject);
      checkOptions("logs.count()", options, countKeys);
      checkRange(options);
      if (options.calculations?.length === 0) {
        throw new BeyondError(
          "bad_input",
          "calculations is empty. Ask for at least one.",
        );
      }
      // Untyped code can still pass it.
      if (Reflect.get(options, "cursor") !== undefined) {
        throw new BeyondError(
          "bad_input",
          "A count of stored logs is never cut, so it takes no cursor.",
        );
      }
      const answer = await core.api.POST("/v1/logs/aggregations", {
        body: defined({
          ...named,
          start: options.start.toISOString(),
          end: options.end.toISOString(),
          granularity: options.granularitySeconds,
          query: options.query,
          calculations: options.calculations.map((c) => ({ ...c })),
          breakdowns: options.breakdowns && [...options.breakdowns],
        }),
        signal: options.signal,
      });
      const wire = answers.logAggregation(answer);
      return {
        timestamps: wire.timestamps.map((at) => new Date(at)),
        series: wire.series.map(({ calculation, group, total, values }) => ({
          calculation: asked(options.calculations, calculation),
          group,
          values,
          ...(total === undefined ? {} : { total }),
        })),
        complete: true,
      };
    },
  });
}

/** The calculation of a series is one the caller asked for. */
function asked(
  calculations: readonly LogCalculation[],
  got: { op: string; field?: string | undefined },
): LogCalculation {
  const found = calculations.find((c) =>
    c.op === got.op && c.field === got.field
  );
  if (found !== undefined) return found;
  if (got.op === "count") return { op: "count" };
  throw new BeyondError(
    "protocol",
    `The API's answer has a series for ${got.op}, which was not asked for.`,
  );
}

function row(wire: answers.WireStoredLogRow): StoredLogRow {
  const level: StoredLogRow["level"] = wire.level === ""
    ? ""
    : oneOf(levels, wire.level);
  const stream: StoredLogRow["stream"] =
    wire.stream === undefined || wire.stream === ""
      ? ""
      : oneOf(streams, wire.stream);
  return defined({
    timestamp: new Date(wire.timestamp),
    message: wire.message,
    level,
    stream,
    target: wire.target,
    serviceId: wire.service_id,
    executionId: wire.execution_id,
    fields: wire.fields,
  });
}
