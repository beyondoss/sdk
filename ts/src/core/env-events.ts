// Who changed or used a variable.
import type { EnvEvent, EnvEvents } from "../env.js";
import { BeyondError } from "../errors.js";
import type { Core } from "./core.js";
import { defined, oneOf } from "./json.js";
import { paginated } from "./pages.js";

export function envEvents(core: Core): EnvEvents {
  return Object.freeze({
    list: (
      subject: Parameters<EnvEvents["list"]>[0],
      filter: NonNullable<Parameters<EnvEvents["list"]>[1]> = {},
    ) => {
      const query = defined({
        group_id: subject.groupId,
        service_id: subject.serviceId,
        session_id: subject.sessionId,
      });
      if (Object.keys(query).length !== 1) {
        throw new BeyondError(
          "bad_input",
          "Name exactly one of groupId, serviceId and sessionId.",
        );
      }
      return paginated<EnvEvent>(
        { after: filter.after, limit: filter.limit, signal: filter.signal },
        async ({ after, limit, signal }) => {
          const wire = await core.api.GET("/v1/env-events", {
            params: {
              query: defined({
                ...query,
                action: filter.action,
                after,
                limit,
              }),
            },
            signal,
          });
          return {
            items: wire.data.map((event) =>
              defined({
                id: event.id,
                at: new Date(event.at),
                action: oneOf(
                  ["set", "rotate", "delete", "refused", "used"],
                  event.action,
                ),
                key: event.key,
                actorId: event.actor_id,
                host: event.host,
                reason: event.reason,
                count: event.count,
              })
            ),
            next: wire.has_more ? wire.next_page : undefined,
          };
        },
      );
    },
  });
}
