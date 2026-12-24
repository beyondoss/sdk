// Who changed or used a variable.
import type { EnvEvent, EnvEvents } from "../env.js";
import { BeyondError } from "../errors.js";
import type * as api from "../generated/names.js";
import type { Core } from "./core.js";
import { defined, oneOf, type Words } from "./json.js";
import { checkOptions, type Keys, pageKeys } from "./options.js";
import { paginated } from "./pages.js";
import * as answers from "./wire.js";

const actions: Words<
  api.ListEnvEventsResponse["data"][number]["action"]
> = {
  set: true,
  rotate: true,
  delete: true,
  refused: true,
  used: true,
};

const subjectKeys: Keys<Parameters<EnvEvents["list"]>[0]> = {
  groupId: true,
  sandboxId: true,
  sessionId: true,
};

const filterKeys: Keys<NonNullable<Parameters<EnvEvents["list"]>[1]>> = {
  ...pageKeys,
  action: true,
};

export function envEvents(core: Core): EnvEvents {
  return Object.freeze({
    list: (
      subject: Parameters<EnvEvents["list"]>[0],
      filter: NonNullable<Parameters<EnvEvents["list"]>[1]> = {},
    ) => {
      checkOptions("envEvents.list()", subject, subjectKeys);
      checkOptions("envEvents.list()", filter, filterKeys);
      const query = defined({
        group_id: subject.groupId,
        service_id: subject.sandboxId,
        session_id: subject.sessionId,
      });
      if (Object.keys(query).length !== 1) {
        throw new BeyondError(
          "bad_input",
          "Name exactly one of groupId, sandboxId and sessionId.",
        );
      }
      return paginated<EnvEvent>(
        { after: filter.after, limit: filter.limit, signal: filter.signal },
        async ({ after, limit, signal }) => {
          const asked = defined({
            ...query,
            action: filter.action,
            after,
            limit: limit === undefined ? undefined : String(limit),
          });
          // Not `core.api`: a generation can be above 2^53.
          const answer = await core.http.send({
            method: "GET",
            path: "/v1/env-events",
            query: new URLSearchParams(asked),
            signal,
            exact: true,
          });
          const wire = answers.page(answers.envEvent)(answer);
          return {
            items: wire.data.map((event) =>
              defined({
                id: event.id,
                at: new Date(event.at),
                action: oneOf(actions, event.action),
                key: event.key,
                actorId: event.actor_id,
                host: event.host,
                reason: event.reason,
                count: event.count,
                secret: event.secret,
                allowedHosts: event.allowed_hosts,
                generation: event.generation,
                firstAt: event.first_at === undefined
                  ? undefined
                  : new Date(event.first_at),
                lastAt: event.last_at === undefined
                  ? undefined
                  : new Date(event.last_at),
              })
            ),
            next: wire.has_more ? wire.next_page : undefined,
          };
        },
      );
    },
  });
}
