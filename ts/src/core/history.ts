// A sandbox's metrics and status events.
import type { Paginated } from "../common.js";
import type * as api from "../generated/names.js";
import type {
  MetricName,
  Metrics,
  MetricsOptions,
  StatusEvent,
  StatusEventsOptions,
} from "../usage.js";
import type { Core } from "./core.js";
import { defined, oneOf, type Words } from "./json.js";
import { checkDate } from "./logs.js";
import {
  callKeys,
  checkFilter,
  checkOptions,
  type Keys,
  pageKeys,
} from "./options.js";
import { paginated } from "./pages.js";
import * as answers from "./wire.js";

const metricsKeys: Keys<MetricsOptions> = {
  ...callKeys,
  start: true,
  end: true,
  granularitySeconds: true,
  names: true,
};

const eventsKeys: Keys<StatusEventsOptions> = {
  ...pageKeys,
  start: true,
  end: true,
  includePrevious: true,
};

// A record, so that a new name in the type fails to compile until it is here.
const names: Words<MetricName> = {
  running_seconds: true,
  cpu_utilization: true,
  cpu_utilization_max: true,
  cpu_utilization_p95: true,
  cpu_used_vcpus: true,
  cpu_used_vcpus_max: true,
  cpu_throttled_ratio: true,
  memory_used_bytes: true,
  memory_used_bytes_max: true,
  memory_used_bytes_p95: true,
  memory_pressure: true,
  memory_max_bytes: true,
  vcpus_max: true,
  oom_kills: true,
  disk_used_bytes: true,
  disk_available_bytes: true,
  disk_total_bytes: true,
};

const units: Words<api.GetMetricsResponse["metrics"][number]["unit"]> = {
  count: true,
  bytes: true,
  microseconds: true,
  hours: true,
  gb_hours: true,
  ratio: true,
  seconds: true,
};

const eventTypes: Words<
  api.ListInstanceEventsResponse["data"][number]["type"]
> = {
  create: true,
  delete: true,
  sleep: true,
  stop: true,
  restart: true,
  start: true,
  wake: true,
  state_changed: true,
};

export async function sandboxMetrics(
  core: Core,
  sandboxId: string,
  options: MetricsOptions,
): Promise<Metrics> {
  checkOptions("metrics()", options, metricsKeys);
  checkDate("start", options.start);
  checkDate("end", options.end);
  checkFilter("names", options.names);
  const answer = await core.api.GET("/v1/metrics", {
    params: {
      query: defined({
        sandbox_id: sandboxId,
        start: options.start.toISOString(),
        end: options.end.toISOString(),
        granularity: options.granularitySeconds,
        // Left out, the API answers with billing totals and none of these.
        names: (options.names ?? Object.keys(names)).join(","),
      }),
    },
    signal: options.signal,
  });
  const wire = answers.metrics(answer);
  return {
    timestamps: wire.timestamps.map((at) => new Date(at)),
    metrics: wire.metrics.map((metric) => ({
      name: oneOf(names, metric.name),
      apiName: metric.name,
      unit: oneOf(units, metric.unit),
      values: metric.values,
      ...(metric.total === undefined ? {} : { total: metric.total }),
    })),
    clamped: wire.clamped,
  };
}

export function sandboxEvents(
  core: Core,
  sandboxId: string,
  options: StatusEventsOptions,
): Paginated<StatusEvent> {
  checkOptions("events()", options, eventsKeys);
  const { start, end, includePrevious } = options;
  checkDate("start", start);
  checkDate("end", end);
  return paginated<StatusEvent>(
    { after: options.after, limit: options.limit, signal: options.signal },
    async ({ after, limit, signal }) => {
      const answer = await core.api.GET("/v1/instance-events", {
        params: {
          query: defined({
            sandbox_id: sandboxId,
            start: start.toISOString(),
            end: end.toISOString(),
            include_previous: includePrevious,
            after,
            limit,
          }),
        },
        signal,
      });
      const wire = answers.page(answers.statusEvent)(answer);
      return {
        items: wire.data.map((event) => ({
          id: event.id,
          instanceId: event.instance_id,
          at: new Date(event.timestamp),
          type: oneOf(eventTypes, event.type),
          ...(event.status === undefined ? {} : { status: event.status }),
        })),
        next: wire.has_more ? wire.next_page : undefined,
      };
    },
  );
}
