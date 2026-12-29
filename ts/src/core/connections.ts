// Linked accounts: read them, and choose which sandbox may use each.
import type { CallOptions, Paginated } from "../common.js";
import { BeyondError } from "../errors.js";
import type * as api from "../generated/names.js";
import type {
  Connection,
  Connections,
  SandboxConnections,
} from "../network.js";
import type { Core } from "./core.js";
import { defined, oneOf, type Words } from "./json.js";
import { callKeys, checkOptions, type Keys } from "./options.js";
import { paginated } from "./pages.js";
import * as answers from "./wire.js";

const listKeys: Keys<NonNullable<Parameters<Connections["list"]>[0]>> = {
  ...callKeys,
  sandboxId: true,
};

const webhookKeys: Keys<
  NonNullable<Parameters<Connections["setWebhookSecret"]>[1]>
> = { ...callKeys, secret: true };

const statuses: Words<api.GetConnectionResponse["status"]> = {
  active: true,
  needs_reauth: true,
  revoked: true,
};

function connectionOf(wire: answers.WireConnection): Connection {
  return {
    id: wire.id,
    connector: wire.connector,
    name: wire.name,
    displayName: wire.display_name,
    status: oneOf(statuses, wire.status),
    scopes: wire.scopes ?? [],
    sandboxIds: wire.sandbox_ids,
    createdAt: new Date(wire.created_at),
  };
}

function list(
  core: Core,
  sandboxId: string | undefined,
  signal: AbortSignal | undefined,
): Paginated<Connection> {
  // The API reads an empty filter as none, and would list every connection.
  if (sandboxId === "") {
    throw new BeyondError("bad_input", "sandboxId is empty.");
  }
  return paginated<Connection>(
    { signal },
    async (page) => {
      const answer = await core.api.GET("/v1/connections", {
        params: {
          query: defined({
            sandbox_id: sandboxId,
            after: page.after,
            limit: page.limit,
          }),
        },
        signal: page.signal,
      });
      const wire = answers.page(answers.connection)(answer);
      return {
        items: wire.data.map(connectionOf),
        next: wire.has_more ? wire.next_page : undefined,
      };
    },
  );
}

export function connections(core: Core): Connections {
  return Object.freeze({
    list: (filter: Parameters<Connections["list"]>[0] = {}) => {
      checkOptions("connections.list()", filter, listKeys);
      return list(core, filter.sandboxId, filter.signal);
    },
    get: async (id: string, options: CallOptions = {}) => {
      checkOptions("connections.get()", options, callKeys);
      const answer = await core.api.GET("/v1/connections/{connection_id}", {
        params: { path: { connection_id: id } },
        signal: options.signal,
      });
      return connectionOf(answers.connection(answer));
    },
    setWebhookSecret: async (
      id: string,
      options: Parameters<Connections["setWebhookSecret"]>[1],
    ) => {
      checkOptions("connections.setWebhookSecret()", options, webhookKeys);
      await core.api.PUT("/v1/connections/{connection_id}/webhook-secret", {
        params: { path: { connection_id: id } },
        body: { secret: options.secret },
        signal: options.signal,
      });
    },
  });
}

export function sandboxConnections(
  core: Core,
  sandboxId: string,
): SandboxConnections {
  const path = (connectionId: string) => ({
    connection_id: connectionId,
    sandbox_id: sandboxId,
  });
  return Object.freeze({
    list: (options: CallOptions = {}) => {
      checkOptions("connections.list()", options, callKeys);
      return list(core, sandboxId, options.signal);
    },
    link: async (connectionId: string, options: CallOptions = {}) => {
      checkOptions("connections.link()", options, callKeys);
      await core.api.POST(
        "/v1/connections/{connection_id}/sandboxes/{sandbox_id}",
        { params: { path: path(connectionId) }, signal: options.signal },
      );
    },
    unlink: async (connectionId: string, options: CallOptions = {}) => {
      checkOptions("connections.unlink()", options, callKeys);
      await core.api.DELETE(
        "/v1/connections/{connection_id}/sandboxes/{sandbox_id}",
        { params: { path: path(connectionId) }, signal: options.signal },
      );
    },
  });
}
