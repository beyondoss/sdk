import { beyond } from "./client.js";
import type {
  CallOptions,
  PageOptions,
  Paginated,
  WaitingOptions,
} from "./common.js";

/**
 * The code a build checks out, from a code host connected to your workspace.
 *
 * @example
 * const repo: BuildRepo = { url: "https://github.com/acme/app", ref: "main" };
 */
export interface BuildRepo {
  url: string;
  ref?: string | undefined;
  /** Build exactly this commit (40 hex digits). */
  sha?: string | undefined;
  /** Which connection, when more than one can read the repository. */
  connectionId?: string | undefined;
}

/**
 * The repository of a build, as the API recorded it.
 *
 * @example
 * console.log(build.repo?.sha);
 */
export interface BuiltRepo {
  readonly url: string;
  /** What was asked for. */
  readonly ref: string | undefined;
  /** The commit that was checked out; absent until it is. */
  readonly sha: string | undefined;
  readonly commitTitle: string | undefined;
  readonly connectionId: string | undefined;
}

/**
 * Options of a wait that can also report a build's output.
 *
 * @example
 * await build.wait({ onOutput: (text) => process.stdout.write(text) });
 */
export interface BuildWaitOptions extends WaitingOptions {
  /** Called with the output as `build.follow()` gives it. */
  onOutput?: ((text: string) => void) | undefined;
}

/**
 * What to build: a repository, setup commands or both. No variables, secrets
 * or local folders. The setup text is stored: put no secret in it.
 *
 * Without `appId` the build goes in your `default` app. A repeated request with
 * the same `idempotencyKey` returns the first build, whatever became of it: use
 * a new key to build again.
 *
 * @example
 * await Template.build("checkout-api", { repo: { url, ref: "main" }, setup: "npm ci" });
 */
export type BuildOptions =
  & BuildWaitOptions
  & {
    appId?: string | undefined;
    note?: string | undefined;
    idempotencyKey?: string | undefined;
  }
  & (
    | {
      repo: BuildRepo;
      setup?: string | undefined;
      /**
       * Turn the template's Auto-rebuild on, following this build's branch:
       * each new commit of it is built, checked once an hour, so whoever can
       * push to it changes what new sandboxes start from. Each automatic build
       * is billed like any build. `repo.ref` must be a branch or absent (the
       * default branch). When already on, this replaces what is followed. Off:
       * `template.update({ autoRebuild: false })`; `false` here changes nothing.
       */
      autoRebuild?: boolean | undefined;
    }
    | {
      repo?: BuildRepo | undefined;
      setup: string;
      autoRebuild?: never;
    }
  );

/**
 * Why a build failed.
 *
 * @example
 * const flaky: BuildErrorCode = "builder_failed";
 */
export type BuildErrorCode =
  | "builder_failed"
  | "sandbox_limit"
  | "builder_refused"
  | "checkout_failed"
  | "setup_failed"
  | "setup_timeout"
  | "capture_failed"
  | "unknown";

/**
 * Where a build is. A saved sandbox starts at `capturing`.
 *
 * @example
 * if (build.state.status === "failed") console.log(build.state.errorCode);
 */
export type BuildState =
  | { readonly status: "building" | "capturing" }
  | { readonly status: "ready"; readonly snapshotId: string }
  | {
    readonly status: "failed";
    readonly errorCode: BuildErrorCode;
    readonly errorMessage: string;
    readonly exitCode: number | undefined;
  }
  | { readonly status: "unknown"; readonly apiStatus: string };

/**
 * The stored setup text and output. They need the right to create snapshots:
 * without it they are absent, which is not the same as empty. A listed build
 * has neither; call `refresh()`. The API does not say why they are absent, so a
 * build of a repository with no setup commands also reads `visible: false`.
 * `text` is empty until the build's commands end; `truncated` says that only the
 * end (the last 64 KiB) was kept.
 *
 * @example
 * if (build.output.visible) console.log(build.output.text);
 */
export type BuildOutput =
  | { readonly visible: false }
  | {
    readonly visible: true;
    readonly setup: string | undefined;
    readonly text: string;
    readonly truncated: boolean;
  };

/**
 * One numbered build of a template. Failed builds are removed after 30 days.
 *
 * @example
 * const build = await Build.get(id);
 * if (build.state.status === "failed") await build.retry();
 */
export interface Build {
  readonly id: string;
  readonly appId: string;
  readonly templateId: string;
  readonly template: string;
  readonly number: number;
  readonly source: "repo" | "setup" | "sandbox" | "unknown";
  /** Auto-rebuild made it: see `template.update()`. */
  readonly automatic: boolean;
  readonly note: string | undefined;
  readonly tags: readonly string[];
  readonly repo: BuiltRepo | undefined;
  /** Its saved disk, from the capture on. */
  readonly snapshotId: string | undefined;
  /** The sandbox it was saved from, while that one exists. */
  readonly sandboxId: string | undefined;
  readonly createdAt: Date;
  readonly completedAt: Date | undefined;
  readonly state: BuildState;
  readonly output: BuildOutput;
  /**
   * Read the build again.
   *
   * @example
   * console.log((await build.refresh()).status);
   */
  refresh(options?: CallOptions): Promise<BuildState>;
  /**
   * Wait until ready. A failed build throws `build_failed` with the exit code
   * and the end of the output. The build takes at most 30 minutes to run its
   * commands, but saving its disk can take longer: `waitTimeoutMs` (default 10
   * minutes) is your limit, and running out of it leaves the build running.
   */
  wait(options?: BuildWaitOptions): Promise<ReadyBuild>;
  /**
   * The output of the build's commands as it is produced, read from the builder
   * sandbox, whose ID is the build's. Once the builder is gone it goes on from
   * the stored copy, which holds the last 64 KiB with secrets masked. Where the
   * two cannot be joined exactly, a line starting `[beyond:` says so.
   *
   * @example
   * for await (const text of build.follow()) process.stdout.write(text);
   */
  follow(options?: CallOptions): AsyncIterable<string>;
  /**
   * The same inputs and the same commit, as a new build under a new key. A
   * saved sandbox cannot be retried: take a new snapshot.
   */
  retry(
    options?: CallOptions & { idempotencyKey?: string | undefined },
  ): Promise<Build>;
  /**
   * Stops a running build, or deletes a finished one with its snapshot. Refused
   * while it is being saved (`snapshot_not_ready`), used by a sandbox
   * (`snapshot_in_use`) or tagged (`snapshot_tagged`). One already gone is fine.
   *
   * @example
   * await build.delete();
   */
  delete(options?: CallOptions): Promise<void>;
}

/**
 * A build that can be started from, by its exact `snapshotId`.
 *
 * @example
 * await Sandbox.create({ snapshotId: build.snapshotId });
 */
export type ReadyBuild = Build & {
  readonly state: Extract<BuildState, { status: "ready" }>;
  readonly snapshotId: string;
};

/**
 * Which builds of a template to list. `search` matches the number (`31` or
 * `#31`), the note, the commit title, the start of the commit and a tag.
 *
 * @example
 * Build.list(templateId, { search: "#3" });
 */
export interface ListBuildsFilter extends PageOptions {
  search?: string | undefined;
}

/**
 * Start, read and list builds.
 *
 * @example
 * const build = await Build.start("checkout-api", { setup: "npm ci" });
 */
export interface Builds {
  /**
   * Returns as soon as the build exists; `onOutput` belongs to `wait()` and
   * `Template.build`. `waitTimeoutMs` limits the request only.
   */
  start(
    template: string,
    options: BuildOptions & { onOutput?: never },
  ): Promise<Build>;
  get(id: string, options?: CallOptions): Promise<Build>;
  /** Highest number first. */
  list(templateId: string, filter?: ListBuildsFilter): Paginated<Build>;
}

/** See {@link Build}. `Build.start`, `get` and `list` use `BEYOND_API_KEY`. */
export const Build: Builds = Object.freeze(
  {
    start: async (template, options) =>
      await beyond.builds.start(template, options),
    get: async (id, options) => await beyond.builds.get(id, options),
    list: (templateId, filter) => beyond.builds.list(templateId, filter),
  } satisfies Builds,
);

/**
 * The branches of a connected repository.
 *
 * @example
 * for await (const branch of beyond.repos.branches(repoId)) console.log(branch);
 */
export interface Repos {
  branches(repoId: string, page?: PageOptions): Paginated<string>;
}
