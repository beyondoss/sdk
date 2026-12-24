/**
 * WAITING FOR MAIN. The builds API is approved but not released, so nothing in
 * this file can be implemented or called yet. Names and fields follow the
 * approved contract and may change until it merges.
 */
import type {
  CallOptions,
  PageOptions,
  Paginated,
  WaitingOptions,
} from "./common.js";
import { builds } from "./core/unbuilt-client.js";

/**
 * The code a build checks out.
 *
 * @example
 * const repo: BuildRepo = { url: "https://github.com/acme/app", ref: "main" };
 */
export interface BuildRepo {
  url: string;
  ref?: string | undefined;
  /** Build exactly this commit. */
  sha?: string | undefined;
}

/**
 * What to build: a repository, setup commands or both. No variables, secrets
 * or local folders. The setup text is stored: put no secret in it.
 *
 * @example
 * await Template.build("checkout-api", { repo: { url, ref: "main" }, setup: "npm ci" });
 */
export type BuildOptions =
  & WaitingOptions
  & {
    appId?: string | undefined;
    note?: string | undefined;
    idempotencyKey?: string | undefined;
    onOutput?: ((text: string) => void) | undefined;
  }
  & (
    | { repo: BuildRepo; setup?: string | undefined }
    | { repo?: BuildRepo | undefined; setup: string }
  );

/**
 * Why a build failed.
 *
 * @example
 * const flaky: BuildErrorCode = "builder_failed";
 */
export type BuildErrorCode =
  | "builder_failed"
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
    readonly exitCode: number | undefined;
  }
  | { readonly status: "unknown"; readonly apiStatus: string };

/**
 * Absent because you may not see it is not the same as empty.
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
  readonly templateId: string;
  readonly template: string;
  readonly number: number;
  readonly source: "repo" | "setup" | "sandbox" | "unknown";
  readonly createdAt: Date;
  readonly state: BuildState;
  readonly output: BuildOutput;
  refresh(options?: CallOptions): Promise<BuildState>;
  /** Wait until ready. A failed build throws. */
  wait(options?: WaitingOptions): Promise<ReadyBuild>;
  /** Output as it is produced, then the stored copy (the last 64 KiB). */
  follow(options?: CallOptions): AsyncIterable<string>;
  /** Same inputs and the same commit, as a new build. */
  retry(options?: CallOptions): Promise<Build>;
  /** Stops a running build. */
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
 * Start, read and list builds.
 *
 * @example
 * const build = await Build.start("checkout-api", { setup: "npm ci" });
 */
export interface Builds {
  /** Returns as soon as the build exists. `Template.build` also waits. */
  start(template: string, options: BuildOptions): Promise<Build>;
  get(id: string, options?: CallOptions): Promise<Build>;
  list(templateId: string, page?: PageOptions): Paginated<Build>;
}

/** See {@link Build}. */
export const Build: Builds = builds;

/**
 * The branches of a connected repository.
 *
 * @example
 * for await (const branch of beyond.repos.branches(repoId)) console.log(branch);
 */
export interface Repos {
  branches(repoId: string, page?: PageOptions): Paginated<string>;
}
