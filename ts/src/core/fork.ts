// Fork: every child running, or none left behind.
import { isBeyondError } from "../errors.js";
import type { ForkOptions, Forks } from "../forks.js";
import type { OwnedSandbox } from "../sandbox.js";
import type { Core } from "./core.js";
import { planVars } from "./env-rules.js";
import {
  firstGeneration,
  refuseSecretRefs,
  sealOnce,
  withCurrentKey,
} from "./env-seal.js";
import { listEnv } from "./env.js";
import { failWith } from "./fail.js";
import { defined } from "./json.js";
import { OwnedSandboxHandle } from "./sandbox-handle.js";
import { type Known, withDeadline } from "./wait.js";

/** A child that will never run, as opposed to a wait that failed. */
function childFailed(error: unknown): error is Error {
  return isBeyondError(error, "start_failed")
    || isBeyondError(error, "not_found");
}

/** Delete them all, even if some refuse, then throw the first refusal. */
async function deleteAll(children: readonly OwnedSandbox[]): Promise<void> {
  const results = await Promise.allSettled(children.map((c) => c.delete()));
  const refused = results.find((result) => result.status === "rejected");
  if (refused !== undefined) throw refused.reason;
}

/** Why a child failed. A failed copy is only told by its snapshot. */
async function reasonOf(
  core: Core,
  snapshotId: string,
  childError: Error,
): Promise<string> {
  try {
    const snapshot = await core.api.GET("/v1/snapshots/{snapshot_id}", {
      params: { path: { snapshot_id: snapshotId } },
    });
    return snapshot.status === "failed"
      ? snapshot.error_message ?? childError.message
      : childError.message;
  } catch (error) {
    if (!isBeyondError(error, "not_found")) throw error;
    return childError.message;
  }
}

export async function forkSandbox(
  core: Core,
  sandboxId: string,
  appId: string,
  options: ForkOptions,
): Promise<Forks> {
  // Checked before anything is sent; sealed once, so a retry repeats the bytes.
  const plan = options.envVars === undefined
    ? undefined
    : planVars(options.envVars);
  const key = options.idempotencyKey ?? crypto.randomUUID();
  const body = defined({
    count: options.count,
    mode: options.mode,
    labels: options.labels === undefined ? undefined : { ...options.labels },
    ttl_seconds: options.ttlSeconds,
    idle_ttl_seconds: options.idleTtlSeconds,
    vcpus: options.vcpus,
    memory_mb: options.memoryMb,
  });
  const what = `fork of sandbox ${sandboxId}`;
  const known: Known = { sandboxIds: [] };
  return await withDeadline(options, what, known, async (signal) => {
    // A child's variable replaces the source's, one generation on.
    let generationOf = firstGeneration;
    if (plan !== undefined) {
      const source = await listEnv(core, sandboxId, signal);
      await refuseSecretRefs(core, plan, {
        appId,
        secretNamed: (name) => source.vars[name]?.secret === true,
      }, signal);
      generationOf = (name) => (source.vars[name]?.generation ?? 0n) + 1n;
    }
    const wire = await withCurrentKey(core, async () => {
      const envVars = plan === undefined
        ? undefined
        : await sealOnce(core, key, plan, generationOf, signal);
      return await core.api.POST("/v1/sandboxes/{sandbox_id}/fork", {
        params: {
          path: { sandbox_id: sandboxId },
          header: { "Idempotency-Key": key },
        },
        body: defined({ ...body, env_vars: envVars }),
        signal,
      });
    });
    known.sandboxIds = wire.sandboxes.map((child) => child.id);
    known.snapshotId = wire.snapshot_id;
    known.made = true;
    const children = wire.sandboxes.map((child) =>
      new OwnedSandboxHandle(core, child)
    );
    const results = await Promise.allSettled(
      children.map((child) => child.started(signal, true)),
    );
    for (const [index, result] of results.entries()) {
      if (result.status === "fulfilled") continue;
      const error: unknown = result.reason;
      if (!childFailed(error)) continue;
      const failed = children[index]?.id ?? sandboxId;
      const reason = await reasonOf(core, wire.snapshot_id, error);
      await deleteAll(children);
      throw failWith(
        "fork_failed",
        `The fork failed: ${reason}`,
        { sandboxId: failed },
        { cause: error },
      );
    }
    const broken = results.find((result) => result.status === "rejected");
    if (broken !== undefined) throw broken.reason;
    const [first, ...rest] = children;
    if (first === undefined) {
      throw failWith("fork_failed", "The fork made no sandbox.", {
        sandboxId,
      });
    }
    const forks: [OwnedSandbox, ...OwnedSandbox[]] = [first, ...rest];
    return Object.assign(forks, {
      [Symbol.asyncDispose]: () => deleteAll(children),
    });
  });
}
