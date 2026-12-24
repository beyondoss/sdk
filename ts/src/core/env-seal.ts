// Turns checked variables into what the API takes: sealed here, never in clear.
import { createHash } from "node:crypto";
import { BeyondError, isBeyondError } from "../errors.js";
import type { Core } from "./core.js";
import { type Plan, type PlannedVar, refuse } from "./env-rules.js";
import { encodeJson, record, withGeneration } from "./json.js";
import { type NodeKey, seal, type Sealed } from "./seal.js";

/** One entry of `env_vars` as the API takes it. */
export interface WireVar {
  from?: string;
  sealed?: Sealed;
  key_id?: string;
  generation?: number;
  allowed_hosts?: string[];
  in_url?: true;
  secret?: false;
  refs?: string[];
}

export type WireVars = Record<string, WireVar>;

export type GenerationOf = (name: string) => bigint;

/** For where nothing is stored yet. */
export const firstGeneration: GenerationOf = () => 1n;

async function sealVar(
  key: NodeKey,
  name: string,
  planned: Exclude<PlannedVar, { kind: "from" }>,
  generation: bigint,
): Promise<WireVar> {
  const secret = planned.kind === "secret";
  const allowedHosts = secret ? planned.allowedHosts : [];
  const inUrl = secret && planned.inUrl;
  const sealed = await seal(
    key,
    { name, generation, allowedHosts, secret, inUrl },
    planned.value,
  );
  const entry: WireVar = { sealed, key_id: key.keyId };
  if (planned.kind === "secret") {
    entry.allowed_hosts = [...allowedHosts];
    if (inUrl) entry.in_url = true;
  } else {
    entry.secret = false;
    entry.refs = [...planned.refs];
  }
  return withGeneration(entry, generation);
}

export async function sealPlan(
  core: Core,
  plan: Plan,
  generationOf: GenerationOf,
  signal: AbortSignal | undefined,
  /** The workspace the variables are going to, when known. */
  tenantId?: string,
): Promise<WireVars> {
  const entries = await Promise.all(
    [...plan].map(async ([name, planned]): Promise<[string, WireVar]> => {
      if (planned.kind === "from") return [name, { from: planned.from }];
      const key = await core.keys.get(signal);
      // Sealed for another workspace, the value would be stored and never open.
      if (tenantId !== undefined && key.tenantId !== tenantId) {
        throw new BeyondError(
          "bad_input",
          "That sandbox is in another workspace than the one your key seals for. Pass its workspace as tenantId.",
        );
      }
      return [name, await sealVar(key, name, planned, generationOf(name))];
    }),
  );
  return Object.fromEntries(entries);
}

/** How many idempotency keys keep their sealed bytes. */
const remembered = 64;

/**
 * `sealPlan`, giving the same bytes each time for one idempotency key and the
 * same variables, so that calling again with the key repeats the request
 * instead of conflicting with it. Lasts as long as the client.
 */
export async function sealOnce(
  core: Core,
  idempotencyKey: string,
  plan: Plan,
  generationOf: GenerationOf,
  signal: AbortSignal | undefined,
): Promise<WireVars> {
  const sealsSomething = [...plan.values()].some((v) => v.kind !== "from");
  const key = sealsSomething ? await core.keys.get(signal) : undefined;
  const digest = createHash("sha256").update(encodeJson([
    key?.keyId,
    key?.tenantId,
    [...plan].map(([name, v]) => [
      name,
      v,
      v.kind === "from" ? "" : String(generationOf(name)),
    ]),
  ])).digest("hex");
  const before = core.sealed.get(idempotencyKey);
  if (before?.digest === digest) return await before.vars;
  // Kept before it settles, so two calls at once send the same bytes too.
  const vars = sealPlan(core, plan, generationOf, signal);
  core.sealed.set(idempotencyKey, { digest, vars });
  if (core.sealed.size > remembered) {
    const [oldest] = core.sealed.keys();
    if (oldest !== undefined) core.sealed.delete(oldest);
  }
  try {
    return await vars;
  } catch (error) {
    // Sealing asks for the key again, which can fail or be aborted: a failure
    // that stayed would answer every later call with this idempotency key.
    core.sealed.delete(idempotencyKey);
    throw error;
  }
}

/**
 * Runs `send`, and once more if the node key was replaced since it was fetched.
 * The new key is checked like the first.
 */
export async function withCurrentKey<T>(
  core: Core,
  send: () => Promise<T>,
): Promise<T> {
  try {
    return await send();
  } catch (error) {
    if (!isBeyondError(error, "key_changed")) throw error;
    core.keys.forget();
    return await send();
  }
}

/** What is already stored where the variables are going. */
export interface Stored {
  /** The project whose groups references name, when known. */
  readonly appId: string | undefined;
  /** Whether a stored variable is a secret. */
  secretNamed(name: string): boolean;
}

async function groupSecrets(
  core: Core,
  appId: string,
  group: string,
  signal: AbortSignal | undefined,
): Promise<ReadonlySet<string>> {
  try {
    const wire = record(
      await core.api.GET("/v1/apps/{app_id}/env-groups/{name}", {
        params: { path: { app_id: appId, name: group } },
        signal,
      }),
    );
    return new Set(
      Object.entries(record(wire["vars"]))
        .filter(([, meta]) => record(meta)["secret"] === true)
        .map(([name]) => name),
    );
  } catch (error) {
    // The API says so itself when the write names a group that is not there.
    if (isBeyondError(error, "not_found")) return new Set();
    throw error;
  }
}

/**
 * A setting cannot be built from a secret: the program would hold its value.
 * Refused here for what can be seen (this write, what is stored, groups).
 */
export async function refuseSecretRefs(
  core: Core,
  plan: Plan,
  stored: Stored,
  signal: AbortSignal | undefined,
): Promise<void> {
  const groups = new Map<string, Promise<ReadonlySet<string>>>();
  const inGroup = async (ref: string): Promise<boolean> => {
    const [, group = "", name = ""] = ref.split(".");
    const { appId } = stored;
    if (appId === undefined) return false;
    let secrets = groups.get(group);
    if (secrets === undefined) {
      secrets = groupSecrets(core, appId, group, signal);
      groups.set(group, secrets);
    }
    return (await secrets).has(name);
  };
  const isSecret = async (ref: string): Promise<boolean> => {
    if (ref.startsWith("groups.")) return await inGroup(ref);
    if (!ref.startsWith("self.")) return false;
    const name = ref.slice("self.".length);
    const planned = plan.get(name);
    if (planned === undefined) return stored.secretNamed(name);
    return planned.kind === "from"
      ? await inGroup(planned.from)
      : planned.kind === "secret";
  };
  for (const [name, planned] of plan) {
    if (planned.kind !== "setting") continue;
    for (const ref of planned.refs) {
      if (await isSecret(ref)) {
        refuse(
          name,
          "secret_in_setting",
          `a setting cannot reference the secret ${ref}: the program would hold its value. Use from, or make this a secret.`,
        );
      }
    }
  }
}
