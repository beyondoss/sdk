import { beyond } from "./client.js";
import type { CallOptions, PageOptions, Paginated } from "./common.js";

/**
 * A disk that outlives the sandboxes that mount it. Mount one with
 * `Sandbox.create({ volumes: [{ name: "workspace", path: "/workspace" }] })`.
 *
 * One sandbox has a volume at a time, until that sandbox's delete has finished.
 * Deleting a sandbox keeps its named volumes. A fork, and a sandbox made from a
 * snapshot, get copies of their own that have no name: a copy is deleted with
 * its sandbox unless you name it with `update()`. A volume is billed for what
 * it stores until you delete it.
 *
 * A new volume belongs to root, as commands do. For a program that runs as
 * another user, `chown` its folder once: the volume and its copies keep that.
 *
 * The fields are as last read: `Volume.get(id)` reads again.
 *
 * @example
 * const volume = await Volume.create({ name: "workspace" });
 * console.log(volume.id, volume.inUse);
 */
export interface Volume {
  readonly id: string;
  /** Only this app's sandboxes can mount it. */
  readonly appId: string;
  /** `null`: a copy that nobody has named. It is deleted with its sandbox. */
  readonly name: string | null;
  /** Whether many sandboxes can mount it at once. Today always `false`. */
  readonly shared: boolean;
  /**
   * What it stores, as last measured; 0 before its first mount. New writes
   * count once they are saved outside the sandbox: a little later while it is
   * mounted, all of them once `inUse` is false. An empty volume holds about
   * 82 MiB, its own file system. Deleting files does not lower it.
   */
  readonly sizeBytes: number;
  /** A sandbox has it: `Sandbox.list({ volumeId })` says which. */
  readonly inUse: boolean;
  /** The volume this is a copy of. `null`: not a copy, or that one is gone. */
  readonly sourceVolumeId: string | null;
  readonly createdAt: Date;
  /**
   * Name or rename it, mounted or not: the ID and files stay. Naming a copy
   * keeps it when its sandbox is deleted. A name another volume of the app has
   * throws `conflict` with that one's `volumeId`.
   *
   * @example
   * await volume.update({ name: "fix-login" });
   */
  update(changes: VolumeChanges, options?: CallOptions): Promise<void>;
  /**
   * Delete it and its files for good. Copies of it stay. Deleting a gone volume
   * is not an error. While a sandbox has it, it throws `volume_in_use`. When that
   * sandbox is being deleted, this waits for it, for at most 60 seconds.
   *
   * @example
   * await volume.delete();
   */
  delete(options?: CallOptions): Promise<void>;
}

/**
 * A change to a volume.
 *
 * @example
 * await volume.update({ name: "fix-login" });
 */
export interface VolumeChanges {
  /** A lowercase letter, then lowercase letters, digits and `-`, up to 63. */
  name: string;
}

/**
 * Options of `Volume.create()`.
 *
 * @example
 * await Volume.create({ name: "workspace" });
 */
export interface CreateVolumeOptions extends CallOptions {
  /**
   * Unique in the app. A lowercase letter, then lowercase letters, digits and
   * `-`, up to 63 characters.
   */
  name: string;
  /** The project. Default: your default project. */
  appId?: string | undefined;
}

/**
 * Which volumes to list, newest first. Copies that nobody named are among them.
 *
 * @example
 * Volume.list({ name: "workspace" });
 */
export interface ListVolumesFilter extends PageOptions {
  /** Exactly this name. Names repeat across apps: add `appId`. */
  name?: string | undefined;
  appId?: string | undefined;
}

/**
 * Create, get, list and delete volumes.
 *
 * @example
 * for await (const v of Volume.list()) console.log(v.name, v.sizeBytes);
 */
export interface Volumes {
  /**
   * The app's volume of this name, made if there is none, so it is safe to
   * repeat. A mount by `name` does the same: call this only to have the volume
   * before a sandbox.
   */
  create(options: CreateVolumeOptions): Promise<Volume>;
  get(id: string, options?: CallOptions): Promise<Volume>;
  list(filter?: ListVolumesFilter): Paginated<Volume>;
  /**
   * As `volume.delete()`, without reading it first: safe to repeat.
   *
   * @example
   * await Volume.delete(id);
   */
  delete(id: string, options?: CallOptions): Promise<void>;
}

/** See {@link Volume}. These use `BEYOND_API_KEY`. */
export const Volume: Volumes = Object.freeze(
  {
    create: async (options) => await beyond.volumes.create(options),
    get: async (id, options) => await beyond.volumes.get(id, options),
    list: (filter) => beyond.volumes.list(filter),
    delete: async (id, options) => await beyond.volumes.delete(id, options),
  } satisfies Volumes,
);
