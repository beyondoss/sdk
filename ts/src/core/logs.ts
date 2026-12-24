// The live logs of one sandbox: the engine's readers, over every scope unless
// the caller says otherwise. Cursors pass through untouched.
import {
  type LogField as EngineField,
  type LogFields,
  type LogsOptions,
  Sandbox as EngineSandbox,
} from "@beyond.dev/execd";
import type { CallOptions } from "../common.js";
import { BeyondError } from "../errors.js";
import type { LogCountOptions, LogCounts, LogField, Logs } from "../logs.js";
import { engine, translated } from "./engine-errors.js";
import type { Guest } from "./guest.js";
import { defined } from "./json.js";
import { callKeys, checkOptions, type Keys } from "./options.js";

const logKeys: Keys<LogsOptions> = {
  query: true,
  job: true,
  run: true,
  stream: true,
  since: true,
  until: true,
  tail: true,
  limit: true,
  context: true,
  follow: true,
  allScopes: true,
  cursor: true,
  before: true,
  busyTimeoutMs: true,
  signal: true,
  onReconnecting: true,
};

export const countKeys: Keys<LogCountOptions> = {
  ...callKeys,
  start: true,
  end: true,
  granularitySeconds: true,
  query: true,
  calculations: true,
  breakdowns: true,
  cursor: true,
};

const NO_LINES_HINT =
  "Logs hold the output of jobs, not of exec or shell commands. Run the program with sandbox.jobs.start() to see its output here.";

/** `bad_input` unless both ends of a count are dates. */
export function checkRange({ start, end }: LogCountOptions): void {
  for (const [name, value] of [["start", start], ["end", end]] as const) {
    checkDate(name, value);
  }
}

export function checkDate(name: string, value: unknown): void {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new BeyondError("bad_input", `${name} must be a valid Date.`);
  }
}

export function liveLogs(guest: Guest, options: LogsOptions = {}): Logs {
  checkOptions("logs()", options, logKeys);
  const source = new EngineSandbox(guest.transport).logs({
    ...options,
    allScopes: options.allScopes ?? true,
  });
  let hint: string | undefined;
  async function* entries() {
    let lines = false;
    for await (const entry of translated(source, guest, options.signal)) {
      lines ||= entry.type === "line";
      yield entry;
    }
    hint = lines ? undefined : NO_LINES_HINT;
  }
  return {
    get hint() {
      return hint;
    },
    get cursor() {
      return source.cursor;
    },
    get before() {
      return source.before;
    },
    get truncated() {
      return source.truncated;
    },
    get skippedLongLines() {
      return source.skippedLongLines;
    },
    [Symbol.asyncIterator]: entries,
  };
}

export async function countLogs(
  guest: Guest,
  options: LogCountOptions,
): Promise<LogCounts> {
  checkOptions("countLogs()", options, countKeys);
  checkRange(options);
  const { calculations, breakdowns, signal, ...rest } = options;
  const answer = await engine(
    guest,
    signal,
    () =>
      new EngineSandbox(guest.transport).logCounts(defined({
        ...rest,
        calculations: calculations.map((calculation) => ({ ...calculation })),
        breakdowns: breakdowns && [...breakdowns],
        signal,
        allScopes: true,
      })),
  );
  return defined({
    timestamps: answer.timestamps.map((at) => new Date(at)),
    series: answer.series.map(({ calculation, group, total, values }) => ({
      calculation: calculation.op === "count"
        ? { op: calculation.op }
        : { op: calculation.op, field: calculation.field ?? "" },
      group,
      values,
      ...(total === null ? {} : { total }),
    })),
    complete: !answer.more,
    cursor: answer.cursor ?? undefined,
    reachesFrom: answer.reachesFrom === null
      ? undefined
      : new Date(answer.reachesFrom),
  });
}

interface Seen {
  type: LogField["type"];
  readonly values: Map<string, number>;
}

function add(seen: Map<string, Seen>, fields: readonly EngineField[]): void {
  for (const { name, type, values } of fields) {
    const field = seen.get(name) ?? { type, values: new Map<string, number>() };
    if (field.type !== type) field.type = "mixed";
    for (const { value, count } of values) {
      field.values.set(value, (field.values.get(value) ?? 0) + count);
    }
    seen.set(name, field);
  }
}

/** Reads every page of the fields, so none is left out by a cut search. */
export async function logFields(
  guest: Guest,
  options: CallOptions = {},
): Promise<readonly LogField[]> {
  checkOptions("logFields()", options, callKeys);
  const sandbox = new EngineSandbox(guest.transport);
  const seen = new Map<string, Seen>();
  let cursor: string | undefined;
  for (;;) {
    const page: LogFields = await engine(
      guest,
      options.signal,
      () =>
        sandbox.logFields(defined({
          allScopes: true,
          signal: options.signal,
          cursor,
        })),
    );
    add(seen, page.fields);
    if (!page.more) break;
    if (page.cursor === null || page.cursor === cursor) {
      throw new BeyondError(
        "protocol",
        "The fields answer says there is more and gives nowhere to go on from.",
      );
    }
    cursor = page.cursor;
  }
  return Array.from(seen, ([name, { type, values }]) => ({
    name,
    type,
    commonValues: [...values].toSorted((a, b) => b[1] - a[1]).map(([v]) => v),
  }));
}
