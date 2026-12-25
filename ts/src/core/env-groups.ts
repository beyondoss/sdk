// Variables shared across a project.
import type {
  EnvGroup,
  EnvGroupOptions,
  EnvGroups,
  EnvVar,
  EnvVars,
} from "../env.js";
import { isBeyondError } from "../errors.js";
import { list } from "./answer.js";
import { fillPath } from "./api-client.js";
import type { Core } from "./core.js";
import { group, groupSummary } from "./env-meta.js";
import { checkName, type Plan, planVars } from "./env-rules.js";
import { refuseSecretRefs, sealPlan, withCurrentKey } from "./env-seal.js";
import { conflictOver } from "./fail.js";
import { encodeJson, own } from "./json.js";
import { callKeys, checkOptions, type Keys } from "./options.js";

const groupPath = (appId: string, name: string) =>
  fillPath("/v1/apps/{app_id}/env-groups/{name}", { app_id: appId, name });

async function getGroup(
  core: Core,
  appId: string,
  name: string,
  signal: AbortSignal | undefined,
): Promise<EnvGroup> {
  return group(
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

const groupKeys: Keys<EnvGroupOptions> = { ...callKeys, appId: true };

/** The project asked for, or the default one. */
async function projectOf(
  core: Core,
  what: string,
  options: EnvGroupOptions,
): Promise<string> {
  checkOptions(what, options, groupKeys);
  return options.appId ?? await core.defaultApp(options.signal);
}

export function envGroups(core: Core): EnvGroups {
  return Object.freeze({
    list: async (options: EnvGroupOptions = {}) => {
      const appId = await projectOf(core, "envGroups.list()", options);
      const wire: unknown = await core.api.GET("/v1/apps/{app_id}/env-groups", {
        params: { path: { app_id: appId } },
        signal: options.signal,
      });
      return list(groupSummary)(wire);
    },
    get: async (name: string, options: EnvGroupOptions = {}) => {
      const appId = await projectOf(core, "envGroups.get()", options);
      return await getGroup(core, appId, name, options.signal);
    },
    replace: async (
      name: string,
      vars: EnvVars,
      options: EnvGroupOptions = {},
    ) => {
      const plan = planVars(vars);
      const appId = await projectOf(core, "envGroups.replace()", options);
      return group(
        await write(
          core,
          "PUT",
          appId,
          name,
          plan,
          undefined,
          options.signal,
        ),
      );
    },
    setAll: async (
      name: string,
      vars: EnvVars,
      options: EnvGroupOptions = {},
    ) => {
      const plan = planVars(vars);
      const appId = await projectOf(core, "envGroups.setAll()", options);
      return group(
        await write(
          core,
          "PATCH",
          appId,
          name,
          plan,
          undefined,
          options.signal,
        ),
      );
    },
    set: async (
      name: string,
      key: string,
      variable: EnvVar,
      options: EnvGroupOptions = {},
    ) => {
      checkName(key);
      const plan = planVars(Object.fromEntries([[key, variable]]));
      const appId = await projectOf(core, "envGroups.set()", options);
      try {
        await write(core, "PUT", appId, name, plan, key, options.signal);
      } catch (error) {
        throw conflictOver(key, error);
      }
    },
    unset: async (
      name: string,
      key: string,
      options: EnvGroupOptions = {},
    ) => {
      checkName(key);
      const appId = await projectOf(core, "envGroups.unset()", options);
      await core.api.DELETE("/v1/apps/{app_id}/env-groups/{name}/{key}", {
        params: { path: { app_id: appId, name, key } },
        signal: options.signal,
      });
    },
    delete: async (name: string, options: EnvGroupOptions = {}) => {
      const appId = await projectOf(core, "envGroups.delete()", options);
      await core.api.DELETE("/v1/apps/{app_id}/env-groups/{name}", {
        params: { path: { app_id: appId, name } },
        signal: options.signal,
      });
    },
  });
}
