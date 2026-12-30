// The platform's answers, as far as the SDK reads them. The types come from the
// generated ones, so a changed spec fails to compile here.
import type * as api from "../generated/names.js";
import {
  bool,
  type Check,
  list,
  map,
  nullable,
  num,
  object,
  optional,
  scalar,
  str,
  time,
} from "./answer.js";
import { generation } from "./env-meta.js";

/** The generated type, with enums widened: a newer word is not an error. */
type Loose<T> = T extends string ? string
  : T extends number ? number
  : T extends boolean ? boolean
  : T extends readonly (infer Item)[] ? Loose<Item>[]
  : T extends object ? { [K in keyof T]: Loose<T[K]> }
  : T;

type Detail = Loose<api.GetSandboxResponse>;
export type WireSandbox = Detail;
type Outbound = NonNullable<Detail["outbound"]>;

export const sandbox: Check<WireSandbox> = object<Detail>({
  id: str,
  name: str,
  app_id: str,
  tenant_id: str,
  status: str,
  version: num,
  abuse_case: optional(object({ id: str, feed: str, resumable: bool })),
  created_at: time,
  expires_at: optional(time),
  labels: map(str),
  vcpus: optional(num),
  memory_mb: optional(num),
  http_ports: optional(list(num)),
  idle_ttl_seconds: nullable(num),
  private_networking: optional(bool),
  public_traffic: optional(bool),
  resources_pending: bool,
  region: str,
  volumes: optional(list(
    object<NonNullable<Detail["volumes"]>[number]>({
      volume_id: str,
      name: optional(str),
      path: str,
    }),
  )),
  error_message: optional(str),
  pending_action: optional(str),
  action_timed_out: optional(bool),
  exec_url: optional(str),
  preview_url: optional(str),
  port_urls: optional(map(str)),
  traffic_access_token: optional(str),
  last_failure: optional(
    object<NonNullable<Detail["last_failure"]>>({
      at: time,
      message: str,
      operation: str,
    }),
  ),
  pause_reason: optional(
    object<NonNullable<Detail["pause_reason"]>>({ code: str, message: str }),
  ),
  repo: optional(
    object<NonNullable<Detail["repo"]>>({
      url: str,
      connection_id: str,
      ref: optional(str),
      path: optional(str),
    }),
  ),
  source: optional(
    object<NonNullable<Detail["source"]>>({
      snapshot_id: str,
      restored: optional(str),
    }),
  ),
  readiness: optional(
    object<NonNullable<Detail["readiness"]>>({
      status: str,
      connection_id: optional(str),
    }),
  ),
  outbound: optional(
    object<Outbound>({
      mode: str,
      allow: list(str),
      pending: bool,
      wake_pending: optional(bool),
      brokered: optional(list(
        object<NonNullable<Outbound["brokered"]>[number]>({
          name: str,
          source: str,
          hosts: list(str),
          connection_id: optional(str),
          status: optional(str),
          reason: optional(str),
        }),
      )),
    }),
  ),
});

type Connection = Loose<
  Pick<
    api.GetConnectionResponse,
    | "id"
    | "connector"
    | "name"
    | "display_name"
    | "status"
    | "scopes"
    | "sandbox_ids"
    | "created_at"
  >
>;
export type WireConnection = Connection;

export const connection: Check<Connection> = object<Connection>({
  id: str,
  connector: str,
  name: optional(str),
  display_name: str,
  status: str,
  scopes: optional(list(str)),
  sandbox_ids: list(str),
  created_at: time,
});

type Snapshot = Loose<
  Omit<api.GetSnapshotResponse, "memory" | "released_sandboxes">
>;
export type WireSnapshot = Snapshot;

export const snapshot: Check<WireSnapshot> = object<Snapshot>({
  id: str,
  app_id: str,
  sandbox_id: optional(str),
  sandbox_name: optional(str),
  created_at: time,
  status: str,
  error_message: optional(str),
  size_bytes: optional(num),
  stored_at: optional(time),
  mode: optional(str),
  restore: optional(str),
  vcpus: num,
  memory_mb: num,
  template: optional(str),
  template_id: optional(str),
  build_id: optional(str),
  build_number: optional(num),
  tags: optional(list(
    object<NonNullable<Snapshot["tags"]>[number]>({
      name: str,
      assigned_at: time,
    }),
  )),
});

type Volume = Loose<api.GetVolumeResponse>;
export type WireVolume = Volume;

export const volume: Check<Volume> = object<Volume>({
  id: str,
  app_id: str,
  name: optional(str),
  shared: bool,
  size_bytes: num,
  in_use: bool,
  source_volume_id: optional(str),
  source_name: optional(str),
  created_at: time,
});

type Template = Loose<api.GetTemplateResponse>;
export type WireTemplate = Template;

export const template: Check<Template> = object<Template>({
  id: str,
  app_id: str,
  name: str,
  build_count: num,
  auto_rebuild: optional(
    object<NonNullable<Template["auto_rebuild"]>>({
      url: str,
      branch: str,
      commit: optional(str),
      checked_at: optional(time),
      error_code: optional(str),
      error_message: optional(str),
    }),
  ),
  default_build: optional(
    object<NonNullable<Template["default_build"]>>({
      id: str,
      number: num,
      snapshot_id: str,
    }),
  ),
  latest_build: optional(
    object<NonNullable<Template["latest_build"]>>({
      id: str,
      number: num,
      status: str,
    }),
  ),
});

type Build = Loose<api.GetBuildResponse>;
export type WireBuild = Build;

export const build: Check<Build> = object<Build>({
  id: str,
  app_id: str,
  template_id: str,
  template: str,
  number: num,
  status: str,
  source: str,
  automatic: bool,
  created_at: time,
  completed_at: optional(time),
  mode: optional(str),
  note: optional(str),
  setup: optional(str),
  output: optional(str),
  output_truncated: optional(bool),
  exit_code: optional(num),
  error_code: optional(str),
  error_message: optional(str),
  sandbox_id: optional(str),
  snapshot_id: optional(str),
  tags: list(
    object<Build["tags"][number]>({ name: str, assigned_at: time }),
  ),
  repo: optional(
    object<NonNullable<Build["repo"]>>({
      url: str,
      connection_id: optional(str),
      ref: optional(str),
      sha: optional(str),
      commit_title: optional(str),
    }),
  ),
});

type Fork = Loose<Omit<api.ForkSandboxResponse, "sandboxes">> & {
  sandboxes: WireSandbox[];
};

export const fork: Check<Fork> = object<Fork>({
  snapshot_id: str,
  sandboxes: list(sandbox),
});

type Envelope = Loose<Omit<api.ListSandboxesResponse, "data">>;

/** One page of a list of `item`s. */
export function page<T>(item: Check<T>): Check<Envelope & { data: T[] }> {
  return object<Envelope & { data: T[] }>({
    data: list(item),
    has_more: bool,
    next_page: optional(str),
  });
}

type StatusEvent = Loose<
  Omit<
    api.ListInstanceEventsResponse["data"][number],
    "source"
  >
>;

export const statusEvent: Check<StatusEvent> = object<StatusEvent>({
  id: str,
  instance_id: str,
  timestamp: time,
  type: str,
  status: optional(str),
});

type EnvEvent =
  & { generation?: bigint }
  & Loose<
    Pick<
      api.ListEnvEventsResponse["data"][number],
      | "id"
      | "at"
      | "action"
      | "key"
      | "actor_id"
      | "host"
      | "reason"
      | "count"
      | "secret"
      | "allowed_hosts"
      | "first_at"
      | "last_at"
    >
  >;

export const envEvent: Check<EnvEvent> = object<EnvEvent>({
  generation: optional(generation),
  secret: optional(bool),
  allowed_hosts: optional(list(str)),
  first_at: optional(time),
  last_at: optional(time),
  id: str,
  at: time,
  action: str,
  key: str,
  actor_id: optional(str),
  host: optional(str),
  reason: optional(str),
  count: optional(num),
});

type Series = Loose<
  Omit<
    api.GetMetricsResponse["metrics"][number],
    "aggregation" | "per_service"
  >
>;
type Metrics =
  & Loose<
    Pick<api.GetMetricsResponse, "clamped" | "timestamps">
  >
  & { metrics: Series[] };

export const metrics: Check<Metrics> = object<Metrics>({
  clamped: bool,
  timestamps: list(time),
  metrics: list(object<Series>({
    name: str,
    unit: str,
    values: list(nullable(num)),
    total: optional(num),
  })),
});

type Flag = NonNullable<
  Loose<
    api.ListLimitsResponse["flags"][keyof api.ListLimitsResponse["flags"]]
  >
>;

/** By name, so that a limit newer than this SDK is listed too. */
export const limitList: Check<
  { flags: Record<string, Flag>; used: Record<string, number> }
> = object<{ flags: Record<string, Flag>; used: Record<string, number> }>({
  flags: map(scalar),
  used: map(num),
});

type Limit = Loose<Omit<api.GetLimitResponse, "default" | "ok">>;

export const limit: Check<Limit> = object<Limit>({
  name: str,
  value: scalar,
  used: optional(num),
  remaining: optional(num),
});

export const supportRequest: Check<Loose<api.CreateSupportRequestResponse>> =
  object<Loose<api.CreateSupportRequestResponse>>({
    email: str,
    message: str,
  });

type Activity = Loose<
  Pick<
    api.GetSandboxActivityResponse,
    | "state"
    | "last_active_at"
    | "eligible_at"
    | "observed_at"
    | "freshness_seconds"
    | "stale_after_seconds"
  >
>;

export const activity: Check<Activity> = object<Activity>({
  state: str,
  last_active_at: nullable(time),
  eligible_at: nullable(time),
  observed_at: nullable(time),
  freshness_seconds: nullable(num),
  stale_after_seconds: num,
});

type ExecToken = Loose<api.CreateExecTokenResponse>;

export const execToken: Check<ExecToken> = object<ExecToken>({
  exec_url: str,
  expires_at: time,
  token: str,
});

type PreviewToken = Loose<api.CreatePreviewTokenResponse>;

export const previewToken: Check<PreviewToken> = object<PreviewToken>({
  url: str,
  expires_at: optional(time),
});

type SshCert = Loose<api.CreateSshCertResponse>;

export const sshCert: Check<SshCert> = object<SshCert>({
  certificate: str,
  principal: str,
  valid_until: time,
});

export type WireStoredLogRow = Loose<
  Omit<api.SearchStoredLogsResponse["data"][number], "id">
>;

export const storedLogRow: Check<WireStoredLogRow> = object<WireStoredLogRow>({
  timestamp: time,
  message: str,
  level: str,
  stream: optional(str),
  target: str,
  service_id: str,
  execution_id: optional(str),
  fields: optional(str),
});

export const storedLogPage: Check<
  Envelope & {
    data: WireStoredLogRow[];
    retention: string;
    clamped: boolean;
  }
> = object<
  Envelope & {
    data: WireStoredLogRow[];
    retention: string;
    clamped: boolean;
  }
>({
  data: list(storedLogRow),
  has_more: bool,
  next_page: optional(str),
  retention: time,
  clamped: bool,
});

type Aggregation = Loose<
  Pick<api.AggregateStoredLogsResponse, "timestamps" | "series">
>;
type LogSeries = Aggregation["series"][number];

export const logAggregation: Check<Aggregation> = object<Aggregation>({
  timestamps: list(time),
  series: list(object<LogSeries>({
    calculation: object<LogSeries["calculation"]>({
      op: str,
      field: optional(str),
    }),
    group: map(str),
    total: optional(num),
    values: list(num),
  })),
});
