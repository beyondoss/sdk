// Fork: every child running, or none left behind.
import { isBeyondError } from "../errors.js";
import type { ForkOptions, Forks } from "../forks.js";
import type { OwnedSandbox } from "../sandbox.js";
import { Cancel } from "./cancel.js";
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
import { defined, own } from "./json.js";
import { checkOptions, type Keys, waitingKeys } from "./options.js";
import { OwnedSandboxHandle } from "./sandbox-handle.js";
import { type Keyed, type Known, sendKeyed, withDeadline } from "./wait.js";
import * as wire from "./wire.js";

const forkKeys: Keys<ForkOptions> = {
  ...waitingKeys,
  count: true,
  envVars: true,
  labels: true,
  ttlSeconds: true,
  idleTtlSeconds: true,
  idempotencyKey: true,
  mode: true,
  vcpus: true,
  memoryMb: true,
};

/** A child that will never run, as opposed to a wait that failed. */
function childFailed(error: unknown): error is Error {
  return isBeyondError(error, "start_failed")
    || isBeyondError(error, "not_found");
}

const reasonFrom = (result: PromiseRejectedResult): unknown => result.reason;

/** Deletes them all. Returns the ones that would not go, and why. */
async function deleteAll(children: readonly OwnedSandbox[]) {
  const results = await Promise.allSettled(children.map((c) => c.delete()));
  return results.flatMap((result, index) => {
    const child = children[index];
    return result.status === "rejected" && child !== undefined
      ? [{ id: child.id, error: reasonFrom(result) }]
      : [];
  });
}

/**
 * Why a child failed. A failed copy is only told by its snapshot. Best effort:
 * not finding out must not change what happens to the children.
 */
async function reasonOf(
  core: Core,
  snapshotId: string,
  otherwise: string,
): Promise<string> {
  try {
    const found = wire.snapshot(
      await core.api.GET("/v1/snapshots/{snapshot_id}", {
        params: { path: { snapshot_id: snapshotId } },
      }),
    );
    return found.status === "failed"
      ? found.error_message ?? otherwise
      : otherwise;
  } catch {
    return otherwise;
  }
}

export async function forkSandbox(
  core: Core,
  sandboxId: string,
  appId: string,
  options: ForkOptions,
): Promise<Forks> {
  // Checked before anything is sent; sealed once, so a retry repeats the bytes.
  checkOptions("fork()", options, forkKeys);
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
  const keyed: Keyed = {
    call: "fork",
    idempotencyKey: key,
    given: options.idempotencyKey !== undefined,
  };
  const what = `fork of sandbox ${sandboxId}`;
  const known: Known = { sandboxIds: [] };
  const cancel = new Cancel(core.http, keyed, options.signal);
  return await withDeadline(options, what, known, async (signal, request) => {
    // A child's variable replaces the source's, one generation on.
    let generationOf = firstGeneration;
    if (plan !== undefined) {
      const source = await listEnv(core, sandboxId, signal);
      await refuseSecretRefs(core, plan, {
        appId,
        secretNamed: (name) => own(source.vars, name)?.secret === true,
      }, signal);
      generationOf = (name) => (own(source.vars, name)?.generation ?? 0n) + 1n;
    }
    const made = await withCurrentKey(core, async () => {
      const envVars = plan === undefined
        ? undefined
        : await sealOnce(core, key, plan, generationOf, signal);
      options.signal?.throwIfAborted();
      return await sendKeyed(
        known,
        keyed,
        request,
        () =>
          core.api.POST("/v1/sandboxes/{sandbox_id}/fork", {
            params: {
              path: { sandbox_id: sandboxId },
              header: { "Idempotency-Key": key },
            },
            body: defined({ ...body, env_vars: envVars }),
            signal: request,
          }),
        wire.fork,
        cancel,
      );
    });
    known.sandboxIds = made.sandboxes.map((child) => child.id);
    known.snapshotId = made.snapshot_id;
    known.made = true;
    const children = made.sandboxes.map((child) =>
      new OwnedSandboxHandle(core, child)
    );
    cancel.answered(children);
    const results = await Promise.allSettled(
      // No advice to keep a child: a failed fork deletes them.
      children.map((child) => child.started(signal, true, "")),
    );
    for (const [index, result] of results.entries()) {
      if (result.status === "fulfilled") continue;
      const error: unknown = result.reason;
      const child = children[index];
      if (child === undefined || !childFailed(error)) continue;
      const [reason, left] = await Promise.all([
        reasonOf(
          core,
          made.snapshot_id,
          child.state.status === "failed"
            ? child.state.errorMessage
            : error.message,
        ),
        deleteAll(children),
      ]);
      const ids = left.map((one) => one.id);
      const remaining = ids.length === 0
        ? ""
        : ` These could not be deleted: connect() to each and delete() it: ${
          ids.join(", ")
        }.`;
      throw Object.assign(
        failWith(
          "fork_failed",
          `The fork failed: ${reason}${remaining}`,
          { sandboxId: child.id },
          { cause: error },
        ),
        { sandboxIds: ids },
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
      [Symbol.asyncDispose]: async () => {
        const [refused] = await deleteAll(children);
        if (refused !== undefined) throw refused.error;
      },
    });
  }, cancel);
}
