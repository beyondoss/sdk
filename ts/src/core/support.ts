import type { SupportRequests } from "../support.js";
import type { Core } from "./core.js";
import { encodeJson } from "./json.js";
import { callKeys, checkOptions, type Keys } from "./options.js";
import * as answers from "./wire.js";

const createKeys: Keys<Parameters<SupportRequests["create"]>[1]> = {
  ...callKeys,
  limit: true,
  requested: true,
};

export function supportRequests(core: Core): SupportRequests {
  const create: SupportRequests["create"] = async (message, options = {}) => {
    checkOptions("supportRequests.create()", options, createKeys);
    const { limit, requested, signal } = options;
    // Sent through the door itself: a name newer than the spec must go as it is.
    const wire = answers.supportRequest(
      await core.http.send({
        method: "POST",
        path: "/v1/support-requests",
        body: encodeJson({ message, limit, requested }),
        signal,
      }),
    );
    return { email: wire.email, message: wire.message };
  };
  return Object.freeze({ create });
}
