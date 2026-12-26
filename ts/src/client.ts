import type { ApiClient } from "./api.js";
import type { Builds } from "./builds.js";
import { apiClient } from "./core/api-client.js";
import { builds } from "./core/builds.js";
import { connections } from "./core/connections.js";
import type { Core } from "./core/core.js";
import { defaultApp } from "./core/default-app.js";
import { envEvents } from "./core/env-events.js";
import { envGroups } from "./core/env-groups.js";
import { Http } from "./core/http.js";
import { limits } from "./core/limits.js";
import { NodeKeys } from "./core/node-key.js";
import { checkOptions, type Keys } from "./core/options.js";
import { sandboxes } from "./core/sandboxes.js";
import { snapshots } from "./core/snapshot-handle.js";
import { storedLogs } from "./core/stored-logs.js";
import { supportRequests } from "./core/support.js";
import { templates } from "./core/templates.js";
import { volumes } from "./core/volume-handle.js";
import type { EnvEvents, EnvGroups } from "./env.js";
import { BeyondError } from "./errors.js";
import type { StoredLogs } from "./logs.js";
import type { Connections } from "./network.js";
import type { Sandboxes } from "./sandbox.js";
import type { Snapshots } from "./snapshots.js";
import type { SupportRequests } from "./support.js";
import type { Templates } from "./templates.js";
import type { Limits } from "./usage.js";
import type { Volumes } from "./volumes.js";

/**
 * Settings of a client. All optional.
 *
 * @example
 * const beyond = new Beyond({ apiKey, tenantId });
 */
export interface ClientOptions {
  /** Default: `BEYOND_API_KEY`. Sent to the API's host only. */
  apiKey?: string | undefined;
  /**
   * Default `BEYOND_BASE_URL`, then `https://api.beyond.dev`. HTTPS only,
   * except localhost.
   */
  baseUrl?: string | undefined;
  /** The workspace, when your key can use more than one. */
  tenantId?: string | undefined;
  /**
   * The whole public key you expect secrets to be encrypted to, base64, as
   * `GET /v1/node-key` returns it in `public_key`. No other key is used.
   * Default `BEYOND_NODE_KEY`. It names no workspace, so pass `tenantId` with
   * it: values are bound to the workspace the API names. Without `nodeKey`, the
   * whole key and the workspace seen first are remembered on this machine, per
   * API address and `tenantId`; where nothing is saved, as in CI or a
   * read-only container, that protects nothing.
   */
  nodeKey?: string | undefined;
  /** Accept a key or workspace that differs from the remembered one. */
  acceptNewNodeKey?: boolean | undefined;
  /** Retries of requests that are safe to repeat. Default 2. Commands are never retried. */
  maxRetries?: number | undefined;
  /** Limit of one API request, not of a wait or a command. */
  requestTimeoutMs?: number | undefined;
  fetch?: typeof fetch | undefined;
  /** See each request and answer. Credentials are not shown. */
  onRequest?:
    | ((request: { readonly method: string; readonly url: string }) => void)
    | undefined;
  onResponse?:
    | ((
      response: {
        readonly method: string;
        readonly url: string;
        readonly status: number;
        /** Quote it to support. */
        readonly requestId: string | undefined;
      },
    ) => void)
    | undefined;
}

const clientKeys: Keys<ClientOptions> = {
  apiKey: true,
  baseUrl: true,
  tenantId: true,
  nodeKey: true,
  acceptNewNodeKey: true,
  maxRetries: true,
  requestTimeoutMs: true,
  fetch: true,
  onRequest: true,
  onResponse: true,
};

/**
 * A configured client. `Sandbox`, `Snapshot`, `Volume`, `Template` and
 * `Build` are the same collections on a default client. It refuses to run in a web page.
 *
 * @example
 * const beyond = new Beyond({ tenantId: "…" });
 * await using sandbox = await beyond.sandboxes.create();
 */
export class Beyond {
  readonly sandboxes: Sandboxes;
  readonly snapshots: Snapshots;
  readonly volumes: Volumes;
  readonly templates: Templates;
  readonly builds: Builds;
  readonly envGroups: EnvGroups;
  readonly envEvents: EnvEvents;
  readonly connections: Connections;
  readonly logs: StoredLogs;
  readonly limits: Limits;
  readonly supportRequests: SupportRequests;
  readonly api: ApiClient;

  constructor(options: ClientOptions = {}) {
    refuseWebPage();
    checkOptions("new Beyond()", options, clientKeys);
    const apiKey = options.apiKey ?? environment("BEYOND_API_KEY");
    if (apiKey === undefined || apiKey === "") {
      throw new BeyondError("unauthenticated", "There is no API key.");
    }
    const baseUrl = options.baseUrl ?? environment("BEYOND_BASE_URL");
    const http = new Http({ ...options, baseUrl }, apiKey);
    const api = apiClient(http);
    const core: Core = {
      api,
      defaultApp: defaultApp(api),
      http,
      keys: new NodeKeys(http, {
        nodeKey: options.nodeKey ?? environment("BEYOND_NODE_KEY"),
        acceptNewNodeKey: options.acceptNewNodeKey ?? false,
      }),
      sealed: new Map(),
    };
    this.api = core.api;
    this.connections = connections(core);
    this.envGroups = envGroups(core);
    this.envEvents = envEvents(core);
    this.sandboxes = sandboxes(core);
    this.snapshots = snapshots(core);
    this.volumes = volumes(core);
    this.builds = builds(core);
    this.templates = templates(core);
    this.limits = limits(core);
    this.supportRequests = supportRequests(core);
    this.logs = storedLogs(core);
  }
}

/** The API key must never reach a browser, where anyone can read it. */
function refuseWebPage(): void {
  if ("window" in globalThis && "document" in globalThis) {
    throw new BeyondError(
      "forbidden",
      "This SDK does not run in a web page: your API key would be public. Call Beyond from a server.",
    );
  }
}

function environment(name: string): string | undefined {
  return "process" in globalThis ? process.env[name] : undefined;
}

let shared: Beyond | undefined;
const client = () => shared ??= new Beyond();

/**
 * The default client, configured from the environment on first use.
 *
 * @example
 * await beyond.limits.list();
 */
export const beyond: Beyond = Object.freeze({
  get sandboxes() {
    return client().sandboxes;
  },
  get snapshots() {
    return client().snapshots;
  },
  get volumes() {
    return client().volumes;
  },
  get templates() {
    return client().templates;
  },
  get builds() {
    return client().builds;
  },
  get envGroups() {
    return client().envGroups;
  },
  get envEvents() {
    return client().envEvents;
  },
  get connections() {
    return client().connections;
  },
  get logs() {
    return client().logs;
  },
  get limits() {
    return client().limits;
  },
  get supportRequests() {
    return client().supportRequests;
  },
  get api() {
    return client().api;
  },
  // Printing the default client must not configure it.
  toJSON: () => ({}),
});
