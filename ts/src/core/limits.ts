import type { CallOptions } from "../common.js";
import type { paths } from "../generated/platform.js";
import type { Limit, LimitName, Limits } from "../usage.js";
import type { Core } from "./core.js";
import { oneOf, type Words } from "./json.js";
import { callKeys, checkOptions } from "./options.js";
import * as answers from "./wire.js";

const names: Words<
  paths["/v1/flags/{flag}"]["get"]["parameters"]["path"]["flag"]
> = {
  max_apps: true,
  max_team_member_invites: true,
  max_live_sandboxes: true,
  max_sandbox_vcpus: true,
  max_sandbox_memory_mb: true,
  max_volumes: true,
  max_volume_gib: true,
  notification_integrations: true,
  notification_webhooks: true,
  log_integrations: true,
  chat_support: true,
};

function limit(
  apiName: string,
  value: number | boolean | string,
  used: number | undefined,
  remaining?: number,
): Limit {
  return {
    name: oneOf(names, apiName),
    apiName,
    value,
    ...(used === undefined ? {} : { used }),
    ...(remaining === undefined ? {} : { remaining }),
  };
}

export function limits(core: Core): Limits {
  async function list(options: CallOptions = {}) {
    checkOptions("limits.list()", options, callKeys);
    const wire = answers.limitList(
      await core.api.GET("/v1/flags", { signal: options.signal }),
    );
    return Object.entries(wire.flags).map(([name, value]) =>
      limit(name, value, wire.used[name])
    );
  }
  async function get(name: LimitName, options: CallOptions = {}) {
    checkOptions("limits.get()", options, callKeys);
    const wire = answers.limit(
      await core.api.GET("/v1/flags/{flag}", {
        params: { path: { flag: name } },
        signal: options.signal,
      }),
    );
    return limit(wire.name, wire.value, wire.used, wire.remaining);
  }
  return Object.freeze({ list, get });
}
