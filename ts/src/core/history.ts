// A sandbox's metrics and status events.
import type { Paginated } from "../common.js";
import type {
  MetricName,
  Metrics,
  MetricsOptions,
  StatusEvent,
  StatusEventsOptions,
} from "../usage.js";
import type { Core } from "./core.js";
import { defined, oneOf } from "./json.js";
import { paginated } from "./pages.js";

// A record, so that a new name in the type fails to compile until it is here.
const names: Readonly<Record<MetricName, true>> = {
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

function isName(value: string): value is MetricName {
  return Object.hasOwn(names, value);
}

export async function sandboxMetrics(
  core: Core,
  sandboxId: string,
  options: MetricsOptions,
): Promise<Metrics> {
  const wire = await core.api.GET("/v1/metrics", {
    params: {
      query: defined({
        sandbox_id: sandboxId,
        start: options.start.toISOString(),
        end: options.end.toISOString(),
        granularity: options.granularitySeconds,
        names: options.names?.join(","),
      }),
    },
    signal: options.signal,
  });
  return {
    timestamps: wire.timestamps.map((at) => new Date(at)),
    metrics: wire.metrics.map((metric) => ({
      name: isName(metric.name) ? metric.name : "unknown",
      apiName: metric.name,
      unit: oneOf(
        [
          "count",
          "bytes",
          "microseconds",
          "hours",
          "gb_hours",
          "ratio",
          "seconds",
        ],
        metric.unit,
      ),
      // A gap in the series has no value.
      values: metric.values.map((value) => value ?? Number.NaN),
      ...(typeof metric.total === "number" ? { total: metric.total } : {}),
    })),
    clamped: wire.clamped,
  };
}

export function sandboxEvents(
  core: Core,
  sandboxId: string,
  options: StatusEventsOptions,
): Paginated<StatusEvent> {
  const { start, end } = options;
  return paginated<StatusEvent>(
    { after: options.after, limit: options.limit, signal: options.signal },
    async ({ after, limit, signal }) => {
      const wire = await core.api.GET("/v1/instance-events", {
        params: {
          query: defined({
            sandbox_id: sandboxId,
            start: start.toISOString(),
            end: end.toISOString(),
            after,
            limit,
          }),
        },
        signal,
      });
      return {
        items: wire.data.map((event) => ({
          id: event.id,
          at: new Date(event.timestamp),
          type: oneOf(
            [
              "create",
              "delete",
              "sleep",
              "stop",
              "restart",
              "start",
              "wake",
              "state_changed",
            ],
            event.type,
          ),
          ...(event.status === undefined ? {} : { status: event.status }),
        })),
        next: wire.has_more ? wire.next_page : undefined,
      };
    },
  );
}
