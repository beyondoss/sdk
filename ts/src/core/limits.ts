import type { CallOptions } from "../common.js";
import type { Limit, LimitName, Limits } from "../usage.js";
import type { Core } from "./core.js";
import { count, record } from "./json.js";

// A record, so that a new name in the type fails to compile until it is here.
const names: Readonly<Record<LimitName, true>> = {
  max_apps: true,
  max_team_members: true,
  max_team_member_invites: true,
  max_live_sandboxes: true,
  sandbox_creates_per_minute: true,
  max_sandbox_vcpus: true,
  max_sandbox_memory_mb: true,
  max_snapshots: true,
  max_snapshot_gib: true,
  snapshot_creates_per_minute: true,
  notification_integrations: true,
  notification_webhooks: true,
  log_integrations: true,
  chat_support: true,
};

function isName(value: string): value is LimitName {
  return Object.hasOwn(names, value);
}

function limit(
  apiName: string,
  value: number | boolean | string,
  used: number | undefined,
  remaining?: number,
  increaseCost?: string,
): Limit {
  return {
    name: isName(apiName) ? apiName : "unknown",
    apiName,
    value,
    ...(used === undefined ? {} : { used }),
    ...(remaining === undefined ? {} : { remaining }),
    ...(increaseCost === undefined ? {} : { increaseCost }),
  };
}

export function limits(core: Core): Limits {
  async function list(options: CallOptions = {}) {
    const wire = await core.api.GET("/v1/flags", { signal: options.signal });
    const used = record(wire.used);
    return Object.entries(wire.flags).map(([name, value]) =>
      limit(name, value, count(used[name]))
    );
  }
  async function get(name: LimitName, options: CallOptions = {}) {
    const wire = await core.api.GET("/v1/flags/{flag}", {
      params: { path: { flag: name } },
      signal: options.signal,
    });
    return limit(
      wire.name,
      wire.value,
      wire.used,
      wire.remaining,
      wire.bypass_cost,
    );
  }
  async function increase(
    name: LimitName,
    options: CallOptions & { idempotencyKey: string },
  ) {
    const wire = await core.api.POST("/v1/flags/{flag}/increase", {
      params: { path: { flag: name } },
      body: { idempotency_key: options.idempotencyKey },
      signal: options.signal,
    });
    return limit(
      wire.name,
      wire.value,
      wire.used,
      wire.remaining,
      wire.bypass_cost,
    );
  }
  return Object.freeze({ list, get, increase });
}
