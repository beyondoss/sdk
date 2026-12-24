// Templates: build one, find them, delete one.
import type { BuildOptions } from "../builds.js";
import type { CallOptions, PageOptions, Paginated } from "../common.js";
import { BeyondError, isBeyondError } from "../errors.js";
import type * as api from "../generated/names.js";
import type { ListTemplatesFilter, Template, Templates } from "../templates.js";
import { startBuild } from "./builds.js";
import type { Core } from "./core.js";
import { hinted } from "./fail.js";
import { defined, oneOf, type Words } from "./json.js";
import { callKeys, checkOptions, type Keys, pageKeys } from "./options.js";
import { paginated } from "./pages.js";
import type { WireTemplate } from "./wire.js";
import * as answers from "./wire.js";

const listKeys: Keys<ListTemplatesFilter> = {
  ...pageKeys,
  appId: true,
  search: true,
};

const statuses: Words<
  NonNullable<api.GetTemplateResponse["latest_build"]>["status"]
> = { building: true, capturing: true, ready: true, failed: true };

function templateOf(wire: WireTemplate): Template {
  const { default_build: ready, latest_build: latest } = wire;
  return Object.freeze({
    id: wire.id,
    appId: wire.app_id,
    name: wire.name,
    buildCount: wire.build_count,
    defaultBuild: ready === undefined ? undefined : {
      id: ready.id,
      number: ready.number,
      snapshotId: ready.snapshot_id,
    },
    latestBuild: latest === undefined ? undefined : {
      id: latest.id,
      number: latest.number,
      status: oneOf(statuses, latest.status),
    },
  });
}

async function get(
  core: Core,
  id: string,
  options: CallOptions,
): Promise<Template> {
  checkOptions("templates.get()", options, callKeys);
  try {
    return templateOf(answers.template(
      await core.api.GET("/v1/templates/{template_id}", {
        params: { path: { template_id: id } },
        signal: options.signal,
      }),
    ));
  } catch (error) {
    throw notAnId(error, id);
  }
}

/** A name given where the ID goes: say where the ID is found. */
function notAnId(error: unknown, id: string): unknown {
  if (
    !isBeyondError(error, "bad_input")
    || !error.message.startsWith("template_id ")
  ) return error;
  return hinted(
    new BeyondError("bad_input", `"${id}" is not a template ID.`, {
      status: error.status,
      requestId: error.requestId,
      cause: error.cause,
    }),
    "Find the ID with Template.list({ search }), where search is the name.",
  );
}

function list(
  core: Core,
  filter: ListTemplatesFilter,
): Paginated<Template> {
  checkOptions("templates.list()", filter, listKeys);
  const defaults: PageOptions = {
    after: filter.after,
    limit: filter.limit,
    signal: filter.signal,
  };
  return paginated<Template>(defaults, async ({ after, limit, signal }) => {
    const answer = await core.api.GET("/v1/templates", {
      params: {
        query: defined({
          app_id: filter.appId,
          search: filter.search,
          after,
          limit,
        }),
      },
      signal,
    });
    const found = answers.page(answers.template)(answer);
    return {
      items: found.data.map(templateOf),
      next: found.has_more ? found.next_page : undefined,
    };
  });
}

export function templates(core: Core): Templates {
  return Object.freeze({
    build: async (name: string, options: BuildOptions) => {
      const { onOutput, ...start } = options;
      const began = Date.now();
      const build = await startBuild(core, "templates.build", name, start);
      // One limit for the whole call.
      const { waitTimeoutMs, signal } = options;
      return await build.wait(defined({
        signal,
        waitTimeoutMs: waitTimeoutMs === undefined
          ? undefined
          : Math.max(1, waitTimeoutMs - (Date.now() - began)),
        onOutput,
      }));
    },
    get: (id: string, options: CallOptions = {}) => get(core, id, options),
    list: (filter: ListTemplatesFilter = {}) => list(core, filter),
    delete: async (id: string, options: CallOptions = {}) => {
      checkOptions("templates.delete()", options, callKeys);
      try {
        await core.api.DELETE("/v1/templates/{template_id}", {
          params: { path: { template_id: id } },
          signal: options.signal,
        });
      } catch (error) {
        throw notAnId(error, id);
      }
    },
  });
}
