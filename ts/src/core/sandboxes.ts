// Create, connect and list.
import type { PageOptions, Paginated, WaitingOptions } from "../common.js";
import { BeyondError, isBeyondError } from "../errors.js";
import type {
  CreateSandboxOptions,
  ListSandboxesFilter,
  OwnedSandbox,
  RepoSpec,
  Sandbox,
  Sandboxes,
} from "../sandbox.js";
import { Cancel } from "./cancel.js";
import type { Core } from "./core.js";
import { type Plan, planVars } from "./env-rules.js";
import {
  firstGeneration,
  refuseSecretRefs,
  sealOnce,
  type WireVars,
  withCurrentKey,
} from "./env-seal.js";
import { failWith, hinted } from "./fail.js";
import { defined, record, text } from "./json.js";
import { readableName } from "./name.js";
import {
  checkFilter,
  checkLabels,
  checkOptions,
  checkOutbound,
  type Keys,
  pageKeys,
  waitingKeys,
} from "./options.js";
import { paginated } from "./pages.js";
import { OwnedSandboxHandle, SandboxHandle } from "./sandbox-handle.js";
import { wireOutbound, wireStatus } from "./sandbox-state.js";
import { checkMounts } from "./volume-mounts.js";
import {
  type Keyed,
  type Known,
  outlast,
  poll,
  sendKeyed,
  withDeadline,
} from "./wait.js";
import * as wire from "./wire.js";

const createKeys: Keys<CreateSandboxOptions> = {
  ...waitingKeys,
  name: true,
  appId: true,
  region: true,
  labels: true,
  vcpus: true,
  memoryMb: true,
  envVars: true,
  connectionIds: true,
  connections: true,
  httpPorts: true,
  ttlSeconds: true,
  idleTtlSeconds: true,
  privateNetworking: true,
  publicTraffic: true,
  outbound: true,
  idempotencyKey: true,
  snapshotId: true,
  template: true,
  repo: true,
  volumes: true,
};

const repoKeys: Keys<RepoSpec> = {
  url: true,
  ref: true,
  path: true,
  connectionId: true,
};

const listKeys: Keys<ListSandboxesFilter> = {
  ...pageKeys,
  labels: true,
  appId: true,
  snapshotId: true,
  volumeId: true,
  name: true,
  search: true,
  status: true,
  order: true,
};

function bodyOf(
  options: CreateSandboxOptions,
  name: string,
  envVars: WireVars | undefined,
  ids: string[] | undefined,
  names: string[] | undefined,
) {
  const { repo, outbound } = options;
  return defined({
    name,
    env_vars: envVars,
    connection_ids: ids,
    connections: names,
    app_id: options.appId,
    region: options.region,
    snapshot_id: options.snapshotId,
    template: options.template,
    repo: repo === undefined ? undefined : defined({
      url: repo.url,
      ref: repo.ref,
      path: repo.path,
      connection_id: repo.connectionId,
    }),
    labels: options.labels === undefined ? undefined : { ...options.labels },
    vcpus: options.vcpus,
    memory_mb: options.memoryMb,
    http_ports: options.httpPorts === undefined
      ? undefined
      : [...options.httpPorts],
    ttl_seconds: options.ttlSeconds,
    idle_ttl_seconds: options.idleTtlSeconds,
    private_networking: options.privateNetworking,
    public_traffic: options.publicTraffic,
    outbound: outbound === undefined ? undefined : wireOutbound(outbound),
    volumes: options.volumes?.map((mount) =>
      defined({
        name: mount.name,
        volume_id: mount.volumeId,
        path: mount.path,
      })
    ),
  });
}

/** Whether a variable is taken from a shared group, or built from one. */
function namesGroup(plan: Plan): boolean {
  return [...plan.values()].some((planned) =>
    planned.kind === "from"
    || (planned.kind === "setting"
      && planned.refs.some((ref) => ref.startsWith("groups.")))
  );
}

/** The API says what was not found, not where to look for it. */
function noSource(
  error: unknown,
  { template, snapshotId }: CreateSandboxOptions,
): unknown {
  if (!isBeyondError(error, "not_found")) return error;
  const volume = text(record(error.cause)["volume_id"]);
  if (volume !== undefined) {
    return hinted(
      error,
      `Volume ${volume} is not in this app. Find it with Volume.list({ appId }), or mount by name, which makes it.`,
    );
  }
  if (!error.message.includes("snapshot")) return error;
  const options = {
    status: error.status,
    requestId: error.requestId,
    cause: error.cause,
  };
  if (template !== undefined) {
    return hinted(
      new BeyondError(
        "not_found",
        `No template "${template}" with a ready build was found.`,
        options,
      ),
      "Check the name with Template.list({ search }) and appId; a build of it must be ready.",
    );
  }
  return snapshotId === undefined ? error : hinted(
    error,
    "Find the snapshot with Snapshot.list(): a deleted or expired one stays gone.",
  );
}

function connectionList(
  value: unknown,
  field: "connections" | "connectionIds",
): string[] | undefined {
  if (value === undefined) return undefined;
  const invalid = () =>
    new BeyondError(
      "bad_input",
      field === "connectionIds"
        ? "Pass connectionIds as a list of connection IDs."
        : "Pass connections as a list of workspace names.",
    );
  if (!Array.isArray(value)) throw invalid();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !item) throw invalid();
    result.push(item);
  }
  return result;
}

// A plain detail read cannot tell a withdrawn requirement from a later link.
// Keep the same wait on retries, including a replay that is already active.
async function waitForConnections(
  sandbox: OwnedSandboxHandle,
  ids: readonly string[] | undefined,
  cancel: Cancel,
  known: Known,
  signal: AbortSignal,
): Promise<void> {
  // Until a reply arrives we can name a single requirement, never guess one
  // of two. Keep the original request bytes for a keyed replay.
  const only = ids?.length === 1
    ? ids[0]?.toLowerCase().replace(/^0+/, "")
    : undefined;
  if (only !== undefined) known.connectionId = only;
  await poll(signal, async () => {
    const { readiness } = await outlast(
      signal,
      () => sandbox.read(signal, "ready"),
    );
    const state = sandbox.state;
    const status = readiness?.status ?? "unknown";
    const connectionId = readiness?.connection_id;
    if (status === "pending") {
      const pending = connectionId ?? only;
      if (pending !== undefined) known.connectionId = pending;
      else delete known.connectionId;
      return undefined;
    }
    if (
      status === "ready"
      && (state.status === "active" || state.status === "degraded")
    ) {
      return { value: undefined };
    }
    if (status === "inactive") {
      // Reuse the startup error for a failed or departing sandbox.
      await sandbox.started(signal, true);
      throw failWith(
        "start_failed",
        `Sandbox ${sandbox.id} is ${state.status}. Check its status before trying again.`,
        { sandboxId: sandbox.id },
      );
    }
    // Only a confirmed failure of a specific installation permits cleanup.
    // A deadline, a lost reply or missing inventory must leave the ID usable.
    if (
      connectionId !== undefined
      && (status === "refused" || status === "unavailable"
        || status === "expired")
      && !signal.aborted && await cancel.discardNew(sandbox)
    ) {
      known.sandboxIds = [];
      known.made = false;
    }
    const subject = connectionId === undefined
      ? "Required access"
      : `Connection ${connectionId}`;
    throw hinted(
      failWith(
        "start_failed",
        `${subject} did not become ready on sandbox ${sandbox.id} (${status}).`,
        {
          sandboxId: sandbox.id,
          ...(connectionId === undefined ? {} : { connectionId }),
        },
      ),
      status === "withdrawn" || status === "unknown"
        ? "Check the required connections and create again with a new idempotencyKey."
        : "Check the sandbox and its cloud trust policy before creating again.",
    );
  });
}

async function create(
  core: Core,
  options: CreateSandboxOptions,
): Promise<OwnedSandbox> {
  // Checked before anything is sent; sealed once, so a retry repeats the bytes.
  checkOptions("create()", options, createKeys);
  if (
    options.connectionIds !== undefined && options.connections !== undefined
  ) {
    throw new BeyondError(
      "bad_input",
      "Choose either connections or connectionIds.",
    );
  }
  const ids = connectionList(options.connectionIds, "connectionIds");
  const names = connectionList(options.connections, "connections");
  if (options.repo !== undefined) {
    checkOptions("repo", options.repo, repoKeys);
  }
  if (options.outbound !== undefined) checkOutbound(options.outbound);
  if (options.volumes !== undefined) checkMounts(options.volumes);
  const plan = options.envVars === undefined
    ? undefined
    : planVars(options.envVars);
  const key = options.idempotencyKey ?? crypto.randomUUID();
  const name = options.name ?? await readableName(key);
  const keyed: Keyed = {
    call: "create",
    idempotencyKey: key,
    sandboxName: name,
    given: options.idempotencyKey !== undefined,
  };
  // Until the API answers, only the name is known.
  const known: Known = { sandboxIds: [] };
  const cancel = new Cancel(core.http, keyed, options.signal);
  return await withDeadline(
    options,
    `start of sandbox ${name}`,
    known,
    async (signal, request) => {
      // The API looks a group up only in a project the create names.
      const appId = options.appId
        ?? (plan !== undefined && namesGroup(plan)
          ? await core.defaultApp(signal)
          : undefined);
      if (plan !== undefined) {
        await refuseSecretRefs(core, plan, {
          appId,
          secretNamed: () => false,
        }, signal);
      }
      const made = await withCurrentKey(core, async () => {
        const envVars = plan === undefined
          ? undefined
          : await sealOnce(core, key, plan, firstGeneration, signal);
        options.signal?.throwIfAborted();
        return await sendKeyed(
          known,
          keyed,
          request,
          () =>
            core.api.POST("/v1/sandboxes", {
              params: { header: { "Idempotency-Key": key } },
              body: bodyOf({ ...options, appId }, name, envVars, ids, names),
              signal: request,
            }),
          wire.sandbox,
          cancel,
        );
      }).catch((error: unknown) => {
        throw noSource(error, options);
      });
      known.sandboxIds = [made.id];
      known.made = true;
      const sandbox = new OwnedSandboxHandle(core, made);
      cancel.answered([sandbox]);
      options.signal?.throwIfAborted();
      // Only a repeated key can answer with one that is already going away.
      const { status } = sandbox.state;
      if (
        status === "draining" || status === "deleting" || status === "deleted"
      ) {
        throw hinted(
          failWith(
            "start_failed",
            `That idempotencyKey made sandbox ${made.id}, which has since been deleted.`,
            { sandboxId: made.id },
          ),
          "Create again with a new idempotencyKey.",
        );
      }
      // The first command then has its token already.
      sandbox.execAccess.prefetch();
      try {
        if (!ids?.length && !names?.length) {
          await sandbox.started(signal, true);
        } else {
          await waitForConnections(
            sandbox,
            ids,
            cancel,
            known,
            signal,
          );
        }
      } catch (error) {
        sandbox.execAccess.forget();
        throw error;
      }
      return sandbox;
    },
    cancel,
  );
}

async function connect(
  core: Core,
  id: string,
  options: WaitingOptions,
): Promise<Sandbox> {
  checkOptions("connect()", options, waitingKeys);
  return await withDeadline(
    options,
    `start of sandbox ${id}`,
    { sandboxIds: [id] },
    async (signal) => {
      const found = wire.sandbox(
        await core.api.GET("/v1/sandboxes/{sandbox_id}", {
          params: { path: { sandbox_id: id } },
          signal,
        }),
      );
      const sandbox = new SandboxHandle(core, found);
      await sandbox.started(signal, false);
      return sandbox;
    },
  );
}

function list(core: Core, filter: ListSandboxesFilter): Paginated<Sandbox> {
  checkOptions("list()", filter, listKeys);
  checkFilter("status", filter.status);
  checkLabels(filter.labels);
  const defaults: PageOptions = {
    after: filter.after,
    limit: filter.limit,
    signal: filter.signal,
  };
  return paginated<Sandbox>(defaults, async ({ after, limit, signal }) => {
    const answer = await core.api.GET("/v1/sandboxes", {
      params: {
        query: defined({
          label: filter.labels === undefined
            ? undefined
            : Object.entries(filter.labels).map(([k, v]) => `${k}:${v}`),
          app_id: filter.appId,
          snapshot_id: filter.snapshotId,
          volume_id: filter.volumeId,
          name: filter.name,
          search: filter.search,
          status: filter.status?.map(wireStatus),
          sort_by: filter.order === "oldest"
            ? "+created_at" as const
            : undefined,
          after,
          limit,
        }),
      },
      signal,
    });
    const found = wire.page(wire.sandbox)(answer);
    return {
      items: found.data.map((item) => new SandboxHandle(core, item, true)),
      next: found.has_more ? found.next_page : undefined,
    };
  });
}

export function sandboxes(core: Core): Sandboxes {
  return Object.freeze({
    create: (options: CreateSandboxOptions = {}) => create(core, options),
    connect: (id: string, options: WaitingOptions = {}) =>
      connect(core, id, options),
    list: (filter: ListSandboxesFilter = {}) => list(core, filter),
  });
}
