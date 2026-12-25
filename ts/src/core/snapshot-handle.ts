// Snapshots: take one, find them, name them.
import type {
  CallOptions,
  PageOptions,
  Paginated,
  WaitingOptions,
} from "../common.js";
import { BeyondError, isBeyondError } from "../errors.js";
import type * as api from "../generated/names.js";
import type {
  ListSnapshotsFilter,
  ReadySnapshot,
  Snapshot,
  SnapshotOptions,
  Snapshots,
  SnapshotState,
  Startup,
} from "../snapshots.js";
import type { Core } from "./core.js";
import { failWith } from "./fail.js";
import { deleteWhenFree, snapshotStays } from "./held.js";
import { defined, oneOf, type Words } from "./json.js";
import {
  callKeys,
  checkFilter,
  checkOptions,
  type Keys,
  pageKeys,
  waitingKeys,
} from "./options.js";
import { paginated } from "./pages.js";
import {
  type Keyed,
  type Known,
  sendKeyed,
  settle,
  withDeadline,
} from "./wait.js";
import type { WireSnapshot } from "./wire.js";
import * as answers from "./wire.js";

const takeKeys: Keys<SnapshotOptions> = {
  ...waitingKeys,
  mode: true,
  startup: true,
  note: true,
  idempotencyKey: true,
  template: true,
  tags: true,
};

const startupKeys: Keys<Startup> = {
  command: true,
  readyCommand: true,
  timeoutSeconds: true,
};

const listKeys: Keys<ListSnapshotsFilter> = {
  ...pageKeys,
  sandboxId: true,
  status: true,
  order: true,
  template: true,
  tag: true,
};

const templateKeys: Keys<NonNullable<Parameters<Snapshot["setTemplate"]>[1]>> =
  { ...callKeys, tags: true };

type Wire = api.GetSnapshotResponse;

const statuses: Words<Wire["status"]> = {
  creating: true,
  ready: true,
  failed: true,
};

const modes: Words<NonNullable<Wire["mode"]>> = {
  memory: true,
  filesystem: true,
};

const restores: Words<NonNullable<Wire["restore"]>> = {
  memory: true,
  filesystem: true,
};

function stateOf(wire: WireSnapshot): SnapshotState {
  const status = oneOf(statuses, wire.status);
  switch (status) {
    case "creating":
      return { status };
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
      // A word listed above and not handled here does not compile.
      return { status: status satisfies "unknown", apiStatus: wire.status };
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
    return oneOf(restores, this.#wire.restore ?? "");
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
  get templateId() {
    return this.#wire.template_id;
  }
  get buildId() {
    return this.#wire.build_id;
  }
  get buildNumber() {
    return this.#wire.build_number;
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
      templateId: this.templateId,
      buildId: this.buildId,
      buildNumber: this.buildNumber,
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
    this.#wire = answers.snapshot(
      await this.#core.api.GET("/v1/snapshots/{snapshot_id}", {
        params: {
          path: this.#path(),
          ...(hold ? { query: { wait: "ready" as const } } : {}),
        },
        signal,
      }),
    );
  }

  /** Waits out `creating`. */
  async settled(signal: AbortSignal): Promise<void> {
    await settle(
      signal,
      () => this.state.status === "creating",
      (hold) => this.read(signal, hold),
    );
  }

  async refresh(options: CallOptions = {}): Promise<SnapshotState> {
    checkOptions("refresh()", options, callKeys);
    await this.read(options.signal);
    return this.state;
  }

  async #patch(
    body: { tags?: string[]; template?: string },
    signal: AbortSignal | undefined,
    ifTags?: readonly string[],
  ): Promise<void> {
    this.#wire = answers.snapshot(
      await this.#core.api.PATCH("/v1/snapshots/{snapshot_id}", {
        params: {
          path: this.#path(),
          // The tag set is its own version.
          ...(ifTags === undefined
            ? {}
            : { header: { "If-Match": `"${ifTags.join(",")}"` } }),
        },
        body,
        signal,
      }),
    );
  }

  /** Reads, decides and writes only if the tags are still what was read. */
  async #retag(
    next: (tags: readonly string[]) => readonly string[] | undefined,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    for (let attempt = 1;; attempt++) {
      await this.read(signal);
      const tags = next(this.tags);
      if (tags === undefined) return;
      try {
        await this.#patch({ tags: [...tags] }, signal, this.tags);
        return;
      } catch (error) {
        // Nothing was changed: decide again from what is there now.
        if (!isBeyondError(error, "version_conflict") || attempt === 5) {
          throw error;
        }
      }
    }
  }

  async addTag(tag: string, options: CallOptions = {}): Promise<void> {
    checkOptions("addTag()", options, callKeys);
    await this.#retag(
      (tags) => tags.includes(tag) ? undefined : [...tags, tag],
      options.signal,
    );
  }

  async removeTag(tag: string, options: CallOptions = {}): Promise<void> {
    checkOptions("removeTag()", options, callKeys);
    await this.#retag(
      (tags) =>
        tags.includes(tag) ? tags.filter((other) => other !== tag) : undefined,
      options.signal,
    );
  }

  async setTags(
    tags: readonly string[],
    options: CallOptions = {},
  ): Promise<void> {
    checkOptions("setTags()", options, callKeys);
    await this.#patch({ tags: [...tags] }, options.signal);
  }

  async setTemplate(
    template: string,
    options: CallOptions & { tags?: readonly string[] | undefined } = {},
  ): Promise<void> {
    checkOptions("setTemplate()", options, templateKeys);
    await this.#patch(
      defined({
        template,
        tags: options.tags === undefined ? undefined : [...options.tags],
      }),
      options.signal,
    );
  }

  async delete(options: CallOptions = {}): Promise<void> {
    checkOptions("delete()", options, callKeys);
    try {
      await deleteWhenFree(
        (signal) =>
          this.#core.api.DELETE("/v1/snapshots/{snapshot_id}", {
            params: { path: this.#path() },
            signal,
          }),
        snapshotStays(this.#core, this.id),
        options.signal,
      );
    } catch (error) {
      if (!isBeyondError(error, "snapshot_tagged")) throw error;
      await this.read(options.signal);
      throw failWith(
        "snapshot_tagged",
        error.message,
        { tags: this.tags },
        {
          status: error.status,
          requestId: error.requestId,
          cause: error.cause,
        },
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
  checkOptions("snapshot()", options, takeKeys);
  if (options.startup !== undefined) {
    checkOptions("startup", options.startup, startupKeys);
  }
  const key = options.idempotencyKey ?? crypto.randomUUID();
  const keyed: Keyed = {
    call: "snapshot",
    idempotencyKey: key,
    given: options.idempotencyKey !== undefined,
  };
  const { startup, tags } = options;
  const body = defined({
    sandbox_id: sandboxId,
    mode: options.mode,
    note: options.note,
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
    const made = await sendKeyed(
      known,
      keyed,
      signal,
      () =>
        core.api.POST("/v1/snapshots", {
          params: { header: { "Idempotency-Key": key } },
          body,
          signal,
        }),
      answers.snapshot,
    );
    known.snapshotId = made.id;
    known.made = true;
    const snapshot = new SnapshotHandle(core, made);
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
  checkOptions("snapshots.get()", options, waitingKeys);
  return await withDeadline(options, `snapshot ${id}`, {
    sandboxIds: [],
    snapshotId: id,
  }, async (signal) => {
    const found = answers.snapshot(
      await core.api.GET("/v1/snapshots/{snapshot_id}", {
        params: { path: { snapshot_id: id } },
        signal,
      }),
    );
    const snapshot = new SnapshotHandle(core, found);
    await snapshot.settled(signal);
    return snapshot;
  });
}

function list(core: Core, filter: ListSnapshotsFilter): Paginated<Snapshot> {
  checkOptions("snapshots.list()", filter, listKeys);
  checkFilter("status", filter.status);
  const defaults: PageOptions = {
    after: filter.after,
    limit: filter.limit,
    signal: filter.signal,
  };
  return paginated<Snapshot>(defaults, async ({ after, limit, signal }) => {
    const answer = await core.api.GET("/v1/snapshots", {
      params: {
        query: defined({
          sandbox_id: filter.sandboxId,
          status: filter.status === undefined ? undefined : [...filter.status],
          template: filter.template,
          tag: filter.tag,
          sort_by: filter.order === "oldest"
            ? "+created_at" as const
            : undefined,
          after,
          limit,
        }),
      },
      signal,
    });
    const found = answers.page(answers.snapshot)(answer);
    return {
      items: found.data.map((item) => new SnapshotHandle(core, item)),
      next: found.has_more ? found.next_page : undefined,
    };
  });
}

export function snapshots(core: Core): Snapshots {
  return Object.freeze({
    get: (id: string, options: WaitingOptions = {}) => get(core, id, options),
    list: (filter: ListSnapshotsFilter = {}) => list(core, filter),
  });
}
