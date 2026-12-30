import type { CallOptions, Paginated } from "./common.js";

/**
 * What code in the sandbox may connect to. The list takes IP addresses and
 * CIDRs, not host names (`outbound_entry_invalid`). A secret's `allowedHosts`
 * takes names, and its requests work whatever this says. Port 25 is closed
 * whatever the mode: send mail through a provider's API or another port.
 *
 * @example
 * await Sandbox.create({ outbound: { mode: "allow_list", allow: ["203.0.113.0/24"] } });
 */
export type Outbound =
  | { mode: "allow_all" | "deny_all"; allow?: never }
  | { mode: "allow_list"; allow: readonly string[] };

/**
 * A secret or connection the sandbox can use, and where. No values.
 *
 * @example
 * const names = sandbox.state.outbound?.brokered.map((b) => b.name);
 */
export interface Brokered {
  readonly source: "secret" | "connection" | "unknown";
  readonly name: string;
  readonly hosts: readonly string[];
  readonly connectionId?: string;
  /** A driver's last confirmation. Absent on secrets and older servers. */
  readonly status?: "pending" | "ready" | "refused" | "unavailable" | "unknown";
  /** Why installation was refused or became unavailable. */
  readonly reason?: string;
}

/**
 * The network rules in force.
 *
 * @example
 * if (sandbox.state.outbound?.pending) await sandbox.refresh();
 */
export interface OutboundState {
  readonly mode: "allow_all" | "deny_all" | "allow_list" | "unknown";
  readonly allow: readonly string[];
  /** True until the sandbox has applied the rules. */
  readonly pending: boolean;
  /** Always empty in `list()`, which does not read them: `refresh()` does. */
  readonly brokered: readonly Brokered[];
}

/**
 * A browser link to a private port. Anyone holding it can use the app until
 * `expiresAt`, and it cannot be revoked. A public sandbox answers with its
 * public URL and no expiry. From code, send `trafficAccessToken` instead: the
 * link sets a cookie, which `fetch` drops.
 *
 * @example
 * const { url } = await sandbox.previewUrl({ port: 3000 });
 */
export interface PreviewLink {
  readonly url: string;
  readonly expiresAt: Date | null;
}

/**
 * Which port to link to, and for how long.
 *
 * @example
 * await sandbox.previewUrl({ port: 3000, ttlSeconds: 600 });
 */
export interface PreviewOptions extends CallOptions {
  /** A port in `httpPorts`. Default: the first. */
  port?: number | undefined;
  /** Shorter than the sandbox's deadline. Extending the sandbox later does not extend it. */
  ttlSeconds?: number | undefined;
}

/**
 * A linked account, such as GitHub. A fork keeps only the one its repository is
 * read through, and a start from a snapshot keeps none. Link the others again.
 *
 * @example
 * for await (const c of beyond.connections.list()) console.log(c.displayName, c.status);
 */
export interface Connection {
  /** Optional workspace name for creation. An administrator may reuse it after deletion. */
  readonly name?: string | undefined;
  readonly id: string;
  readonly connector: string;
  readonly displayName: string;
  /** `needs_reauth` and `revoked` connections don't work until signed in again. */
  readonly status: "active" | "needs_reauth" | "revoked" | "unknown";
  readonly scopes: readonly string[];
  readonly sandboxIds: readonly string[];
  readonly createdAt: Date;
}

/**
 * Read your connections, and save a webhook secret for one.
 *
 * @example
 * const connection = await beyond.connections.get(id);
 */
export interface Connections {
  list(
    filter?: CallOptions & { sandboxId?: string | undefined },
  ): Paginated<Connection>;
  get(id: string, options?: CallOptions): Promise<Connection>;
  /**
   * Save the secret a provider signs its webhooks with, for a connection whose
   * install returned an endpoint URL and no secret. Add that URL as a webhook
   * at the provider, then save the secret it gives you here. Events start
   * arriving once both are done. Saving again replaces the secret. It is never
   * returned.
   *
   * @example
   * await beyond.connections.setWebhookSecret(id, {
   *   secret: process.env["WEBHOOK_SECRET"] ?? "",
   * });
   */
  setWebhookSecret(
    id: string,
    options: CallOptions & { secret: string },
  ): Promise<void>;
}

/**
 * The connections one sandbox may use. A deleted sandbox lists none. `link`
 * throws `host_conflict` when another linked connection covers the same host.
 * Linking or unlinking twice is not an error.
 *
 * @example
 * await sandbox.connections.link(connectionId);
 */
export interface SandboxConnections {
  /**
   * The connections linked to this sandbox.
   *
   * @example
   * for await (const each of sandbox.connections.list()) console.log(each.id);
   */
  list(options?: CallOptions): Paginated<Connection>;
  link(connectionId: string, options?: CallOptions): Promise<void>;
  /**
   * @example
   * await sandbox.connections.unlink(connectionId);
   */
  unlink(connectionId: string, options?: CallOptions): Promise<void>;
}
