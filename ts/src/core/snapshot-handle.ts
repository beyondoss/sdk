// Snapshots: take one, find them, name them.
import type {
  CallOptions,
  PageOptions,
  Paginated,
  WaitingOptions,
} from "../common.js";
import { BeyondError, isBeyondError } from "../errors.js";
import type { GetSnapshotResponse } from "../generated/names.js";
import type {
  ListSnapshotsFilter,
  ReadySnapshot,
  Snapshot,
  SnapshotOptions,
  Snapshots,
  SnapshotState,
} from "../snapshots.js";
import type { Core } from "./core.js";
import { failWith } from "./fail.js";
import { defined, oneOf } from "./json.js";
import { paginated } from "./pages.js";
import { type Known, poll, withDeadline } from "./wait.js";

type WireSnapshot = GetSnapshotResponse;

const modes = ["memory", "filesystem"] as const;

function stateOf(wire: WireSnapshot): SnapshotState {
  const apiStatus: string = wire.status;
  switch (apiStatus) {
    case "creating":
      return { status: "creating" };
    case "failed":
      return { status: "failed", errorMessage: wire.error_message ?? "" };
    case "ready":
      return {
        status: "ready",
        sizeBytes: wire.size_bytes ?? 0,
        storedAt: wire.stored_at === undefined
          ? undefined
          : new Date(wire.stored_at),
      };
    default:
      return { status: "unknown", apiStatus };
  }
}

class SnapshotHandle implements Snapshot {
  readonly #core: Core;
  #wire: WireSnapshot;

  constructor(core: Core, wire: WireSnapshot) {
    this.#core = core;
    this.#wire = wire;
  }

  get id() {
    return this.#wire.id;
  }
  get appId() {
    return this.#wire.app_id;
  }
  get sandboxId() {
    return this.#wire.sandbox_id;
  }
  get createdAt() {
    return new Date(this.#wire.created_at);
  }
  get state() {
    return stateOf(this.#wire);
  }
  get mode() {
    return oneOf(modes, this.#wire.mode ?? "");
  }
  get restores() {
    return oneOf(modes, this.#wire.restore ?? "");
  }
  get vcpus() {
    return this.#wire.vcpus;
  }
  get memoryMb() {
    return this.#wire.memory_mb;
  }
  get template() {
    return this.#wire.template;
  }
  get tags(): readonly string[] {
    return (this.#wire.tags ?? []).map((tag) => tag.name);
  }

  toJSON() {
    return {
      id: this.id,
      appId: this.appId,
      sandboxId: this.sandboxId,
      createdAt: this.createdAt,
      state: this.state,
      mode: this.mode,
      restores: this.restores,
      vcpus: this.vcpus,
      memoryMb: this.memoryMb,
      template: this.template,
      tags: this.tags,
    };
  }

  [Symbol.for("nodejs.util.inspect.custom")]() {
    return this.toJSON();
  }

  #path() {
    return { snapshot_id: this.id };
  }

  async read(signal: AbortSignal | undefined, hold = false): Promise<void> {
    this.#wire = await this.#core.api.GET("/v1/snapshots/{snapshot_id}", {
      params: {
        path: this.#path(),
        ...(hold ? { query: { wait: "ready" as const } } : {}),
      },
      signal,
    });
  }

  /** Waits out `creating`. */
  async settled(signal: AbortSignal): Promise<void> {
    let hold = true;
    await poll(signal, async () => {
      if (this.state.status === "creating") {
        try {
          await this.read(signal, hold);
        } catch (error) {
          // The server has too many waits open: read without one.
          if (
            !hold
            || !(isBeyondError(error, "rate")
              || isBeyondError(error, "unavailable"))
          ) throw error;
          hold = false;
        }
      }
      return this.state.status === "creating"
        ? undefined
        : { value: undefined };
    });
  }

  async refresh(options: CallOptions = {}): Promise<SnapshotState> {
    await this.read(options.signal);
    return this.state;
  }

  async #patch(
    body: { tags?: string[]; template?: string },
    signal: AbortSignal | undefined,
  ): Promise<void> {
    this.#wire = await this.#core.api.PATCH("/v1/snapshots/{snapshot_id}", {
      params: { path: this.#path() },
      body,
      signal,
    });
  }

  async addTag(tag: string, options: CallOptions = {}): Promise<void> {
    await this.read(options.signal);
    if (this.tags.includes(tag)) return;
    await this.#patch({ tags: [...this.tags, tag] }, options.signal);
  }

  async removeTag(tag: string, options: CallOptions = {}): Promise<void> {
    await this.read(options.signal);
    if (!this.tags.includes(tag)) return;
    await this.#patch(
      { tags: this.tags.filter((other) => other !== tag) },
      options.signal,
    );
  }

  async setTags(
    tags: readonly string[],
    options: CallOptions = {},
  ): Promise<void> {
    await this.#patch({ tags: [...tags] }, options.signal);
  }

  async setTemplate(
    template: string,
    options: CallOptions & { tags?: readonly string[] | undefined } = {},
  ): Promise<void> {
    await this.#patch(
      defined({
        template,
        tags: options.tags === undefined ? undefined : [...options.tags],
      }),
      options.signal,
    );
  }

  async delete(options: CallOptions = {}): Promise<void> {
    try {
      await this.#core.api.DELETE("/v1/snapshots/{snapshot_id}", {
        params: { path: this.#path() },
        signal: options.signal,
      });
    } catch (error) {
      if (!isBeyondError(error, "snapshot_tagged")) throw error;
      await this.read(options.signal);
      throw failWith(
        "snapshot_tagged",
        error.message,
        { tags: this.tags },
        { status: error.status, cause: error.cause },
      );
    }
  }
}

function isReady(snapshot: Snapshot): snapshot is ReadySnapshot {
  return snapshot.state.status === "ready";
}

export async function takeSnapshot(
  core: Core,
  sandboxId: string,
  options: SnapshotOptions,
): Promise<ReadySnapshot> {
  const key = options.idempotencyKey ?? crypto.randomUUID();
  const { startup, tags } = options;
  const body = defined({
    sandbox_id: sandboxId,
    mode: options.mode,
    startup: startup === undefined ? undefined : {
      command: startup.command,
      ready_command: startup.readyCommand,
      // The API's own default.
      timeout_seconds: startup.timeoutSeconds ?? 60,
    },
    template: options.template,
    tags: tags === undefined ? undefined : [...tags],
  });
  const what = `snapshot of sandbox ${sandboxId}`;
  const known: Known = { sandboxIds: [sandboxId] };
  return await withDeadline(options, what, known, async (signal) => {
    const wire = await core.api.POST("/v1/snapshots", {
      params: { header: { "Idempotency-Key": key } },
      body,
      signal,
    });
    known.snapshotId = wire.id;
    known.made = true;
    const snapshot = new SnapshotHandle(core, wire);
    await snapshot.settled(signal);
    if (isReady(snapshot)) return snapshot;
    const { state } = snapshot;
    throw new BeyondError(
      "snapshot_failed",
      `Snapshot ${snapshot.id} is not ready: ${
        state.status === "failed" ? state.errorMessage : state.status
      }`,
    );
  });
}

async function get(
  core: Core,
  id: string,
  options: WaitingOptions,
): Promise<Snapshot> {
  return await withDeadline(options, `snapshot ${id}`, {
    sandboxIds: [],
    snapshotId: id,
  }, async (signal) => {
    const wire = await core.api.GET("/v1/snapshots/{snapshot_id}", {
      params: { path: { snapshot_id: id } },
      signal,
    });
    const snapshot = new SnapshotHandle(core, wire);
    await snapshot.settled(signal);
    return snapshot;
  });
}

function list(core: Core, filter: ListSnapshotsFilter): Paginated<Snapshot> {
  const defaults: PageOptions = {
    after: filter.after,
    limit: filter.limit,
    signal: filter.signal,
  };
  return paginated<Snapshot>(defaults, async ({ after, limit, signal }) => {
    const wire = await core.api.GET("/v1/snapshots", {
      params: {
        query: defined({
          sandbox_id: filter.sandboxId,
          status: filter.status === undefined ? undefined : [...filter.status],
          template: filter.template,
          tag: filter.tag,
          after,
          limit,
        }),
      },
      signal,
    });
    return {
      items: wire.data.map((item) => new SnapshotHandle(core, item)),
      next: wire.has_more ? wire.next_page : undefined,
    };
  });
}

export function snapshots(core: Core): Snapshots {
  return Object.freeze({
    get: (id: string, options: WaitingOptions = {}) => get(core, id, options),
    list: (filter: ListSnapshotsFilter = {}) => list(core, filter),
  });
}
