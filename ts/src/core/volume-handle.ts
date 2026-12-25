// Volumes: make one, find them, name them, delete them.
import type { CallOptions, PageOptions, Paginated } from "../common.js";
import type {
  CreateVolumeOptions,
  ListVolumesFilter,
  Volume,
  VolumeChanges,
  Volumes,
} from "../volumes.js";
import type { Core } from "./core.js";
import { deleteWhenFree, volumeStays } from "./held.js";
import { defined } from "./json.js";
import { callKeys, checkOptions, type Keys, pageKeys } from "./options.js";
import { paginated } from "./pages.js";
import type { WireVolume } from "./wire.js";
import * as answers from "./wire.js";

const createKeys: Keys<CreateVolumeOptions> = {
  ...callKeys,
  name: true,
  appId: true,
};

const changeKeys: Keys<VolumeChanges> = { name: true };

const listKeys: Keys<ListVolumesFilter> = {
  ...pageKeys,
  name: true,
  appId: true,
};

async function remove(
  core: Core,
  id: string,
  options: CallOptions,
): Promise<void> {
  checkOptions("delete()", options, callKeys);
  await deleteWhenFree(
    (signal) =>
      core.api.DELETE("/v1/volumes/{volume_id}", {
        params: { path: { volume_id: id } },
        signal,
      }),
    volumeStays(core),
    options.signal,
  );
}

class VolumeHandle implements Volume {
  readonly #core: Core;
  #wire: WireVolume;

  constructor(core: Core, wire: WireVolume) {
    this.#core = core;
    this.#wire = wire;
  }

  get id() {
    return this.#wire.id;
  }
  get appId() {
    return this.#wire.app_id;
  }
  get name() {
    return this.#wire.name ?? null;
  }
  get shared() {
    return this.#wire.shared;
  }
  get sizeBytes() {
    return this.#wire.size_bytes;
  }
  get inUse() {
    return this.#wire.in_use;
  }
  get sourceVolumeId() {
    return this.#wire.source_volume_id ?? null;
  }
  get createdAt() {
    return new Date(this.#wire.created_at);
  }

  toJSON() {
    return {
      id: this.id,
      appId: this.appId,
      name: this.name,
      shared: this.shared,
      sizeBytes: this.sizeBytes,
      inUse: this.inUse,
      sourceVolumeId: this.sourceVolumeId,
      createdAt: this.createdAt,
    };
  }

  [Symbol.for("nodejs.util.inspect.custom")]() {
    return this.toJSON();
  }

  async update(
    changes: VolumeChanges,
    options: CallOptions = {},
  ): Promise<void> {
    checkOptions("update()", changes, changeKeys);
    checkOptions("update()", options, callKeys);
    this.#wire = answers.volume(
      await this.#core.api.PATCH("/v1/volumes/{volume_id}", {
        params: { path: { volume_id: this.id } },
        body: { name: changes.name },
        signal: options.signal,
      }),
    );
  }

  async delete(options: CallOptions = {}): Promise<void> {
    await remove(this.#core, this.id, options);
  }
}

async function create(
  core: Core,
  options: CreateVolumeOptions,
): Promise<Volume> {
  checkOptions("volumes.create()", options, createKeys);
  const made = await core.api.POST("/v1/volumes", {
    body: defined({ name: options.name, app_id: options.appId }),
    signal: options.signal,
  });
  return new VolumeHandle(core, answers.volume(made));
}

async function get(
  core: Core,
  id: string,
  options: CallOptions,
): Promise<Volume> {
  checkOptions("volumes.get()", options, callKeys);
  const found = await core.api.GET("/v1/volumes/{volume_id}", {
    params: { path: { volume_id: id } },
    signal: options.signal,
  });
  return new VolumeHandle(core, answers.volume(found));
}

function list(core: Core, filter: ListVolumesFilter): Paginated<Volume> {
  checkOptions("volumes.list()", filter, listKeys);
  const defaults: PageOptions = {
    after: filter.after,
    limit: filter.limit,
    signal: filter.signal,
  };
  return paginated<Volume>(defaults, async ({ after, limit, signal }) => {
    const answer = await core.api.GET("/v1/volumes", {
      params: {
        query: defined({
          name: filter.name,
          app_id: filter.appId,
          after,
          limit,
        }),
      },
      signal,
    });
    const found = answers.page(answers.volume)(answer);
    return {
      items: found.data.map((item) => new VolumeHandle(core, item)),
      next: found.has_more ? found.next_page : undefined,
    };
  });
}

export function volumes(core: Core): Volumes {
  return Object.freeze({
    create: (options: CreateVolumeOptions) => create(core, options),
    get: (id: string, options: CallOptions = {}) => get(core, id, options),
    list: (filter: ListVolumesFilter = {}) => list(core, filter),
    delete: (id: string, options: CallOptions = {}) =>
      remove(core, id, options),
  });
}
