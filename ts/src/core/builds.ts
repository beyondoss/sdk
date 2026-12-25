// Builds: start one, wait for it, follow its output, retry and delete it.
import type {
  Build,
  BuildOptions,
  BuildOutput,
  BuildRepo,
  Builds,
  BuildState,
  BuildWaitOptions,
  BuiltRepo,
  ListBuildsFilter,
  ReadyBuild,
} from "../builds.js";
import type { CallOptions, PageOptions, Paginated } from "../common.js";
import { BeyondError, isBeyondError } from "../errors.js";
import type * as api from "../generated/names.js";
import { Given, SEAM } from "./build-output.js";
import type { Core } from "./core.js";
import { failWith, hinted } from "./fail.js";
import { buildStays, deleteWhenFree } from "./held.js";
import { defined, oneOf, type Words } from "./json.js";
import {
  callKeys,
  checkOptions,
  type Keys,
  pageKeys,
  waitingKeys,
} from "./options.js";
import { paginated } from "./pages.js";
import { sandboxes } from "./sandboxes.js";
import { sleep } from "./time.js";
import {
  type Keyed,
  type Known,
  outlast,
  sendKeyed,
  settle,
  unanswered,
  withDeadline,
} from "./wait.js";
import type { WireBuild } from "./wire.js";
import * as answers from "./wire.js";

const startKeys: Keys<BuildOptions> = {
  ...waitingKeys,
  appId: true,
  note: true,
  idempotencyKey: true,
  onOutput: true,
  repo: true,
  setup: true,
  autoRebuild: true,
};

const repoKeys: Keys<BuildRepo> = {
  url: true,
  ref: true,
  sha: true,
  connectionId: true,
};

const waitKeys: Keys<BuildWaitOptions> = { ...waitingKeys, onOutput: true };

const retryKeys: Keys<NonNullable<Parameters<Build["retry"]>[0]>> = {
  ...callKeys,
  idempotencyKey: true,
};

const listKeys: Keys<ListBuildsFilter> = { ...pageKeys, search: true };

type Wire = api.GetBuildResponse;

const statuses: Words<Wire["status"]> = {
  building: true,
  capturing: true,
  ready: true,
  failed: true,
};

const sources: Words<Wire["source"]> = {
  repo: true,
  setup: true,
  sandbox: true,
};

const errorCodes: Words<NonNullable<Wire["error_code"]>> = {
  builder_failed: true,
  sandbox_limit: true,
  builder_refused: true,
  checkout_failed: true,
  setup_failed: true,
  setup_timeout: true,
  capture_failed: true,
};

/** The builder runs the setup commands as this job. */
const SETUP_JOB = "setup";
/** How much of the output a `build_failed` error carries. */
const TAIL = 4096;

function stateOf(wire: WireBuild): BuildState {
  const status = oneOf(statuses, wire.status);
  switch (status) {
    case "building":
    case "capturing":
      return { status };
    case "ready": {
      const snapshotId = wire.snapshot_id;
      if (snapshotId === undefined) {
        throw new BeyondError(
          "protocol",
          `Build ${wire.id} is ready but names no snapshot.`,
        );
      }
      return { status: "ready", snapshotId };
    }
    case "failed":
      return {
        status: "failed",
        errorCode: oneOf(errorCodes, wire.error_code ?? ""),
        errorMessage: wire.error_message ?? "",
        exitCode: wire.exit_code,
      };
    default:
      // A word listed above and not handled here does not compile.
      return { status: status satisfies "unknown", apiStatus: wire.status };
  }
}

class BuildHandle implements Build {
  readonly #core: Core;
  #wire: WireBuild;
  /** A list leaves out `setup` and `output`. */
  #listed: boolean;

  constructor(core: Core, wire: WireBuild, listed = false) {
    this.#core = core;
    this.#wire = wire;
    this.#listed = listed;
  }

  get id() {
    return this.#wire.id;
  }
  get appId() {
    return this.#wire.app_id;
  }
  get templateId() {
    return this.#wire.template_id;
  }
  get template() {
    return this.#wire.template;
  }
  get number() {
    return this.#wire.number;
  }
  get source() {
    return oneOf(sources, this.#wire.source);
  }
  get automatic() {
    return this.#wire.automatic;
  }
  get note() {
    return this.#wire.note;
  }
  get tags(): readonly string[] {
    return this.#wire.tags.map((tag) => tag.name);
  }
  get repo(): BuiltRepo | undefined {
    const { repo } = this.#wire;
    return repo === undefined ? undefined : {
      url: repo.url,
      ref: repo.ref,
      sha: repo.sha,
      commitTitle: repo.commit_title,
      connectionId: repo.connection_id,
    };
  }
  get sandboxId() {
    return this.#wire.sandbox_id;
  }
  get createdAt() {
    return new Date(this.#wire.created_at);
  }
  get completedAt() {
    const at = this.#wire.completed_at;
    return at === undefined ? undefined : new Date(at);
  }
  get state() {
    return stateOf(this.#wire);
  }
  get snapshotId() {
    return this.#wire.snapshot_id;
  }

  get output(): BuildOutput {
    const { setup, output, output_truncated } = this.#wire;
    // A saved sandbox ran nothing: there is nothing to be refused.
    const visible = setup !== undefined || output !== undefined
      || this.#wire.source === "sandbox";
    return visible
      ? {
        visible,
        setup,
        text: output ?? "",
        truncated: output_truncated ?? false,
      }
      : { visible };
  }

  toJSON() {
    return {
      id: this.id,
      appId: this.appId,
      templateId: this.templateId,
      template: this.template,
      number: this.number,
      source: this.source,
      automatic: this.automatic,
      tags: this.tags,
      createdAt: this.createdAt,
      state: this.state,
    };
  }

  [Symbol.for("nodejs.util.inspect.custom")]() {
    return this.toJSON();
  }

  #path() {
    return { build_id: this.id };
  }

  #running(): boolean {
    const { status } = this.state;
    return status === "building" || status === "capturing";
  }

  async read(signal: AbortSignal | undefined, hold = false): Promise<void> {
    this.#wire = answers.build(
      await this.#core.api.GET("/v1/builds/{build_id}", {
        params: {
          path: this.#path(),
          ...(hold ? { query: { wait: "ready" as const } } : {}),
        },
        signal,
      }),
    );
    this.#listed = false;
  }

  async refresh(options: CallOptions = {}): Promise<BuildState> {
    checkOptions("refresh()", options, callKeys);
    await this.read(options.signal);
    return this.state;
  }

  async wait(options: BuildWaitOptions = {}): Promise<ReadyBuild> {
    checkOptions("wait()", options, waitKeys);
    const { onOutput } = options;
    const known: Known = { sandboxIds: [], buildId: this.id, made: true };
    return await withDeadline(
      options,
      `build ${this.id}`,
      known,
      async (signal) => {
        const stop = new AbortController();
        const followed = onOutput === undefined
          ? undefined
          : this.#report(onOutput, AbortSignal.any([signal, stop.signal]));
        // Read at the end; until then a failure must not go unhandled.
        followed?.catch(() => {});
        try {
          if (this.#listed) await this.read(signal);
          await settle(
            signal,
            () => this.#running(),
            (hold) => this.read(signal, hold),
          );
          await followed;
        } finally {
          stop.abort();
        }
        if (this.#ready()) return this;
        throw this.#failure();
      },
    );
  }

  #ready(): this is this & ReadyBuild {
    return this.state.status === "ready" && this.snapshotId !== undefined;
  }

  #failure(): BeyondError {
    const { state, output } = this;
    if (state.status !== "failed") {
      return new BeyondError(
        "protocol",
        `Build ${this.id} stopped in a state this SDK does not know: ${
          state.status === "unknown" ? state.apiStatus : state.status
        }.`,
      );
    }
    const tail = output.visible ? output.text.slice(-TAIL) : undefined;
    return failWith(
      "build_failed",
      `Build ${this.id} (${this.template} #${this.number}) failed: ${state.errorMessage}`,
      {
        reason: state.errorCode,
        buildId: this.id,
        exitCode: state.exitCode,
        outputTail: tail === "" ? undefined : tail,
      },
    );
  }

  /** Feeds `onOutput`. Only what it throws itself fails the wait. */
  async #report(
    onOutput: (text: string) => void,
    signal: AbortSignal,
  ): Promise<void> {
    const output = this.follow({ signal })[Symbol.asyncIterator]();
    for (;;) {
      let next: IteratorResult<string>;
      try {
        next = await output.next();
      } catch (error) {
        if (signal.aborted) return;
        // The build's outcome matters more than its log, but say so.
        process.emitWarning(
          `The output of build ${this.id} stopped: ${String(error)}`,
          "BeyondOutputWarning",
        );
        return;
      }
      if (next.done === true) return;
      onOutput(next.value);
    }
  }

  async *follow(options: CallOptions = {}): AsyncGenerator<string> {
    checkOptions("follow()", options, callKeys);
    const { signal } = options;
    // Its own copy: a concurrent wait() reads this handle too.
    const build = new BuildHandle(this.#core, this.#wire, this.#listed);
    const given = new Given();
    const read = () => outlast(signal, () => build.read(signal));
    await read();
    for (let delay = 200; build.state.status === "building";) {
      let attached = false;
      try {
        // The builder is a sandbox whose ID is the build's.
        const builder = await sandboxes(this.#core).connect(build.id, {
          signal,
        });
        const job = await builder.jobs.get(SETUP_JOB);
        for await (
          const chunk of job.output(
            signal === undefined
              ? { encoding: "utf8" }
              : { encoding: "utf8", signal },
          )
        ) {
          attached = true;
          const text = chunk.dropped > 0 ? SEAM + chunk.data : chunk.data;
          given.add(chunk.data);
          yield text;
        }
        return; // The whole output, to its end.
      } catch (error) {
        signal?.throwIfAborted();
        if (!isBeyondError(error)) throw error;
        await read();
        if (build.state.status !== "building") break;
        // The builder or its job is not there yet.
        const early = error.code === "not_found"
          || error.code === "job_not_found" || error.code === "unavailable"
          || unanswered(error);
        if (attached || !early) throw error;
      }
      await sleep(delay, signal);
      delay = Math.min(delay * 1.5, 2000);
      await read();
    }
    // The builder is done with: the rest is what was stored.
    const { output } = build;
    if (!output.visible) {
      if (build.source === "setup" || !given.nothing) {
        throw new BeyondError(
          "forbidden",
          `This key may not read the stored output of build ${build.id}.`,
        );
      }
      return;
    }
    const rest = given.rest(output.text, output.truncated);
    if (rest !== "") yield rest;
  }

  async retry(
    options: NonNullable<Parameters<Build["retry"]>[0]> = {},
  ): Promise<Build> {
    checkOptions("retry()", options, retryKeys);
    await this.read(options.signal);
    const { setup } = this.#wire;
    const { repo, source } = this;
    if (source === "sandbox") {
      throw hinted(
        new BeyondError(
          "bad_input",
          `Build ${this.id} was saved from a sandbox, so there is nothing to run again.`,
        ),
        "Take a new snapshot() of a sandbox instead.",
      );
    }
    if (source === "setup" && setup === undefined) {
      throw new BeyondError(
        "forbidden",
        `This key may not read the setup commands of build ${this.id}, so it cannot repeat them.`,
      );
    }
    const code = repo === undefined ? undefined : defined({
      url: repo.url,
      ref: repo.ref,
      sha: repo.sha,
      connectionId: repo.connectionId,
    });
    const inputs = defined({
      appId: this.appId,
      note: this.note,
      idempotencyKey: options.idempotencyKey,
      signal: options.signal,
    });
    if (setup !== undefined) {
      return await startBuild(
        this.#core,
        "retry",
        this.template,
        defined({ ...inputs, repo: code, setup }),
      );
    }
    if (code === undefined) {
      throw new BeyondError(
        "protocol",
        `Build ${this.id} has neither a repository nor setup commands.`,
      );
    }
    return await startBuild(this.#core, "retry", this.template, {
      ...inputs,
      repo: code,
    });
  }

  async delete(options: CallOptions = {}): Promise<void> {
    checkOptions("delete()", options, callKeys);
    try {
      await deleteWhenFree(
        (signal) =>
          this.#core.api.DELETE("/v1/builds/{build_id}", {
            params: { path: this.#path() },
            signal,
          }),
        buildStays(this.#core, this.id),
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

export async function startBuild(
  core: Core,
  call: string,
  template: string,
  options: BuildOptions,
): Promise<BuildHandle> {
  checkOptions(`${call}()`, options, startKeys);
  const { repo, setup, autoRebuild } = options;
  if (repo !== undefined) checkOptions("repo", repo, repoKeys);
  else if (autoRebuild === true) {
    // Untyped code can still pass it.
    throw new BeyondError(
      "bad_input",
      "autoRebuild follows a repository's branch: pass repo.",
    );
  }
  const key = options.idempotencyKey ?? crypto.randomUUID();
  const keyed: Keyed = {
    call,
    idempotencyKey: key,
    given: options.idempotencyKey !== undefined,
  };
  const known: Known = { sandboxIds: [] };
  return await withDeadline(
    options,
    `start of a build of ${template}`,
    known,
    async (signal) => {
      const appId = options.appId ?? await core.defaultApp(signal);
      const made = await sendKeyed(
        known,
        keyed,
        signal,
        () =>
          core.api.POST("/v1/builds", {
            params: { header: { "Idempotency-Key": key } },
            body: defined({
              app_id: appId,
              template,
              note: options.note,
              setup,
              auto_rebuild: autoRebuild,
              repo: repo === undefined ? undefined : defined({
                url: repo.url,
                ref: repo.ref,
                sha: repo.sha,
                connection_id: repo.connectionId,
              }),
            }),
            signal,
          }),
        answers.build,
      );
      return new BuildHandle(core, made);
    },
  );
}

async function get(
  core: Core,
  id: string,
  options: CallOptions,
): Promise<Build> {
  checkOptions("builds.get()", options, callKeys);
  return new BuildHandle(
    core,
    answers.build(
      await core.api.GET("/v1/builds/{build_id}", {
        params: { path: { build_id: id } },
        signal: options.signal,
      }),
    ),
  );
}

function list(
  core: Core,
  templateId: string,
  filter: ListBuildsFilter,
): Paginated<Build> {
  checkOptions("builds.list()", filter, listKeys);
  const defaults: PageOptions = {
    after: filter.after,
    limit: filter.limit,
    signal: filter.signal,
  };
  return paginated<Build>(defaults, async ({ after, limit, signal }) => {
    const answer = await core.api.GET("/v1/builds", {
      params: {
        query: defined({
          template_id: templateId,
          search: filter.search,
          after,
          limit,
        }),
      },
      signal,
    });
    const found = answers.page(answers.build)(answer);
    return {
      items: found.data.map((item) => new BuildHandle(core, item, true)),
      next: found.has_more ? found.next_page : undefined,
    };
  });
}

export function builds(core: Core): Builds {
  return Object.freeze({
    start: async (
      template: string,
      options: BuildOptions & { onOutput?: never },
    ) => {
      // Untyped code can still pass it.
      if (Reflect.get(options, "onOutput") !== undefined) {
        throw new BeyondError(
          "bad_input",
          "builds.start() returns at once: pass onOutput to wait().",
        );
      }
      return await startBuild(core, "builds.start", template, options);
    },
    get: (id: string, options: CallOptions = {}) => get(core, id, options),
    list: (templateId: string, filter: ListBuildsFilter = {}) =>
      list(core, templateId, filter),
  });
}
