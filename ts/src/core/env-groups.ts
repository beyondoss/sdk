// Variables shared across a project.
import type { CallOptions } from "../common.js";
import type {
  EnvGroup,
  EnvGroups,
  EnvGroupSummary,
  EnvVar,
  EnvVars,
} from "../env.js";
import { BeyondError, isBeyondError } from "../errors.js";
import { fillPath } from "./api-client.js";
import type { Core } from "./core.js";
import { varsOf } from "./env-meta.js";
import { checkName, type Plan, planVars } from "./env-rules.js";
import { refuseSecretRefs, sealPlan, withCurrentKey } from "./env-seal.js";
import { encodeJson, own, record, text } from "./json.js";

function unreadable(): BeyondError {
  return new BeyondError(
    "protocol",
    "The API's answer about a group is not in the expected shape.",
  );
}

function summaryOf(wire: unknown): EnvGroupSummary {
  const group = record(wire);
  const id = text(group["id"]);
  const appId = text(group["app_id"]);
  const name = text(group["name"]);
  if (id === undefined || appId === undefined || name === undefined) {
    throw unreadable();
  }
  return { id, appId, name };
}

function groupOf(wire: unknown): EnvGroup {
  return { ...summaryOf(wire), vars: varsOf(record(wire)["vars"]) };
}

const groupPath = (appId: string, name: string) =>
  fillPath("/v1/apps/{app_id}/env-groups/{name}", { app_id: appId, name });

async function getGroup(
  core: Core,
  appId: string,
  name: string,
  signal: AbortSignal | undefined,
): Promise<EnvGroup> {
  return groupOf(
    await core.http.send({
      method: "GET",
      path: groupPath(appId, name),
      signal,
      exact: true,
    }),
  );
}

/** The group's variables, or none when it does not exist yet. */
async function storedIn(
  core: Core,
  appId: string,
  name: string,
  signal: AbortSignal | undefined,
): Promise<EnvGroup["vars"]> {
  try {
    return (await getGroup(core, appId, name, signal)).vars;
  } catch (error) {
    if (isBeyondError(error, "not_found")) return {};
    throw error;
  }
}

async function write(
  core: Core,
  method: "PUT" | "PATCH",
  appId: string,
  name: string,
  plan: Plan,
  single: string | undefined,
  signal: AbortSignal | undefined,
): Promise<unknown> {
  const path = groupPath(appId, name);
  const current = await storedIn(core, appId, name, signal);
  await refuseSecretRefs(core, plan, {
    appId,
    secretNamed: (key) => own(current, key)?.secret === true,
  }, signal);
  return await withCurrentKey(core, async () => {
    const vars = await sealPlan(
      core,
      plan,
      (key) => (own(current, key)?.generation ?? 0n) + 1n,
      signal,
    );
    return await core.http.send({
      method,
      path: single === undefined
        ? path
        : `${path}/${encodeURIComponent(single)}`,
      body: encodeJson(
        single === undefined ? { vars } : { value: vars[single] },
      ),
      signal,
      exact: true,
      once: true,
    });
  });
}

export function envGroups(core: Core): EnvGroups {
  return Object.freeze({
    list: async (appId: string, options: CallOptions = {}) => {
      const wire: unknown = await core.api.GET("/v1/apps/{app_id}/env-groups", {
        params: { path: { app_id: appId } },
        signal: options.signal,
      });
      if (!Array.isArray(wire)) throw unreadable();
      return wire.map(summaryOf);
    },
    get: (appId: string, name: string, options: CallOptions = {}) =>
      getGroup(core, appId, name, options.signal),
    replace: async (
      appId: string,
      name: string,
      vars: EnvVars,
      options: CallOptions = {},
    ) =>
      groupOf(
        await write(
          core,
          "PUT",
          appId,
          name,
          planVars(vars),
          undefined,
          options.signal,
        ),
      ),
    update: async (
      appId: string,
      name: string,
      vars: EnvVars,
      options: CallOptions = {},
    ) =>
      groupOf(
        await write(
          core,
          "PATCH",
          appId,
          name,
          planVars(vars),
          undefined,
          options.signal,
        ),
      ),
    set: async (
      appId: string,
      name: string,
      key: string,
      variable: EnvVar,
      options: CallOptions = {},
    ) => {
      checkName(key);
      const plan = planVars(Object.fromEntries([[key, variable]]));
      await write(core, "PUT", appId, name, plan, key, options.signal);
    },
    unset: async (
      appId: string,
      name: string,
      key: string,
      options: CallOptions = {},
    ) => {
      checkName(key);
      await core.api.DELETE("/v1/apps/{app_id}/env-groups/{name}/{key}", {
        params: { path: { app_id: appId, name, key } },
        signal: options.signal,
      });
    },
    delete: async (
      appId: string,
      name: string,
      options: CallOptions = {},
    ) => {
      await core.api.DELETE("/v1/apps/{app_id}/env-groups/{name}", {
        params: { path: { app_id: appId, name } },
        signal: options.signal,
      });
    },
  });
}
