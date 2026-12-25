import { beyond } from "./client.js";
import type {
  CallOptions,
  PageOptions,
  Paginated,
  WaitingOptions,
} from "./common.js";

/**
 * Start a program and wait until it answers, before capturing. The commands
 * are stored: put no secret in them.
 *
 * @example
 * await sandbox.snapshot({ startup: { command: "npm start", readyCommand: "curl -f localhost:3000" } });
 */
export interface Startup {
  command: string;
  /** Run until it exits 0. */
  readyCommand: string;
  timeoutSeconds?: number | undefined;
}

/**
 * Options of `sandbox.snapshot()`.
 *
 * `memory` (default) keeps running programs; `filesystem` keeps files only.
 * Both include the sandbox's data volumes. A memory snapshot is refused with a
 * size change not yet booted (`resources_pending`). A paused sandbox throws
 * `paused`. `tags` and `note` need a `template`; `latest` is not a tag.
 *
 * @example
 * const snapshot = await sandbox.snapshot({
 *   startup: { command: "npm start", readyCommand: "curl -f localhost:3000" },
 * });
 */
export type SnapshotOptions =
  & WaitingOptions
  & {
    mode?: "memory" | "filesystem" | undefined;
    startup?: Startup | undefined;
    /**
     * Re-running your program with the same key returns the first snapshot. If
     * that one failed, it makes a new one.
     */
    idempotencyKey?: string | undefined;
  }
  & (
    | { template?: never; tags?: never; note?: never }
    | {
      template: string;
      tags?: readonly string[] | undefined;
      /** Shown with the build. */
      note?: string | undefined;
    }
  );

/**
 * Where a snapshot is.
 *
 * @example
 * if (snapshot.state.status === "ready") console.log(snapshot.state.sizeBytes);
 */
export type SnapshotState =
  | { readonly status: "creating" }
  | {
    readonly status: "ready";
    readonly sizeBytes: number;
    readonly storedAt: Date | undefined;
  }
  | { readonly status: "failed"; readonly errorMessage: string }
  | { readonly status: "unknown"; readonly apiStatus: string };

/**
 * A saved copy of a sandbox. Start from it with
 * `Sandbox.create({ snapshotId })`: the new sandbox has no `envVars` and no
 * connections, so send them again.
 *
 * @example
 * const snapshot = await Snapshot.get(id);
 * await snapshot.addTag("prod");
 */
export interface Snapshot {
  readonly id: string;
  readonly appId: string;
  readonly sandboxId: string | undefined;
  readonly createdAt: Date;
  readonly state: SnapshotState;
  /** What was asked for. */
  readonly mode: "memory" | "filesystem" | "unknown";
  /** What a start from it restores; `filesystem` if the memory was lost. */
  readonly restores: "memory" | "filesystem" | "unknown";
  readonly vcpus: number;
  readonly memoryMb: number;
  readonly template: string | undefined;
  readonly templateId: string | undefined;
  /** The build it is, once it is saved as one of a template. */
  readonly buildId: string | undefined;
  readonly buildNumber: number | undefined;
  readonly tags: readonly string[];
  /**
   * Read the snapshot again.
   *
   * @example
   * console.log((await snapshot.refresh()).status);
   */
  refresh(options?: CallOptions): Promise<SnapshotState>;
  /**
   * Add or move one tag, keeping this snapshot's others. The write is guarded
   * by the tags it read: when they changed meanwhile it reads again, and after
   * five tries throws `version_conflict` with nothing changed.
   */
  addTag(tag: string, options?: CallOptions): Promise<void>;
  /**
   * Take one tag off.
   *
   * @example
   * await snapshot.removeTag("old");
   */
  removeTag(tag: string, options?: CallOptions): Promise<void>;
  /**
   * Replace the whole list.
   *
   * @example
   * await snapshot.setTags(["prod", "v2"]);
   */
  setTags(tags: readonly string[], options?: CallOptions): Promise<void>;
  /**
   * Name it as a version of a template.
   *
   * @example
   * await snapshot.setTemplate("checkout-api", { tags: ["prod"] });
   */
  setTemplate(
    template: string,
    options?: CallOptions & { tags?: readonly string[] | undefined },
  ): Promise<void>;
  /**
   * Refused while sandboxes use it (`snapshot_in_use`) or it is tagged (`snapshot_tagged`).
   * Sandboxes that are being deleted are waited for, for at most 60 seconds, so deleting
   * them and then it works.
   *
   * @example
   * await snapshot.delete();
   */
  delete(options?: CallOptions): Promise<void>;
}

/**
 * A snapshot that can be started from.
 *
 * @example
 * const saved: ReadySnapshot = await sandbox.snapshot();
 */
export type ReadySnapshot = Snapshot & {
  readonly state: Extract<SnapshotState, { status: "ready" }>;
};

/**
 * Which snapshots to list. `tag` needs a `template`.
 *
 * @example
 * Snapshot.list({ template: "web", tag: "prod" });
 */
export type ListSnapshotsFilter =
  & PageOptions
  & {
    sandboxId?: string | undefined;
    status?: readonly ("creating" | "ready" | "failed")[] | undefined;
    /** Default `newest`. */
    order?: "newest" | "oldest" | undefined;
  }
  & (
    | { template?: never; tag?: never }
    | { template: string; tag?: string | undefined }
  );

/**
 * Get and list snapshots.
 *
 * @example
 * for await (const s of Snapshot.list({ sandboxId })) console.log(s.id);
 */
export interface Snapshots {
  get(id: string, options?: WaitingOptions): Promise<Snapshot>;
  list(filter?: ListSnapshotsFilter): Paginated<Snapshot>;
}

/** See {@link Snapshot}. `Snapshot.get` and `Snapshot.list` use `BEYOND_API_KEY`. */
export const Snapshot: Snapshots = Object.freeze(
  {
    get: async (id, options) => await beyond.snapshots.get(id, options),
    list: (filter) => beyond.snapshots.list(filter),
  } satisfies Snapshots,
);
