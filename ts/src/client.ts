import type { ApiClient } from "./api.js";
import type { Builds, Repos } from "./builds.js";
import type { EnvEvents, EnvGroups } from "./env.js";
import type { StoredLogs } from "./logs.js";
import type { Connections } from "./network.js";
import type { Sandboxes } from "./sandbox.js";
import type { Snapshots } from "./snapshots.js";
import type { Templates } from "./templates.js";
import type { Limits } from "./usage.js";

/**
 * Settings of a client. All optional.
 *
 * @example
 * const beyond = new Beyond({ apiKey, tenantId });
 */
export interface ClientOptions {
  /** Default: `BEYOND_API_KEY`. Sent to the API's host only. */
  apiKey?: string | undefined;
  /** Default `https://api.beyond.dev`. HTTPS only, except localhost. */
  baseUrl?: string | undefined;
  /** The workspace, when your key can use more than one. */
  tenantId?: string | undefined;
  /**
   * The whole public key you expect secrets to be encrypted to, base64, as
   * `GET /v1/node-key` returns it in `public_key`. No other key is used.
   * Default `BEYOND_NODE_KEY`. Without it, the whole key seen first is
   * remembered on this machine; where nothing is saved, as in CI, that
   * protects nothing.
   */
  nodeKey?: string | undefined;
  /** Accept a key that differs from the remembered one. */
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
      },
    ) => void)
    | undefined;
}

/**
 * A configured client. `Sandbox`, `Snapshot`, `Template` and `Build` are the
 * same collections on a default client. It refuses to run in a web page.
 *
 * @example
 * const beyond = new Beyond({ tenantId: "…" });
 * await using sandbox = await beyond.sandboxes.create();
 */
export declare class Beyond {
  constructor(options?: ClientOptions);
  readonly sandboxes: Sandboxes;
  readonly snapshots: Snapshots;
  readonly templates: Templates;
  readonly builds: Builds;
  readonly repos: Repos;
  readonly envGroups: EnvGroups;
  readonly envEvents: EnvEvents;
  readonly connections: Connections;
  readonly logs: StoredLogs;
  readonly limits: Limits;
  readonly api: ApiClient;
}

/**
 * The default client, configured from the environment on first use.
 *
 * @example
 * await beyond.limits.list();
 */
export declare const beyond: Beyond;
