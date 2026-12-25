// Deleting what a sandbox holds, just after that sandbox's delete: its delete
// finishes after the call returns, and until then a volume, snapshot or
// template is in use.
import { type ErrorOf, isBeyondError } from "../errors.js";
import type { Core } from "./core.js";
import { hinted } from "./fail.js";
import { sleep } from "./time.js";
import * as answers from "./wire.js";

/** How long a delete waits for sandboxes that are being deleted to let go. */
const LET_GO_MS = 60_000;
const HINT =
  "A sandbox that is being deleted still held it after 60 seconds: call delete() again.";

/** Every status but those of a sandbox that is on its way out. */
const STAYING = [
  "created",
  "active",
  "degraded",
  "inactive",
  "failed",
  "paused",
] as const;

type InUse = ErrorOf<"volume_in_use"> | ErrorOf<"snapshot_in_use">;

/** Whether a sandbox that is not being deleted holds what was refused. */
type Stays = (refused: InUse, signal: AbortSignal) => Promise<boolean>;

function inUse(error: unknown): error is InUse {
  return isBeyondError(error, "volume_in_use")
    || isBeyondError(error, "snapshot_in_use");
}

/** Whether the refusal speaks of a holder that has not been looked at. */
function moved(before: InUse, now: InUse): boolean {
  if (before.code === "volume_in_use") {
    return now.code !== "volume_in_use" || now.sandboxId !== before.sandboxId;
  }
  return now.code !== "snapshot_in_use" || now.sandboxes > before.sandboxes;
}

/**
 * Deletes. Refused only by sandboxes that are being deleted, it waits for them
 * and deletes, for at most a minute. A delete that works the first time makes
 * that one request.
 */
export async function deleteWhenFree(
  remove: (signal: AbortSignal | undefined) => Promise<unknown>,
  stays: Stays,
  signal: AbortSignal | undefined,
): Promise<void> {
  let refused: InUse;
  try {
    await remove(signal);
    return;
  } catch (error) {
    if (!inUse(error)) throw error;
    refused = error;
  }
  const limit = AbortSignal.timeout(LET_GO_MS);
  const bounded = signal ? AbortSignal.any([signal, limit]) : limit;
  let looked: InUse | undefined;
  for (let delay = 200;; delay = Math.min(delay * 1.5, 2000)) {
    let deleting = false;
    try {
      if (looked === undefined || moved(looked, refused)) {
        if (await stays(refused, bounded)) break;
        looked = refused;
      }
      await sleep(delay, bounded);
      deleting = true;
      await remove(bounded);
      return;
    } catch (error) {
      signal?.throwIfAborted();
      if (limit.aborted) throw hinted(refused, HINT);
      if (!inUse(error)) throw deleting ? error : refused;
      refused = error;
    }
  }
  throw refused;
}

export function volumeStays(core: Core): Stays {
  return async (refused, signal) => {
    if (refused.code !== "volume_in_use" || !refused.sandboxId) return true;
    try {
      const found = answers.sandbox(
        await core.api.GET("/v1/sandboxes/{sandbox_id}", {
          params: { path: { sandbox_id: refused.sandboxId } },
          signal,
        }),
      );
      return STAYING.some((status) => status === found.status);
    } catch (error) {
      if (isBeyondError(error, "not_found")) return false;
      throw error;
    }
  };
}

export function snapshotStays(core: Core, snapshotId: string): Stays {
  return async (_, signal) => {
    const found = answers.page(answers.sandbox)(
      await core.api.GET("/v1/sandboxes", {
        params: {
          query: { snapshot_id: snapshotId, status: [...STAYING], limit: 1 },
        },
        signal,
      }),
    );
    return found.data.length > 0;
  };
}

export function buildStays(core: Core, buildId: string): Stays {
  return async (refused, signal) => {
    const found = answers.build(
      await core.api.GET("/v1/builds/{build_id}", {
        params: { path: { build_id: buildId } },
        signal,
      }),
    );
    if (!found.snapshot_id) return true;
    return await snapshotStays(core, found.snapshot_id)(refused, signal);
  };
}

/** No list is filtered by template: its builds name the snapshots, and each sandbox its own. */
export function templateStays(core: Core, templateId: string): Stays {
  return async (_, signal) => {
    const snapshots = new Set<string>();
    let after: string | undefined;
    do {
      const builds = answers.page(answers.build)(
        await core.api.GET("/v1/builds", {
          params: {
            query: {
              template_id: templateId,
              limit: 1000,
              ...(after === undefined ? {} : { after }),
            },
          },
          signal,
        }),
      );
      for (const build of builds.data) {
        if (build.snapshot_id) snapshots.add(build.snapshot_id);
      }
      after = builds.has_more ? builds.next_page ?? undefined : undefined;
    } while (after !== undefined);
    do {
      const found = answers.page(answers.sandbox)(
        await core.api.GET("/v1/sandboxes", {
          params: {
            query: {
              status: [...STAYING],
              limit: 1000,
              ...(after === undefined ? {} : { after }),
            },
          },
          signal,
        }),
      );
      const used = found.data.some((one) =>
        one.source && snapshots.has(one.source.snapshot_id)
      );
      if (used) return true;
      after = found.has_more ? found.next_page ?? undefined : undefined;
    } while (after !== undefined);
    return false;
  };
}
