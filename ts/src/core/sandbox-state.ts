// What the API says about a sandbox, in the SDK's words.
import type { Outbound, OutboundState } from "../network.js";
import type {
  LifecycleOperation,
  SandboxState,
  SandboxStatus,
} from "../sandbox.js";
import { oneOf } from "./json.js";
import type { WireSandbox } from "./wire.js";

const statuses = [
  "active",
  "degraded",
  "paused",
  "stopping",
  "draining",
  "deleting",
  "deleted",
] as const;

const operations = [
  "pause",
  "resume",
  "restart",
  "resize",
  "delete",
  "stop",
  "outbound_push",
] as const;

export function operationOf(value: string): LifecycleOperation {
  return oneOf(operations, value);
}

/** The API's name for a status we list by. */
export function wireStatus(status: Exclude<SandboxStatus, "unknown">) {
  if (status === "starting") return "created";
  if (status === "sleeping") return "inactive";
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
    mode: oneOf(["allow_all", "deny_all", "allow_list"], wire.mode),
    allow: wire.allow,
    pending: wire.pending,
    brokered: (wire.brokered ?? []).map((entry) => ({
      source: oneOf(["secret", "connection"], entry.source),
      name: entry.name,
      hosts: entry.hosts,
      ...(entry.connection_id === undefined
        ? {}
        : { connectionId: entry.connection_id }),
    })),
  };
}

export function sandboxState(wire: WireSandbox): SandboxState {
  const { repo, source, last_failure: failure, pending_action: pending } = wire;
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
    repo: repo === undefined ? undefined : {
      url: repo.url,
      ref: repo.ref,
      path: repo.path,
      connectionId: repo.connection_id,
    },
    source: source === undefined ? undefined : {
      snapshotId: source.snapshot_id,
      // A kind of restore newer than this SDK is one it cannot name.
      restored: source.restored === "memory" || source.restored === "filesystem"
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
  if (apiStatus === "inactive") return { ...facts, status: "sleeping" };
  const status = oneOf(statuses, apiStatus);
  return status === "unknown"
    ? { ...facts, status, apiStatus }
    : { ...facts, status };
}
