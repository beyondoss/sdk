// What the API says about a sandbox, in the SDK's words.
import type * as api from "../generated/names.js";
import type { Outbound, OutboundState } from "../network.js";
import type {
  LifecycleOperation,
  SandboxState,
  SandboxStatus,
} from "../sandbox.js";
import { isWord, oneOf, type Words } from "./json.js";
import type { WireSandbox } from "./wire.js";

type Wire = api.GetSandboxResponse;
type WireOutboundState = NonNullable<Wire["outbound"]>;

/** `created` and `failed` are read apart, below. */
const statuses: Words<Exclude<Wire["status"], "created" | "failed">> = {
  active: true,
  inactive: true,
  degraded: true,
  paused: true,
  stopping: true,
  draining: true,
  deleting: true,
  deleted: true,
};

const operations: Words<
  | NonNullable<Wire["pending_action"]>
  | NonNullable<Wire["last_failure"]>["operation"]
> = {
  pause: true,
  resume: true,
  restart: true,
  resize: true,
  delete: true,
  stop: true,
  outbound_push: true,
};

const modes: Words<WireOutboundState["mode"]> = {
  allow_all: true,
  deny_all: true,
  allow_list: true,
};

const brokers: Words<
  NonNullable<WireOutboundState["brokered"]>[number]["source"]
> = { secret: true, connection: true };

const installations: Words<
  NonNullable<NonNullable<WireOutboundState["brokered"]>[number]["status"]>
> = { pending: true, ready: true, refused: true, unavailable: true };

const restores: Words<
  NonNullable<NonNullable<Wire["source"]>["restored"]>
> = { memory: true, filesystem: true };

const pauseCodes: Words<NonNullable<Wire["pause_reason"]>["code"]> = {
  spending_limit: true,
  workspace_hold: true,
  bad_address: true,
  mining: true,
};

export function operationOf(value: string): LifecycleOperation {
  return oneOf(operations, value);
}

/** The API's name for a status we list by. */
export function wireStatus(status: Exclude<SandboxStatus, "unknown">) {
  if (status === "starting") return "created";
  return status;
}

/** `outbound` as the API takes it. */
export function wireOutbound(outbound: Outbound) {
  return {
    mode: outbound.mode,
    ...(outbound.mode === "allow_list" ? { allow: [...outbound.allow] } : {}),
  };
}

function outboundOf(wire: WireSandbox["outbound"]): OutboundState | undefined {
  if (wire === undefined) return undefined;
  return {
    mode: oneOf(modes, wire.mode),
    allow: wire.allow,
    pending: wire.pending,
    brokered: (wire.brokered ?? []).map((entry) => ({
      source: oneOf(brokers, entry.source),
      ...(entry.status === undefined
        ? {}
        : { status: oneOf(installations, entry.status) }),
      ...(entry.reason === undefined ? {} : { reason: entry.reason }),
      name: entry.name,
      hosts: entry.hosts,
      ...(entry.connection_id === undefined
        ? {}
        : { connectionId: entry.connection_id }),
    })),
  };
}

export function sandboxState(wire: WireSandbox): SandboxState {
  const {
    repo,
    source,
    last_failure: failure,
    pause_reason: paused,
    abuse_case: held,
    pending_action: pending,
  } = wire;
  const facts = {
    appId: wire.app_id,
    tenantId: wire.tenant_id,
    createdAt: new Date(wire.created_at),
    expiresAt: wire.expires_at === undefined
      ? null
      : new Date(wire.expires_at),
    labels: wire.labels,
    vcpus: wire.vcpus,
    memoryMb: wire.memory_mb,
    httpPorts: wire.http_ports ?? [],
    idleTtlSeconds: wire.idle_ttl_seconds,
    privateNetworking: wire.private_networking === true,
    publicTraffic: wire.public_traffic === true,
    outbound: outboundOf(wire.outbound),
    region: wire.region,
    volumes: wire.volumes?.map((volume) => ({
      volumeId: volume.volume_id,
      name: volume.name ?? null,
      path: volume.path,
    })),
    repo: repo === undefined ? undefined : {
      url: repo.url,
      ref: repo.ref,
      path: repo.path,
      connectionId: repo.connection_id,
    },
    source: source === undefined ? undefined : {
      snapshotId: source.snapshot_id,
      // A kind of restore newer than this SDK is one it cannot name.
      restored: source.restored !== undefined
          && isWord(restores, source.restored)
        ? source.restored
        : undefined,
    },
    version: wire.version,
    needsRestart: wire.resources_pending,
    pendingAction: pending === undefined ? undefined : operationOf(pending),
    actionTimedOut: wire.action_timed_out === true,
    lastFailure: failure === undefined ? undefined : {
      operation: operationOf(failure.operation),
      message: failure.message,
      at: new Date(failure.at),
    },
    pauseReason: paused === undefined ? undefined : {
      code: oneOf(pauseCodes, paused.code),
      message: paused.message,
    },
    abuseCase: held === undefined ? undefined : {
      id: held.id,
      feed: held.feed,
      resumable: held.resumable,
    },
  };
  const apiStatus: string = wire.status;
  if (apiStatus === "failed") {
    return {
      ...facts,
      status: "failed",
      errorMessage: wire.error_message ?? "",
    };
  }
  if (apiStatus === "created") return { ...facts, status: "starting" };
  const status = oneOf(statuses, apiStatus);
  return status === "unknown"
    ? { ...facts, status, apiStatus }
    : { ...facts, status };
}
