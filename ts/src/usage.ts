import type { CallOptions, PageOptions, Paginated } from "./common.js";

/**
 * The sandbox metrics the API documents.
 *
 * @example
 * const names: MetricName[] = ["cpu_used_vcpus", "oom_kills"];
 */
export type MetricName =
  | "running_seconds"
  | "cpu_utilization"
  | "cpu_utilization_max"
  | "cpu_utilization_p95"
  | "cpu_used_vcpus"
  | "cpu_used_vcpus_max"
  | "cpu_throttled_ratio"
  | "memory_used_bytes"
  | "memory_used_bytes_max"
  | "memory_used_bytes_p95"
  | "memory_pressure"
  | "memory_max_bytes"
  | "vcpus_max"
  | "oom_kills"
  | "disk_used_bytes"
  | "disk_available_bytes"
  | "disk_total_bytes";

/**
 * CPU, memory and running time.
 *
 * @example
 * const m = await sandbox.metrics({ start: yesterday, end: new Date(), names: ["running_seconds"] });
 */
export interface MetricsOptions extends CallOptions {
  start: Date;
  end: Date;
  granularitySeconds?: number | undefined;
  /** Default: all of them. */
  names?: readonly MetricName[] | undefined;
}

/**
 * One metric's values, one per timestamp.
 *
 * @example
 * console.log(metric.name, metric.unit, metric.values);
 */
export interface Metric {
  /** `unknown` metrics keep the API's name in `apiName`. */
  readonly name: MetricName | "unknown";
  readonly apiName: string;
  readonly unit:
    | "count"
    | "bytes"
    | "microseconds"
    | "hours"
    | "gb_hours"
    | "ratio"
    | "seconds"
    | "unknown";
  /** `null` where nothing was measured. */
  readonly values: readonly (number | null)[];
  readonly total?: number;
}

/**
 * The answer to `sandbox.metrics()`.
 *
 * @example
 * const { timestamps, metrics } = await sandbox.metrics(options);
 */
export interface Metrics {
  readonly timestamps: readonly Date[];
  readonly metrics: readonly Metric[];
  /** True when the start was older than what is kept, and the answer starts later. */
  readonly clamped: boolean;
}

/**
 * The time range of a history.
 *
 * @example
 * sandbox.events({ start: yesterday, end: new Date() });
 */
export interface StatusEventsOptions extends PageOptions {
  start: Date;
  /** Not included itself. */
  end: Date;
  /** Also list the last change before `start`, which says the state the sandbox was in then. */
  includePrevious?: boolean;
}

/**
 * One change in a sandbox's history.
 *
 * @example
 * for await (const e of sandbox.events({ start: yesterday, end: new Date() })) console.log(e.type, e.at);
 */
export interface StatusEvent {
  /** Unique only together with `instanceId`. */
  readonly id: string;
  /** The machine that reported it. */
  readonly instanceId: string;
  readonly at: Date;
  /** `pause()` is listed as `sleep` and `resume()` as `wake`, like a sleep and a wake that happen by themselves. */
  readonly type:
    | "create"
    | "delete"
    | "sleep"
    | "stop"
    | "restart"
    | "start"
    | "wake"
    | "state_changed"
    | "unknown";
  /** The runtime's own word for the state, as the API spells it. */
  readonly status?: string;
}

/**
 * A limit on your plan.
 *
 * @example
 * const name: LimitName = "max_live_sandboxes";
 */
export type LimitName =
  | "max_apps"
  | "max_team_members"
  | "max_team_member_invites"
  | "max_live_sandboxes"
  | "sandbox_creates_per_minute"
  | "max_sandbox_vcpus"
  | "max_sandbox_memory_mb"
  | "max_snapshots"
  | "max_volumes"
  | "max_volume_gib"
  | "max_snapshot_gib"
  | "snapshot_creates_per_minute"
  | "notification_integrations"
  | "notification_webhooks"
  | "log_integrations"
  | "chat_support";

/**
 * A limit `beyond.limits.increase` can buy one more of.
 *
 * @example
 * const name: BuyableLimit = "max_apps";
 */
export type BuyableLimit =
  | "max_apps"
  | "max_team_members"
  | "max_team_member_invites";

/**
 * A limit, what is used of it, and what one more costs.
 *
 * @example
 * const { value, used } = await beyond.limits.get("max_snapshots");
 */
export interface Limit {
  readonly name: LimitName | "unknown";
  readonly apiName: string;
  readonly value: number | boolean | string;
  readonly used?: number;
  readonly remaining?: number;
  /** What raising it by one costs, in US dollars, when it can be bought. */
  readonly increaseCost?: string;
}

/**
 * Your plan's limits. Only `increase` spends money, and nothing calls it for
 * you. It needs your own key, so running it again never charges twice.
 *
 * @example
 * await beyond.limits.increase("max_apps", { idempotencyKey: "raise-2026-12-a" });
 */
export interface Limits {
  list(options?: CallOptions): Promise<readonly Limit[]>;
  get(name: LimitName, options?: CallOptions): Promise<Limit>;
  /** Raise by one. It charges the card on file. Credits do not pay for it. */
  increase(
    name: BuyableLimit,
    options: CallOptions & { idempotencyKey: string },
  ): Promise<Limit>;
}

/**
 * A sandbox's history.
 *
 * @example
 * const history: StatusEvents = sandbox.events({ start, end });
 */
export type StatusEvents = Paginated<StatusEvent>;
