/**
 * WAITING FOR MAIN, like `builds.ts`. Saving a sandbox as a template and
 * starting from `name:tag` work today through `snapshot` and `create`.
 */
import type { BuildOptions, ReadyBuild } from "./builds.js";
import type { CallOptions, PageOptions, Paginated } from "./common.js";
import { templates } from "./core/unbuilt-client.js";

/**
 * A name with numbered builds. `Sandbox.create({ template: name })` starts the
 * newest ready one, so a failed build changes nothing. A name used in two
 * projects needs `appId`.
 *
 * @example
 * const build = await Template.build("checkout-api", { setup: "apt-get install -y jq" });
 * await using sandbox = await Sandbox.create({ snapshotId: build.snapshotId });
 */
export interface Template {
  readonly id: string;
  readonly appId: string;
  readonly name: string;
}

/**
 * Build, get and list templates.
 *
 * @example
 * for await (const t of Template.list()) console.log(t.name);
 */
export interface Templates {
  /** Build and wait. A failed build throws with the exit code and the end of the output. */
  build(name: string, options: BuildOptions): Promise<ReadyBuild>;
  get(id: string, options?: CallOptions): Promise<Template>;
  list(
    filter?: PageOptions & { appId?: string | undefined },
  ): Paginated<Template>;
}

/** See {@link Template}. Deleting a whole template is not settled, so it is not here. */
export const Template: Templates = templates;
