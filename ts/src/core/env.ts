// A sandbox's variables.
import type { CallOptions } from "../common.js";
import type {
  EnvChange,
  EnvList,
  EnvVar,
  EnvVars,
  SandboxEnv,
} from "../env.js";
import { isBeyondError } from "../errors.js";
import { fillPath } from "./api-client.js";
import type { Core } from "./core.js";
import { envList } from "./env-meta.js";
import { checkName, type Plan, planVars } from "./env-rules.js";
import { refuseSecretRefs, sealPlan, withCurrentKey } from "./env-seal.js";
import { failWith } from "./fail.js";
import { encodeJson, own } from "./json.js";
import { callKeys, checkOptions } from "./options.js";

/** The sandbox the variables belong to. */
export interface EnvOwner {
  readonly id: string;
  readonly appId: string;
  readonly tenantId: string;
}

export async function listEnv(
  core: Core,
  sandboxId: string,
  signal: AbortSignal | undefined,
): Promise<EnvList> {
  const { vars, warnings = [] } = envList(
    await core.http.send({
      method: "GET",
      path: fillPath("/v1/sandboxes/{sandbox_id}/env", {
        sandbox_id: sandboxId,
      }),
      signal,
      exact: true,
    }),
  );
  return { vars, warnings };
}

/**
 * Which keys of an accepted write reach the program when. Only a secret it
 * already had keeps its placeholder, so only that applies to a running program:
 * a new name, or a setting, is read at the next start.
 */
function changeOf(plan: Plan, before: EnvList, answer: unknown): EnvChange {
  const { vars: after, warnings = [] } = envList(answer);
  const live = (name: string) => {
    const old = own(before.vars, name);
    return old?.secret === true && !old.revoked
      && own(after, name)?.secret === true;
  };
  const names = [...plan.keys()];
  return {
    appliesNow: names.filter(live),
    appliesAtRestart: names.filter((name) => !live(name)),
    warnings,
  };
}

/** One write of `plan`, each sealed one past what is stored. */
async function write(
  core: Core,
  owner: EnvOwner,
  plan: Plan,
  single: string | undefined,
  signal: AbortSignal | undefined,
): Promise<EnvChange> {
  const path = fillPath("/v1/sandboxes/{sandbox_id}/env", {
    sandbox_id: owner.id,
  });
  let current = await listEnv(core, owner.id, signal);
  await refuseSecretRefs(core, plan, {
    appId: owner.appId,
    secretNamed: (name) => {
      const entry = own(current.vars, name);
      return entry?.secret === true && !entry.revoked;
    },
  }, signal);

  const send = async (next: bigint | undefined): Promise<unknown> => {
    const vars = await sealPlan(
      core,
      plan,
      (name) => next ?? (own(current.vars, name)?.generation ?? 0n) + 1n,
      signal,
      owner.tenantId,
    );
    return await core.http.send({
      method: single === undefined ? "PATCH" : "PUT",
      path: single === undefined
        ? path
        : `${path}/${encodeURIComponent(single)}`,
      body: encodeJson(
        single === undefined ? { vars } : { value: vars[single] },
      ),
      signal,
      once: true,
    });
  };

  try {
    const answer = await withCurrentKey(core, () => send(undefined));
    return changeOf(plan, current, answer);
  } catch (error) {
    if (!isBeyondError(error, "generation_conflict") || single === undefined) {
      throw error;
    }
    const conflict = () =>
      failWith(
        "generation_conflict",
        error.message,
        { key: single, nextGeneration: error.nextGeneration },
        { status: 409, cause: error.cause },
      );
    // A deleted name is not listed, yet keeps its generation: the API says
    // which comes next. A name that is listed now was written by someone else.
    if (
      error.nextGeneration === undefined
      || own(current.vars, single) !== undefined
    ) throw conflict();
    current = await listEnv(core, owner.id, signal);
    if (own(current.vars, single) !== undefined) throw conflict();
    return changeOf(plan, current, await send(error.nextGeneration));
  }
}

export function sandboxEnv(core: Core, owner: EnvOwner): SandboxEnv {
  return Object.freeze({
    list: async (options: CallOptions = {}) => {
      checkOptions("env.list()", options, callKeys);
      return await listEnv(core, owner.id, options.signal);
    },
    set: async (name: string, variable: EnvVar, options: CallOptions = {}) => {
      checkOptions("env.set()", options, callKeys);
      checkName(name);
      const plan = planVars(Object.fromEntries([[name, variable]]));
      return await write(core, owner, plan, name, options.signal);
    },
    setAll: async (vars: EnvVars, options: CallOptions = {}) => {
      checkOptions("env.setAll()", options, callKeys);
      return await write(
        core,
        owner,
        planVars(vars),
        undefined,
        options.signal,
      );
    },
    delete: async (name: string, options: CallOptions = {}) => {
      checkOptions("env.delete()", options, callKeys);
      checkName(name);
      await core.api.DELETE("/v1/sandboxes/{sandbox_id}/env/{key}", {
        params: { path: { sandbox_id: owner.id, key: name } },
        signal: options.signal,
      });
    },
  });
}
