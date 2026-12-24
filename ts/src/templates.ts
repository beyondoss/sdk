import type { BuildOptions, BuildState, ReadyBuild } from "./builds.js";
import { beyond } from "./client.js";
import type { CallOptions, PageOptions, Paginated } from "./common.js";

/**
 * A name with numbered builds, unique within an app. `Sandbox.create({
 * template: name })` starts the default build, the highest-numbered ready one,
 * so a failed or slower older build changes nothing; `name:tag` starts the
 * build carrying that tag (never `latest` or all digits). A bare name that two
 * apps have is refused: pass `appId`. A name can mean another build a moment
 * later, so start by `snapshotId` when it matters. A template keeps its ID and
 * numbers when its last build is deleted.
 *
 * @example
 * const build = await Template.build("checkout-api", { setup: "apt-get install -y jq" });
 * await using sandbox = await Sandbox.create({ snapshotId: build.snapshotId });
 */
export interface Template {
  readonly id: string;
  readonly appId: string;
  readonly name: string;
  readonly buildCount: number;
  /** What a start by name uses. */
  readonly defaultBuild: {
    readonly id: string;
    readonly number: number;
    readonly snapshotId: string;
  } | undefined;
  /** The highest-numbered build, whatever became of it. */
  readonly latestBuild: {
    readonly id: string;
    readonly number: number;
    readonly status: BuildState["status"];
  } | undefined;
}

/**
 * Which templates to list. `search` matches the name.
 *
 * @example
 * Template.list({ search: "checkout" });
 */
export interface ListTemplatesFilter extends PageOptions {
  appId?: string | undefined;
  search?: string | undefined;
}

/**
 * Build, get, list and delete templates.
 *
 * @example
 * for await (const t of Template.list()) console.log(t.name);
 */
export interface Templates {
  /**
   * `Build.start` then `wait`. A failed build throws `build_failed` with the
   * exit code and the end of the output. Aborting or timing out stops waiting,
   * not the build.
   */
  build(name: string, options: BuildOptions): Promise<ReadyBuild>;
  get(id: string, options?: CallOptions): Promise<Template>;
  list(filter?: ListTemplatesFilter): Paginated<Template>;
  /**
   * Every build, tag and snapshot of it, all or nothing; no sandbox is ever
   * deleted. Refused while a build is unfinished (`build_in_progress`) or a
   * sandbox made from one exists (`snapshot_in_use`). One already gone is fine.
   */
  delete(id: string, options?: CallOptions): Promise<void>;
}

/** See {@link Template}. It uses `BEYOND_API_KEY`. */
export const Template: Templates = Object.freeze(
  {
    build: async (name, options) => await beyond.templates.build(name, options),
    get: async (id, options) => await beyond.templates.get(id, options),
    list: (filter) => beyond.templates.list(filter),
    delete: async (id, options) => await beyond.templates.delete(id, options),
  } satisfies Templates,
);
