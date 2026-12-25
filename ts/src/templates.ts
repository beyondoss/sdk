import type { BuildOptions, BuildState, ReadyBuild } from "./builds.js";
import { beyond } from "./client.js";
import type { CallOptions, PageOptions, Paginated } from "./common.js";

/**
 * Why Auto-rebuild's last check could not check or start a build. `unknown` is
 * a reason newer than this SDK.
 *
 * @example
 * const template = await Template.get(templateId);
 * if (template.autoRebuild?.error?.code === "branch_not_found") await template.update({ autoRebuild: false });
 */
export type AutoRebuildErrorCode =
  | "repo_connection_inactive"
  | "repo_not_found"
  | "branch_not_found"
  | "repo_unreadable"
  | "snapshot_limit"
  | "snapshot_rate"
  | "sandbox_limit"
  | "rate"
  | "forbidden"
  | "conflict"
  | "unknown";

/**
 * What a template with Auto-rebuild on follows, and how its last check went.
 *
 * @example
 * const template = await Template.get(templateId);
 * console.log(template.autoRebuild?.branch, template.autoRebuild?.commit);
 */
export interface AutoRebuild {
  /** The followed repository. */
  readonly url: string;
  readonly branch: string;
  /** The last commit a build was started for. */
  readonly commit: string | undefined;
  /** When the branch was last checked. `undefined` while the first is due. */
  readonly checkedAt: Date | undefined;
  /** Of the last check. It is tried again in an hour. */
  readonly error:
    | { readonly code: AutoRebuildErrorCode; readonly message: string }
    | undefined;
}

/**
 * A change to a template.
 *
 * @example
 * const template = await Template.get(templateId);
 * await template.update({ autoRebuild: false });
 */
export interface TemplateChanges {
  /**
   * Whether to build each new commit of the followed branch. The branch is
   * checked once an hour and a new commit is built once, so whoever can push to
   * the branch changes what new sandboxes start from. Each automatic build runs
   * and is billed like any build. Older automatic builds are deleted as new
   * ones are made: tag a build to keep it.
   *
   * `true` follows the repository, branch, setup and connection of the newest
   * repository build of the template that names a branch, and throws
   * `no_repository_build` with none. When already on, it does not change what
   * is followed (use `autoRebuild` of a build for that); if the last check left
   * an error, it is cleared and the branch is checked again within a minute.
   * `false` stops the checks and never stops a build already started.
   */
  autoRebuild: boolean;
}

/**
 * A name with numbered builds, unique within an app. `Sandbox.create({
 * template: name })` starts the default build, the highest-numbered ready one,
 * so a failed or slower older build changes nothing; `name:tag` starts the
 * build carrying that tag (never `latest` or all digits). A bare name that two
 * apps have is refused: pass `appId`. A name can mean another build a moment
 * later, so start by `snapshotId` when it matters. A template keeps its ID and
 * numbers when its last build is deleted.
 *
 * The fields are as last read: `Template.get(id)` reads again.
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
  /** `undefined`: Auto-rebuild is off. */
  readonly autoRebuild: AutoRebuild | undefined;
  /**
   * Turn Auto-rebuild on or off. See {@link TemplateChanges}.
   *
   * @example
   * const template = await Template.get(templateId);
   * await template.update({ autoRebuild: true });
   */
  update(changes: TemplateChanges, options?: CallOptions): Promise<void>;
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
   * sandbox made from one exists (`snapshot_in_use`); sandboxes that are being deleted
   * are waited for, for at most 60 seconds. One already gone is fine.
   *
   * @example
   * await Template.delete(templateId);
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
